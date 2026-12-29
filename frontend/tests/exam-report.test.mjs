import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'

function fixture() {
  let state
  let time = Date.now()
  const db = createDemo({ getItem: () => state, setItem: (_, value) => { state = value } }, () => time, true)
  const call = (path, userId = 7, body, method = body ? 'POST' : 'GET') =>
    db.dispatch(path, { userId, method, body })
  const report = (id = 1, actor = 8) => call('/teaching/exams/' + id + '/report', actor)
  const begin = (id = 1, uid = 7) => {
    const { attempt } = call('/exams/' + id + '/start', uid, {})
    const path = '/attempts/' + attempt.id
    return {
      path, attempt,
      answer: (questionId, answer) => call(path + '/answers', uid, { questionId, answer }, 'PUT'),
      signal: event => call(path + '/events', uid, { event }),
      submit: () => call(path + '/submit', uid, {}),
    }
  }
  const leave = a => {
    for (const event of ['BLUR', 'FOCUS', 'BLUR', 'FOCUS']) a.signal(event)
    return a.signal('BLUR')
  }
  return { db, call, report, begin, leave, advance: ms => { time += ms } }
}

test('切屏三次交卷保留已存答案与漏答，重复事件不重复交卷，预警可复核和申诉', () => {
  const { db, call, report, begin, leave } = fixture()
  const a = begin()
  a.answer(101, 'B')
  const result = leave(a)
  assert.equal(result.submitted.attempt.score, 50)
  assert.deepEqual(result.submitted.answers.map(r => r.answer), ['B', ''])
  assert.equal(result.submitted.attempt.submit_reason, 'SCREEN_LIMIT')
  assert.throws(() => a.answer(102, 'A,B,C'), { status: 409 })
  assert.deepEqual(a.signal('FOCUS').submitted, result.submitted)
  assert.deepEqual(a.submit(), result.submitted)
  assert.equal(report().summary.autoSubmitted, 1)
  assert.equal(report().rows[0].history[0].switches, 3)
  assert.equal(db.read().audit.filter(r => r.action === 'EXAM_AUTO_SUBMIT').length, 1)
  const warnings = db.read().warnings.filter(w => w.attempt_id === a.attempt.id)
  assert.equal(warnings.length, 1)
  assert.ok(call('/notifications').some(n => n.link === '/attempt/' + a.attempt.id))
  const url = '/warnings/' + warnings[0].id
  for (const [uid, action] of [[1,'INVESTIGATE'],[1,'WARN'],[2,'CLOSE'],[7,'APPEAL']])
    call(url + '/actions', uid, { action, note:'核对切屏记录' })
  assert.equal(call(url).actions.length, 4)
  assert.equal(call(url).warning.status, 'INVESTIGATING')
  assert.equal(begin().signal('BLUR').interruptions, 1)
})

test('简答题自动提交后等待人工评分，未出分不计入平均分、通过率或简答题满分率', () => {
  const { call, report, begin, leave } = fixture()
  const a = begin(3)
  a.answer(301, 'B')
  a.answer(302, '核查输出')
  assert.equal(leave(a).submitted.attempt.status, 'PENDING_GRADE')
  assert.equal(report(3).summary.pending, 1)
  assert.equal(report(3).summary.average, null)
  assert.equal(report(3).questions[1].answered, 1)
  assert.equal(report(3).questions[1].graded, 0)
  assert.equal(report(3).questions[2].answered, 0)
  for (const [questionId,score] of [[302, 15], [303, 0]])
    call('/teaching' + a.path + '/grade', 8, { questionId, score, feedback: '见评分' }, 'PUT')
  assert.equal(report(3).summary.average, 55)
  assert.equal(report(3).questions[2].graded, 1)
  assert.equal(report(3).questions[1].average, 15)
})

test('考试按人统计最新交卷和各题分布，补考不重复计人，作答中答案保密', () => {
  const { call, report, begin } = fixture()
  const first = begin()
  first.submit()
  const retry = begin()
  retry.answer(101, 'B')
  retry.answer(102, 'A,B,C')
  let stats = report()
  assert.equal(stats.summary.average, 0)
  assert.equal(stats.summary.active, 1)
  assert.equal(stats.questions[0].answered, 0)
  assert.ok(!('answers' in stats.rows[0].history[0]))
  assert.throws(() => call('/teaching' + retry.path, 8), { status:409 })
  retry.submit()
  const second = begin(1, 9)
  second.answer(101, 'A')
  second.submit()
  stats = report()
  assert.equal(stats.summary.average, 50)
  assert.equal(stats.summary.passed, 1)
  assert.equal(stats.summary.submitted, 2)
  assert.equal(stats.summary.absent, 1)
  assert.equal(stats.rows[0].history.length, 2)
  assert.equal(stats.questions[0].full, 1)
  assert.equal(stats.questions[1].answered, 1)
  assert.equal(stats.questions[1].options.find(o => o.key === 'B').count, 1)
})

test('仅发起人和组织发展部可查看统计，已到时答卷从发起人侧查询也要结算', () => {
  const { db, call, report, begin, advance } = fixture()
  const a = begin()
  a.answer(101, 'B')
  const state = db.read()
  state.users.find(u => u.id === 9).roles.push('INSTRUCTOR')
  db.save(state)
  for (const actor of [7, 9, 11]) assert.throws(() => report(1, actor), {status:403})
  assert.throws(() => report(999), {status:404})
  advance(16 * 60 * 1000)
  assert.equal(report(1,1).summary.average, 50)
  assert.equal(report().rows[0].lastSubmitted.reason, 'TIMEOUT')
  assert.equal(call(a.path).attempt.submitted_at_ms, a.attempt.deadline_ms)
})

test('新安排考试为每位考生生成可直接打开对应场次的通知', () => {
  const {call} = fixture()
  const exam = call('/exams', 8, {
    title:'专项考试', paperId:1, prerequisiteCourseIds:[2], userIds:[7, 9, 9],
    startAt:new Date().toISOString(), endAt:new Date(Date.now() + 3600000).toISOString(),
    durationMinutes:30, passScore:60,
  })
  for (const uid of [7, 9, 10]) {
    const rows = call('/notifications', uid).filter(n => n.link === '/exams?exam=' + exam.id)
    assert.equal(rows.length, uid === 10 ? 0 : 1)
  }
})
