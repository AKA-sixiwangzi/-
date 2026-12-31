import { batchRequest, validAssetType, fileFormat } from './demo-material-batches.js'
import { hasCourseChanges } from './academy-catalog.js'
// Local demonstration rules. Formal credentials, file inspection and authorization live in SSM.
export function createDemoContent(context) {
  const {
    s,
    me,
    isAdmin,
    now,
    iso,
    next,
    fail,
    admin,
    course,
    enrolled,
    ensureAccess,
    progress,
    notice,
    log,
  } = context
  const handled = (result) => ({ handled: true, result })
  const random = (length) => {
    const bytes = new Uint8Array(length)
    globalThis.crypto.getRandomValues(bytes)
    return bytes
  }
  const beginEdit = (id) => {
    const row = course(id)
    if (row.owner_id !== me.id) fail('只有课程创建人可以编辑和提交审核', 403)
    if (!['DRAFT', 'REJECTED'].includes(row.status)) fail('仅草稿或驳回课程可编辑', 409)
    // Only a newly opened, untouched copy can be discarded when leaving.
    delete row.discardable
    return row
  }
  const materialView = (row, userId = me.id) => {
    const asset = s.files.find((file) => file.id === (row.asset_id ?? row.assetId))
    return {
      ...row,
      content: row.content || '',
      asset_id: row.asset_id ?? row.assetId ?? null,
      material_type: row.material_type || 'TEXT',
      external_url: row.external_url || null,
      required: !!row.required,
      file_name: asset?.name || null,
      content_type: asset?.content_type || null,
      acknowledged: s.materialAcknowledgements.some(
        (ack) => ack.user_id === userId && ack.material_id === row.id,
      ),
    }
  }
  const materialsFor = (id, userId = me.id) =>
    s.materials.filter((row) => row.course_id === id).map((row) => materialView(row, userId))
  const courseDetail = row => {
    const lessons = s.lessons.filter(l => l.course_id === row.id)
    return {
      course: row,
      lessons: row.owner_edit ? lessons.map(l => ({
        ...l, file_name: s.files.find(f => f.id === l.video_asset_id)?.name || null,
      })) : lessons,
      materials: materialsFor(row.id),
    }
  }
  const status = (id, userId = me.id, update = false) => {
    const videos = progress(userId, id)
    const materials = materialsFor(id, userId)
    const required = materials.filter((row) => row.required)
    const videoCompleted = videos.filter((row) => row.completed).length
    const materialCompleted = required.filter((row) => row.acknowledged).length
    const total = videos.length + required.length
    // New material is still readable after a revision. Learners who have
    // already completed a prior edition keep their result and its timestamp.
    const registration = enrolled(userId, id)
    const credited = registration?.completed_revision != null && !!registration.completed
    const completed = credited || (total > 0 && videoCompleted + materialCompleted === total)
    if (update && registration && !credited) {
      registration.completed = completed
      registration.completed_at = completed ? registration.completed_at || iso() : null
    }
    return {
      completed,
      videoCompleted,
      videoTotal: videos.length,
      materialCompleted,
      materialTotal: required.length,
      materials,
      percent: credited ? 100 : total ? ((videoCompleted + materialCompleted) / total) * 100 : 0,
    }
  }
  const validateMaterial = (row) => {
    const type = row.material_type
    if (typeof row.content !== 'string' || row.content.length > 200000 || typeof row.required !== 'boolean')
      fail('资料内容或必读标记不正确', 400)
    const asset = row.asset_id ? s.files.find((file) => file.id === row.asset_id) : null
    const mime = asset?.content_type || ''
    if (!['TEXT', 'PDF', 'PPT', 'WORD', 'EXCEL', 'LINK', 'VIDEO'].includes(type)) fail('资料类型不正确', 400)
    if (row.asset_id && !asset) fail('附件不存在，请重新上传', 404)
    if (asset && asset.owner_id !== me.id) fail('附件不属于当前用户', 403)
    if (type === 'VIDEO' && row.required) fail('必修视频请添加为视频章节', 400)
    if (asset && !validAssetType(asset, type)) fail('附件格式与所选资料类型不一致', 400)
    if (type === 'TEXT' && !row.content.trim() && mime !== 'text/plain') {
      fail('文本资料需要正文或文本附件', 400)
    }
    if (!asset && !['TEXT', 'LINK'].includes(type)) fail('请上传对应格式的附件', 400)
    if (type !== 'LINK' && row.external_url) fail('外链请使用LINK资料类型', 400)
    if (type === 'LINK') {
      if (typeof row.external_url !== 'string' || row.external_url.length > 2048)
        fail('请填写有效的HTTP(S)链接', 400)
      let url
      try {
        url = new URL(row.external_url)
      } catch {
        fail('请填写有效的HTTP(S)链接', 400)
      }
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        !url.hostname ||
        url.username ||
        url.password
      ) {
        fail('请填写有效的HTTP(S)链接', 400)
      }
    }
  }
  const titleOf = (value) => {
    if (typeof value !== 'string' || !value.trim() || value.length > 200)
      fail('请填写不超过 200 字的标题', 400)
    return value.trim()
  }
  const validateLesson = (lesson) => {
    if (!Number.isInteger(lesson.duration_seconds) || lesson.duration_seconds < 1 || lesson.duration_seconds > 86400)
      fail('视频时长须为 1 至 86400 秒的整数', 400)
    if (![lesson.coverage_threshold, lesson.time_threshold].every(n => Number.isFinite(n) && n >= 0.5 && n <= 1))
      fail('有效覆盖和时长比例应在 0.5 到 1 之间', 400)
    if (lesson.video_asset_id === 'demo-video') return
    const asset = s.files.find(file => file.id === lesson.video_asset_id)
    if (asset && asset.owner_id !== me.id) fail('视频不属于当前用户', 403)
    if (!validAssetType(asset, 'VIDEO')) fail('请上传 MP4 或 WebM 视频', 400)
  }
  const orderLessons = (courseId, moved) => {
    // The player reads the stored order, while the catalog uses sort_order.
    const rows = s.lessons.filter(l => l.course_id === courseId && l !== moved)
      .sort((a,b) => a.sort_order - b.sort_order)
    if (moved) {
      if (!Number.isInteger(moved.sort_order) || moved.sort_order < 1 || moved.sort_order > rows.length + 1)
        fail('章节顺序超出可选范围', 400)
      rows.splice(moved.sort_order - 1, 0, moved)
    }
    rows.forEach((l, index) => { l.sort_order = index + 1 })
    let index = 0
    s.lessons = s.lessons.map(l => l.course_id === courseId ? rows[index++] : l)
  }
  // Copy only editable fields. Never accept an item id, source id or course
  // association from the request. Assets can still belong to an earlier edition.
  function editItem(courseId, kind, itemId, method, body) {
    beginEdit(courseId)
    const rows = s[kind], lesson = kind === 'lessons'
    const row = rows.find(r => r.id === itemId && r.course_id === courseId)
    if (!row) fail('当前草稿中找不到该条目，请刷新后重试', 404)
    if (method === 'DELETE') {
      rows.splice(rows.indexOf(row), 1)
      if (lesson) orderLessons(courseId)
      log('DRAFT_ITEM_REMOVE', courseId, row.title)
      return
    }
    if (body.title !== undefined) row.title = titleOf(body.title)
    if (lesson) {
      const { sortOrder = row.sort_order, durationSeconds = row.duration_seconds,
        coverageThreshold = row.coverage_threshold, timeThreshold = row.time_threshold,
        videoAssetId = row.video_asset_id } = body
      Object.assign(row, { duration_seconds: durationSeconds, video_asset_id: videoAssetId,
        coverage_threshold: coverageThreshold, time_threshold: timeThreshold, sort_order: sortOrder })
      validateLesson(row)
      if (body.sortOrder !== undefined) orderLessons(courseId, row)
    } else {
      const { materialType = row.material_type, assetId = row.asset_id ?? row.assetId ?? null,
        externalUrl = row.external_url, required = row.required, content = row.content } = body
      Object.assign(row, { material_type: materialType, asset_id: assetId, required,
        external_url: externalUrl || null, content })
      delete row.assetId
      validateMaterial(row)
    }
    log('DRAFT_ITEM_UPDATE', courseId, row.title)
    return lesson ? row : materialView(row)
  }
  const canGrade = (attempt) => {
    const exam = s.exams.find((row) => row.id === attempt.exam_id) || fail('考试不存在', 404)
    const paper = s.papers.find((row) => row.id === exam.paper_id) || fail('试卷不存在', 404)
    return (
      (isAdmin || exam.owner_id === me.id || paper.owner_id === me.id) && attempt.user_id !== me.id
    )
  }
  const teachingAttempt = (attempt) => {
    if (!canGrade(attempt)) fail('无权查看或批改这份答卷', 403)
    if (attempt.status === 'IN_PROGRESS') fail('考试尚未交卷，不能阅卷', 409)
    const exam = s.exams.find((row) => row.id === attempt.exam_id)
    const paper = s.papers.find((row) => row.id === exam.paper_id)
    return {
      attempt: { ...attempt, answers: undefined },
      exam,
      questions: paper.items.map((question) => {
        const answer = attempt.answers.find((row) => row.paper_question_id === question.id)
        return {
          ...question,
          snapshot_json: JSON.stringify(question.snapshot),
          type: question.snapshot.type,
          stem: question.snapshot.stem,
          options: JSON.parse(question.snapshot.options_json || '{}'),
          max_score: question.score,
          reference_answer: question.snapshot.answer,
          student_answer: answer?.answer || '',
          earned_score: answer?.score ?? null,
          grading_feedback: answer?.grading_feedback || null,
          grader_id: answer?.grader_id || null,
        }
      }),
      answers: attempt.answers,
    }
  }
  function dispatch(path, method, body) {
    let match
    if (path.includes('/supplements') || path.endsWith('/material-batches'))
      return handled(batchRequest(context, path, method, body))
    if (path === '/files' && method === 'POST') {
      if (!body.id || typeof body.name !== 'string') fail('附件元数据不完整', 400)
      const file = {
        id: body.id,
        name: body.name,
        content_type: body.content_type || 'application/octet-stream',
        size_bytes: body.size_bytes || 0,
        owner_id: me.id,
        created_at: iso(),
      }
      if (s.files.some((row) => row.id === file.id)) fail('附件编号已存在，请重新上传', 409)
      s.files.push(file)
      return handled(file)
    }
    if (path === '/admin/employees' && method === 'POST') {
      admin()
      if (
        typeof body.displayName !== 'string' ||
        !body.displayName.trim() ||
        body.displayName.length > 100
      ) {
        fail('请填写员工姓名（1至100字）', 400)
      }
      for (const [key, list] of [
        ['departmentId', s.departments],
        ['positionId', s.positions],
        ['gradeId', s.grades],
      ]) {
        if (body[key] != null && !list.some((row) => row.id === body[key]))
          fail('所选部门、岗位或职级不存在', 400)
      }
      let username
      do {
        username =
          'EMP' +
          [...random(12)]
            .map((value) => value.toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase()
      } while (s.users.some((user) => user.username === username))
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
      const temporaryPassword =
        'Aa0' + [...random(17)].map((value) => alphabet[value % alphabet.length]).join('')
      const user = {
        id: next(s.users),
        username,
        display_name: body.displayName.trim(),
        department_id: body.departmentId ?? null,
        position_id: body.positionId ?? null,
        grade_id: body.gradeId ?? null,
        active: true,
        roles: ['EMPLOYEE'],
        must_change_password: true,
        credentials_simulated: true,
      }
      s.users.push(user)
      log('EMPLOYEE_CREATE', user.id, '创建员工并自动生成账号（离线演示凭据）')
      return handled({
        user,
        account: { username, temporaryPassword, requiresPasswordChange: true },
      })
    }
    if ((match = path.match(/^\/courses\/(\d+)\/(lessons|materials)\/(\d+)$/))) {
      if (!['PUT', 'DELETE'].includes(method)) fail('请求方法不支持', 405)
      return handled(editItem(Number(match[1]), match[2], Number(match[3]), method, body))
    }
    if ((match = path.match(/^\/courses\/(\d+)\/materials$/)) && method === 'POST') {
      const id = Number(match[1])
      beginEdit(id)
      const asset = body.assetId ? s.files.find((row) => row.id === body.assetId) : null
      const inferred = asset && fileFormat(asset.name)[0]
      const row = {
        id: next(s.materials),
        course_id: id,
        title: titleOf(body.title),
        content: body.content ?? '',
        asset_id: body.assetId ?? null,
        material_type: body.materialType || inferred || 'TEXT',
        external_url: body.externalUrl || null,
        required: body.required ?? false,
      }
      validateMaterial(row)
      s.materials.push(row)
      return handled(materialView(row))
    }
    if ((match = path.match(/^\/courses\/(\d+)\/discard-empty-revision$/)) && method === 'POST') {
      const id = Number(match[1])
      const draft = course(id)
      if (draft.owner_id !== me.id) fail('只有课程创建人可以清理空白修改稿', 403)
      if (draft.status !== 'DRAFT' || !draft.owner_edit || !draft.discardable ||
          draft.revision_actor !== me.id || draft.change_note || draft.review_note ||
          s.reviews.some(review => review.course_id === id))
        fail('只能清理刚打开且尚未保存的空白修改稿', 409)
      const original = course(draft.revises)
      if (original.status !== 'PUBLISHED' || original.owner_id !== me.id ||
          hasCourseChanges(courseDetail(original), courseDetail(draft)))
        fail('课程内容已发生变化，已保留修改稿', 409)
      s.lessons = s.lessons.filter(item => item.course_id !== id)
      s.materials = s.materials.filter(item => item.course_id !== id)
      s.courses = s.courses.filter(item => item.id !== id)
      log('REVISION_DISCARD_EMPTY', id, original.title)
      return handled()
    }
    if ((match = path.match(/^\/courses\/(\d+)\/submit-review$/)) && method === 'POST') {
      const id = Number(match[1])
      const row = beginEdit(id)
      if (row.owner_edit) {
        if (!hasCourseChanges(courseDetail(course(row.revises)), courseDetail(row)))
          fail('请先修改课程资料、视频章节或基本信息，再提交审核', 400)
        if (body.change_note !== undefined) row.change_note = body.change_note
      }
      if (row.revises) {
        if (typeof row.change_note !== 'string' || !row.change_note.trim() || row.change_note.length > 500)
          fail('提交审核前请填写修改说明（1至500字）', 400)
        row.change_note = row.change_note.trim()
      }
      const videos = s.lessons.filter((lesson) => lesson.course_id === id)
      const materials = s.materials.filter((material) => material.course_id === id)
      if (!videos.length && !materials.some(m => m.required))
        fail('请配置视频章节或必读资料', 400)
      videos.forEach(validateLesson)
      materials.forEach(validateMaterial)
      row.status = 'PENDING'
      for (const u of s.users.filter(u => u.active && u.roles.includes('ADMIN') && u.id !== row.owner_id))
        notice(u.id, row.revises ? '课程修订待审核' : '新课程待审核', row.title, '/reviews?course=' + id)
      return handled()
    }
    if ((match = path.match(/^\/materials\/(\d+)\/acknowledge$/)) && method === 'POST') {
      const material =
        s.materials.find((row) => row.id === Number(match[1])) || fail('资料不存在', 404)
      ensureAccess(material.course_id)
      if (!enrolled(me.id, material.course_id) || course(material.course_id).status !== 'PUBLISHED')
        fail('课程未分配或尚未发布', 403)
      if (
        !s.materialAcknowledgements.some(
          (ack) => ack.user_id === me.id && ack.material_id === material.id,
        )
      ) {
        s.materialAcknowledgements.push({
          user_id: me.id,
          material_id: material.id,
          acknowledged_at: iso(),
        })
      }
      return handled(status(material.course_id, me.id, true))
    }
    if ((match = path.match(/^\/courses\/(\d+)\/learning-status$/)) && method === 'GET') {
      const id = Number(match[1])
      const row = course(id)
      if (!isAdmin && row.status === 'ARCHIVED') fail('课程已归档', 403)
      if (
        !isAdmin &&
        row.owner_id !== me.id &&
        !(row.status === 'PUBLISHED' && enrolled(me.id, id))
      )
        fail('课程未分配或尚未发布', 403)
      if (!isAdmin && row.owner_id !== me.id) ensureAccess(id)
      return handled(status(id))
    }
    if (['/teaching/grading', '/teaching/pending'].includes(path) && method === 'GET') {
      return handled(
        s.attempts
          .filter((attempt) => attempt.status === 'PENDING_GRADE' && canGrade(attempt))
          .map((attempt) => ({
            ...attempt,
            answers: undefined,
            title: s.exams.find((exam) => exam.id === attempt.exam_id)?.title,
          })),
      )
    }
    if ((match = path.match(/^\/teaching\/attempts\/([^/]+)(\/grade)?$/))) {
      const attempt = s.attempts.find((row) => row.id === match[1]) || fail('答卷不存在', 404)
      const view = teachingAttempt(attempt)
      if (match[2] && method === 'PUT') {
        if (attempt.status !== 'PENDING_GRADE') fail('答卷已经完成阅卷', 409)
        const question = view.questions.find((row) => row.id === body.questionId)
        if (
          !question ||
          question.type !== 'TEXT' ||
          !Number.isInteger(body.score) ||
          body.score < 0 ||
          body.score > question.max_score ||
          (body.feedback != null &&
            (typeof body.feedback !== 'string' || body.feedback.length > 1000))
        )
          fail('评分或评语不合法', 400)
        let answer = attempt.answers.find((row) => row.paper_question_id === question.id)
        if (answer?.score != null) fail('本题已经评分，请刷新后查看', 409)
        if (!answer) {
          answer = { paper_question_id: question.id, answer: '' }
          attempt.answers.push(answer)
        }
        Object.assign(answer, {
          score: body.score,
          grading_feedback: body.feedback || null,
          grader_id: me.id,
        })
        const paper = s.papers.find((row) => row.id === view.exam.paper_id)
        const complete = paper.items.every(
          (item) => attempt.answers.find((row) => row.paper_question_id === item.id)?.score != null,
        )
        if (complete) {
          attempt.score = attempt.answers.reduce((total, row) => total + row.score, 0)
          attempt.status = 'GRADED'
          attempt.passed = attempt.score >= view.exam.pass_score
          notice(attempt.user_id, '考试阅卷已完成', view.exam.title + '；成绩：' + attempt.score, '/attempt/' + attempt.id)
        }
        log('EXAM_GRADE', attempt.id, '题目 #' + question.id + '；分数：' + body.score)
        return handled()
      }
      if (!match[2] && method === 'GET') return handled(view)
      fail('请求方法不支持', 405)
    }
    return { handled: false }
  }
  return { dispatch, status, materialsFor, courseDetail }
}
