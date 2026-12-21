import { approveRevision } from './academy-catalog.js'
import { stageAccess, orderedStages } from './stage-access.js'
import { enrichAcademy } from './electives.js'
import { seed } from './seed.js'
import { coverage, credit, sameChoices } from './rules.js'
import { POSITION_TYPES, ROLE_LABELS } from './organization.js'
import { createDemoContent } from './demo-content.js'
import { createDemoPlans } from './demo-plans.js'
import {
  normalizeDepartmentScope,
  departmentScopeView,
  userMatchesDepartmentScope,
} from './department-scope.js'
export const DEMO_KEY = 'xuri-mooc-review-v2'
export function createDemo(storage, now = () => Date.now(), academy = false) {
  const fresh = () => academy ? enrichAcademy(seed()) : seed()
  const read = () => {
    try {
      const state = JSON.parse(storage.getItem(DEMO_KEY)) || fresh()
      state.learningRequests ||= []
      state.materialAcknowledgements ||= []
      state.offlineSessions ||= []
      state.offlineAttendance ||= []
      for (const record of state.offlineAttendance) {
        if (record.status === 'PENDING') record.status = 'REGISTERED'
      }
      state.planNotices ||= []
      for (const plan of state.plans) {
        plan.owner_id ??= state.users.find((user) => user.roles.includes('ADMIN'))?.id || 1
        plan.responsible_user_id ??= plan.owner_id
        plan.remind_before_hours ??= 72
        plan.remind_every_hours ??= 24
        plan.push_results ??= true
      }
      state.positions.forEach((position) => (position.position_type ||= 'GENERAL'))
      if (!state.learningRequestVersion) {
        for (const [type, name] of [
          ['PROFESSIONAL', '专业岗'],
          ['MANAGEMENT', '管理岗'],
          ['GENERAL', '综合岗'],
        ]) {
          if (!state.positions.some((position) => position.position_type === type)) {
            state.positions.push({
              id: Math.max(0, ...state.positions.map((position) => position.id)) + 1,
              name,
              position_type: type,
            })
          }
        }
        if (!state.users.some((user) => user.username === 'zhao_manager')) {
          const manager = seed().users.find((user) => user.username === 'zhao_manager')
          manager.id = state.users.some((user) => user.id === manager.id)
            ? Math.max(0, ...state.users.map((user) => user.id)) + 1
            : manager.id
          manager.position_id = state.positions.find(
            (position) => position.position_type === 'MANAGEMENT',
          ).id
          state.users.push(manager)
        }
        state.learningRequestVersion = 1
      }
      if (!state.fixedPositionVersion) {
        const oldPositions = state.positions.map((position) => ({ ...position }))
        const canonical = []
        const mapping = new Map()
        let nextId = Math.max(0, ...oldPositions.map((position) => position.id)) + 1
        const typeOf = (position) =>
          POSITION_TYPES.find((type) => type.label === position.name)?.value ||
          (POSITION_TYPES.some((type) => type.value === position.position_type)
            ? position.position_type
            : 'GENERAL')
        for (const type of POSITION_TYPES) {
          const group = oldPositions
            .filter((position) => typeOf(position) === type.value)
            .sort((a, b) => a.id - b.id)
          const preferred = group.find((position) => position.name === type.label) || group[0]
          const position = {
            id: preferred?.id ?? nextId++,
            name: type.label,
            position_type: type.value,
          }
          canonical.push(position)
          group.forEach((old) => mapping.set(old.id, position))
        }
        for (const row of [...state.users, ...state.paths]) {
          if (mapping.has(row.position_id)) row.position_id = mapping.get(row.position_id).id
        }
        state.positionMigrationArchive = oldPositions.map((position) => ({
          old_id: position.id,
          old_name: position.name,
          old_position_type: position.position_type,
          new_id: mapping.get(position.id).id,
          new_name: mapping.get(position.id).name,
        }))
        state.positions = canonical.sort((a, b) => a.id - b.id)
        state.fixedPositionVersion = 1
      }
      return state
    } catch {
      return fresh()
    }
  }
  const save = (s) => storage.setItem(DEMO_KEY, JSON.stringify(s))
  const fail = (message, status = 409) => {
    const e = new Error(message)
    e.status = status
    throw e
  }
  function dispatch(path, { method = 'GET', body = {}, userId = 7 } = {}) {
    const s = read(),
      me = s.users.find((u) => u.id === Number(userId))
    if (!me || !me.active) fail('当前演示账号不可用', 401)
    const isAdmin = me.roles.includes('ADMIN'),
      id = Number(path.match(/\/(\d+)(?:\/|$)/)?.[1]),
      iso = () => new Date(now()).toISOString(),
      next = (list) => Math.max(0, ...list.map((x) => Number(x.id) || 0)) + 1
    const admin = () => {
      if (!isAdmin) fail('需要管理员权限', 403)
    }
    const managerOrAdmin = () => {
      if (!isAdmin && !me.roles.includes('MANAGER')) fail('需要部门负责人或管理员权限', 403)
    }
    const canManageUser = (actor, user) =>
      actor.roles.includes('ADMIN') ||
      (actor.roles.includes('MANAGER') && (actor.scopes || []).includes(user.department_id))
    const course = (c) => s.courses.find((x) => x.id === Number(c)) || fail('课程不存在', 404)
    const manage = (c) => {
      const c0 = course(c)
      if (!isAdmin && c0.owner_id !== me.id) fail('只能管理自己的课程', 403)
      return c0
    }
    const notice = (user, title, text) =>
      s.notifications.push({
        id: next(s.notifications),
        user_id: user,
        title,
        body: text,
        created_at: iso(),
        read_at: null,
      })
    const log = (action, target, detail) =>
      s.audit.push({
        id: next(s.audit),
        actor_id: me.id,
        action,
        target,
        detail,
        created_at: iso(),
      })
    const progress = (user, c) =>
      s.lessons
        .filter((l) => l.course_id === c)
        .map((l) => {
          const seg = s.segments.filter(
              (t) => t.user_id === user && t.lesson_id === l.id && t.valid !== false,
            ),
            covered = coverage(seg),
            effective = seg.reduce((sum, x) => sum + x.end - x.start, 0)
          return {
            ...l,
            effective_seconds: effective,
            covered_seconds: covered,
            completed:
              covered >= l.duration_seconds * l.coverage_threshold &&
              effective >= l.duration_seconds * l.time_threshold
                ? 1
                : 0,
          }
        })
    const enrolled = (u, c) => s.enrollments.find((e) => e.user_id === u && e.course_id === c)
    const done = (u, c) => !!enrolled(u, c)?.completed
    const grant = (u, c) => {
      if (!enrolled(u, c))
        s.enrollments.push({ user_id: u, course_id: c, completed: false, enrolled_at: iso() })
    }
    const idsFor = (ids, label, limit) => {
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > limit ||
        ids.some((value) => !Number.isSafeInteger(value) || value <= 0)
      )
        fail(`${label}编号不合法或数量超出限制`, 400)
      return [...new Set(ids)].sort((a, b) => a - b)
    }
    const requiredText = (text, label) => {
      if (typeof text !== 'string' || !text.trim() || text.length > 1000) {
        fail(`请填写${label}（1至1000字）`, 400)
      }
      return text.trim()
    }
    const organizationFields = (body) => {
      for (const [key, list] of [
        ['departmentId', s.departments],
        ['positionId', s.positions],
        ['gradeId', s.grades],
      ]) {
        if (body[key] != null && !list.some((row) => row.id === body[key])) {
          fail('所选部门、岗位或职级不存在', 400)
        }
      }
    }
    const learningTargets = (actor, userIds, courseIds, pathId = null) => {
      if (!actor?.active || !actor.roles.some((role) => ['ADMIN', 'MANAGER'].includes(role))) {
        fail('申请人已无加课申请权限', 403)
      }
      const users = userIds.map((userId) => {
        const user = s.users.find((row) => row.id === userId) || fail('员工不存在', 404)
        if (!user.active) fail('所选员工已停用', 409)
        if (!canManageUser(actor, user)) fail('所选员工不在授权部门范围内', 403)
        return user
      })
      const courses = courseIds.map((courseId) => {
        const row = course(courseId)
        if (row.status !== 'PUBLISHED') fail('只能分配已发布课程', 409)
        return row
      })
      if (pathId != null) {
        if (!Number.isSafeInteger(pathId) || pathId <= 0) fail('成长路线编号不合法', 400)
        const route = s.paths.find((row) => row.id === pathId) || fail('成长路线不存在', 404)
        if (!route.published) fail('成长路线尚未发布', 409)
        if (users.some((user) => !route.users.includes(user.id))) {
          fail('所选员工尚未分配该成长路线', 409)
        }
      }
      return { users, courses }
    }
    const userSummary = (user) => ({
      id: user.id,
      display_name: user.display_name,
      department_id: user.department_id,
      position_id: user.position_id,
      grade_id: user.grade_id,
      active: user.active,
    })
    const requestView = (request) => ({
      ...request,
      requester_name: s.users.find((user) => user.id === request.requester_id)?.display_name,
      reviewer_name: s.users.find((user) => user.id === request.reviewer_id)?.display_name || null,
      path_title: s.paths.find((route) => route.id === request.path_id)?.title || null,
      courses: request.course_ids.map((courseId) => ({
        id: courseId,
        title: course(courseId).title,
      })),
      users: request.user_ids.map((userId) =>
        userSummary(s.users.find((user) => user.id === userId)),
      ),
    })
    const grantTargets = (users, courses, reason) => {
      for (const user of users) {
        for (const row of courses) grant(user.id, row.id)
        notice(
          user.id,
          '新增个人学习课程',
          courses.map((row) => row.title).join('、') + '。' + reason,
        )
      }
    }
    const warning = (type, c, session, evidence, attemptId) => {
      const old = s.warnings.find(
        (w) =>
          w.user_id === me.id &&
          w.type === type &&
          w.attempt_id === attemptId &&
          w.status !== 'CLOSED' &&
          now() - Date.parse(w.created_at) < 300000,
      )
      if (old) {
        old.occurrences++
        old.updated_at = iso()
        return
      }
      const w = {
        id: next(s.warnings),
        user_id: me.id,
        course_id: c,
        session_id: session,
        attempt_id: attemptId,
        type,
        severity: 'HIGH',
        status: 'OPEN',
        evidence,
        occurrences: 1,
        created_at: iso(),
        updated_at: iso(),
        actions: [],
      }
      s.warnings.push(w)
      s.users
        .filter((u) => u.roles.includes('ADMIN'))
        .forEach((u) => notice(u.id, '学习异常预警 #' + w.id, type + '，请核实事件记录。'))
    }
    const ownAttempt = (a) => {
      const t = s.attempts.find((x) => x.id === a) || fail('考试记录不存在', 404)
      if (t.user_id !== me.id) fail('无权访问他人的考试', 403)
      return t
    }
    const finish = (a) => {
      if (a.status !== 'IN_PROGRESS') return
      const e = s.exams.find((x) => x.id === a.exam_id),
        p = s.papers.find((x) => x.id === e.paper_id)
      let score = 0,
        pending = false
      for (const q of p.items) {
        const ans = a.answers.find((x) => x.paper_question_id === q.id) || {
          paper_question_id: q.id,
          answer: '',
        }
        if (!a.answers.includes(ans)) a.answers.push(ans)
        if (q.snapshot.type === 'TEXT') {
          pending = true
          ans.score = null
        } else {
          ans.score =
            q.snapshot.type !== 'TEXT' && sameChoices(q.snapshot.answer, ans.answer) ? q.score : 0
          score += ans.score
        }
      }
      a.status = pending ? 'PENDING_GRADE' : 'GRADED'
      a.score = pending ? null : score
      a.passed = !pending && score >= e.pass_score
      a.submitted_at_ms = now()
    }
    // Settle timed-out attempts before determining what the learner may enter.
    for (const a of s.attempts) {
      if (a.user_id === me.id && a.status === 'IN_PROGRESS' && now() >= a.deadline_ms) finish(a)
    }
    const access = stageAccess(s, me.id)
    const ensureUnlocked = (courseId) => {
      const lock = access.courseLocks.get(courseId)
      if (lock) fail(lock.stage_lock, 403)
    }
    const courseTask = (c) => ({
      ...course(c), completed: done(me.id, c) ? 1 : 0, ...access.courseLocks.get(c),
    })
    const attemptView = (a) => {
      const e = s.exams.find((x) => x.id === a.exam_id),
        p = s.papers.find((x) => x.id === e.paper_id)
      return {
        attempt: { ...a, answers: undefined },
        exam: e,
        path_id: access.stages.get(e.stage_id)?.path_id,
        questions: p.items.map((q) => ({
          id: q.id,
          score: q.score,
          type: q.snapshot.type,
          stem: q.snapshot.stem,
          options: JSON.parse(q.snapshot.options_json),
        })),
        answers: a.answers.map(({ paper_question_id, answer, score, grading_feedback }) => {
          const awaiting = a.status === 'PENDING_GRADE' &&
            p.items.some(q => q.id === paper_question_id && q.snapshot.type === 'TEXT')
          return {
            paper_question_id, answer, score: awaiting ? null : score,
            grading_feedback: awaiting ? null : grading_feedback,
          }
        }),
      }
    }
    const featureContext = {
      s,
      me,
      isAdmin,
      now,
      iso,
      next,
      fail,
      admin,
      course,
      manage,
      enrolled,
      ensureUnlocked,
      progress,
      done,
      grant,
      notice,
      log,
      idsFor,
      requiredText,
      userSummary,
    }
    const content = createDemoContent(featureContext)
    const plans = createDemoPlans({ ...featureContext, content })
    const feature = content.dispatch(path, method, body)
    const handledFeature = feature.handled ? feature : plans.dispatch(path, method, body)
    if (handledFeature.handled) {
      save(s)
      return structuredClone(handledFeature.result)
    }
    let result
    if (path === '/me')
      result = {
        user: me,
        roles: me.roles,
        workspaces: [
          'LEARNING',
          'CONTENT_CREATION',
          ...(me.roles.includes('INSTRUCTOR') ? ['TEACHING'] : []),
          ...(me.roles.includes('MANAGER') ? ['TEAM'] : []),
          ...(isAdmin ? ['ADMINISTRATION'] : []),
        ],
      }
    else if (path === '/organization')
      result = {
        departments: s.departments,
        positions: s.positions,
        grades: s.grades,
        positionTypes: POSITION_TYPES.map((type) => ({ code: type.value, name: type.label })),
        roles: Object.entries(ROLE_LABELS).map(([code, name]) => ({ code, name })),
      }
    else if (path === '/learning-requests/options' && method === 'GET') {
      managerOrAdmin()
      const users = s.users.filter((user) => user.active && canManageUser(me, user))
      result = {
        users: users.map(userSummary),
        courses: s.courses
          .filter((row) => row.status === 'PUBLISHED')
          .map((row) => ({ id: row.id, title: row.title, category: row.category })),
        paths: s.paths
          .filter((route) => route.published && users.some((user) => route.users.includes(user.id)))
          .map((route) => ({
            id: route.id,
            title: route.title,
            user_ids: users.filter((user) => route.users.includes(user.id)).map((user) => user.id),
          })),
      }
    } else if (path === '/learning-requests' && method === 'GET') {
      managerOrAdmin()
      result = s.learningRequests
        .filter((request) => isAdmin || request.requester_id === me.id)
        .toReversed()
        .map(requestView)
    } else if (path === '/learning-requests' && method === 'POST') {
      managerOrAdmin()
      const userIds = idsFor(body.userIds, '员工', 1000)
      const courseIds = idsFor(body.courseIds, '课程', 100)
      const reason = requiredText(body.reason, '加课原因')
      learningTargets(me, userIds, courseIds, body.pathId ?? null)
      const request = {
        id: next(s.learningRequests),
        requester_id: me.id,
        path_id: body.pathId ?? null,
        user_ids: userIds,
        course_ids: courseIds,
        reason,
        status: 'PENDING',
        review_note: null,
        reviewer_id: null,
        created_at: iso(),
        reviewed_at: null,
      }
      s.learningRequests.push(request)
      s.users
        .filter((user) => user.active && user.roles.includes('ADMIN'))
        .forEach((user) => notice(user.id, '新的员工加课需求 #' + request.id, reason))
      log('LEARNING_REQUEST_CREATE', request.id, reason)
      result = requestView(request)
    } else if (/^\/learning-requests\/\d+\/review$/.test(path) && method === 'POST') {
      admin()
      const request = s.learningRequests.find((row) => row.id === id) || fail('加课需求不存在', 404)
      if (request.status !== 'PENDING') fail('加课需求已经处理，请刷新后查看', 409)
      if (typeof body.approve !== 'boolean') fail('请选择审批结果', 400)
      const note = requiredText(body.note, '处理意见')
      if (body.approve) {
        const requester = s.users.find((user) => user.id === request.requester_id)
        const targets = learningTargets(
          requester,
          request.user_ids,
          request.course_ids,
          request.path_id,
        )
        grantTargets(targets.users, targets.courses, note)
      }
      Object.assign(request, {
        status: body.approve ? 'APPROVED' : 'REJECTED',
        reviewer_id: me.id,
        review_note: note,
        reviewed_at: iso(),
      })
      notice(request.requester_id, '加课需求已处理 #' + id, request.status + '：' + note)
      log(body.approve ? 'LEARNING_REQUEST_APPROVE' : 'LEARNING_REQUEST_REJECT', id, note)
      result = requestView(request)
    } else if (path === '/admin/course-grants' && method === 'POST') {
      admin()
      const userIds = idsFor(body.userIds, '员工', 1000)
      const courseIds = idsFor(body.courseIds, '课程', 100)
      const reason = requiredText(body.reason, '授权原因')
      const targets = learningTargets(me, userIds, courseIds)
      grantTargets(targets.users, targets.courses, reason)
      log('COURSE_GRANT', userIds.join(','), JSON.stringify({ courseIds, reason }))
      result = { user_count: userIds.length, course_count: courseIds.length }
    } else if (/^\/courses\/\d+\/join$/.test(path) && method === 'POST') {
      const c=course(id)
      ensureUnlocked(id)
      if (!c.elective || c.status!=='PUBLISHED') fail('这门课未开放自主选修',403)
      if (!enrolled(me.id,id)) {
        grant(me.id,id)
        log('ELECTIVE_JOIN',id,c.title)
      }
      result = enrolled(me.id,id)
    } else if (path === '/courses' && method === 'GET')
      result = s.courses.filter(
        (c) => c.status === 'PUBLISHED' && (isAdmin || enrolled(me.id, c.id)),
      )
    else if (path === '/courses' && method === 'POST') {
      result = { ...body, id: next(s.courses), owner_id: me.id, status: 'DRAFT', tone: 'craft' }
      s.courses.push(result)
      log('COURSE_CREATE', result.id, body.title)
    } else if (path === '/teaching/courses') result = s.courses.filter((c) => c.owner_id === me.id)
    else if (path === '/admin/courses/pending') {
      admin()
      result = s.courses.filter((c) => c.status === 'PENDING')
    } else if (/^\/admin\/courses\/\d+\/review$/.test(path)) {
      admin()
      const c = course(id)
      if (c.owner_id === me.id) fail('不能审核自己的课程')
      if (c.status !== 'PENDING') fail('课程不处于待审核状态')
      if (body.approve && c.revises) approveRevision(s, c, me)
      c.status = body.approve ? 'PUBLISHED' : 'REJECTED'
      c.review_note = body.note
      s.reviews.push({
        id: next(s.reviews),
        course_id: id,
        actor_id: me.id,
        action: body.approve ? 'APPROVE' : 'REJECT',
        note: body.note,
        created_at: iso(),
      })
      if (body.approve) {
        const u = s.users.find((u) => u.id === c.owner_id)
        if (!u.roles.includes('INSTRUCTOR')) u.roles.push('INSTRUCTOR')
      }
      notice(c.owner_id, body.approve ? '课程审核通过' : '课程审核驳回', body.note)
      log('COURSE_REVIEW', id, body.note)
    } else if (/^\/courses\/\d+$/.test(path)) {
      const c = course(id)
      if (method === 'PUT') {
        manage(id)
        if (!['DRAFT', 'REJECTED'].includes(c.status)) fail('已发布课程不可编辑')
        Object.assign(c, body, { status: 'DRAFT' })
        result = c
      } else {
        if (!isAdmin && c.owner_id !== me.id) ensureUnlocked(id)
        if (c.status==='ARCHIVED' && !isAdmin) fail('课程已归档',403)
        if (!isAdmin && c.owner_id !== me.id && !(c.status === 'PUBLISHED' && enrolled(me.id, id)))
          fail('课程未分配或尚未发布', 403)
        result = {
          course: c,
          lessons: s.lessons.filter((l) => l.course_id === id),
          materials: content.materialsFor(id),
        }
      }
    } else if (/^\/courses\/\d+\/lessons$/.test(path)) {
      const c = manage(id)
      if (!['DRAFT', 'REJECTED'].includes(c.status)) fail('仅草稿可编辑')
      result = {
        id: next(s.lessons),
        course_id: id,
        title: body.title,
        sort_order: body.sortOrder,
        duration_seconds: body.durationSeconds,
        video_asset_id: body.videoAssetId,
        coverage_threshold: body.coverageThreshold,
        time_threshold: body.timeThreshold,
      }
      s.lessons.push(result)
    } else if (/^\/courses\/\d+\/archive$/.test(path)) {
      manage(id).status = 'ARCHIVED'
    } else if (/^\/courses\/\d+\/reviews$/.test(path)) {
      manage(id)
      result = s.reviews.filter((r) => r.course_id === id)
    } else if (path === '/learning/courses')
      result = s.enrollments
        .filter((e) => e.user_id === me.id && course(e.course_id).status==='PUBLISHED')
        .map((e) => ({ ...course(e.course_id), ...e, id: e.course_id, ...access.courseLocks.get(e.course_id) }))
    else if (/^\/courses\/\d+\/progress$/.test(path)) {
      if (!enrolled(me.id, id)) fail('课程未分配', 403)
      ensureUnlocked(id)
      result = progress(me.id, id)
    } else if (/^\/courses\/\d+\/learners$/.test(path)) {
      manage(id)
      result = s.enrollments
        .filter((e) => e.course_id === id)
        .map((e) => ({
          ...s.users.find((u) => u.id === e.user_id),
          password: undefined,
          ...e,
          effective_seconds: progress(e.user_id, id).reduce(
            (sum, p) => sum + p.effective_seconds,
            0,
          ),
        }))
    } else if (/^\/lessons\/\d+\/sessions$/.test(path)) {
      const l = s.lessons.find((l) => l.id === id) || fail('章节不存在', 404)
      if (!enrolled(me.id, l.course_id) || course(l.course_id).status !== 'PUBLISHED')
        fail('无权学习此课程', 403)
      ensureUnlocked(l.course_id)
      const prior = s.sessions.find(
        (t) => t.user_id === me.id && t.active && now() - t.last < 30000,
      )
      if (prior) {
        warning('MULTI_PLAY', l.course_id, prior.id, '演示：尝试同时开启第二个播放会话')
        result = { conflict: true, message: '已有视频正在学习，请先关闭原播放会话' }
      } else {
        const session = {
          id: 's' + now() + Math.random().toString(36).slice(2),
          user_id: me.id,
          lesson_id: id,
          last: now(),
          seq: 0,
          position: 0,
          playing: false,
          active: true,
        }
        s.sessions.filter((t) => t.user_id === me.id).forEach((t) => (t.active = false))
        s.sessions.push(session)
        result = { sessionId: session.id, nextSeq: 1 }
      }
    } else if (/^\/learning\/sessions\/[^/]+\/events$/.test(path)) {
      const sid = path.split('/')[3],
        t = s.sessions.find((t) => t.id === sid && t.user_id === me.id) || fail('会话不存在', 404),
        l = s.lessons.find((l) => l.id === t.lesson_id),
        old = s.events.find((e) => e.session === sid && e.seq === body.seq)
      ensureUnlocked(l.course_id)
      if (old) result = { duplicate: true, event: old }
      else {
        if (!t.active) fail('会话已失效')
        if (body.seq !== t.seq + 1) fail('事件序号不连续')
        const seconds = credit({
          playing: t.playing,
          previous: t.position,
          position: body.position,
          elapsed: now() - t.last,
          visible: body.visible,
          rate: body.rate,
          event: body.event,
        })
        if (seconds > 0)
          s.segments.push({
            user_id: me.id,
            lesson_id: l.id,
            session: sid,
            start: t.position,
            end: t.position + seconds,
            valid: true,
          })
        const type =
          body.event === 'SEEK' && body.position > t.position ? 'FORWARD_SEEK' : body.event
        s.events.push({
          session: sid,
          seq: body.seq,
          type,
          position: body.position,
          time: now(),
          accepted: seconds,
        })
        if (
          type === 'FORWARD_SEEK' &&
          s.events.filter((e) => e.session === sid && e.type === type && now() - e.time < 60000)
            .length >= 3
        )
          warning('FREQUENT_SEEK', l.course_id, sid, '演示：60秒内至少3次向前跳播，原始事件已保留')
        Object.assign(t, {
          seq: body.seq,
          position: body.position,
          last: now(),
          playing: body.visible && body.rate === 1 && ['PLAY', 'HEARTBEAT'].includes(body.event),
          active: body.event !== 'END',
        })
        const p = progress(me.id, l.course_id)
        content.status(l.course_id, me.id, true)
        result = {
          acceptedSeconds: seconds,
          nextSeq: body.seq + 1,
          lessons: p,
          message: seconds ? '有效播放' : '当前区间不计时',
        }
      }
    } else if (path === '/learning/stop')
      s.sessions.filter((t) => t.user_id === me.id).forEach((t) => (t.active = false))
    else if (path === '/plans' && method === 'GET')
      result = s.plans.filter((p) => isAdmin || p.userIds.includes(me.id))
    else if (/^\/plans\/\d+\/publish$/.test(path)) {
      admin()
      const p = s.plans.find((p) => p.id === id) || fail('计划不存在', 404)
      p.status = 'PUBLISHED'
      p.userIds.forEach((u) => {
        p.courseIds.forEach((c) => grant(u, c))
        p.examIds.forEach((eid) => {
          const e = s.exams.find((e) => e.id === eid)
          if (!e.userIds.includes(u)) e.userIds.push(u)
        })
        notice(u, '培训计划已发布', p.title)
      })
    } else if (/^\/plans\/\d+$/.test(path)) {
      const p = s.plans.find((p) => p.id === id) || fail('计划不存在', 404)
      if (!isAdmin && !p.userIds.includes(me.id)) fail('无权查看', 403)
      result = {
        plan: p,
        progress: p.courseIds.map(courseTask),
        exams: p.examIds.map((e) => ({
          ...s.exams.find((x) => x.id === e),
          passed: s.attempts.some((a) => a.exam_id === e && a.user_id === me.id && a.passed)
            ? 1
            : 0,
        })),
      }
    } else if (path === '/paths' && method === 'GET')
      result = s.paths
        .filter((p) => isAdmin || p.users.includes(me.id))
        .map((p) => departmentScopeView(p, s.departments))
    else if (path === '/paths' && method === 'POST') {
      admin()
      const scope = normalizeDepartmentScope(body.allDepartments, body.departmentIds, s.departments)
      result = {
        id: next(s.paths),
        title: body.title,
        position_id: body.positionId ?? null,
        grade_id: body.gradeId ?? null,
        ...scope,
        stages: [],
        users: [],
        published: false,
      }
      s.paths.push(result)
    } else if (/^\/paths\/\d+\/stages$/.test(path)) {
      admin()
      const p = s.paths.find((p) => p.id === id)
      if (!p || p.published) fail('已发布路线不可编辑')
      p.stages.push({
        ...body,
        id: next(s.paths.flatMap((p) => p.stages)),
        sort_order: body.sortOrder,
      })
    } else if (/^\/paths\/\d+\/publish$/.test(path)) {
      admin()
      const p = s.paths.find((p) => p.id === id)
      if (!p?.stages.length) fail('请先配置阶段')
      p.published = true
    } else if (/^\/paths\/\d+\/assign$/.test(path)) {
      admin()
      const p = s.paths.find((p) => p.id === id)
      if (!p?.published) fail('路线未发布')
      if (
        !s.departments.some((department) => department.id === body.departmentId) ||
        !s.positions.some((position) => position.id === body.positionId)
      )
        fail('请选择有效的部门和岗位', 400)
      const ids = idsFor(body.userIds, '员工', 1000)
      const members = ids.map(
        (userId) => s.users.find((user) => user.id === userId) || fail('员工不存在', 404),
      )
      if (members.some((user) => !userMatchesDepartmentScope(user, p))) {
        fail('所选员工不在路线适用部门范围内', 400)
      }
      if (members.some((user) => !user.active)) fail('所选员工已停用', 409)
      if (p.position_id != null && members.some((user) => user.position_id !== p.position_id)) {
        fail('所选员工不在路线适用岗位范围内', 400)
      }
      if (
        members.some(
          (user) =>
            user.department_id !== body.departmentId || user.position_id !== body.positionId,
        )
      )
        fail('所选员工与选定部门或岗位不一致', 400)
      p.users = [...new Set([...p.users, ...ids])]
      ids.forEach((u) => p.stages.forEach((t) => t.courseIds.forEach((c) => grant(u, c))))
    } else if (/^\/paths\/\d+$/.test(path)) {
      const p = s.paths.find((p) => p.id === id) || fail('路线不存在', 404)
      if (!isAdmin && !p.users.includes(me.id)) fail('无权访问', 403)
      result = {
        path: departmentScopeView(p, s.departments),
        stages: orderedStages(p).map(t => {
          const row = access.stages.get(t.id)
          if (!row && !isAdmin) fail('路线尚未发布', 403)
          return {
            ...row,
            stage: t,
            courses: t.courseIds.map(courseTask),
            exams: isAdmin ? s.exams.filter(e => e.stage_id === t.id) : row.exams,
          }
        }),
      }
    } else if (/^\/paths\/\d+\/certificate$/.test(path)) {
      const p = s.paths.find((p) => p.id === id)
      if (!p?.stages.length || !p.stages.every(t => access.stages.get(t.id)?.passed))
        fail('尚未满足全部通关要求')
      if (!s.certificates.some((c) => c.user_id === me.id && c.path_id === id))
        s.certificates.push({
          id: 'XR-' + now(),
          user_id: me.id,
          path_id: id,
          title: p.title,
          status: 'VALID',
          issued_at: iso(),
        })
    } else if (path === '/certificates') result = s.certificates.filter((c) => c.user_id === me.id)
    else if (path === '/exams' && method === 'GET')
      result = s.exams
        .filter((e) => e.userIds.includes(me.id))
        .map((e) => {
          const history = s.attempts.filter(a => a.exam_id === e.id && a.user_id === me.id)
          const attempts = history.map(({ answers, events, ...summary }) => summary)
          const prerequisites = e.courseIds.map(courseTask)
          const stage_lock = access.examLock(e)
          let zone = stage_lock || prerequisites.some(c => !c.completed) ? 'LEARNING_REQUIRED' : 'READY'
          if (attempts.some(a => a.status === 'IN_PROGRESS')) zone = 'IN_PROGRESS'
          else if (attempts.some(a => a.passed)) zone = 'COMPLETED'
          else if (attempts.some(a => a.status === 'PENDING_GRADE')) zone = 'PENDING_GRADE'
          else if (attempts.length && zone === 'READY') zone = 'RETAKE'
          const path_id = access.stages.get(e.stage_id)?.path_id ||
            prerequisites.find(c => c.stage_lock)?.locked_path_id
          return { exam: e, attempts, prerequisites, zone, stage_lock, path_id }
        })
    else if (path === '/exams' && method === 'POST') {
      const p = s.papers.find((p) => p.id === body.paperId) || fail('试卷不存在')
      if (!isAdmin && p.owner_id !== me.id) fail('无权管理此试卷', 403)
      if (!p.published) fail('请先发布试卷')
      idsFor(body.prerequisiteCourseIds, '课程', 100)
      const members = idsFor(body.userIds, '员工', 1000)
      const courses = [...new Set(body.prerequisiteCourseIds)]
      for (const c of courses) manage(c)
      if (p.items.some(q => !courses.includes(q.snapshot.course_id))) fail('前置课程须覆盖试卷关联课程', 400)
      if (members.some(user => !s.users.some(u => u.id === user && u.active)))
        fail('请选择有效的参试人员', 400)
      if (body.stageId != null) {
        admin()
        const path = s.paths.find(row => row.stages.some(t => t.id === body.stageId))
        if (!path) fail('关联阶段不存在', 404)
        if (path.published) fail('已发布路线不能新增阶段考试')
      }
      if (!(Date.parse(body.startAt) < Date.parse(body.endAt)) ||
          !Number.isInteger(body.durationMinutes) || body.durationMinutes < 1 || body.durationMinutes > 480)
        fail('考试时间不正确', 400)
      if (!Number.isInteger(body.passScore) || body.passScore < 1 ||
          body.passScore > p.items.reduce((sum, item) => sum + item.score, 0))
        fail('请核对考试合格分数', 400)
      result = {
        title: requiredText(body.title, '考试名称'),
        id: next(s.exams),
        paper_id: body.paperId,
        owner_id: me.id,
        stage_id: body.stageId,
        courseIds: courses,
        userIds: members,
        duration_minutes: body.durationMinutes,
        pass_score: body.passScore,
        start_at: body.startAt,
        end_at: body.endAt,
      }
      s.exams.push(result)
    } else if (/^\/exams\/\d+\/start$/.test(path)) {
      const e = s.exams.find((e) => e.id === id) || fail('考试不存在', 404)
      if (!e.userIds.includes(me.id)) fail('不在考试名单中', 403)
      if (!e.courseIds.every((c) => done(me.id, c))) fail('请先完成前置课程')
      if (now() < Date.parse(e.start_at) || now() >= Date.parse(e.end_at))
        fail('不在考试开放时间内')
      const stageLock = access.examLock(e)
      if (stageLock) fail(stageLock, 403)
      const as = s.attempts.filter((a) => a.user_id === me.id && a.exam_id === id)
      let a = as.find((a) => a.status === 'IN_PROGRESS')
      if (!a) {
        if (as.some((a) => a.passed)) fail('考试已经通过')
        if (as.some((a) => a.status === 'PENDING_GRADE')) fail('请等待阅卷')
        a = {
          id: 'a' + now() + '-' + (s.attempts.length + 1),
          exam_id: id,
          user_id: me.id,
          attempt_no: as.length + 1,
          status: 'IN_PROGRESS',
          started_at_ms: now(),
          deadline_ms: Math.min(now() + e.duration_minutes * 60000, Date.parse(e.end_at)),
          answers: [],
          passed: false,
        }
        s.attempts.push(a)
      }
      result = attemptView(a)
    } else if (/^\/attempts\/[^/]+(?:\/answers|\/submit|\/events)?$/.test(path)) {
      const a = ownAttempt(path.split('/')[2])
      if (path.endsWith('/answers')) {
        if (a.status !== 'IN_PROGRESS' || now() >= a.deadline_ms) fail('考试已结束')
        const e = s.exams.find((e) => e.id === a.exam_id),
          p = s.papers.find((p) => p.id === e.paper_id)
        if (!p.items.some((q) => q.id === body.questionId)) fail('题目不属于此试卷')
        let ans = a.answers.find((x) => x.paper_question_id === body.questionId)
        if (!ans) {
          ans = { paper_question_id: body.questionId }
          a.answers.push(ans)
        }
        ans.answer = body.answer
      } else if (path.endsWith('/events')) {
        a.events = a.events || []
        if (a.status !== 'IN_PROGRESS' || now() >= a.deadline_ms) fail('考试已结束')
        if (!['BLUR','FOCUS'].includes(body.event)) fail('不支持的考试事件',400)
        if (a.events.at(-1)?.type !== body.event) {
          a.events.push({ type: body.event, time: now() })
          if (body.event === 'BLUR' && a.events.filter(x=>x.type==='BLUR').length===3) {
            const exam=s.exams.find(e=>e.id===a.exam_id)
            warning('EXAM_SWITCH',null,null,exam.title+' · 第 '+a.attempt_no+' 次作答出现 3 次离屏，请复核。',a.id)
          }
        }
      } else {
        if (path.endsWith('/submit') || now() >= a.deadline_ms) finish(a)
        result = attemptView(a)
      }
    } else if (/^\/courses\/\d+\/questions$/.test(path)) {
      manage(id)
      result = s.questions.filter((q) => q.course_id === id)
    } else if (path === '/questions') {
      manage(body.courseId)
      result = {
        ...body,
        id: next(s.questions),
        course_id: body.courseId,
        owner_id: me.id,
        options_json: JSON.stringify(body.options),
        status: 'APPROVED',
      }
      s.questions.push(result)
    } else if (/^\/questions\/\d+\/approve$/.test(path)) {
      const q = s.questions.find((q) => q.id === id) || fail('题目不存在')
      manage(q.course_id)
      q.status = 'APPROVED'
    } else if (path === '/papers' && method === 'GET')
      result = s.papers.filter((p) => isAdmin || p.owner_id === me.id)
    else if (path === '/papers' && method === 'POST') {
      const items = body.questionIds.map((qid, i) => {
        const q = s.questions.find((q) => q.id === qid) || fail('题目不存在')
        manage(q.course_id)
        if (q.status !== 'APPROVED') fail('题目需先审核')
        return {
          id: now() + i,
          question_id: qid,
          score: body.scores[i],
          snapshot: structuredClone(q),
        }
      })
      result = { id: next(s.papers), title: body.title, owner_id: me.id, published: false, items }
      s.papers.push(result)
    } else if (/^\/papers\/\d+\/publish$/.test(path)) {
      const p = s.papers.find((p) => p.id === id) || fail('试卷不存在')
      if (!isAdmin && p.owner_id !== me.id) fail('无权管理此试卷', 403)
      p.published = true
    } else if (path === '/teaching/exams')
      result = s.exams.filter((e) => isAdmin || e.owner_id === me.id)
    else if (path === '/warnings')
      result = s.warnings.filter((w) => isAdmin || w.user_id === me.id).toReversed()
    else if (/^\/warnings\/\d+(?:\/actions|\/invalidate-session)?$/.test(path)) {
      const w = s.warnings.find((w) => w.id === id) || fail('预警不存在', 404)
      if (!isAdmin && w.user_id !== me.id) fail('无权查看', 403)
      if (method === 'GET') result = { warning: w, actions: w.actions }
      else if (path.endsWith('invalidate-session')) {
        admin()
        if (w.status !== 'INVESTIGATING' || !w.session_id) fail('仅核实中且具有关联会话时可调整')
        const before = s.segments.filter(
          (x) => x.session === w.session_id && x.valid !== false,
        ).length
        s.segments.filter((x) => x.session === w.session_id).forEach((x) => (x.valid = false))
        s.enrollments
          .filter((e) => e.user_id === w.user_id && e.course_id === w.course_id)
          .forEach(
            (e) => (e.completed = progress(w.user_id, w.course_id).every((p) => p.completed)),
          )
        w.actions.push({
          actor_id: me.id,
          action: 'INVALIDATE_SESSION',
          note: body.note + '；失效区间数：' + before,
          before_state: w.status,
          after_state: w.status,
          created_at: iso(),
        })
      } else {
        const before = w.status
        let after
        const action = body.action
        if (action === 'APPEAL') {
          if (w.user_id !== me.id || before !== 'CLOSED') fail('只能申诉本人的已关闭预警')
          after = 'INVESTIGATING'
        } else {
          admin()
          if (action === 'INVESTIGATE' && before === 'OPEN') after = 'INVESTIGATING'
          if (['WARN', 'RELEARN', 'FALSE_POSITIVE'].includes(action) && before === 'INVESTIGATING')
            after = 'REVIEW'
          if (action === 'CLOSE' && before === 'REVIEW') {
            if (w.handler_id === me.id) fail('须由另一名管理员复核关闭')
            after = 'CLOSED'
          }
          if (action === 'REOPEN' && before === 'CLOSED') after = 'INVESTIGATING'
        }
        if (!after) fail('当前状态不支持此操作')
        w.actions.push({
          actor_id: me.id,
          action,
          note: body.note,
          before_state: before,
          after_state: after,
          created_at: iso(),
        })
        Object.assign(w, { status: after, handler_id: me.id, updated_at: iso() })
        notice(w.user_id, '预警处理更新', body.note)
        log('WARNING_' + action, id, body.note)
      }
    } else if (path === '/notifications')
      result = s.notifications.filter((n) => n.user_id === me.id).toReversed()
    else if (/^\/notifications\/\d+\/read$/.test(path)) {
      const n =
        s.notifications.find((n) => n.id === id && n.user_id === me.id) || fail('消息不存在', 404)
      n.read_at = iso()
    } else if (/^\/admin\/(departments|positions|grades)$/.test(path) && method === 'POST') {
      admin()
      if (path === '/admin/positions')
        fail('岗位固定为专业岗、管理岗、综合岗，不支持新增或修改', 409)
      const list = s[path.split('/')[2]]
      result = { ...body, id: next(list) }
      list.push(result)
    } else if (/^\/admin\/positions\/\d+$/.test(path) && method === 'PUT') {
      admin()
      fail('岗位固定为专业岗、管理岗、综合岗，不支持新增或修改', 409)
    } else if (/^\/admin\/users\/\d+\/manager-scope\/\d+$/.test(path) && method === 'DELETE') {
      admin()
      const user = s.users.find((row) => row.id === id) || fail('员工不存在', 404)
      const departmentId = Number(path.split('/').at(-1))
      user.scopes = (user.scopes || []).filter((scope) => scope !== departmentId)
      log('MANAGER_SCOPE_REVOKE', id, String(departmentId))
    } else if (/^\/admin\/users\/\d+\/manager-scope$/.test(path)) {
      admin()
      const u = s.users.find((u) => u.id === id) || fail('员工不存在')
      if (!u.roles.includes('MANAGER')) fail('请先授予部门负责人角色')
      if (!s.departments.some((department) => department.id === body.departmentId)) {
        fail('部门不存在', 400)
      }
      u.scopes = [...new Set([...(u.scopes || []), body.departmentId])]
      log('MANAGER_SCOPE', id, String(body.departmentId))
    } else if (/^\/admin\/users\/\d+$/.test(path) && method === 'PUT') {
      admin()
      const user = s.users.find((row) => row.id === id) || fail('员工不存在', 404)
      organizationFields(body)
      if (
        typeof body.displayName !== 'string' ||
        !body.displayName.trim() ||
        body.displayName.length > 100
      ) {
        fail('请填写员工姓名（1至100字）', 400)
      }
      Object.assign(user, {
        display_name: requiredText(body.displayName, '员工姓名'),
        department_id: body.departmentId ?? null,
        position_id: body.positionId ?? null,
        grade_id: body.gradeId ?? null,
      })
      log('USER_PROFILE', id, '更新员工部门岗位职级')
    } else if (path === '/admin/users' && method === 'GET') {
      admin()
      result = s.users.map((user) => ({ ...user, manager_department_ids: user.scopes || [] }))
    } else if (path === '/admin/users' && method === 'POST') {
      admin()
      if (s.users.some((u) => u.username === body.username)) fail('账号已存在')
      organizationFields(body)
      result = {
        ...body,
        id: next(s.users),
        display_name: body.displayName,
        department_id: body.departmentId,
        position_id: body.positionId,
        grade_id: body.gradeId,
        roles: ['EMPLOYEE'],
        active: true,
      }
      delete result.password
      s.users.push(result)
    } else if (/^\/admin\/users\/\d+\/(roles|active)$/.test(path)) {
      admin()
      if (id === me.id) fail('不能修改自己的管理权限或停用本人')
      const u = s.users.find((u) => u.id === id) || fail('员工不存在')
      if (path.endsWith('active')) u.active = body.active
      else {
        if (!['ADMIN', 'MANAGER', 'INSTRUCTOR'].includes(body.role)) fail('角色不合法', 400)
        if (body.enabled) u.roles = [...new Set([...u.roles, body.role])]
        else u.roles = u.roles.filter((r) => r !== body.role)
      }
      log('USER_CHANGE', id, JSON.stringify(body))
    } else if (path === '/admin/audits') {
      admin()
      result = s.audit.toReversed()
    } else if (path === '/dashboards/personal') {
      const es = s.enrollments.filter((e) => e.user_id === me.id)
      result = {
        summary: {
          assigned_courses: es.length,
          completed_courses: es.filter((e) => e.completed).length,
          effective_seconds: s.segments
            .filter((x) => x.user_id === me.id && x.valid !== false)
            .reduce((sum, x) => sum + x.end - x.start, 0),
          passed_attempts: s.attempts.filter((a) => a.user_id === me.id && a.passed).length,
        },
        courses: es.map((e) => ({ ...course(e.course_id), ...e, id: e.course_id, ...access.courseLocks.get(e.course_id) })),
      }
    } else if (path === '/dashboards/teaching')
      result = s.courses
        .filter((c) => c.owner_id === me.id)
        .map((c) => ({
          ...c,
          learner_count: s.enrollments.filter((e) => e.course_id === c.id).length,
          completed_count: s.enrollments.filter((e) => e.course_id === c.id && e.completed).length,
        }))
    else if (path === '/dashboards/company' || path.startsWith('/dashboards/company/details')) {
      managerOrAdmin()
      const visibleUsers = s.users.filter((user) => canManageUser(me, user)).map((user) => user.id)
      const details = s.enrollments
        .filter((e) => visibleUsers.includes(e.user_id))
        .map((e) => ({
          ...s.users.find((u) => u.id === e.user_id),
          ...course(e.course_id),
          ...e,
          id: e.user_id,
        }))
      result = path.includes('details')
        ? details
        : {
            summary: {
              assigned_tasks: details.length,
              completed_tasks: details.filter((e) => e.completed).length,
              learner_count: new Set(details.map((e) => e.user_id)).size,
            },
            details,
            departments: s.departments
              .filter((d) => isAdmin || (me.scopes || []).includes(d.id))
              .map((d) => ({
                ...d,
                assigned_tasks: details.filter((x) => x.department_id === d.id).length,
                completed_tasks: details.filter((x) => x.department_id === d.id && x.completed)
                  .length,
              })),
            plans: s.plans
              .filter((p) => p.status === 'PUBLISHED')
              .map((p) => ({
                ...p,
                userIds: p.userIds.filter((user) => visibleUsers.includes(user)),
              }))
              .filter((p) => p.userIds.length)
              .map((p) => ({
                ...p,
                expected_people: p.userIds.length,
                completed_people: p.userIds.filter(
                  (u) =>
                    (p.mode === '线下' || p.courseIds.every((c) => done(u, c))) &&
                    (!p.requiredSessionId || s.offlineAttendance.some(r=>r.session_id===p.requiredSessionId && r.user_id===u && r.status==='PRESENT')) &&
                    p.examIds.every((e) =>
                      s.attempts.some((a) => a.exam_id === e && a.user_id === u && a.passed),
                    ),
                ).length,
              })),
            updatedAt: iso(),
          }
    } else if (path === '/learning/wrong-answers')
      result = s.attempts
        .filter(
          (a) =>
            a.user_id === me.id &&
            a.status === 'GRADED' &&
            Date.parse(s.exams.find((e) => e.id === a.exam_id).end_at) < now(),
        )
        .flatMap((a) =>
          a.answers
            .filter((x) => x.score === 0)
            .map((x) => ({
              answer: x.answer,
              ...s.papers.flatMap((p) => p.items).find((q) => q.id === x.paper_question_id)
                ?.snapshot,
            })),
        )
    else if (/^\/courses\/\d+\/ai\/ask$/.test(path)) {
      if (!enrolled(me.id, id)) fail('课程未分配', 403)
      ensureUnlocked(id)
      if (s.attempts.some((a) => a.user_id === me.id && a.status === 'IN_PROGRESS'))
        fail('正式考试期间暂停课程答疑')
      const m = s.materials.find((m) => m.course_id === id)
      result = {
        answer:
          '【演示回答，未调用大模型】\n' +
          m.content +
          '\n请结合实际岗位制度执行。接入后端并配置模型后，将根据你的问题生成回答。',
        citations: [{ id: m.id, title: m.title }],
      }
    } else if (/^\/courses\/\d+\/ai\/question-drafts$/.test(path)) {
      manage(id)
      result = Array.from({ length: body.count }, (_, i) => ({
        id: next(s.questions) + i,
        course_id: id,
        owner_id: me.id,
        type: 'SINGLE',
        stem: '【演示草稿】发现工作流程异常时应采取什么行动？',
        options_json: JSON.stringify({ A: '停止并报告', B: '忽略异常继续工作' }),
        answer: 'A',
        explanation: '示例题目仅演示审核流程，请根据正式课程核验。',
        status: 'DRAFT',
        source: 'AI',
      }))
      s.questions.push(...result)
    } else if (/^\/courses\/\d+\/coursework$/.test(path)) {
      const c = course(id),
        teacher = isAdmin || c.owner_id === me.id
      if (!teacher) ensureUnlocked(id)
      if (!teacher && !enrolled(me.id, id)) fail('课程未分配', 403)
      result = {
        assignments: s.assignments.filter((a) => a.course_id === id),
        submissions: s.submissions.filter(
          (a) =>
            s.assignments.some((t) => t.id === a.assignment_id && t.course_id === id) &&
            (teacher || a.user_id === me.id),
        ),
      }
    } else if (/^\/courses\/\d+\/assignments$/.test(path)) {
      manage(id)
      result = { id: next(s.assignments), course_id: id, ...body }
      s.assignments.push(result)
    } else if (/^\/assignments\/\d+\/submissions$/.test(path)) {
      const a = s.assignments.find((a) => a.id === id) || fail('作业不存在')
      if (!enrolled(me.id, a.course_id)) fail('课程未分配', 403)
      ensureUnlocked(a.course_id)
      let sub = s.submissions.find((x) => x.assignment_id === id && x.user_id === me.id)
      if (!sub) {
        sub = { id: next(s.submissions), assignment_id: id, user_id: me.id }
        s.submissions.push(sub)
      }
      Object.assign(sub, body, { score: null, feedback: null })
    } else if (/^\/submissions\/\d+\/grade$/.test(path)) {
      const sub = s.submissions.find((x) => x.id === id) || fail('提交不存在')
      manage(s.assignments.find((a) => a.id === sub.assignment_id).course_id)
      if (sub.user_id === me.id) fail('不能给自己评分')
      Object.assign(sub, body, { graded_at: iso() })
    } else if (/^\/courses\/\d+\/feedback$/.test(path)) {
      if (method === 'GET') {
        manage(id)
        result = s.feedback.filter((f) => f.course_id === id)
      } else {
        ensureUnlocked(id)
        if (!done(me.id, id)) fail('完成课程后可评价')
        s.feedback = s.feedback.filter((f) => !(f.course_id === id && f.user_id === me.id))
        s.feedback.push({ ...body, course_id: id, user_id: me.id })
      }
    } else fail('此操作请切换到后端模式并接入服务', 501)
    save(s)
    return structuredClone(result)
  }
  return {
    dispatch,
    reset() {
      save(fresh())
    },
    read,
    save,
  }
}
