import { canStudy } from './course-access.js'
import { stageAccess } from './stage-access.js'

// Notifications are a history. Derive outstanding work from the same records that
// control the destination pages, so reading a message never finishes a task.
export function pendingTasks(s, uid, now = Date.now()) {
  const me = s.users.find(u => u.active && u.id === uid)
  if (!me) return []
  const admin = me.roles.includes('ADMIN')
  const teacher = admin || me.roles.includes('INSTRUCTOR')
  const manager = me.roles.includes('MANAGER')
  const tasks = []
  const add = (group, title, text, link, date) => tasks.push({group, title, text, link, date})
  const name = id => s.users.find(u => u.id === id)?.display_name || '员工'
  const courses = new Map(s.courses.map(c => [c.id, c]))
  if (admin) {
    for (const r of s.newCourseNeeds || []) {
      if (r.status !== 'OPEN' || r.requester === uid) continue
      add('审批', r.kind === 'ACCESS' ? '个人加课' : '新课需求', name(r.requester) + ' · ' + r.title,
        '/needs?handle=' + r.id, r.created)
    }
    for (const r of s.learningRequests) {
      if (r.status === 'PENDING' && r.requester_id !== uid)
        add('审批', '部门加课', name(r.requester_id) + ' · ' + r.reason, '/learning-requests?request=' + r.id, r.created_at)
    }
    for (const c of s.courses) {
      if (c.status === 'PENDING' && c.owner_id !== uid)
        add('审批', '课程审核', name(c.owner_id) + ' · ' + c.title, '/reviews?course=' + c.id)
    }
    for (const r of s.supplements || []) {
      if (r.status === 'PENDING' && r.author_id !== uid)
        add('审批', '补充资料审核', r.course_title + ' · ' + r.topic, '/reviews?supplement=' + r.id, r.submitted_at)
    }
    for (const p of s.planReviews || []) {
      if (p.status === '待评审' && p.ownerId !== uid)
        add('审批', '培训计划评审', name(p.ownerId) + ' · ' + p.title, '/manage/plans?review=' + p.id, p.createdAt)
    }
    for (const w of s.warnings) {
      if (w.status === 'CLOSED' || (w.status === 'REVIEW' && w.handler_id === uid)) continue
      add('预警', w.status === 'REVIEW' ? '预警复核' : '异常核实', name(w.user_id) + ' · ' + w.evidence,
        '/warnings?warning=' + w.id, w.updated_at)
    }
  }
  if (admin || manager) {
    for (const p of s.paths) {
      if (!admin && (p.owner_id !== uid || p.all_departments !== false || !p.department_ids?.every(id => me.scopes?.includes(id)))) continue
      if (!p.published || !p.users.length)
        add('管理', p.published ? '路线待分配' : '路线草稿', p.title, '/manage/paths?path=' + p.id)
    }
  }
  for (const c of s.courses) {
    if (c.owner_id === uid && ['DRAFT', 'REJECTED'].includes(c.status))
      add('创作', c.status === 'DRAFT' ? '课程待完善' : '课程待修改', c.title, '/creation?edit=' + c.id)
  }
  const joined = s.enrollments.filter(e => e.user_id === uid && canStudy(s, uid, courses.get(e.course_id)))
  const completed = new Set(joined.filter(e => e.completed).map(e => e.course_id))
  const assignments = new Map(s.assignments.map(a => [a.id, a]))
  if (teacher) {
    for (const r of s.submissions) {
      const a = assignments.get(r.assignment_id), c = courses.get(a?.course_id)
      if (c && r.score == null && r.user_id !== uid && (admin || c.owner_id === uid) &&
        canStudy(s, r.user_id, c) && s.users.some(u => u.active && u.id === r.user_id))
        add('教学', '作业待评价', name(r.user_id) + ' · ' + a.title,
          '/teaching?course=' + c.id + '&learner=' + r.user_id, r.submitted_at)
    }
    for (const r of s.attempts) {
      if (r.status !== 'PENDING_GRADE' || r.user_id === uid) continue
      const exam = s.exams.find(e => e.id === r.exam_id)
      if (exam && (admin || exam.owner_id === uid || s.papers.some(p => p.id === exam.paper_id && p.owner_id === uid)))
        add('教学', '答卷待评阅', name(r.user_id) + ' · ' + exam.title, '/assessment?grade=' + r.id, r.submitted_at_ms)
    }
  }
  for (const event of s.offlineSessions) {
    const registration = s.offlineAttendance.filter(a => a.session_id === event.id && a.status === 'REGISTERED')
    const plan = s.plans.find(p => p.id === event.plan_id)
    if (['CANCELLED','PAUSED'].includes(plan?.execution_status)) continue
    const link = '/offline-training?session=' + event.id
    if (registration.length && (admin || event.instructor_id === uid))
      add('教学', Date.parse(event.start_at) <= now ? '待登记出勤' : '线下培训安排',
        event.title + ' · ' + registration.length + ' 人待签到', link, event.start_at)
    if (registration.some(r => r.user_id === uid) && now < Date.parse(event.end_at))
      add('学习', '线下参训', event.title, link, event.start_at)
  }
  const access = stageAccess(s, uid)
  const passed = new Set(s.attempts.filter(a => a.user_id === uid && a.passed).map(a => a.exam_id))
  for (const p of s.plans) {
    if (p.status !== 'PUBLISHED' || !p.userIds.includes(uid) || ['FINISHED','PAUSED','CANCELLED'].includes(p.execution_status)) continue
    if ((p.mode !== '线下' && p.courseIds.some(id => !completed.has(id))) || p.examIds.some(id => !passed.has(id)) ||
      (p.requiredSessionId && !s.offlineAttendance.some(a => a.session_id === p.requiredSessionId && a.user_id === uid && a.status === 'PRESENT')))
      add('学习', '培训计划待完成', p.title, '/plans?plan=' + p.id, p.due_at)
  }
  for (const exam of s.exams) {
    if (!exam.userIds.includes(uid) || passed.has(exam.id)) continue
    const attempts = s.attempts.filter(a => a.exam_id === exam.id && a.user_id === uid)
    const active = attempts.find(a => a.status === 'IN_PROGRESS')
    if (active) add('考试', '继续答题', exam.title, '/attempt/' + active.id, active.deadline_ms)
    else if (now < Date.parse(exam.end_at) && !attempts.some(a => a.status === 'PENDING_GRADE')) {
      const blocked = access.examLock(exam) || exam.courseIds.some(id => !completed.has(id))
      add('考试', blocked ? '待完成前置条件' : now < Date.parse(exam.start_at) ? '考试未开始' :
        attempts.length ? '待补考' : '待考试', exam.title, '/exams?exam=' + exam.id, exam.end_at)
    }
  }
  for (const e of joined) {
    if (!e.completed) add('学习', '课程待完成', courses.get(e.course_id).title, '/courses/' + e.course_id)
    for (const a of s.assignments.filter(a => a.course_id === e.course_id)) {
      if (!s.submissions.some(sub => sub.user_id === uid && sub.assignment_id === a.id))
        add('作业', '待提交作业', a.title, '/courses/' + e.course_id + '?tab=homework')
    }
  }
  for (const p of s.paths) {
    if (p.published && p.users.includes(uid) && p.stages.length && p.stages.every(t => access.stages.get(t.id)?.passed) &&
      !s.certificates.some(c => c.user_id === uid && c.path_id === p.id))
      add('学习', '待领取路线证书', p.title, '/paths?path=' + p.id)
  }
  return tasks
}

// Old demo notifications only had a title. New messages store an internal link at creation.
export function notificationLink(n) {
  if (typeof n.link === 'string' && /^\/[a-z][a-z\d/-]*(?:\?[^\\#]*)?$/i.test(n.link) && !n.link.includes('..')) return n.link
  const title = n.title || ''
  const id = title.match(/#(\d+)/)?.[1]
  if (/待受理|加课申请待处理|新的员工加课需求|加课需求已处理/.test(title)) return '/learning-requests'
  if (/处理进度/.test(title)) return '/needs'
  if (/课程开发|修订稿|课程审核|补充资料/.test(title)) return '/creation'
  if (/课件补充待审核/.test(title)) return '/reviews'
  if (/学习异常预警/.test(title)) return '/warnings' + (id ? '?warning=' + id : '')
  if (/预警/.test(title)) return '/results?tab=warnings'
  if (/岗位成长路线/.test(title)) return '/paths'
  if (/培训计划待评审/.test(title)) return '/manage/plans'
  if (/培训计划已通过|培训计划已退回|结果更新|负责人|待完成情况/.test(title)) return '/teaching/plans'
  if (/线下/.test(title)) return '/offline-training' + (id ? '?session=' + id : '')
  if (/培训/.test(title)) return '/plans' + (id ? '?plan=' + id : '')
  if (/作业待评价/.test(title)) return '/teaching'
  if (/作业/.test(title)) return '/study?tab=work'
  if (/试卷|考试|交卷/.test(title)) return '/exams'
  return '/study'
}
