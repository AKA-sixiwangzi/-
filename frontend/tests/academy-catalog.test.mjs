import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { addNeed, processNeed, newRevision } from '../src/lib/academy-catalog.js'

function setup() {
  let db
  const demo = createDemo({ getItem: () => db, setItem: (_, v) => { db = v } })
  const submit = (c) => demo.dispatch('/courses/' + c.id + '/submit-review', {
    method: 'POST', userId: c.owner_id,
  })
  const approve = (c) => demo.dispatch('/admin/courses/' + c.id + '/review', {
    method: 'POST', userId: 1, body: { approve: true, note: '已核对' },
  })
  return { demo, submit, approve }
}

const topic = { title: '看懂报表', category: '数据', audience: '专业岗', goal: '按月统计' }
const assign = { action: 'ASSIGN', assignee: 8, note: '本月开发' }

test('新课建议无需课号，可合并，受理后只生成一个开发草稿', () => {
  const { demo } = setup()
  const s = demo.read()
  const a = addNeed(s, 7, topic), b = addNeed(s, 11, topic)
  assert.throws(() => processNeed(s, 7, a.id, assign))
  processNeed(s, 1, b.id, { action: 'MERGE', target: a.id, note: '同类主题' })
  processNeed(s, 1, a.id, assign)
  assert.equal(b.target, a.id)
  assert.throws(() => processNeed(s, 1, a.id, assign))
  demo.save(s)
  const drafts = demo.dispatch('/teaching/courses', {userId:8}).filter((c) => c.need_id === a.id)
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].status, 'DRAFT')
  assert.equal(s.enrollments.some((e) => e.course_id === a.course), false)
})

test('禁止自审新课建议或将主申请再次合并', () => {
  const s = setup().demo.read()
  const a = addNeed(s, 1, topic), b = addNeed(s, 7, topic), c = addNeed(s, 11, topic)
  assert.throws(() => processNeed(s, 1, a.id, assign))
  processNeed(s, 2, b.id, {action:'MERGE',target:a.id,note:'合并'})
  assert.throws(() => processNeed(s, 2, a.id, {action:'MERGE',target:c.id,note:'合并'}))
})

test('独立版本先审后切换，旧版只读，保留原成绩', () => {
  const { demo, submit, approve } = setup()
  const s = demo.read()
  s.enrollments.push({ user_id: 7, course_id: 8, completed: true })
  const v = newRevision(s, 1, 8, '新制度')
  assert.throws(() => newRevision(s, 1, 8, '重复修订'))
  demo.save(s)
  submit(v)
  assert.equal(demo.read().courses.find((c) => c.id === 8).status, 'PUBLISHED')
  approve(v)
  const result = demo.read()
  assert.equal(result.courses.find((c) => c.id === v.id).status, 'PUBLISHED')
  assert.equal(result.courses.find((c) => c.id === 8).status, 'ARCHIVED')
  assert.equal(result.enrollments.find((e) => e.course_id === 8).completed, true)
  assert.throws(() => demo.dispatch('/courses/8', { userId: 7 }))
  assert.throws(() => demo.dispatch('/courses/'+v.id, { userId: 7 }))
})

test('版本关联在读人员时，发布前再次校验并保留历史状态', () => {
  const { demo, submit, approve } = setup()
  const s = demo.read()
  const draft = newRevision(s, 1, 7, '更新流程')
  demo.save(s)
  submit(draft)
  const changed = demo.read()
  changed.enrollments.push({ user_id: 7, course_id: 7, completed: false })
  demo.save(changed)
  assert.throws(() => approve(draft), /暂缓切换/)
  assert.equal(demo.read().courses.find((c) => c.id === 7).status, 'PUBLISHED')
  assert.equal(demo.read().courses.find((c) => c.id === draft.id).status, 'PENDING')
})
