// Review mode derives rewards from the live training evidence. Reopening the
// page never writes rewards, and withdrawn credits disappear from the total.
export const pointRules = [
  { key: 'course', label: '完成课程', points: 10, icon: 'book' },
  { key: 'exam', label: '通过考试', points: 5, icon: 'exam' },
  { key: 'assignment', label: '作业合格', points: 3, icon: 'list' },
  { key: 'offline', label: '线下出勤', points: 5, icon: 'calendar' },
]

const byId = (rows) => new Map((rows || []).map((x) => [x.id, x]))
const validAttendance = (row, event, now) =>
  row.status === 'PRESENT' && event && Date.parse(event.end_at) <= now
// Retain earned credit and submitted ratings when a public signup loses access.
const lostPublicAccess = (row, course) => row.source === 'PUBLIC' && !course.elective

export function pointEntries(state, userId, now = Date.now()) {
  const courses = byId(state.courses)
  const exams = byId(state.exams)
  const tasks = byId(state.assignments)
  const events = byId(state.offlineSessions)
  const entries = new Map()
  const add = (rule, user, object, date, name) => {
    if (userId != null && user !== userId) return
    const key = [user, rule.key, object].join('/')
    const time = date ? new Date(date).getTime() : null
    const at = Number.isFinite(time) ? time : null
    const existing = entries.get(key)
    if (existing && (at == null || (existing.at != null && existing.at <= at))) return
    entries.set(key, { id: key, rule, user, at, title: name })
  }
  for (const row of state.enrollments || []) {
    const course = courses.get(row.course_id)
    if (row.completed && course)
      add(pointRules[0], row.user_id, course.family_id ?? course.id, row.completed_at,
        lostPublicAccess(row, course) ? '已完成课程' : course.title)
  }
  for (const row of state.attempts || []) {
    const exam = exams.get(row.exam_id)
    if (row.status === 'GRADED' && row.passed && exam)
      add(pointRules[1], row.user_id, exam.id, row.graded_at || row.submitted_at_ms, exam.title)
  }
  for (const row of state.submissions || []) {
    const task = tasks.get(row.assignment_id)
    if (task && row.score != null && row.score >= (task.pass_score ?? 60))
      add(pointRules[2], row.user_id, task.id, row.graded_at, task.title)
  }
  for (const row of state.offlineAttendance || []) {
    const event = events.get(row.session_id)
    if (!validAttendance(row, event, now)) continue
    // Substitute sessions may reference one original attendance requirement.
    const key = event.requirement_id == null ? 'session-' + event.id : 'requirement-' + event.requirement_id
    add(pointRules[3], row.user_id, key, event.end_at, event.title)
  }
  return [...entries.values()].sort((a, b) => (b.at || 0) - (a.at || 0))
}

export function learnerPoints(state, userId) {
  if (userId == null) return 0
  return pointEntries(state, userId).reduce((sum, r) => sum + r.rule.points, 0)
}

export function learnerBoard(state, viewerId, entries, department = null) {
  const viewer = state.users.find((u) => u.id === viewerId && u.active)
  if (!viewer) return []
  const admin = viewer.roles.includes('ADMIN')
  const manager = !admin && viewer.roles.includes('MANAGER')
  const named = admin || manager
  const totals = new Map()
  for (const e of entries) totals.set(e.user, (totals.get(e.user) || 0) + e.rule.points)
  const depts = byId(state.departments)
  const sorted = state.users.filter((u) =>
    u.active && totals.has(u.id) &&
    (!manager || viewer.scopes?.includes(u.department_id)) &&
    (!named || !department || u.department_id === department),
  ).sort((a, b) => totals.get(b.id) - totals.get(a.id) || a.id - b.id)
  let rank = 0
  return sorted.flatMap((u, i) => {
    const value = totals.get(u.id)
    if (!i || totals.get(sorted[i - 1].id) !== value) rank = i + 1
    const mine = u.id === viewer.id
    if (!named && !mine && i >= 10) return []
    return [{
      rank, value, mine,
      name: named || mine ? u.display_name : '学员 ' + String(i + 1).padStart(2, '0'),
      department: named ? depts.get(u.department_id)?.name || '未设置' : null,
    }]
  })
}

// A course author may differ from the instructor who ran the attended session.
// Prefer the actual instructor where attendance evidence exists.
function eligibleLessons(state, now, viewerId = null) {
  const instructors = byId(state.users.filter((u) => u.active && u.roles.includes('INSTRUCTOR')))
  const courses = byId(state.courses)
  const sessions = byId(state.offlineSessions)
  const meetings = new Map()
  for (const row of state.offlineAttendance || []) {
    const s = sessions.get(row.session_id)
    if (!validAttendance(row, s, now) || !s.course_id) continue
    const key = [row.user_id, s.course_id].join('/')
    if (!meetings.has(key)) meetings.set(key, [])
    meetings.get(key).push(s)
  }
  const evaluations = new Map((state.instructorRatings || []).map((x) => [x.key, x]))
  const lessons = new Map()
  for (const row of state.enrollments) {
    const c = courses.get(row.course_id)
    if (!c || (c.status !== 'PUBLISHED' && !(c.status === 'ARCHIVED' && row.completed))) continue
    if (viewerId != null && (row.user_id !== viewerId || lostPublicAccess(row, c))) continue
    const attended = meetings.get([row.user_id, c.id].join('/')) || []
    const existing = [row.user_id, c.id, c.instructor_id ?? c.owner_id, 'course'].join('/')
    // A later offline session should not erase the online instructor's feedback.
    const targets = attended.length && !evaluations.has(existing) ? attended : [...attended, null]
    for (const event of targets) {
      const teacher = instructors.get(event?.instructor_id ?? c.instructor_id ?? c.owner_id)
      if (!teacher || teacher.id === row.user_id) continue
      const key = [row.user_id, c.id, teacher.id, event?.id || 'course'].join('/')
      lessons.set(key, {
        key, user: row.user_id, courseId: c.id, course: c.title, instructor: teacher.id, teacher: teacher.display_name,
        session: event?.title, evaluation: evaluations.get(key),
      })
    }
  }
  return [...lessons.values()]
}

export function myLessons(state, viewerId, now = Date.now()) {
  if (!state.users.some((u) => u.active && u.id === viewerId)) return []
  return eligibleLessons(state, now, viewerId)
}

export function rateLesson(state, viewerId, key, scores, now = Date.now()) {
  const entry = myLessons(state, viewerId, now).find((l) => l.key === key)
  if (!entry) throw new Error('只能评价自己已参加课程的授课人')
  if (entry.evaluation) throw new Error('本次授课已评价')
  if (!Array.isArray(scores) || scores.length !== 3 ||
    !scores.every((s) => Number.isInteger(s) && s >= 1 && s <= 5))
    throw new Error('请为三个维度分别选择 1 至 5 星')
  state.instructorRatings ||= []
  state.instructorRatings.push({ key, scores: [...scores], at: now })
}

export function instructorSummary(state, viewerId, now = Date.now()) {
  const viewer = state.users.find((u) => u.active && u.id === viewerId)
  if (!viewer || !viewer.roles.some((r) => ['ADMIN', 'INSTRUCTOR'].includes(r))) return []
  const lessons = eligibleLessons(state, now)
  const summaries = state.users
    .filter((u) => u.active && u.roles.includes('INSTRUCTOR') &&
      (viewer.roles.includes('ADMIN') || u.id === viewerId))
    .map((u) => {
      const eligible = lessons.filter((l) => l.instructor === u.id)
      const rated = eligible.filter((l) => l.evaluation)
      const count = new Set(rated.map((l) => l.user)).size
      const means = [0, 1, 2].map((i) =>
        rated.length ? rated.reduce((n, l) => n + l.evaluation.scores[i], 0) / rated.length : null,
      )
      return {
        name: u.display_name, id: u.id, count, means, total: eligible.length,
        responses: rated.length,
        score: rated.length ? +(means.reduce((s, v) => s + v, 0) * 20 / 3).toFixed(1) : null,
      }
    })
  return summaries.map((row) => ({
    ...row,
    rank: row.count >= 5 && viewer.roles.includes('ADMIN')
      ? 1 + summaries.filter((other) => other.count >= 5 && other.score > row.score).length
      : null,
  })).sort((a, b) => (a.rank || Infinity) - (b.rank || Infinity))
}
