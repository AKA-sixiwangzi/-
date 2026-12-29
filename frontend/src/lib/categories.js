export const defaultCategories = ['经验分享', '安全生产', '数字化技能', '通用能力']
const normalize = text => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
export function categories(state) {
  return [...new Set([...defaultCategories, ...(state.categories || []),
    ...state.courses.filter(c => c.status === 'PUBLISHED').map(c => c.category)].filter(Boolean))]
}

export function createCategory(ctx, name) {
  const { s, admin, log, fail } = ctx
  admin()
  const label = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  if (!label || label.length > 40) fail('请输入 1 至 40 个字符的课程分类', 400)
  if (categories(s).some(c => normalize(c) === normalize(label))) fail('该分类已存在', 409)
  ;(s.categories ||= []).push(label)
  log('CATEGORY_CREATE', label, '新增课程分类')
  return label
}
