import { allowedFiles, fileFormat } from './demo-material-batches.js'

export const homeworkTypes = allowedFiles + ',.png,.jpg,.jpeg'
export const apiHomeworkTypes = '.pdf,.ppt,.pptx,.txt,.mp4,.webm'
export function homeworkMime(name) {
  if (/\.png$/i.test(name)) return 'image/png'
  if (/\.jpe?g$/i.test(name)) return 'image/jpeg'
  return fileFormat(name)[1]
}
export function submissionFiles(submission) {
  if (submission?.attachments) return submission.attachments
  const id = submission?.asset_id ?? submission?.assetId
  return id ? [{ id, name: '作业附件' }] : []
}
export function describeSize(size) {
  if (!size) return ''
  return size < 1024 * 1024 ? Math.ceil(size / 1024) + ' KB' : (size / 1024 / 1024).toFixed(1) + ' MB'
}

export function dispatchHomework(ctx, path, method, body) {
  const { s, me, course, manage, isAdmin, enrolled, progress, next, iso, fail, notice, log } = ctx
  const handled = result => ({ handled: true, result })
  const requireMember = id => {
    if (!enrolled(me.id, id) || course(id).status !== 'PUBLISHED') fail('课程未分配或尚未发布', 403)
  }
  const readableFiles = sub => {
    const ids = sub.attachment_ids || [sub.asset_id ?? sub.assetId].filter(Boolean)
    return ids.map(id => {
      const file = s.files.find(f => f.id === id && f.owner_id === sub.user_id)
      if (!file) fail('找不到提交人上传的附件', 404)
      const { name, content_type, size_bytes } = file
      return { id, name, content_type, size_bytes }
    })
  }
  const required = (value, max, label) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
      fail('请填写' + label + '，最多 ' + max + ' 字', 400)
    return value.trim()
  }
  let match
  if (method === 'GET' && (match = path.match(/^\/courses\/(\d+)\/coursework$/))) {
    const id = Number(match[1])
    const c = course(id)
    const teacher = isAdmin || c.owner_id === me.id
    if (!teacher) requireMember(id)
    const assignments = s.assignments.filter(a => a.course_id === id)
    const taskIds = new Set(assignments.map(a => a.id))
    const submissions = s.submissions
      .filter(sub => taskIds.has(sub.assignment_id) && (teacher || sub.user_id === me.id))
      .map(sub => ({ ...sub, attachments: readableFiles(sub) }))
    return handled({ course: { id, title: c.title, status: c.status }, assignments, submissions })
  }
  if (method === 'GET' && (match = path.match(/^\/courses\/(\d+)\/learners\/(\d+)\/study-record$/))) {
    const id = Number(match[1]), user = Number(match[2])
    manage(id)
    if (!enrolled(user, id)) fail('学员未参加本课程', 404)
    const lessons = progress(user, id).map(({ id, title, completed, duration_seconds, covered_seconds, effective_seconds }) =>
      ({ id, title, completed, duration_seconds, covered_seconds, effective_seconds }))
    const materials = s.materials.filter(m => m.course_id === id && m.required).map(m => ({
      id: m.id, title: m.title,
      acknowledged: s.materialAcknowledgements.some(a => a.material_id === m.id && a.user_id === user),
    }))
    const exams = s.exams.filter(e => (isAdmin || e.owner_id === me.id) &&
      e.courseIds.includes(id) && e.userIds.includes(user)).map(e => {
      const last = s.attempts.filter(a => a.exam_id === e.id && a.user_id === user)
        .sort((a, b) => b.attempt_no - a.attempt_no)[0]
      return { id: e.id, title: e.title, score: last?.score, passed: last?.passed, status: last?.status }
    })
    const attendance = s.offlineSessions.filter(t => t.course_id === id && (isAdmin || t.instructor_id === me.id))
      .flatMap(t => s.offlineAttendance.filter(a => a.session_id === t.id && a.user_id === user)
        .map(a => ({ id: t.id, title: t.title, status: a.status, score: a.score })))
    return handled({ lessons, materials, exams, attendance })
  }
  if (method === 'POST' && (match = path.match(/^\/courses\/(\d+)\/assignments$/))) {
    const id = Number(match[1])
    manage(id)
    const assignment = {
      id: next(s.assignments), course_id: id,
      title: required(body.title, 200, '作业标题'),
      instructions: required(body.instructions, 3000, '实践要求'),
    }
    s.assignments.push(assignment)
    return handled(assignment)
  }
  if (method === 'POST' && (match = path.match(/^\/assignments\/(\d+)\/submissions$/))) {
    const task = s.assignments.find(a => a.id === Number(match[1])) || fail('作业不存在', 404)
    requireMember(task.course_id)
    const ids = body.assetIds ?? (body.assetId ? [body.assetId] : [])
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length) fail('附件列表不正确或重复', 400)
    const text = typeof body.content === 'string' ? body.content.trim() : ''
    if (!text && !ids.length) fail('请填写作业内容或添加附件', 400)
    if (text.length > 4000) fail('作业内容最多 4000 字', 400)
    for (const id of ids) {
      const file = s.files.find(f => f.id === id && f.owner_id === me.id) || fail('请使用本人上传的附件', 403)
      if (!Number.isSafeInteger(file.size_bytes) || file.size_bytes <= 0 || !homeworkMime(file.name) || homeworkMime(file.name) !== file.content_type)
        fail('附件为空或格式不支持', 400)
    }
    let sub = s.submissions.find(x => x.assignment_id === task.id && x.user_id === me.id)
    if (!sub) {
      sub = { id: next(s.submissions), assignment_id: task.id, user_id: me.id }
      s.submissions.push(sub)
    }
    // Only the latest submission is graded. Clear any evaluation of the previous content.
    delete sub.assetId
    Object.assign(sub, {
      content: text, asset_id: ids[0] || null, attachment_ids: [...ids], submitted_at: iso(),
      score: null, feedback: null, graded_at: null, grader_id: null,
    })
    const owner = course(task.course_id).owner_id
    if (owner !== me.id) notice(owner, '作业待评价', me.display_name + ' 已提交《' + task.title + '》', '/teaching?course=' + task.course_id + '&learner=' + me.id)
    return handled()
  }
  if ((match = path.match(/^\/submissions\/(\d+)\/(attachment|grade)$/))) {
    const sub = s.submissions.find(x => x.id === Number(match[1])) || fail('提交记录不存在', 404)
    const task = s.assignments.find(a => a.id === sub.assignment_id) || fail('作业不存在', 404)
    if (method === 'GET' && match[2] === 'attachment') {
      if (me.id === sub.user_id) requireMember(task.course_id)
      else manage(task.course_id)
      return handled(readableFiles(sub))
    }
    if (method === 'PUT' && match[2] === 'grade') {
      manage(task.course_id)
      if (sub.user_id === me.id) fail('不能给自己评分', 403)
      if ('submittedAt' in body && body.submittedAt !== (sub.submitted_at ?? null)) fail('学员已重新提交，请刷新后再评分')
      if (!Number.isInteger(body.score) || body.score < 0 || body.score > 100) fail('请填写 0 至 100 的整数分数', 400)
      const feedback = required(body.feedback, 2000, '评价反馈')
      Object.assign(sub, { score: body.score, feedback, graded_at: iso(), grader_id: me.id })
      log('ASSIGNMENT_GRADE', sub.id, String(body.score))
      notice(sub.user_id, '作业评价已发布', '《' + task.title + '》得分 ' + body.score + '，请到课程作业中查看反馈。', '/courses/' + task.course_id + '?tab=homework')
      return handled()
    }
  }
  return { handled: false }
}
