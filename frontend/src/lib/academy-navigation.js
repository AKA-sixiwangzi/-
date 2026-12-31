// Visible destinations and their search vocabulary share the same role filter.
function item(to, icon, label, hint, keywords = '', shortcuts = []) {
  return { to, icon, label, hint, keywords, shortcuts }
}

export function navigationGroups(roles) {
  const admin = roles.includes('ADMIN')
  const instructor = admin || roles.includes('INSTRUCTOR')
  const manager = !admin && roles.includes('MANAGER')
  const groups = []
  if (admin) {
    groups.push({
      name: '培训管理', icon: 'building', work: true, items: [
        item('/company', 'chart', '公司培训看板', '查看全员进度与达成率', '统计 报表 导出学习记录 数据看板'),
        item('/manage/plans', 'calendar', '计划管理与评审', '审核培训计划与参训名单', '审批 培训计划管理'),
        item('/manage/paths', 'route', '成长路线管理', '编排阶段，发布后分配员工', '岗位路线 学习路线 路线成员 草稿'),
        item('/users', 'users', '组织与人员', '添加员工、批量建号与分配角色', '人员管理 组织架构 导入账号 新建员工 工号 部门 权限'),
        item('/faculty?tab=teacher', 'trend', '内训师得分', '查看全体讲师的授课评价', '讲师得分 讲师评分 师资评分 内训师评分'),
        item('/warnings', 'warning', '预警中心', '核实异常，跟进复核与申诉', '切屏 跳播 多开 预警记录'),
      ],
    }, {
      name: '课程管理', icon: 'layers', work: true, items: [
        item('/archive', 'layers', '全部课程与版本', '查历史版本、权限名单和授权来源', '课程迭代 公共课 课程权限 修订'),
        item('/manage/categories', 'book', '课程分类管理', '建立分类，整理课程目录', '新建分类 添加分类'),
        item('/learning-requests', 'shield', '加课申请与授权', '受理新课需求，审批加课申请', '审批授权 开通课程 受理需求'),
        item('/reviews', 'checks', '课程与资料审核', '审核课程发布与补充资料', '审核课程 课件审核 课程审核 审批'),
      ],
    })
  }
  if (manager) {
    groups.push({
      name: '部门管理', icon: 'building', work: true, items: [
        item('/company', 'chart', '部门培训看板', '查看本部门进度与达成率', '团队 统计 报表 导出学习记录'),
        item('/teaching/plans?scope=department', 'calendar', '部门培训计划', '给部门员工安排课程和场次', '部门计划 新建计划 参训人员'),
        item('/manage/paths', 'route', '成长路线管理', '为部门编排路线、分配员工', '学习路线 岗位路线 路线成员 草稿'),
        item('/learning-requests', 'users', '部门加课申请', '为部门员工申请课程权限', '加课申请与授权 团队加课'),
      ],
    })
  }
  const attendance = item('/offline-training', 'users', '线下培训与出勤',
    instructor ? '登记考勤和成绩，查参训记录' : '查看场次、签到与参训记录', instructor ? '线下考勤 出勤与成绩登记' : '线下考勤')
  if (instructor) {
    groups.push({
      name: '授课工作', icon: 'teach', work: true, items: [
        item('/teaching', 'teach', '我的课程 · 授课工作台', '查看详情、修改课程与跟进学员', '课程详情 课程修订 编辑课程 批改作业 作业评价 学习情况与作业 导出学习记录'),
        item('/teaching/plans', 'calendar', '讲师培训计划', admin ? '查看授课计划执行进度' : '拟定授课计划，跟进学员进度', '讲师计划 带班 授课安排'),
        attendance,
        item('/assessment', 'file', '题库与试卷', '从附件出题，组卷并发布', '课程题库 生成试卷 组卷', [
          ['试卷管理', '/assessment?tab=papers', '管理试卷，查看试题', '试卷管理 查看试卷'],
        ]),
        item('/assessment?tab=exams', 'exam', '考试安排', '安排考试，查看整体作答情况', '排考 考试分析 逐题分析 考试管理 发起考试'),
        item('/assessment?tab=grading', 'checks', '人工阅卷', '为简答题打分、写评语', '批卷 打分 答卷待评阅'),
      ],
    })
  }
  groups.push({
    name: '学习任务', icon: 'book', items: [
      item('/study', 'folder', '我的学习', '继续上次学习，查看已选课程', '继续学习 在学课程'),
      item('/plans', 'calendar', '培训计划', admin ? '查已发布的计划和任务明细' : '查看分配给我的培训任务', '个人计划 我的计划 参训计划'),
      item('/paths', 'route', '成长路线', '查看我的阶段进度与通关要求', '岗位路线 我的路线 学习路线'),
      item('/study?tab=work', 'list', '课后作业', '提交作业，查看讲师反馈', '我的作业 作业提交'),
      item('/exams', 'exam', '考试中心', '参加考试、补考和查看成绩', '在线考试 我的考试'),
      ...(instructor ? [] : [attendance]),
    ],
  }, {
    name: '学习档案', icon: 'award', items: [
      item('/dashboard', 'home', '学习工作台', '总览个人进度和待办任务', '个人看板 学习看板'),
      item('/results', 'award', '学习记录与培训成果', '导出学习记录，查成绩和证书', '我的培训成果 完成时间 有效时长', [
        ['考试成绩', '/results?tab=exams', '回看历次答卷与得分', '考试成绩 我的成绩 答卷详情'],
        ['培训证书', '/results?tab=certificates', '查看已获得的证书', '证书'],
        ['错题复习', '/results?tab=wrong', '回顾答错的试题', '错题'],
        ['我的异常记录', '/results?tab=warnings', '查看个人异常记录与申诉', '申诉 异常记录'],
      ]),
      item('/scores', 'trend', '学习积分榜', '查看个人积分和排名', '排行榜 积分明细'),
      item('/study?tab=notes', 'file', '学习笔记', '回顾课程中记录的要点', '我的笔记'),
      item('/study?tab=saved', 'bookmark', '收藏课程', '找到标记过的课程', '我的收藏'),
    ],
  }, {
    name: '学院服务', icon: 'grid', items: [
      item('/courses', 'book', '课程中心', '按分类或讲师查找课程', '选课 找课'),
      item('/faculty', 'teach', '师资中心', '查找讲师，提交授课评价', '内训师名单 讲师评价', instructor && !admin ? [
        ['我的教学得分', '/faculty?tab=teacher', '查看自己的教学评价', '讲师得分 教学得分 讲师评分 内训师得分'],
      ] : []),
      item('/creation', 'plus', '我的课程创作', '创建课程、补充资料与送审', '新建课程 上传课件 课程草稿 备课'),
      item('/needs', 'send', '个人加课与新课需求', '为自己申请加课或提出新主题', '申请加课 提出新课需求 个人加课申请'),
      item('/messages', 'bell', '提醒中心', '处理待办，查看通知', '消息 我的待办 通知中心'),
      item('/settings', 'settings', '运行与账户设置', '管理账号与演示数据', '账号设置 密码 重置'),
    ],
  })
  return groups
}

const normalize = value => value.trim().toLowerCase().replace(/[\s、，·]/g, '')

// Search a permitted section's deep links before its landing page. One hit per
// entry keeps a search such as “证书” from returning two versions of the same task.
export function findFunctions(groups, query) {
  // Preserve searches copied from the previous version's guide.
  const term = normalize(query) === '题库考试与阅卷' ? '题库与试卷' : normalize(query)
  if (!term) return []
  const hits = []
  for (const group of groups) {
    for (const entry of group.items) {
      const matches = word => normalize(word).includes(term)
      const shortcut = term.length >= 2 && entry.shortcuts.find(([title, , , words]) =>
        matches(title) || words.split(' ').some(matches))
      const [label, to, hint] = shortcut || [entry.label, entry.to, entry.hint]
      const rank = normalize(label) === term ? 0 : matches(label) ? 1 : 2
      if (rank === 2 && !shortcut && ![hint, group.name, ...entry.keywords.split(' ')].some(matches)) continue
      hits.push({ label, to, hint, icon: entry.icon, group: group.name, rank })
    }
  }
  return hits.sort((a, b) => a.rank - b.rank)
}

// A page can have several menu entries distinguished by a tab or scope.
export function currentFunction(groups, route) {
  const entries = groups.flatMap(group => group.items)
  if (route.path === '/creation' && route.query?.edit && route.query.from === 'teaching' &&
      entries.some(entry => entry.to === '/teaching')) return '/teaching'
  const base = entries.find(entry => entry.to === route.path)
  const precise = entries.find(entry => {
    const [path, query] = entry.to.split('?')
    if (path !== route.path || !query) return false
    return [...new URLSearchParams(query)].every(([key, value]) => route.query[key] === value)
  })
  return (precise || base)?.to
}

// Top-level destinations stay one click away. Their adjacent arrows reveal
// related tools. Keep role-specific tools under their own visible headings.
export function topNavigation(groups) {
  const entries = new Map(groups.flatMap(g => g.items).map(entry => [entry.to, entry]))
  const link = (path, children = []) => ({
    name: entries.get(path).label, to: path,
    items: children.map(to => entries.get(to)),
  })
  return [
    { name: '学院首页', to: '/', items: [] },
    link('/courses', ['/creation', '/needs', '/study?tab=saved']),
    link('/study', ['/dashboard', '/study?tab=work', '/study?tab=notes', '/results', '/scores', '/offline-training']),
    link('/paths'), link('/plans'), link('/exams'), link('/faculty'),
    ...groups.filter(group => group.work),
  ]
}

export function activeSection(sections, current, route) {
  if (/^\/(courses|intro)\//.test(route.path)) return '课程中心'
  if (route.path.startsWith('/attempt/')) return route.query.from === 'results' ? '我的学习' : '考试中心'
  const destination = current || route.path
  // Attendance has both teaching and personal context. The teaching view
  // includes the registration controls for instructors.
  const hasItem = s => s.items.some(item => item.to === destination)
  return (sections.find(s => s.work && hasItem(s)) || sections.find(s => s.to === destination || hasItem(s)))?.name
}
