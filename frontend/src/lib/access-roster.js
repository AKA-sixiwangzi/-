import { orderedStages, stageAccess } from './stage-access.js'
import { allowsStudy } from './course-access.js'

// Active learning rights and the historical enrollment archive answer different questions.
function audience(s, course) {
  const registrations = new Map(s.enrollments.filter(e => e.course_id === course.id).map(e => [e.user_id, e]))
  const members = s.users.filter(u => u.active && allowsStudy(course, registrations.get(u.id)))
  return { members, registrations }
}

export function courseAccessCounts(s) {
  const active = new Set(s.users.filter(u => u.active).map(u => u.id))
  const grants = new Map()
  for (const e of s.enrollments) {
    if (e.source === 'PUBLIC' || !active.has(e.user_id)) continue
    if (!grants.has(e.course_id)) grants.set(e.course_id, new Set())
    grants.get(e.course_id).add(e.user_id)
  }
  return new Map(s.courses.filter(c => c.status === 'PUBLISHED').map(c =>
    [c.id, c.elective ? active.size : grants.get(c.id)?.size || 0]))
}

// Explanations never grant access. Multiple enrollment paths can apply to the same employee.
function sourceIndex(s, id) {
  const index = new Map()
  function add(users, key, title) {
    for (const uid of users) {
      if (!index.has(uid)) index.set(uid, new Map())
      const sources = index.get(uid)
      if (!sources.has(key)) sources.set(key, new Set())
      if (title) sources.get(key).add(title)
    }
  }
  for (const p of s.paths) {
    if (p.published && p.stages.some(stage => stage.courseIds.includes(id))) add(p.users, 'PATH', p.title)
  }
  for (const p of s.plans) {
    if (p.status === 'PUBLISHED' && p.courseIds.includes(id)) add(p.userIds, 'PLAN', p.title)
  }
  for (const r of s.learningRequests) {
    if (r.status === 'APPROVED' && r.course_ids.includes(id)) add(r.user_ids, 'DEPARTMENT_REQUEST', '申请 #' + r.id)
  }
  for (const r of s.newCourseNeeds || []) {
    if (r.status === 'GRANT' && r.course === id) add([r.requester], 'PERSONAL_REQUEST', r.title)
  }
  for (const event of s.audit) {
    if (!['COURSE_GRANT', 'COURSE_VISIBILITY'].includes(event.action)) continue
    let detail
    try { detail = JSON.parse(event.detail) } catch { continue }
    if (event.action === 'COURSE_GRANT' && Array.isArray(detail?.courseIds) && detail.courseIds.includes(id)) {
      add(String(event.target).split(',').map(Number), 'DIRECT')
    }
    if (event.action === 'COURSE_VISIBILITY' && Number(event.target) === id && Array.isArray(detail?.userIds)) {
      add(detail.userIds, 'DIRECT')
    }
  }
  return index
}

// Opening a lesson or dragging the playhead isn't evidence of learning.
function activity(s, courseIds) {
  const videos = new Set(s.lessons.filter(l => courseIds.has(l.course_id)).map(l => l.id))
  const files = new Set(s.materials.filter(m => courseIds.has(m.course_id)).map(m => m.id))
  const seconds = new Map()
  for (const segment of s.segments) {
    if (segment.valid === false || !videos.has(segment.lesson_id) || segment.end <= segment.start) continue
    seconds.set(segment.user_id, (seconds.get(segment.user_id) || 0) + (segment.end - segment.start))
  }
  const reads = new Map()
  for (const ack of s.materialAcknowledgements) {
    if (files.has(ack.material_id)) reads.set(ack.user_id, (reads.get(ack.user_id) || 0) + 1)
  }
  return uid => ({
    effectiveSeconds: seconds.get(uid) || 0, readCount: reads.get(uid) || 0,
    started: seconds.has(uid) || reads.has(uid),
  })
}

export function courseRoster(ctx, id) {
  ctx.admin()
  const { s, course, userSummary } = ctx
  const c = course(id)
  if (c.status !== 'PUBLISHED') ctx.fail('仅已发布课程有当前权限名单', 409)
  const { members, registrations } = audience(s, c)
  const evidence = sourceIndex(s, id)
  const usage = activity(s, new Set([id]))
  const rows = members.map(user => {
    const enrollment = registrations.get(user.id)
    const reasons = enrollment && enrollment.source !== 'PUBLIC' ? evidence.get(user.id) : null
    const sources = reasons ? [...reasons.keys()] : []
    if (enrollment && enrollment.source !== 'PUBLIC' && !sources.length) sources.push('ASSIGNED')
    if (c.elective) sources.push('PUBLIC')
    const record = usage(user.id)
    const status = !enrollment ? 'NOT_JOINED' : enrollment.completed ? 'COMPLETED' :
      record.started ? 'LEARNING' : 'NOT_STARTED'
    return {
      ...userSummary(user), status, sources, effectiveSeconds: record.effectiveSeconds, readCount: record.readCount,
      sourceTitles: Object.fromEntries([...(reasons || [])].map(([key, titles]) => [key, [...titles]])),
    }
  })
  return { title: c.title, isPublic: !!c.elective, rows }
}

export function pathRoster(ctx, id) {
  ctx.admin()
  const { s, fail, userSummary } = ctx
  const path = s.paths.find(p => p.id === id) || fail('路线不存在', 404)
  const assigned = new Set(path.users)
  const stages = orderedStages(path)
  const courses = new Set(stages.flatMap(t => t.courseIds))
  const usage = activity(s, courses)
  const rows = s.users.filter(u => assigned.has(u.id)).map(user => {
    const access = stageAccess(s, user.id)
    const current = stages.find(t => !access.stages.get(t.id)?.passed)
    const completedStages = stages.filter(t => access.stages.get(t.id)?.passed).length
    const finished = new Set(s.enrollments.filter(e => e.user_id === user.id &&
      e.completed && courses.has(e.course_id)).map(e => e.course_id))
    const status = stages.length && !current ? 'COMPLETED' :
      finished.size || usage(user.id).started ? 'LEARNING' : 'NOT_STARTED'
    return {
      ...userSummary(user), status, currentStage: current?.title || '', currentStageId: current?.id,
      completedStages, totalStages: stages.length, completedCourses: finished.size, totalCourses: courses.size,
      awaitingExam: !!current && current.courseIds.every(cid => finished.has(cid)) &&
        !!access.stages.get(current.id)?.exams.some(e => !e.passed),
    }
  })
  return { title: path.title, rows, stages: stages.map(({ id, title }) => ({ id, title })) }
}
