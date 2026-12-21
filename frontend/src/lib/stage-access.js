// Derive access from current learning evidence on every request. Enrollment alone
// cannot unlock a later stage, even when a plan also includes the same course.
export function stageAccess(state, userId) {
  const completed = new Set(state.enrollments.filter(e => e.user_id === userId && e.completed).map(e => e.course_id))
  const passed = new Set(state.attempts.filter(a => a.user_id === userId && a.passed && a.status === 'GRADED').map(a => a.exam_id))
  const exams = new Map()
  for (const exam of state.exams) {
    if (!exam.stage_id || !exam.userIds.includes(userId)) continue
    if (!exams.has(exam.stage_id)) exams.set(exam.stage_id, [])
    exams.get(exam.stage_id).push({ ...exam, passed: passed.has(exam.id) ? 1 : 0 })
  }
  const stages = new Map()
  const courseLocks = new Map()
  const openCourses = new Set()
  for (const route of state.paths) {
    if (!route.published || !route.users.includes(userId)) continue
    let lock = null
    for (const stage of orderedStages(route)) {
      const assigned = exams.get(stage.id) || []
      const cleared = !lock && stage.courseIds.length > 0 &&
        stage.courseIds.every(c => completed.has(c)) && assigned.every(e => e.passed)
      stages.set(stage.id, { stage, path_id: route.id, unlocked: !lock, passed: cleared, exams: assigned, ...lock })
      for (const id of stage.courseIds) {
        if (!lock) openCourses.add(id)
        else if (!courseLocks.has(id)) courseLocks.set(id, lock)
      }
      lock ||= cleared ? null : {
        stage_lock: '请先通过「' + stage.title + '」阶段',
        locked_path_id: route.id,
      }
    }
  }
  // A common course may be required in the current stage and again later.
  for (const id of openCourses) courseLocks.delete(id)
  function examLock(exam) {
    if (exam.stage_id) {
      const stage = stages.get(exam.stage_id)
      if (!stage) return '尚未分配该成长路线'
      if (stage.stage_lock) return stage.stage_lock
    }
    return exam.courseIds.map(id => courseLocks.get(id)?.stage_lock).find(Boolean)
  }
  return { stages, courseLocks, examLock }
}

export function orderedStages(path) {
  return [...path.stages].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
}
