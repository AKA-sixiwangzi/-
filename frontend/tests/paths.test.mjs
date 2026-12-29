import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'

function fixture() {
  let data
  const db = createDemo({ getItem: () => data, setItem: (_, text) => { data = text } }, Date.now, true)
  const call = (path, body, userId = 11, method = body ? 'POST' : 'GET') =>
    db.dispatch(path, { body, userId, method })
  call('/me')
  const edit = fn => {
    const state = db.read()
    fn(state)
    db.save(state)
  }
  const create = (body = {}, uid = 11) => {
    const p = call('/paths', {title:'运营专属', departmentIds:[2], ...body}, uid)
    return '/paths/' + p.id
  }
  return { db, call, edit, create }
}

const members = {departmentId:2, positionId:2, userIds:[10]}
const firstStage = {title:'部门基础', courseIds:[9], sortOrder:1}

test('负责人仅可管理本人创建且仍在授权范围内的路线，管理选项不返回越界员工', () => {
  const { call, create, edit } = fixture()
  assert.deepEqual(call('/paths/manage'), [])
  const choices = call('/paths/options')
  assert.deepEqual(choices.users.map(u => u.id), [8, 10, 11])
  assert.deepEqual(choices.departments.map(d => d.id), [2])
  assert.ok(choices.courses.every(c => c.elective))
  assert.throws(() => call('/paths/options', undefined, 7), {status:403})
  assert.throws(() => call('/paths/manage', undefined, 8), {status:403})
  assert.throws(() => create({departmentIds:[], allDepartments:true}), {status:403})
  assert.throws(() => create({departmentIds:[2,1]}), {status:403})
  const other = create({}, 1)
  assert.throws(() => call(other + '/stages', firstStage), {status:403})
  const path = create()
  assert.deepEqual(call('/paths/manage').map(p => p.title), ['运营专属'])
  assert.deepEqual(call('/paths'), [])
  assert.throws(() => call(path, {title:'越界',departmentIds:[1]}, 11, 'PUT'), {status:403})
  assert.throws(() => call(path + '/stages', {...firstStage,courseIds:[7]}), {status:403})
  edit(s => { s.users.find(u => u.id === 11).scopes = [] })
  assert.deepEqual(call('/paths/manage'), [])
  assert.throws(() => call(path + '/stages', firstStage), {status:403})
  assert.equal(call(path, undefined, 1).path.title, '运营专属')
})

test('草稿能改部门岗位、增删改阶段和顺序，保持阶段编号且拒绝移除关联考试', () => {
  const { call, create, edit } = fixture()
  const path = create({},1)
  const view = () => call(path, undefined, 1)
  call(path, {title:'改名', positionId:2, departmentIds:[1,2]},1,'PUT')
  assert.equal(view().path.title,'改名')
  assert.equal(view().path.position_id,2)
  assert.deepEqual(view().path.department_ids,[1,2])
  const stages = path + '/stages'
  call(stages, firstStage, 1)
  call(stages, {title:'新阶段',courseIds:[2],sortOrder:2}, 1)
  const [first,second] = view().stages.map(t => t.stage.id)
  call(stages + '/' + second, {title:'改为第一阶段',courseIds:[3,2],sortOrder:1}, 1, 'PUT')
  assert.deepEqual(view().stages.map(t => t.stage.id),[second,first])
  assert.deepEqual(view().stages[0].stage.courseIds,[3,2])
  assert.equal(view().stages[0].stage.title,'改为第一阶段')
  call(stages + '/' + first, undefined, 1, 'DELETE')
  assert.deepEqual(view().stages.map(t => t.stage.sort_order),[1])
  assert.throws(() => call(stages + '/1', undefined, 1, 'DELETE'), {status:404})
  assert.throws(() => call(stages,{title:'空课程',courseIds:[]},1), {status:400})
  edit(s => {s.exams[0].stage_id = second})
  assert.throws(() => call(stages + '/' + second, undefined, 1, 'DELETE'), /关联/)
  assert.throws(() => call(stages + '/' + second, firstStage, 1, 'PUT'), /前置课程/)
  call(path + '/publish', {}, 1)
  assert.throws(() => call(path, {title:'改发布版'},1,'PUT'), /已发布/)
  assert.throws(() => call(stages + '/' + second, firstStage, 1, 'PUT'), /已发布/)
})

test('路线创建和发布不下发课程，发布后分配名单逐人核验，重复分配不会重复通知', () => {
  const { call, create, db, edit } = fixture()
  const path = create({userIds:[10], users:[10], published:true})
  const id = Number(path.split('/')[2])
  assert.throws(() => call(path + '/assign', members), /路线未发布/)
  assert.throws(() => call(path + '/publish', {}), /先配置阶段/)
  call(path + '/stages', firstStage)
  call(path + '/publish', {userIds:[10]})
  const detail = () => call('/paths/manage/' + id)
  assert.deepEqual(detail().path.users, [])
  const enrolled = () => db.read().enrollments.filter(e => e.course_id === 9)
  assert.equal(enrolled().length,0)
  assert.throws(() => call(path + '/assign',{...members,userIds:[10,7]}),{status:403})
  assert.equal(enrolled().length,0)
  for (let i=0;i<2;i++) call(path + '/assign', members)
  assert.deepEqual(detail().path.users,[10])
  assert.equal(enrolled().length,1)
  assert.equal(db.read().notifications.filter(n => n.user_id === 10 && n.link === '/paths?path=' + id).length,1)
  assert.ok(call('/paths',undefined,10).some(p => p.id === id))
  assert.equal(call(path,undefined,10).path.users, undefined)
  edit(s => {s.users.find(u => u.id === 10).department_id = 1})
  assert.deepEqual(detail().path.users, [])
  assert.deepEqual(call(path,undefined,1).path.users, [10])
})

test('部门路线不能绕过定向课程授权，审批后只为已获授权的员工添加路线', () => {
  const { call, create } = fixture()
  const grant = userIds => call('/admin/course-grants',{courseIds:[7],userIds,reason:'部门培训'},1)
  grant([11])
  const path = create()
  call(path+'/stages',{title:'专训',courseIds:[7,9]})
  call(path+'/publish',{})
  assert.throws(() => call(path+'/assign',members),/申请加课/)
  grant([10])
  assert.throws(() => call(path+'/assign',{...members,userIds:[8,10]}),/申请加课/)
  assert.deepEqual(call(path,undefined,1).path.users,[])
  call(path+'/assign',members)
  assert.deepEqual(call(path,undefined,1).path.users,[10])
})
