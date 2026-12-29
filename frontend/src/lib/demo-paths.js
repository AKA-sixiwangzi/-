import { canStudy } from './course-access.js'
import { departmentScopeView, normalizeDepartmentScope, userMatchesDepartmentScope } from './department-scope.js'
import { orderedStages } from './stage-access.js'

// Management and personal views are separate: creating a path doesn't enroll the author.
export function dispatchPaths(ctx, path, method, body) {
  const { s, me, isAdmin, access, courseTask, userSummary, course, fail, grant, notice, log, idsFor, next } = ctx
  const manager = me.roles.includes('MANAGER')
  const departments = s.departments.filter(d => isAdmin || (me.scopes || []).includes(d.id))
  const scoped = id => departments.some(d => d.id === id)
  const canManage = p => isAdmin || (manager && p.owner_id === me.id && p.all_departments === false &&
    p.department_ids?.length && p.department_ids.every(scoped))
  const visibleCourse = c => c.status === 'PUBLISHED' && (isAdmin || canStudy(s, me.id, c))
  const summary = (p, managing) => {
    const row = departmentScopeView(p, s.departments)
    if (!managing) delete row.users
    else if (!isAdmin) row.users = s.users.filter(u => scoped(u.department_id) && p.users.includes(u.id)).map(u => u.id)
    return row
  }
  const management = path.startsWith('/paths/manage')
  if (!isAdmin && !manager && (management || method !== 'GET' || path === '/paths/options'))
    fail('仅组织发展部和部门负责人可管理成长路线', 403)

  if (path === '/paths/options' && method === 'GET') {
    return {
      departments, positions: s.positions, grades: s.grades,
      users: s.users.filter(u => u.active && (isAdmin || scoped(u.department_id))).map(userSummary),
      courses: s.courses.filter(visibleCourse).map(({ id, title, category, elective }) => ({ id, title, category, elective })),
    }
  }
  if (method === 'GET' && (path === '/paths' || path === '/paths/manage')) {
    return s.paths.filter(p => management ? canManage(p) : isAdmin || (p.published && p.users.includes(me.id)))
      .map(p => summary(p, isAdmin || management))
  }

  const title = value => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 200) fail('请输入 1 至 200 字的名称', 400)
    return value.trim()
  }
  const fields = () => {
    const scope = normalizeDepartmentScope(body.allDepartments, body.departmentIds, s.departments)
    if (!isAdmin && (scope.all_departments || !scope.department_ids.every(scoped)))
      fail('只能选择本人获授权的部门', 403)
    if (body.positionId != null && !s.positions.some(p => p.id === body.positionId)) fail('请选择有效的岗位', 400)
    if (body.gradeId != null && !s.grades.some(g => g.id === body.gradeId)) fail('请选择有效的职级', 400)
    return { title: title(body.title), position_id: body.positionId ?? null, grade_id: body.gradeId ?? null, ...scope }
  }
  if (path === '/paths' && method === 'POST') {
    const created = { id: next(s.paths), owner_id: me.id, ...fields(), stages: [], users: [], published: false }
    s.paths.push(created)
    log('PATH_CREATE', created.id, created.title)
    return created
  }

  const match = path.match(/^\/paths\/(?:manage\/)?(\d+)(?:\/(stages|publish|assign)(?:\/(\d+))?)?$/)
  if (!match || (management && (method !== 'GET' || match[2]))) fail('路线操作不存在', 404)
  const p = s.paths.find(row => row.id === Number(match[1])) || fail('路线不存在', 404)
  const action = match[2]
  const stageId = Number(match[3])
  const editing = management || isAdmin || method !== 'GET'
  if (editing ? !canManage(p) : !p.published || !p.users.includes(me.id)) fail('无权访问这条成长路线', 403)
  if (method === 'GET' && !action) {
    return {
      path: summary(p, editing),
      stages: orderedStages(p).map(t => {
        const row = access.stages.get(t.id)
        if (!row && !editing) fail('路线尚未发布', 403)
        const exams = editing ? s.exams.filter(e => e.stage_id === t.id) : row.exams
        return {
          ...row, stage: t,
          courses: t.courseIds.filter(cid => isAdmin || canStudy(s, me.id, course(cid))).map(courseTask),
          exams: isAdmin ? exams : exams.map(({ id, title, passed }) => ({ id, title, passed })),
        }
      }),
    }
  }

  function availableCourses(ids) {
    const list = idsFor(ids, '阶段课程', 100)
    for (const id of list) {
      if (!visibleCourse(course(id))) fail('所选课程未发布或已无权限，请重新选择', 403)
    }
    return [...new Set(ids)]
  }
  if (action === 'assign' && !match[3] && method === 'POST') {
    if (!p.published) fail('路线未发布')
    if (!isAdmin && !scoped(body.departmentId)) fail('所选部门未授权', 403)
    if (!scoped(body.departmentId) || !s.positions.some(position => position.id === body.positionId))
      fail('请选择有效的部门和岗位', 400)
    const ids = idsFor(body.userIds, '员工', 1000)
    const members = ids.map(id => s.users.find(u => u.id === id) || fail('员工不存在', 404))
    if (!isAdmin && members.some(u => !scoped(u.department_id))) fail('所选员工不在授权部门范围内', 403)
    if (members.some(u => !userMatchesDepartmentScope(u, p))) fail('所选员工不在路线适用部门范围内', 400)
    if (members.some(u => !u.active)) fail('所选员工已停用', 409)
    if (p.position_id != null && members.some(u => u.position_id !== p.position_id))
      fail('所选员工不在路线适用岗位范围内', 400)
    if (members.some(u => u.department_id !== body.departmentId || u.position_id !== body.positionId))
      fail('所选员工与选定部门或岗位不一致', 400)

    // Verify the entire batch before granting any access, including after a visibility change.
    const courseIds = new Set(p.stages.flatMap(t => availableCourses(t.courseIds)))
    for (const id of courseIds) {
      const c = course(id)
      if (!isAdmin && members.some(u => !canStudy(s, u.id, c)))
        fail('部分员工尚未获《' + c.title + '》授权，请先向组织发展部申请加课', 403)
    }
    const added = ids.filter(id => !p.users.includes(id))
    for (const id of added) {
      p.users.push(id)
      for (const cid of courseIds) grant(id, cid)
      notice(id, '已分配成长路线', p.title, '/paths?path=' + p.id)
    }
    if (added.length) log('PATH_ASSIGN', p.id, JSON.stringify({ userIds: added }))
    return { added: added.length }
  }

  if (p.published) fail('已发布路线不可编辑')
  if (!action && method === 'PUT') {
    Object.assign(p, fields())
    log('PATH_UPDATE', p.id, p.title)
    return p
  }
  if (action === 'publish' && !match[3] && method === 'POST') {
    if (!p.stages.length) fail('请先配置阶段')
    for (const stage of p.stages) availableCourses(stage.courseIds)
    p.published = true
    log('PATH_PUBLISH', p.id, p.title)
    return
  }

  if (action !== 'stages' || (match[3] ? !['PUT', 'DELETE'].includes(method) : method !== 'POST'))
    fail('路线操作不存在', 404)
  const stages = orderedStages(p)
  const old = stages.find(stage => stage.id === stageId)
  if (match[3] && !old) fail('阶段不存在', 404)
  const exams = s.exams.filter(e => e.stage_id === stageId)
  if (old) stages.splice(stages.indexOf(old), 1)
  if (method === 'DELETE') {
    if (exams.length) fail('已有考试关联此阶段，请先解除关联')
  } else {
    const sort = body.sortOrder ?? stages.length + 1
    if (!Number.isSafeInteger(sort) || sort <= 0) fail('阶段顺序无效', 400)
    const courseIds = availableCourses(body.courseIds)
    if (exams.some(e => e.courseIds.some(cid => !courseIds.includes(cid))))
      fail('阶段课程需要包含关联考试的前置课程')
    const id = old?.id ?? next(s.paths.flatMap(row => row.stages))
    stages.splice(sort - 1, 0, { id, title: title(body.title), courseIds })
  }
  p.stages = stages.map((stage, i) => ({ ...stage, sort_order: i + 1 }))
  log('PATH_STAGES', p.id, JSON.stringify(p.stages.map(t => t.id)))
}
