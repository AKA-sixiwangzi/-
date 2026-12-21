import { stageAccess } from './stage-access.js'
import { coverage } from './rules.js'

export function academicCatalog(state, uid) {
  const { courseLocks } = stageAccess(state, uid)
  const all = state.courses.filter(c => c.status === 'PUBLISHED')
  const visible = all.filter(c => c.elective || state.enrollments.some(r=>r.user_id===uid && r.course_id===c.id))
  return visible.map(c=>{
    const mine = state.enrollments.find(r=>r.user_id===uid && r.course_id===c.id)
    const lessons = state.lessons.filter(l=>l.course_id===c.id).sort((a,b)=>a.sort_order-b.sort_order)
    const materials = state.materials.filter(m=>m.course_id===c.id)
    const required = materials.filter(m=>m.required)
    const acknowledged = required.filter(m=>state.materialAcknowledgements.some(a=>a.material_id===m.id&&a.user_id===uid))
    const done = lessons.filter(l=>{
      const seg = state.segments.filter(s=>s.user_id===uid&&s.lesson_id===l.id&&s.valid!==false)
      return coverage(seg)>=l.duration_seconds*l.coverage_threshold &&
        seg.reduce((n,s)=>n+s.end-s.start,0)>=l.duration_seconds*l.time_threshold
    })
    const teacher=state.users.find(u=>u.id===c.owner_id)?.display_name||'学院内训师'
    const lock = courseLocks.get(c.id)
    if (lock) return {
      ...c, ...lock, teacher, joined: !!mine, complete: !!mine?.completed,
      lessons: [], materials: [], assignments: [], exams: [],
      saved: (state.savedCourses||[]).some(x=>x.user===uid&&x.course===c.id),
      updated: 0, format: lessons.length ? '视频课' : '图文课',
    }
    const assignments=state.assignments.filter(a=>a.course_id===c.id)
    const exams=state.exams.filter(e=>e.userIds.includes(uid)&&e.courseIds.includes(c.id))
    const percent = Math.round((done.length+acknowledged.length)*100/Math.max(1,lessons.length+required.length))
    const saved=(state.savedCourses||[]).some(x=>x.user===uid&&x.course===c.id)
    const updated=Math.max(0,...state.sessions.filter(v=>v.user_id===uid && lessons.some(l=>l.id===v.lesson_id)).map(v=>v.last||0), ...state.materialAcknowledgements.filter(a=>a.user_id===uid&&materials.some(m=>m.id===a.material_id)).map(a=>Date.parse(a.acknowledged_at)||0))
    return {...c,teacher,lessons,materials,joined:!!mine,complete:!!mine?.completed,percent:mine?.completed?100:percent,
      saved,assignments,exams,updated,format:lessons.length?'视频课':'图文课',
      brief:lessons.length?lessons.length+' 节视频':materials.length+' 份资料'}
  })
}
export function searchCatalog(courses, query, category, condition){
  const key=query.trim().toLowerCase()
  return courses.filter(c=>
    (!key||[c.title,c.teacher,c.category,c.description].join(' ').toLowerCase().includes(key))&&
    (!category||category===c.category)&&
    (!condition||({open:!c.stage_lock&&!c.joined&&c.elective,joined:c.joined,done:c.complete,todo:c.joined&&!c.complete,video:c.format==='视频课',text:c.format==='图文课'})[condition])
  )
}
