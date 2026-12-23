import test from 'node:test'
import assert from 'node:assert/strict'
import { matchingParticipants, participantIndex, participantTree, toggleParticipants } from '../src/lib/participant-picker.js'

const departments = [
  { id:1, name:'总经办' },
  { id:2, name:'组织发展部', parent_id:1 },
  { id:3, name:'培训组', parentId:2 },
  { id:4, name:'非授权部门' },
]
const users = [
  { id:1, display_name:'张晓楠', department_id:3, username:'zhangnan', employee_no:'000217', position_id:1 },
  { id:2, display_name:'王怡', department_id:2, position_id:2 },
  { id:3, display_name:'李昂', department_id:1, position_id:3 },
  { user_id:4, display_name:'无部门' },
  { id:5, display_name:'停用用户', active:false, department_id:4 },
]
const roster = participantIndex([...users, ...users], departments)

test('选人模糊搜索兼容姓名缩写、工号前导零、账号大小写和多关键词', () => {
  for (const q of ['张楠','0002','ZHANGNAN','组织部 张','培训 ０００２１７']) {
    assert.deepEqual(matchingParticipants(roster, q).map(u => u.id), [1])
  }
  assert.equal(matchingParticipants(roster, '非授权部门').length, 0)
})
test('组织只展示传入名单内的启用员工，支持部门、岗位与未设置筛选', () => {
  assert.equal(roster.length, 4)
  assert.deepEqual(matchingParticipants(roster, '', 2, 2).map(u => u.id), [2])
  assert.equal(matchingParticipants(roster, '', 2, 3).length, 0)
  assert.deepEqual(matchingParticipants(roster, '', 'unset','unset').map(u => u.id), [4])
  const roots = participantTree(roster, new Set(), new Set())
  assert.deepEqual(roots.map(r => r.node.name), ['总经办','未设置部门'])
})
test('组织勾选按下属部门递归汇总，半选后全选，跨组织保留，取消只影响当前筛选', () => {
  const selected = new Set([1,4])
  const rows = participantTree(roster, new Set([1,2,3]), selected)
  assert.equal(rows[0].node.count,1)
  assert.equal(rows[0].node.ids.length,3)
  assert.equal(rows[1].node.count,1)
  assert.equal(rows[1].node.ids.length,2)
  const all = toggleParticipants(selected, rows[1].node.ids)
  assert.deepEqual(all, [1,4,2])
  const filtered = participantTree(matchingParticipants(roster,'张'),new Set(),new Set(all))
  assert.deepEqual(toggleParticipants(all,filtered[0].node.ids),[4,2])
})
test('部门上级断链或循环引用时，选人不失效', () => {
  const broken = participantIndex(users, [{id:3,name:'培训组',parent_id:3}])
  assert.ok(participantTree(broken,new Set(),new Set()).length)
  assert.deepEqual(matchingParticipants(broken,'张楠').map(u=>u.id),[1])
})
