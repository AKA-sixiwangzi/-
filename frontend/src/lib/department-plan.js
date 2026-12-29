// Management authority comes from explicit department scopes, never from a job title.
export function inPlanScope(manager, employee) {
  return !!(manager?.active && manager.roles.includes('MANAGER') && employee &&
    employee.department_id != null && manager.scopes?.includes(employee.department_id))
}

export function planCandidates(s, ownerId, department) {
  const actor = s.users.find(u => u.id === ownerId)
  return s.users.filter(u => u.active && u.id !== ownerId && !u.roles.includes('ADMIN') &&
    (!department || inPlanScope(actor, u)))
}

export function planCourses(s, ownerId, department) {
  return s.courses.filter(c => c.status === 'PUBLISHED' && (department || c.owner_id === ownerId))
}

export function planExams(s, ownerId, department, courses) {
  return s.exams.filter(e => (department ? e.courseIds.length && Date.parse(e.end_at) > Date.now() : e.owner_id === ownerId) &&
    e.courseIds.every(id => courses.includes(id)))
}
