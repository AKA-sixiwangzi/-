import { createDemo } from './demo.js'

const nextId = list => Math.max(0, ...list.map(row => row.id)) + 1
const actor = (s, id, role) => s.users.find(u => u.id === id && u.active && u.roles.includes(role))
function notify(s, user_id, title, body) {
  s.notifications.push({
    id: nextId(s.notifications), user_id, title, body,
    created_at: new Date().toISOString(), read_at: null,
  })
}
function validate(s, row) {
  const { ownerId, userIds, courseIds, examIds, startAt, dueAt, title, location, roomStart, roomEnd } = row
  if (!actor(s, ownerId, 'INSTRUCTOR')) throw new Error('提交人已停用或无授课权限')
  if (!title.trim() || !(Date.parse(startAt) < Date.parse(dueAt))) throw new Error('请核对名称及计划起止时间')
  if (!courseIds.length || courseIds.some(id => !s.courses.some(c => c.id === id && c.owner_id === ownerId && c.status === 'PUBLISHED')))
    throw new Error('请选择自己已发布的课程')
  if (!userIds.length || userIds.some(id => !s.users.some(u => u.id === id && u.active && !u.roles.includes('ADMIN') && u.id !== ownerId)))
    throw new Error('请重新选择启用的参训员工')
  if (examIds.some(id => !s.exams.some(e => e.id === id && e.owner_id === ownerId && e.courseIds.every(cid => courseIds.includes(cid)))))
    throw new Error('请确认考试前置课程及出题人')
  if (row.mode !== '线上' && (!location.trim() || !(Date.parse(startAt) <= Date.parse(roomStart) &&
    Date.parse(roomStart) < Date.parse(roomEnd) && Date.parse(roomEnd) <= Date.parse(dueAt) &&
    Date.parse(roomEnd)-Date.parse(roomStart) <= 86400000))) throw new Error('线下场次须位于计划期间，时长不超过 24 小时，请填写地点')
}
const userScope = (s, ids) => ids.map(id => {
  const u = s.users.find(user => user.id === id)
  return [u.department_id, u.position_id]
})

export function submitPlan(demo, ownerId, data) {
  const s = demo.read()
  const list = s.planReviews ||= []
  const row = {
    ...JSON.parse(JSON.stringify(data)), ownerId, id: nextId(list), status: '待评审',
    createdAt: new Date().toISOString(),
  }
  validate(s, row)
  row.memberScope = userScope(s, row.userIds)
  list.unshift(row)
  s.users.filter(u => u.active && u.roles.includes('ADMIN') && u.id !== ownerId)
    .forEach(u => notify(s, u.id, '培训计划待评审', row.title + ' · 请前往计划管理进行评审。'))
  demo.save(s)
}

export function reviewPlan(demo, adminId, id, approved, reason) {
  let s = demo.read()
  const row = s.planReviews?.find(r => r.id === id)
  if (!actor(s, adminId, 'ADMIN') || row?.ownerId === adminId) throw new Error('请由其他组织发展部成员评审')
  if (!row || row.status !== '待评审') throw new Error('该申请无法重复处理，请刷新')
  if (!approved && !reason.trim()) throw new Error('请填写退回原因')
  if (approved) {
    validate(s, row)
    if (JSON.stringify(userScope(s, row.userIds)) !== JSON.stringify(row.memberScope))
      throw new Error('员工部门或岗位已变动，请退回重新确认')
    // Reuse the existing demo dispatcher on an isolated transaction. No grants
    // or invitations escape if a later attendance or exam validation fails.
    const tx = createDemo({
      getItem: () => JSON.stringify(s),
      setItem: (_, value) => { s = JSON.parse(value) },
    })
    const post = (path, body = {}) => tx.dispatch(path, { method: 'POST', userId: adminId, body })
    const plan = post('/plans', { ...row, responsibleUserId: row.ownerId })
    post('/plans/' + plan.id + '/publish')
    const created = s.plans.find(x => x.id === plan.id)
    created.mode = row.mode
    if (row.mode !== '线上') {
      const offline = post('/offline-sessions', {
        planId: plan.id, title: row.title + ' · 现场实训', courseId: row.courseIds[0],
        instructorId: row.ownerId, userIds: row.userIds, location: row.location,
        startAt: row.roomStart, endAt: row.roomEnd,
      })
      s.plans.find(x => x.id === plan.id).requiredSessionId = offline.id
    }
    s.planReviews.find(r => r.id === id).planId = plan.id
  }
  const status = approved ? '已通过' : '已退回'
  Object.assign(s.planReviews.find(r => r.id === id), {
    status, reason: reason.trim(), reviewedAt: new Date().toISOString(), reviewerId: adminId,
  })
  notify(s, row.ownerId, '培训计划' + status, row.title + ' ' + reason.trim())
  demo.save(s)
}
