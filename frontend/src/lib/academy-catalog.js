import { grantEnrollment } from './course-access.js'
// Demo-only course development requests. The source courses and their enrollment
// records remain the same objects used by the course classroom and review queue.
const next = (rows) => Math.max(0, ...rows.map((r) => Number(r.id) || 0)) + 1
const when = () => new Date().toISOString()
function requireValue(test, message) {
  if (!test) throw new Error(message)
}
function member(s, id, admin = false) {
  const user = s.users.find((u) => u.id === id && u.active)
  requireValue(user && (!admin || user.roles.includes('ADMIN')), '当前身份无法执行此操作')
  return user
}
function notice(s, user_id, title, body, link) {
  s.notifications.push({ id: next(s.notifications), user_id, title, body, link, created_at: when(), read_at: null })
}
function audit(s, actor_id, action, target, detail) {
  s.audit.push({ id: next(s.audit), actor_id, action, target, detail, created_at: when() })
}
export function addNeed(s, actorId, form) {
  member(s, actorId)
  const { title, category, audience, goal, delivery, due } = form
  requireValue([title,category,audience,goal].every((t) => t?.trim()), '请填写主题、类别、受众和学习目标')
  const rows = (s.newCourseNeeds ||= [])
  const row = { id: next(rows), kind: form.kind==='ACCESS'?'ACCESS':'NEW', title: title.trim(), category: category.trim(), audience: audience.trim(),
    goal: goal.trim(), delivery, due, requester: actorId, created: when(), status: 'OPEN' }
  rows.push(row)
  s.users.filter((u) => u.active && u.roles.includes('ADMIN') && u.id !== actorId)
    .forEach((u) => notice(s, u.id, row.kind==='ACCESS'?'个人加课申请待处理':'有新课程需求待受理', row.title, '/needs?handle=' + row.id))
  audit(s, actorId, 'NEED_CREATE', row.id, row.title)
  return row
}
export function processNeed(s, actorId, id, { action, assignee, target, note, courseId }) {
  member(s, actorId, true)
  const rows = s.newCourseNeeds || []
  const row = rows.find((r) => r.id === id)
  requireValue(row?.status === 'OPEN', '该需求已处理，请重新查看')
  requireValue(row.requester !== actorId, '请另一位组织发展部人员受理本人的需求')
  requireValue(note?.trim(), '请填写处理说明')
  let message
  if (action === 'GRANT') {
    const course = s.courses.find(c => c.id === courseId && c.status === 'PUBLISHED')
    requireValue(course, '请选择已发布的课程')
    requireValue(!rows.some(n => n.target === id), '存在合并需求，请逐人确认授权范围')
    member(s, row.requester)
    grantEnrollment(s,row.requester,course.id,when())
    row.course = course.id
    message = '已为你开通《' + course.title + '》'
  } else if (action === 'ASSIGN') {
    const author = member(s, assignee)
    const draft = {
      id: next(s.courses), owner_id: assignee, title: row.title, category: row.category,
      description: row.goal, status: 'DRAFT', tone: 'craft', need_id: id,
    }
    s.courses.push(draft)
    row.course = draft.id
    message = '已交由' + author.display_name + '开发'
    notice(s, assignee, '课程开发已指派', row.title + '，请在我的课程创作中编辑草稿。' + note, '/creation?edit=' + draft.id)
  } else if (action === 'MERGE') {
    requireValue(row.kind !== 'ACCESS','个人加课申请请单独处理')
    const destination = rows.find((n) => n.id === target)
    requireValue(destination && destination.kind !== 'ACCESS' && target !== id && ['OPEN', 'ASSIGN'].includes(destination.status),
      '请选择另一条未合并的在办需求')
    requireValue(!rows.some((n) => n.target === id), '已归并其他申请的主需求不能再次合并')
    row.target = target
    message = '已合并至需求 #' + target
  } else {
    requireValue(action === 'REJECT', '请选择处理方式')
    message = '已驳回'
  }
  Object.assign(row, { status: action, reviewer: actorId, reviewed: when(), note: note.trim() })
  for (const n of rows.filter((r) => r === row || r.target === id)) {
    notice(s, n.requester, n.kind==='ACCESS'?'个人加课处理进度':'新课需求处理进度', n.title + ' · ' + message + '。' + note, '/needs?request=' + n.id)
  }
  audit(s, actorId, 'NEED_' + action, id, message + '。' + note)
}

// A read-only prior edition for the seeded safety course. It has no playable ID.
export const sampleEdition = {
  revision: 1, title: '安全作业入门', category: '安全生产', owner_id: 8,
  description: '原版涵盖操作前检查及个人防护，后续版本增加规范操作与异常报告。',
  reason: '安全操作规范更新', status: 'ARCHIVED', example: true,
  materials: [{ title: '操作前检查清单', material_type: 'TEXT', content: '核对设备状态、劳动防护用品和当日作业安排。' }],
  lessons: [{title:'操作前检查', duration_seconds: 30}],
  students: [{ user_id: 7, completed: true }, { user_id: 9, completed: true }, { user_id: 10, completed: false }],
}
export const revision = (c) => c.revision || (c.id === 1 ? 2 : 1)
export const family = (c) => c.family_id || c.id
export function blockers(s, id) {
  const items = []
  const course = s.courses.find((c) => c.id === id)
  if (s.enrollments.some((e) => e.course_id === id && !e.completed &&
    (e.source !== 'PUBLIC' || course?.elective))) items.push('在读学员')
  if (s.plans.some((p) => p.status !== 'CLOSED' && p.courseIds?.includes(id))) items.push('培训计划')
  if (s.paths.some((p) => p.stages.some((stage) => stage.courseIds?.includes(id)))) items.push('成长路线')
  if (s.planReviews?.some((p) => p.status === '待评审' && p.courseIds?.includes(id))) items.push('待评审计划')
  if (s.supplements?.some((item) => item.status === 'PENDING' && item.course_id === id)) items.push('待审核资料')
  if (s.exams.some((e) => e.courseIds?.includes(id))) items.push('关联考试')
  if (s.assignments.some((a) => a.course_id === id)) items.push('关联作业')
  if (s.learningRequests?.some((r) => r.status === 'PENDING' && r.course_ids?.includes(id))) items.push('待审加课')
  return items
}
// Only compare learner-visible content. Draft ids, review notes and the
// learner's own reading acknowledgements do not constitute a revision.
export function hasCourseChanges(original, draft) {
  if (!original || !draft) return false
  if (['title', 'category', 'description'].some(key =>
    (original.course[key] || '').trim() !== (draft.course[key] || '').trim())) return true

  const different = (before, after, values) => before.length !== after.length ||
    before.some((item, index) => {
      const updated = values(after[index])
      return values(item).some((value, i) => value !== updated[i])
    })
  if (different(original.lessons, draft.lessons, lesson => [
    lesson.title, lesson.sort_order, lesson.duration_seconds, lesson.video_asset_id,
    lesson.coverage_threshold, lesson.time_threshold,
  ])) return true

  // A supplement approved since editing started is retained on publication.
  const base = draft.course.base_material_ids
  const ids = base && new Set(base)
  const materials = ids ? original.materials.filter(m => ids.has(m.id)) : original.materials
  return different(materials, draft.materials, item => [
    item.title, item.material_type || 'TEXT', item.asset_id ?? item.assetId ?? null,
    item.external_url || '', item.content || '', !!item.required,
  ])
}

export function newRevision(s, actorId, id, text = '') {
  const actor = member(s, actorId)
  const original = s.courses.find((c) => c.id === id)
  requireValue(original?.status === 'PUBLISHED', '仅能修订当前发布版')
  const ownerEdit = original.owner_id === actorId
  requireValue(ownerEdit || actor.roles.includes('ADMIN'), '仅创建人可修改自己的课程')
  member(s, original.owner_id)
  requireValue(!s.courses.some((c) => c.revises === id && c.status !== 'ARCHIVED'), '已有修订稿，请勿重复创建')
  requireValue(typeof text === 'string' && text.length <= 500, '修改说明最多500字')
  if (!ownerEdit) requireValue(text.trim(), '请填写修改说明（1至500字）')
  const draft = { ...original, id: next(s.courses), family_id: family(original), revises: id,
    revision: revision(original) + 1, change_note: text.trim(), review_note: null,
    revision_actor: actorId, owner_edit: ownerEdit, status: 'DRAFT' }
  delete draft.published_at
  if (ownerEdit && !draft.change_note) draft.discardable = true
  if (ownerEdit) draft.base_material_ids = s.materials.filter(m => m.course_id === id).map(m => m.id)
  s.courses.push(draft)
  for (const records of [s.materials, s.lessons]) {
    let n = next(records)
    for (const item of records.filter((entry) => entry.course_id === id)) {
      records.push({ ...item, source_item_id: item.id, sample_id: item.sample_id ?? item.id, course_id: draft.id, id: n++ })
    }
  }
  if (!ownerEdit) notice(s, draft.owner_id, '课程修订稿已生成', draft.title + ' · ' + draft.change_note + '，请在我的课程创作中编辑并送审。', '/creation?edit=' + draft.id)
  audit(s, actorId, 'REVISION_CREATE', draft.id, draft.change_note)
  return draft
}
export function approveRevision(s, draft, actor) {
  member(s, actor.id, true)
  const original = s.courses.find((c) => c.id === draft.revises)
  requireValue(original?.status === 'PUBLISHED' && draft.status === 'PENDING' &&
    family(original) === family(draft) && original.owner_id === draft.owner_id, '原版状态已改变，暂不能切换版本')
  requireValue(draft.owner_id !== actor.id, '不能审核自己创建的课程')
  member(s, original.owner_id)
  if (draft.owner_edit) {
    requireValue(draft.revision_actor === original.owner_id && revision(draft) === revision(original) + 1,
      '修订稿与已发布课程不一致，请刷新后再试')
    return publishOwnerEdit(s, original, draft, actor.id)
  }
  const holds = blockers(s, original.id)
  requireValue(!holds.length, '暂缓切换，原版仍关联' + holds.join('、') + '。请先处理相关安排。')
  draft.elective = !!original.elective
  original.status = 'ARCHIVED'
  original.archived_at = when()
  original.replaced_by = draft.id
  draft.published_at = when()
  audit(s, actor.id, 'REVISION_SWITCH', draft.id, '原课 #' + original.id + ' 已归档。' + draft.change_note)
}

// Author corrections update the same course, so plans, permissions, exams and
// assignments stay attached. The original edition and its roster are read-only.
function publishOwnerEdit(s, original, draft, reviewer) {
  const at = when()
  const previous = {
    ...original, id: next(s.courses), family_id: family(original), revision: revision(original),
    status: 'ARCHIVED', archived_at: at, replaced_by: original.id,
    student_snapshot: s.enrollments.filter(e => e.course_id === original.id)
      .map(({ user_id, completed, completed_at }) => ({ user_id, completed, completed_at })),
  }
  s.courses.push(previous)
  for (const registration of s.enrollments) {
    if (registration.course_id === original.id && registration.completed)
      registration.completed_revision ??= previous.revision
  }
  // Reuse ids for unchanged content only. A replacement must never inherit
  // playback segments or reading acknowledgements from the old file.
  for (const kind of ['lessons', 'materials']) {
    const entries = s[kind]
    const originals = entries.filter(r => r.course_id === original.id)
    const updates = entries.filter(r => r.course_id === draft.id)
    const bySource = new Map(updates.map(r => [r.source_item_id, r]))
    const keep = []
    let nextId = next(entries)
    for (const row of originals) {
      if (kind === 'materials' && !draft.base_material_ids.includes(row.id)) {
        // A separately reviewed supplement arrived while the author was editing.
        keep.push({ ...row })
        row.id = nextId++
      }
      const edited = bySource.get(row.id)
      const fields = kind === 'lessons' ? ['video_asset_id']
        : ['asset_id', 'external_url', 'content', 'material_type']
      if (edited && fields.every(k => (edited[k] ?? '') === (row[k] ?? ''))) {
        row.sample_id ??= row.id
        const oldId = row.id
        row.id = edited.id
        edited.id = oldId
      } else if (kind === 'lessons') {
        for (const session of s.sessions) if (session.lesson_id === row.id) session.active = false
      }
      row.course_id = previous.id
    }
    for (const row of updates) {
      row.course_id = original.id
      delete row.source_item_id
    }
    entries.push(...keep)
  }
  for (const review of s.reviews) {
    if (review.course_id === original.id) review.course_id = previous.id
    else if (review.course_id === draft.id) review.course_id = original.id
  }
  Object.assign(original, {
    title: draft.title, category: draft.category, description: draft.description,
    family_id: previous.family_id, revision: draft.revision, published_at: at,
    change_note: draft.change_note, revision_actor: draft.revision_actor,
  })
  s.courses.splice(s.courses.indexOf(draft), 1)
  audit(s, reviewer, 'OWNER_REVISION_PUBLISH', original.id,
    'V' + previous.revision + ' → V' + draft.revision + '，送审稿 #' + draft.id + '。' + draft.change_note)
  return original
}

export function revisionFor(courses, course) {
  return course.status === 'PUBLISHED'
    ? courses.find(c => c.revises === course.id && ['DRAFT','PENDING','REJECTED'].includes(c.status))
    : undefined
}
