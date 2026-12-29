import { readPaper } from './paper-management.js'

export const screenLimit = 3
export const blurLimitSeconds = 2
export const switchCount = attempt => (attempt.events || []).filter(e => e.type === 'BLUR').length
export const submitLabels = { MANUAL: '主动交卷', TIMEOUT: '到时交卷', SCREEN_LIMIT: '切屏自动交卷' }

function average(values) {
  return values.length ? Math.round(values.reduce((sum, n) => sum + n, 0) * 10 / values.length) / 10 : null
}
function summarize(attempt) {
  return {
    id: attempt.id, number: attempt.attempt_no, status: attempt.status,
    started: attempt.started_at_ms, submitted: attempt.submitted_at_ms,
    score: attempt.score ?? null, passed: !!attempt.passed, switches: switchCount(attempt),
    reason: attempt.submit_reason,
  }
}

// Count each candidate once in score and item statistics. A retry in progress
// must not replace an already submitted paper or expose live answers.
export function examReport({ s, me, isAdmin, fail, now }, id, finish) {
  const exam = s.exams.find(e => e.id === id) || fail('考试不存在', 404)
  if (!isAdmin && (exam.owner_id !== me.id || !me.roles.includes('INSTRUCTOR')))
    fail('仅考试发起人和组织发展部可查看作答情况', 403)
  const paper = readPaper(s.papers.find(p => p.id === exam.paper_id) || fail('试卷不存在', 404))
  const attempts = new Map([...new Set(exam.userIds)].map(uid => [uid, []]))
  for (const a of s.attempts) {
    if (a.exam_id !== id) continue
    if (a.status === 'IN_PROGRESS' && a.deadline_ms <= now()) finish(a, 'TIMEOUT')
    if (!attempts.has(a.user_id)) attempts.set(a.user_id, [])
    attempts.get(a.user_id).push(a)
  }
  const users = new Map(s.users.map(u => [u.id, u]))
  const departments = new Map(s.departments.map(d => [d.id, d.name]))
  const latest = []
  const rows = []
  for (const [uid, history] of attempts) {
    const user = users.get(uid)
    history.sort((a, b) => b.attempt_no - a.attempt_no)
    const result = history.find(a => a.status !== 'IN_PROGRESS')
    if (result) latest.push(result)
    const current = history[0]
    rows.push({
      id: uid, name: user?.display_name || '员工 #' + uid,
      code: user?.employee_no || user?.username || '#' + uid, username: user?.username,
      department: departments.get(user?.department_id) || '未设置部门',
      status: !current ? 'ABSENT' : current.status === 'GRADED'
        ? current.passed ? 'PASSED' : 'FAILED' : current.status,
      history: history.map(summarize), lastSubmitted: result ? summarize(result) : null,
      canView: me.id !== uid,
    })
  }
  const scores = latest.filter(a => a.status === 'GRADED').map(a => a.score)
  const answers = latest.map(a => new Map(a.answers.map(r => [r.paper_question_id, r])))
  const questions = paper.items.map((q, i) => {
    const results = answers.map(list => list.get(q.id))
    const marked = results.filter(r => r?.score != null).map(r => r.score)
    const responses = results.map(r => r?.answer?.trim()).filter(Boolean)
    const options = Object.entries(q.options).map(([key, text]) => ({
      key, text, count: responses.filter(v => v.split(',').includes(key)).length,
    }))
    return {
      id: q.id, number: i + 1, label: q.label, stem: q.stem, score: q.score, options,
      answered: responses.length, graded: marked.length,
      full: marked.filter(value => value === q.score).length, average: average(marked),
    }
  })
  return {
    title: exam.title, passScore: exam.pass_score, start: exam.start_at, end: exam.end_at,
    paperTitle: paper.title, total: paper.total, rows, questions,
    summary: {
      assigned: rows.length, submitted: latest.length, graded: scores.length,
      pending: latest.length - scores.length, passed: latest.filter(a => a.passed).length,
      absent: rows.filter(row => row.status === 'ABSENT').length,
      active: rows.filter(row => row.status === 'IN_PROGRESS').length,
      autoSubmitted: rows.filter(row => row.history.some(a => a.reason === 'SCREEN_LIMIT')).length,
      average: average(scores),
    },
  }
}
