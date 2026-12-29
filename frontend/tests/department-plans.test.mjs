import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { planCandidates, planCourses } from '../src/lib/department-plan.js'
import { submitPlan, reviewPlan } from '../src/lib/demo-plan-review.js'

function fixture() {
  let stored
  const db = createDemo({ getItem: () => stored, setItem: (_, value) => { stored = value } }, Date.now, true)
  const call = (path, userId = 11, body, method = body ? 'POST' : 'GET') =>
    db.dispatch(path, { userId, method, body })
  call('/me')
  const edit = change => { const s = db.read(); change(s); db.save(s) }
  const hour = h => new Date(Date.now() + h * 3600000).toISOString()
  const data = {
    title: '运营质量复盘', userIds: [10], courseIds: [7], examIds: [],
    mode: '线上', startAt: hour(-3), dueAt: hour(24),
    location: '一号会议室', roomStart: hour(-2), roomEnd: hour(-1),
  }
  const submit = (body = {}, uid = 11) => submitPlan(db, uid, { ...data, ...body })
  const approve = () => reviewPlan(db, 1, 1, true, '同意')
  return { db, call, submit, edit, approve }
}

test('部门负责人选已发布课程并拟定本部门名单，批前无授权，批准后下发并能跟进，通知直达', () => {
  const { db, call, submit, approve } = fixture()
  assert.deepEqual(planCandidates(db.read(), 11, true).map(u => u.id), [8, 10])
  const courses = planCourses(db.read(), 11, true)
  assert.ok(courses.some(c => c.id === 7))
  assert.ok(courses.every(c => c.status === 'PUBLISHED'))
  submit()
  const { planReviews, notifications } = db.read()
  assert.equal(planReviews[0].proposalRole, 'DEPARTMENT')
  assert.ok(notifications.some(n => n.user_id === 1 && n.link === '/manage/plans?review=1'))
  assert.equal(call('/teaching/plans').length, 0)
  assert.throws(() => call('/courses/7', 10), { status: 403 })
  approve()
  const plan = db.read().plans.at(-1)
  assert.equal(plan.responsible_user_id, 11)
  assert.equal(plan.department_manager_id, 11)
  assert.equal(call('/courses/7', 10).course.id, 7)
  assert.throws(() => call('/courses/7', 11), { status: 403 })
  const detail = call('/teaching/plans/' + plan.id)
  assert.equal(detail.can_manage_reminders, true)
  assert.deepEqual(detail.members.map(u => u.id), [10])
  assert.ok(detail.courses[0].materials.every(m => !('content' in m || 'asset_id' in m)))
  assert.equal(call('/teaching/plans')[0].member_count, 1)
  assert.throws(() => call('/teaching/plans/1'), { status: 403 })
  const messages = db.read().notifications
  assert.ok(messages.some(n => n.user_id === 11 && n.link === '/teaching/plans?plan=' + plan.id))
  assert.ok(messages.some(n => n.user_id === 10 && n.link === '/plans?plan=' + plan.id))
  assert.throws(approve, /重复/)
})

test('部门计划禁选越界员工、本人、未发布课和伪造申请身份，停用或审批期间权限变化则不下发', () => {
  const { db, submit, edit, approve } = fixture()
  for (const userIds of [[7], [10, 9], [11]]) assert.throws(() => submit({ userIds }), /授权部门/)
  assert.throws(() => submit({ courseIds: [5] }), /已发布/)
  assert.throws(() => submit({ proposalRole: 'INSTRUCTOR' }), /权限/)
  assert.throws(() => submit({ proposalRole: 'DEPARTMENT' }, 7), /权限/)
  assert.throws(() => submit({ proposalRole: 'DEPARTMENT' }, 8), /权限/)
  assert.throws(() => submit({ examIds: [1] }), /前置课程/)
  submit()
  edit(s => s.users.find(u => u.id === 10).active = false)
  assert.throws(approve, /授权部门/)
  edit(s => {
    s.users.find(u => u.id === 10).active = true
    s.users.find(u => u.id === 11).scopes = []
  })
  assert.throws(approve, /授权部门/)
  assert.equal(db.read().plans.length, 1)
  assert.equal(db.read().planReviews[0].status, '待评审')
  reviewPlan(db, 1, 1, false, '请核对人员范围')
  assert.ok(db.read().notifications.some(n => n.user_id === 11 && n.link === '/teaching/plans?review=1'))
})

test('部门混合计划由首门课程讲师承担线下授课，负责人查看考勤进度，不能代为登记', () => {
  const { db, submit, approve, call } = fixture()
  submit({ mode: '混合', instructorId: 11 })
  approve()
  const plan = db.read().plans.at(-1)
  const meeting = db.read().offlineSessions.at(-1)
  assert.equal(meeting.plan_id, plan.id)
  assert.equal(meeting.instructor_id, 8)
  assert.equal(plan.requiredSessionId, meeting.id)
  const url = '/offline-sessions/' + meeting.id
  assert.equal(call(url, 8).can_manage, true)
  assert.throws(() => call(url), { status: 403 })
  const notices = db.read().notifications.filter(n => n.link === '/offline-training?session=' + meeting.id)
  assert.deepEqual(notices.map(n => n.user_id).sort(), [10, 8])
  assert.equal(call('/teaching/plans/' + plan.id).offline_sessions[0].id, meeting.id)
})

test('发布后调离的员工从部门计划跟进中移除，权限撤销后禁止访问，也不再接收结果摘要', () => {
  const { db, submit, approve, call, edit } = fixture()
  submit({ userIds: [8, 10] })
  approve()
  const plan = db.read().plans.at(-1)
  edit(s => s.users.find(u => u.id === 10).department_id = 1)
  const detail = call('/teaching/plans/' + plan.id)
  assert.deepEqual(detail.members.map(u => u.id), [8])
  assert.deepEqual(call('/teaching/plans')[0].userIds, [8])
  assert.equal(detail.can_manage_reminders, false)
  assert.equal(call('/teaching/plans/' + plan.id, 1).members.length, 2)
  assert.throws(() => call('/plans/' + plan.id + '/remind', 11, {}), {status:403})
  call('/plans/' + plan.id + '/remind', 1, {})
  assert.ok(!db.read().notifications.some(n => n.user_id === 11 && n.title.includes('结果更新')))
  edit(s => s.users.find(u => u.id === 11).scopes = [])
  assert.equal(call('/teaching/plans').length, 0)
  assert.throws(() => call('/teaching/plans/' + plan.id), {status:403})
})

test('兼任内训师切换提报身份后分别按课程归属或管理部门校验', () => {
  const { db, submit, edit } = fixture()
  edit(s => {
    const teacher = s.users.find(u => u.id === 8)
    teacher.roles.push('MANAGER')
    teacher.scopes = [2]
  })
  submit({userIds:[7]}, 8)
  assert.throws(() => submit({proposalRole:'DEPARTMENT', userIds:[7]}, 8), /授权部门/)
  submit({proposalRole:'DEPARTMENT', userIds:[10]}, 8)
  assert.deepEqual(db.read().planReviews.map(r => r.proposalRole), ['DEPARTMENT', 'INSTRUCTOR'])
})
