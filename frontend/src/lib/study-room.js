import { stageAccess } from './stage-access.js'
// Local review workspace. Only return the current learner's private notes and the
// discussion for one published course. No backend endpoint is assumed here.
function authorize(state, userId, courseId) {
  const learner = state.users.find((u) => u.id === userId && u.active)
  if (
    !learner ||
    !state.courses.some((c) => c.id === courseId && c.status === 'PUBLISHED') ||
    !state.enrollments.some((e) => e.user_id === userId && e.course_id === courseId)
  )
    throw new Error('只有已获授权的学员可以使用本课程的笔记和讨论。')
  const lock = stageAccess(state, userId).courseLocks.get(courseId)
  if (lock) throw new Error(lock.stage_lock)
  if (state.attempts.some((a) => a.user_id === userId && a.status === 'IN_PROGRESS'))
    throw new Error('考试进行中，暂时不能使用笔记和讨论。')
  return learner
}

export function readRoom(state, userId, courseId) {
  authorize(state, userId, courseId)
  const notes = (state.studyNotes || []).filter(
    (n) => n.user_id === userId && n.course_id === courseId,
  )
  const posts = (state.coursePosts || []).filter((p) => p.course_id === courseId)
  return { notes, posts }
}

export function updateRoom(state, userId, courseId, entry) {
  const learner = authorize(state, userId, courseId)
  const text = entry.text?.trim()
  const now = new Date().toISOString()
  const base = { user_id: userId, course_id: courseId, created_at: now }
  if (entry.kind !== 'remove' && (!text || text.length > 2000))
    throw new Error('请输入不超过 2000 字的内容。')
  if (entry.kind === 'remove' || entry.kind === 'edit') {
    const note = (state.studyNotes || []).find(
      (n) => n.id === entry.id && n.user_id === userId && n.course_id === courseId,
    )
    if (!note) throw new Error('笔记已删除或不可修改。')
    if (entry.kind === 'edit') Object.assign(note, { text, updated_at: now })
    else state.studyNotes = state.studyNotes.filter((n) => n !== note)
  } else if (entry.kind === 'note') {
    const lesson = state.lessons.find((l) => l.id === entry.lessonId && l.course_id === courseId)
    if (entry.lessonId && !lesson) throw new Error('视频章节已变更，请刷新课程。')
    const notes = (state.studyNotes ||= [])
    notes.unshift({
      ...base,
      id: (notes[0]?.id || 0) + 1,
      lesson_id: lesson?.id,
      seconds: lesson ? Math.max(0, Math.floor(Number(entry.seconds) || 0)) : null,
      text,
    })
  } else if (entry.kind === 'post' || entry.kind === 'reply') {
    const posts = (state.coursePosts ||= [])
    const post = { ...base, author: learner.display_name, text }
    if (entry.kind === 'post') {
      posts.unshift({ ...post, id: (posts[0]?.id || 0) + 1, replies: [] })
    } else {
      const topic = posts.find((p) => p.id === entry.id && p.course_id === courseId)
      if (!topic) throw new Error('该讨论已不可用。')
      topic.replies.push(post)
    }
  } else throw new Error('不支持的操作。')
}
