// Stages govern assessments and certificates. Course access is independent.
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
  for (const route of state.paths) {
    if (!route.published || !route.users.includes(userId)) continue
    let lock = null
    for (const stage of orderedStages(route)) {
      const assigned = exams.get(stage.id) || []
      const cleared = !lock && stage.courseIds.length > 0 &&
        stage.courseIds.every(c => completed.has(c)) && assigned.every(e => e.passed)
      stages.set(stage.id, { stage, path_id: route.id, unlocked: !lock, passed: cleared, exams: assigned, ...lock })
      lock ||= cleared ? null : {
        stage_lock: '请先通过「' + stage.title + '」阶段',
        locked_path_id: route.id,
      }
    }
  }
  function examLock(exam) {
    if (exam.stage_id) {
      const stage = stages.get(exam.stage_id)
      if (!stage) return '尚未分配该成长路线'
      if (stage.stage_lock) return stage.stage_lock
    }
  }
  return { stages, examLock }
}

export function orderedStages(path) {
  return [...path.stages].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
}
