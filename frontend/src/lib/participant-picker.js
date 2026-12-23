// Index only the caller's eligible employees. Organization data supplies labels,
// never additional permissions or people.
const normalized = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '')

export function participantIndex(users, departments = [], { includeInactive = false } = {}) {
  const byId = new Map(departments.map(d => [d.id, d]))
  const unique = new Map()
  for (const u of users) {
    const id = u.user_id ?? u.id
    if (id == null || unique.has(id)) continue
    if (!includeInactive && (u.active === false || u.active === 0)) continue
    const lineage = []
    const visited = new Set()
    let dep = byId.get(u.department_id)
    while (dep && !visited.has(dep.id)) {
      lineage.unshift({ id: dep.id, name: dep.name })
      visited.add(dep.id)
      dep = byId.get(dep.parent_id ?? dep.parentId)
    }
    if (!lineage.length) lineage.push({
      id: u.department_id ?? null, name: u.department || (u.department_id == null ? '未设置部门' : '部门 #' + u.department_id),
    })
    unique.set(id, {
      id, name: u.display_name || u.username || '员工 #' + id, lineage,
      code: u.employee_no || u.username || '#' + id, positionId: u.position_id,
      departmentId: u.department_id, department: lineage.at(-1).name,
      fields: [u.display_name, u.employee_no, u.username, '#' + id, ...lineage.map(d => d.name)].map(normalized),
    })
  }
  return [...unique.values()]
}

function inScope(value, filter) {
  return filter == null || (filter === 'unset' ? value == null : value === filter)
}
function fuzzy(token, field) {
  if (field.includes(token)) return true
  // Allow abbreviated names such as “组织部” for “组织发展部”.
  if (!/^\p{Script=Han}+$/u.test(token)) return false
  let pos = -1
  for (const char of token) {
    pos = field.indexOf(char, pos + 1)
    if (pos < 0) return false
  }
  return true
}
export function matchingParticipants(entries, query, departmentId, positionId) {
  const tokens = query.trim().split(/\s+/).map(normalized).filter(Boolean)
  return entries.filter(u => inScope(u.departmentId, departmentId) && inScope(u.positionId, positionId) &&
    tokens.every(t => u.fields.some(f => fuzzy(t, f))))
}

// A department checkbox operates on the visible subset, including descendants.
export function participantTree(users, expanded, selected) {
  const roots = new Map()
  for (const u of users) {
    let siblings = roots
    let node
    for (const dep of u.lineage) {
      if (!siblings.has(dep.id)) siblings.set(dep.id, {
        ...dep, children: new Map(), members: [], ids: [], count: 0,
      })
      node = siblings.get(dep.id)
      node.ids.push(u.id)
      if (selected.has(u.id)) node.count++
      siblings = node.children
    }
    node.members.push(u)
  }
  const rows = []
  function append(children, depth) {
    for (const node of children.values()) {
      rows.push({ node, depth })
      if (expanded.has(node.id)) {
        append(node.children, depth + 1)
        for (const user of node.members) rows.push({ user, depth: depth + 1 })
      }
    }
  }
  append(roots, 0)
  return rows
}

export function toggleParticipants(selected, ids) {
  const result = new Set(selected)
  const remove = ids.every(id => result.has(id))
  for (const id of ids) remove ? result.delete(id) : result.add(id)
  return [...result]
}
