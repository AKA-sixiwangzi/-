export const planStatuses = { AUTO: '按时间自动', UPCOMING: '未开始', ACTIVE: '进行中', PAUSED: '已暂停', FINISHED: '已结束', CANCELLED: '已取消' }

const timestamp = v => Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(v) ? v : v + 'Z')
export function planStatus(plan, now = Date.now()) {
  if (plan.status === 'DRAFT') return '草稿'
  if (plan.status !== 'PUBLISHED') return '已结束'
  if (plan.execution_status && plan.execution_status !== 'AUTO') return planStatuses[plan.execution_status]
  return timestamp(plan.due_at) <= now ? '已结束' : timestamp(plan.start_at) > now ? '未开始' : '进行中'
}
