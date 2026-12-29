// V2.1 saved public signups without a source. A later plan, route or grant
// keeps its access even when the course stops accepting public signups.
export function migratePublicSignups(state) {
  const joins = new Set(), grants = new Set()
  for (const event of state.audit || []) {
    if (event.action === 'ELECTIVE_JOIN') joins.add(event.actor_id + '/' + event.target)
    if (event.action !== 'COURSE_GRANT') continue
    let ids
    try {
      ids = JSON.parse(event.detail)?.courseIds
    } catch {
      // Some older audit records contain only a human-readable reason.
      continue
    }
    if (Array.isArray(ids)) {
      for (const uid of String(event.target).split(',')) {
        for (const id of ids) grants.add(uid + '/' + id)
      }
    }
  }
  for (const row of state.enrollments) {
    const { user_id: uid, course_id: cid } = row
    const key = uid + '/' + cid
    if (row.source || !joins.has(key) || grants.has(key)) continue
    const assigned = state.plans.some(p => p.status === 'PUBLISHED' && p.userIds.includes(uid) && p.courseIds.includes(cid)) ||
      state.paths.some(p => p.published && p.users.includes(uid) && p.stages.some(t => t.courseIds.includes(cid))) ||
      state.learningRequests.some(r => r.status === 'APPROVED' && r.user_ids.includes(uid) && r.course_ids.includes(cid))
    if (!assigned) row.source = 'PUBLIC'
  }
  state.accessVersion = 1
}

// Public enrollment tracks progress. It does not confer a permanent private grant.
export function allowsStudy(course, enrollment) {
  return course?.status === 'PUBLISHED' && (!!course.elective || (!!enrollment && enrollment.source !== 'PUBLIC'))
}
export function canStudy(s, userId, course) {
  const enrollment = !course?.elective && s.enrollments.find(e =>
    e.user_id === userId && e.course_id === course?.id)
  return allowsStudy(course, enrollment)
}
export function grantEnrollment(s, userId, courseId, at, source = 'ASSIGNED') {
  let row = s.enrollments.find(e => e.user_id === userId && e.course_id === courseId)
  if (!row) {
    row = { user_id: userId, course_id: courseId, completed: false, enrolled_at: at, source }
    s.enrollments.push(row)
  } else if (source !== 'PUBLIC' && row.source === 'PUBLIC') row.source = source
  return row
}
export function setVisibility(ctx, id, body) {
  const { s, admin, course, log, iso, notice, idsFor, requiredText } = ctx
  admin()
  const c = course(id)
  if (c.status !== 'PUBLISHED') ctx.fail('仅能设置已发布的课程', 409)
  if (typeof body.public !== 'boolean') ctx.fail('请选择可见范围', 400)
  const ids = body.userIds?.length ? idsFor(body.userIds, '员工', 1000) : []
  const reason = requiredText(body.reason, '调整说明')
  if (ids.some(uid => !s.users.some(u => u.id === uid && u.active))) ctx.fail('员工不存在或已停用',400)
  if (body.public === !!c.elective && !ids.length) ctx.fail('没有修改可见范围或选择授权员工',400)
  const change = { fromPublic:!!c.elective, toPublic:body.public, userIds:ids, reason }
  c.elective = body.public
  for (const uid of ids) {
    grantEnrollment(s, uid, id, iso())
    notice(uid,'新增个人学习课程', c.title + '。' + reason, '/courses/' + id)
  }
  if (!body.public) {
    const lessons = new Set(s.lessons.filter(l => l.course_id === id).map(l => l.id))
    for (const row of s.sessions) {
      if (row.active && lessons.has(row.lesson_id) && !canStudy(s,row.user_id,c)) row.active = false
    }
  }
  log('COURSE_VISIBILITY',id,JSON.stringify(change))
  return { public: c.elective, user_count: ids.length }
}
