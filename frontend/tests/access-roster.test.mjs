import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { addNeed, processNeed } from '../src/lib/academy-catalog.js'
import { courseAccessCounts } from '../src/lib/access-roster.js'
import { passFirstStage } from './fixtures.mjs'

function fixture() {
  let data
  const db = createDemo({ getItem: () => data, setItem: (_, value) => { data = value } }, Date.now, true)
  const call = (path, userId = 1, body, method = body ? 'POST' : 'GET') =>
    db.dispatch(path, { userId, body, method })
  const edit = fn => {
    const state = db.read()
    fn(state)
    db.save(state)
  }
  const pathRows = (id = 1) => call('/admin/paths/' + id + '/members').rows
  const courseRows = (id = 1) => call('/admin/courses/' + id + '/members').rows
  return { db, call, edit, pathRows, courseRows }
}

const ids = rows => rows.map(r => r.id).sort((a, b) => a - b)

test('只有管理员能查看整条路线和课程权限名单，草稿及待审课程没有学习权限名单', () => {
  const { call, pathRows, courseRows } = fixture()
  for (const url of ['/admin/paths/1/members', '/admin/courses/1/members']) {
    for (const actor of [7, 8, 11]) assert.throws(() => call(url, actor), { status: 403 })
    assert.ok(call(url, 2).rows.length)
  }
  assert.throws(() => pathRows(999), { status: 404 })
  assert.throws(() => courseRows(999), { status: 404 })
  for (const id of [5, 6]) assert.throws(() => courseRows(id), { status: 409 })
})

test('路线按实际分配列人，不按部门岗位推断，停用账号保留路线记录但不计入可学习人数', () => {
  const { edit, pathRows, courseRows } = fixture()
  edit(s => {
    s.paths[0].users = [7, 10]
    s.users.find(u => u.id === 10).active = false
    s.users.find(u => u.id === 7).employee_no = '0007'
  })
  const rows = pathRows()
  assert.deepEqual(ids(rows), [7, 10])
  assert.equal(rows.find(u => u.id === 10).active, false)
  const member = rows.find(u => u.id === 7)
  assert.equal(member.display_name, '张楠')
  assert.equal(member.employee_no, '0007')
  assert.equal(member.username, 'zhangnan')
  assert.equal(member.department_id, 1)
  assert.equal(member.position_id, 1)
  assert.deepEqual(ids(courseRows()), [7, 9])
  assert.ok(!courseRows(9).some(u => u.id === 10))
})

test('路线显示本人首个未通关阶段，已学完的课仍需通过分配给本人的阶段考试', () => {
  const { db, edit, pathRows } = fixture()
  const member = uid => pathRows().find(r => r.id === uid)
  edit(s => {
    s.paths[0].stages.reverse()
    s.exams.find(e => e.id === 1).userIds = [7, 10]
  })
  assert.equal(member(7).totalStages, 3)
  assert.equal(member(7).completedStages, 0)
  assert.equal(member(7).currentStage, '融入与认知')
  assert.equal(member(9).currentStage, '岗位基本功')
  passFirstStage(db)
  assert.equal(member(7).completedStages, 1)
  assert.equal(member(7).currentStage, '岗位基本功')
  assert.equal(member(10).completedStages, 0)
  edit(s => {
    for (const e of s.enrollments) if (e.user_id === 7) e.completed = true
    s.exams.find(e => e.id === 2).userIds = [9, 10]
  })
  assert.equal(member(7).completedStages, 3)
  assert.equal(member(7).currentStage, '')
  assert.equal(member(7).status, 'COMPLETED')
})

test('课程按人合并路线、计划和直接授权，预览权限不算学习权限，有效播放和已完成分别显示', () => {
  const { call, courseRows } = fixture()
  call('/courses/1', 8)
  call('/courses/1', 1)
  call('/admin/course-grants', 1, { courseIds: [1], userIds: [7], reason: '岗位复训' })
  const rows = courseRows()
  assert.deepEqual(ids(rows), [7, 9, 10])
  const learner = rows.find(u => u.id === 7)
  assert.deepEqual([...learner.sources].sort(), ['DIRECT', 'PATH', 'PLAN'])
  assert.equal(learner.status, 'LEARNING')
  assert.equal(rows.find(u => u.id === 9).status, 'NOT_STARTED')
  assert.equal(courseRows(2).find(u => u.id === 7).status, 'COMPLETED')
})

test('公共课程列出所有启用员工，未加入与已报名分开，改回指定后只保留有效授权', () => {
  const { db, call, courseRows } = fixture()
  const visibility = (open, userIds = []) => call('/admin/courses/7/visibility', 1,
    { public: open, userIds, reason: '调整学习范围' }, 'PUT')
  assert.deepEqual(courseRows(7), [])
  visibility(true)
  const before = db.read().enrollments.length
  const rows = courseRows(7)
  assert.deepEqual(ids(rows), ids(db.read().users.filter(u => u.active)))
  assert.ok(rows.every(u => u.status === 'NOT_JOINED' && u.sources.includes('PUBLIC')))
  assert.equal(db.read().enrollments.length, before)
  for (const user of [7, 9]) call('/courses/7/join', user, {})
  assert.equal(courseRows(7).find(u => u.id === 9).status, 'NOT_STARTED')
  visibility(false, [7])
  const remaining = courseRows(7)
  assert.deepEqual(ids(remaining), [7])
  assert.deepEqual(remaining[0].sources, ['DIRECT'])
  assert.ok(db.read().enrollments.some(e => e.user_id === 9 && e.course_id === 7))
})

test('个人和部门加课获批后才计入对应来源，不能将申请关联的路线当成课程分配来源', () => {
  const { call, edit, courseRows } = fixture()
  const request = call('/learning-requests', 11, {
    courseIds: [7], userIds: [10], pathId: 1, reason: '部门专项学习',
  })
  const form = { kind: 'ACCESS', title: '复盘', category: '个人加课', audience: '本人', goal: '提升质量' }
  edit(s => addNeed(s, 7, form))
  assert.deepEqual(courseRows(7), [])
  call('/learning-requests/' + request.id + '/review', 1, { approve: true, note: '通过' })
  edit(s => processNeed(s, 1, s.newCourseNeeds[0].id, { action: 'GRANT', courseId: 7, note: '通过' }))
  const rows = courseRows(7)
  assert.deepEqual(ids(rows), [7, 10])
  assert.deepEqual(rows.find(u => u.id === 7).sources, ['PERSONAL_REQUEST'])
  assert.deepEqual(rows.find(u => u.id === 10).sources, ['DEPARTMENT_REQUEST'])
})

test('员工的个人路线和阶段考试不下发其他成员名单', () => {
  const { call } = fixture()
  const detail = call('/paths/1', 7)
  assert.ok(!('users' in call('/paths', 7)[0]))
  assert.ok(!('users' in detail.path))
  assert.ok(!('userIds' in detail.stages[0].exams[0]))
  assert.equal(detail.stages[0].exams[0].title, 'AI 办公基础能力考核')
})

test('课程卡片与权限名单计数相符，公开报名后分配路线能保留权限和来源', () => {
  const { db, call, edit, courseRows, pathRows } = fixture()
  call('/courses/9/join', 7, {})
  edit(s => {
    s.users.find(u => u.id === 10).active = false
    s.audit.push({action:'COURSE_GRANT', target:'7', detail:'早期无结构化授权记录'})
  })
  const route = call('/paths', 1, { title: '光伏研修', allDepartments: true })
  const base = '/paths/' + route.id
  call(base + '/stages', 1, {title:'光伏入门', sortOrder:1, courseIds:[9]})
  call(base + '/publish', 1, {})
  assert.equal(pathRows(route.id).length, 0)
  call(base + '/assign', 1, {departmentId:1, positionId:1, userIds:[7]})
  assert.equal(pathRows(route.id)[0].status, 'NOT_STARTED')
  assert.ok(courseRows(9).find(r => r.id === 7).sources.includes('PUBLIC'))
  call('/admin/courses/9/visibility', 1, {public:false, reason:'专班调整'}, 'PUT')
  assert.deepEqual(courseRows(9)[0].sourceTitles.PATH, ['光伏研修'])
  assert.deepEqual(courseRows(9)[0].sources, ['PATH'])
  const { materials } = call('/courses/9', 7)
  call('/materials/' + materials[0].id + '/acknowledge', 7, {})
  assert.equal(courseRows(9)[0].readCount, 1)
  assert.notEqual(pathRows(route.id)[0].status, 'NOT_STARTED')
  for (const [id, count] of courseAccessCounts(db.read())) assert.equal(courseRows(id).length, count)
})
