import test from 'node:test'
import assert from 'node:assert/strict'
import { currentFunction, findFunctions, navigationGroups } from '../src/lib/academy-navigation.js'

const menu = (...roles) => navigationGroups(['EMPLOYEE', ...roles])
const urls = groups => groups.flatMap(group => group.items.map(item => item.to))
const hits = (groups, word) => findFunctions(groups, word).map(hit => hit.to)
const personal = [
  '/dashboard','/courses','/study','/paths','/plans','/offline-training','/exams',
  '/study?tab=work','/study?tab=notes','/study?tab=saved','/results','/scores',
  '/faculty','/creation','/needs','/messages','/settings',
]
const teaching = ['/teaching','/teaching/plans','/assessment','/assessment?tab=exams','/assessment?tab=grading']
const management = ['/company','/manage/paths','/learning-requests']
const admin = ['/archive','/manage/categories','/manage/plans','/reviews','/warnings','/users','/faculty?tab=teacher']

test('菜单按身份默认分区，原有入口不遗漏、不重复，每组最多六项并说明用途', () => {
  for (const [roles, first, extra] of [
    [[], '学习任务', []],
    [['INSTRUCTOR'], '授课工作', teaching],
    [['MANAGER'], '部门管理', [...management, '/teaching/plans?scope=department']],
    [['INSTRUCTOR','MANAGER'], '部门管理', [...teaching, ...management, '/teaching/plans?scope=department']],
    [['ADMIN'], '培训管理', [...teaching, ...management, ...admin]],
  ]) {
    const groups = menu(...roles)
    assert.equal(groups[0].name, first)
    assert.deepEqual(urls(groups).sort(), [...personal, ...extra].sort())
    for (const {items} of groups) {
      assert.ok(items.length >= 1 && items.length <= 6)
      assert.ok(items.every(x => x.label && x.icon && x.hint))
    }
  }
})

test('功能搜索沿用身份范围，普通员工搜索不到管理操作或评分汇总', () => {
  for (const term of ['阅卷','排考','建号','课程分类管理','讲师得分','部门管理','   '])
    assert.deepEqual(hits(menu(),term), [])
  assert.deepEqual(hits(menu('ADMIN'),'建号'), ['/users'])
  assert.deepEqual(hits(menu('INSTRUCTOR'),'讲师得分'), ['/faculty?tab=teacher'])
  assert.deepEqual(hits(menu('ADMIN'),'讲师得分'), ['/faculty?tab=teacher'])
  assert.deepEqual(hits(menu('MANAGER'),'部门加课'), ['/learning-requests'])
})

test('检索常用操作可直达对应标签页，兼容旧入口名称', () => {
  const groups = menu('INSTRUCTOR')
  for (const [word, dest] of [
    ['阅 卷','/assessment?tab=grading'],['试卷管理','/assessment?tab=papers'],
    ['排考','/assessment?tab=exams'],['题库、考试与阅卷','/assessment'],
    ['培训证书','/results?tab=certificates'],['错题','/results?tab=wrong'],
    ['考试成绩','/results?tab=exams'],['申诉','/results?tab=warnings'],
    ['学习笔记','/study?tab=notes'],['收藏','/study?tab=saved'],['个人加课','/needs'],
  ]) assert.deepEqual(hits(groups,word),[dest],word)
  const plans = hits(menu('ADMIN'),'培训计划')
  assert.equal(plans[0],'/plans')
  assert.ok(plans.includes('/teaching/plans') && plans.includes('/manage/plans'))
  const broad = hits(menu('ADMIN'),'课')
  assert.ok(broad.length > 6)
  assert.equal(new Set(broad).size,broad.length)
})

test('同一路径下按当前参数定位到正确分区，兼任教师的负责人能分别查看两种计划', () => {
  const groups = menu('MANAGER','INSTRUCTOR')
  const current = (path,query = {}) => currentFunction(groups,{path,query})
  assert.equal(current('/teaching/plans',{scope:'department',plan:'10'}),'/teaching/plans?scope=department')
  assert.equal(current('/teaching/plans',{plan:'20'}),'/teaching/plans')
  assert.equal(current('/study',{tab:'work'}),'/study?tab=work')
  assert.equal(current('/assessment',{tab:'grading'}),'/assessment?tab=grading')
  assert.equal(current('/results',{tab:'wrong'}),'/results')
  assert.equal(current('/'),undefined)
})
