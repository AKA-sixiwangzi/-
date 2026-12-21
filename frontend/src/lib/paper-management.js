const labels = { SINGLE: '单选题', MULTIPLE: '多选题', TRUE_FALSE: '判断题', TEXT: '简答题' }

function readJson(value) {
  return typeof value === 'string' ? JSON.parse(value) : value
}

// The demo embeds frozen questions. The API returns the same snapshots as JSON strings.
export function readPaper(paper, questions = paper.items) {
  const items = questions.map((row) => {
    const q = readJson(row.snapshot_json ?? row.snapshot)
    return {
      ...q,
      id: row.id,
      score: Number(row.score),
      label: labels[q.type] ?? q.type,
      options: readJson(q.options_json ?? q.options) ?? {},
    }
  })
  return {
    ...paper,
    items,
    total: items.reduce((n, item) => n + item.score, 0),
    courseIds: [...new Set(items.map((q) => q.course_id))],
  }
}

export function matchesSearch(query, ...values) {
  const normalize = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '')
  const key = normalize(query)
  return !key || values.some((v) => normalize(v).includes(key))
}

export function mergeLearners(lists, departments) {
  const byId = new Map()
  for (const list of lists) {
    for (const person of list) {
      if (person.active === false) continue
      const id = person.user_id ?? person.id
      if (!byId.has(id))
        byId.set(id, {
          ...person,
          id,
          department: departments.get(person.department_id) || '',
          enrolled: 0,
        })
      byId.get(id).enrolled++
    }
  }
  return [...byId.values()]
}

export function examPayload(form, paper) {
  const start = new Date(form.startAt + '+08:00')
  const end = new Date(form.endAt + '+08:00')
  if (!form.title.trim()) throw Error('请填写考试名称')
  if (!(end > start)) throw Error('关闭时间须晚于开放时间')
  if (!form.userIds.length) throw Error('请至少选择一名考生')
  if (form.userIds.length > 1000) throw Error('每场考试最多选择 1000 人')
  if (!form.prerequisiteCourseIds.length || form.prerequisiteCourseIds.length > 100)
    throw Error('请选择 1 至 100 门前置课程')
  if (paper.courseIds.some((id) => !form.prerequisiteCourseIds.includes(id)))
    throw Error('前置课程须包含试卷所用的全部课程')
  if (!Number.isInteger(form.passScore) || form.passScore < 1 || form.passScore > paper.total)
    throw Error('合格分数应在 1 至 ' + paper.total + ' 分之间')
  return {
    ...form,
    title: form.title.trim(),
    paperId: paper.id,
    prerequisiteCourseIds: [...form.prerequisiteCourseIds],
    userIds: [...form.userIds],
    stageId: form.stageId || null,
    startAt: start.toISOString(),
    endAt: end.toISOString(),
  }
}
