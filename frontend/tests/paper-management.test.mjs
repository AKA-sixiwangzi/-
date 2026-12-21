import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seed } from '../src/lib/seed.js'
import { createDemo } from '../src/lib/demo.js'
import { readPaper, matchesSearch, mergeLearners, examPayload } from '../src/lib/paper-management.js'

const original = seed().papers[2]
const paper = readPaper(original)
const schedule = {
  title: '  办公技能考核  ',
  startAt: '2026-06-01T08:00',
  endAt: '2026-06-05T18:00',
  passScore: 80,
  durationMinutes: 30,
  userIds: [7],
  prerequisiteCourseIds: [2, 1],
}

test('试卷详情兼容本地题目与后端题目快照，保留分值、选项、解析和参考答案', () => {
  const { items, ...summary } = original
  const rows = items.map(({ id, score, snapshot }) => ({
    id, score, snapshot_json: JSON.stringify(snapshot),
  }))
  assert.deepEqual(readPaper(summary, rows), paper)
  assert.equal(paper.total, 100)
  assert.deepEqual(paper.courseIds, [2])
  assert.equal(paper.items[0].options.B, '明确任务并核实生成结果')
  assert.equal(paper.items[1].label, '简答题')
  assert.equal(paper.items[1].answer, items[1].snapshot.answer)
  assert.equal(paper.items[2].explanation, items[2].snapshot.explanation)
})

test('按所选前置课程去重合并学员并识别授权不全，搜索支持工号、部门、空格与大小写', () => {
  const first = { id: 1, display_name: '小王', department_id: 1, employee_no: '000217' }
  const users = mergeLearners([[first, { id: 2, active: false }], [first, { id: 3 }]], new Map([[1, '运营管理部']]))
  assert.deepEqual(users.map((u) => [u.id, u.enrolled]), [[1, 2], [3, 1]])
  assert.ok(matchesSearch('运营', users[0].display_name, users[0].department))
  assert.ok(matchesSearch('0002', users[0].employee_no))
  assert.ok(matchesSearch(' ai 办公 ', paper.title))
  assert.ok(!matchesSearch('安全', paper.title))
})

test('关联考试校验时间、合格线、人员和试卷前置课，转换北京时间并保留后端次数字段', () => {
  const payload = examPayload({ ...schedule, maxAttempts: 2 }, paper)
  assert.equal(payload.title, '办公技能考核')
  assert.equal(payload.startAt, '2026-06-01T00:00:00.000Z')
  assert.equal(payload.maxAttempts, 2)
  assert.throws(() => examPayload({ ...schedule, endAt: schedule.startAt }, paper), /关闭时间/)
  assert.throws(() => examPayload({ ...schedule, userIds: [] }, paper), /考生/)
  assert.throws(() => examPayload({ ...schedule, prerequisiteCourseIds: [1] }, paper), /前置课程/)
  assert.throws(() => examPayload({ ...schedule, passScore: 101 }, paper), /合格分数/)
})

test('讲师安排考试后只在指定员工考试中心出现，关联课程正确且演示不传次数上限', () => {
  const storage = new Map()
  const demo = createDemo({ setItem: (k, v) => storage.set(k, v), getItem: (k) => storage.get(k) })
  const body = examPayload(schedule, paper)
  assert.ok(!('maxAttempts' in body))
  const exam = demo.dispatch('/exams', { method: 'POST', userId: 8, body })
  const assigned = (userId) => demo.dispatch('/exams', { userId }).find((t) => t.exam.id === exam.id)
  assert.deepEqual(assigned(7).prerequisites.map((c) => c.id), [2, 1])
  assert.equal(assigned(9), undefined)
})
