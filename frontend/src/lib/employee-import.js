import { createDemoContent } from './demo-content.js'

export const headers = ['工号', '姓名', '部门', '岗位', '岗位职责', '职级', '职等']

// Restricted reader for the review workbook, not a general spreadsheet parser.
export async function readEmployeeSheet(file) {
  if (!file || !/\.xlsx$/i.test(file.name) || file.size > 2 * 1024 * 1024)
    throw Error('请选择 2 MB 以内的 .xlsx 模板文件')
  const data = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(data.buffer)
  const u16 = (n) => view.getUint16(n, true)
  const u32 = (n) => view.getUint32(n, true)
  const decode = (a) => new TextDecoder('utf-8', { fatal: true }).decode(a)
  const invalid = () => { throw Error('不支持该文件，请使用原版模板或直接粘贴七列数据') }
  let end = data.length - 22
  while (end >= 0 && u32(end) !== 0x06054b50) end--
  if (end < 0 || u16(end + 10) > 120) invalid()
  const files = new Map()
  let pos = u32(end + 16)
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(pos) !== 0x02014b50 || u16(pos + 8) & 1) invalid()
    const length = u16(pos + 28)
    const name = decode(data.slice(pos + 46, pos + 46 + length))
    if (files.has(name) || /vbaProject|externalLinks|embeddings/i.test(name)) invalid()
    files.set(name, { start: u32(pos + 42), method: u16(pos + 10), compressed: u32(pos + 20) })
    pos += 46 + length + u16(pos + 30) + u16(pos + 32)
  }
  async function xml(name) {
    if (!files.has(name)) invalid()
    const { start, compressed, method } = files.get(name)
    if (![0, 8].includes(method) || u32(start) !== 0x04034b50) invalid()
    const offset = start + 30 + u16(start + 26) + u16(start + 28)
    if (offset + compressed > end) invalid()
    let stream = new Blob([data.slice(offset, offset + compressed)]).stream()
    if (method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'))
    const reader = stream.getReader(), parts = []
    let bytes = 0
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.length
      if (bytes > 3 * 1024 * 1024) {
        await reader.cancel()
        invalid()
      }
      parts.push(chunk.value)
    }
    const text = await new Blob(parts).text()
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) invalid()
    const parsed = new DOMParser().parseFromString(text, 'application/xml')
    if (parsed.querySelector('parsererror')) invalid()
    return parsed
  }
  const first = (await xml('xl/workbook.xml')).querySelector('sheet')
  if (first?.getAttribute('name') !== '员工导入') throw Error('首个工作表必须是“员工导入”')
  const rels = await xml('xl/_rels/workbook.xml.rels')
  const rel = [...rels.querySelectorAll('Relationship')].find(
    (r) => r.getAttribute('Id') === first.getAttribute('r:id'),
  )
  const target = rel?.getAttribute('Target')?.replace(/^\/xl\//, '')
  if (!/^worksheets\/sheet\d+\.xml$/.test(target)) invalid()
  const sheet = await xml('xl/' + target)
  const text = (node) => [...node.querySelectorAll('t')].map((el) => el.textContent).join('')
  const strings = files.has('xl/sharedStrings.xml')
    ? [...(await xml('xl/sharedStrings.xml')).querySelectorAll('si')].map(text)
    : []
  const rows = []
  for (const cell of sheet.querySelectorAll('sheetData c')) {
    const ref = cell.getAttribute('r') || ''
    if (cell.querySelector('f')) throw Error(ref + ' 含公式，请改为纯文本')
    const value = cell.querySelector('v')?.textContent
    const type = cell.getAttribute('t')
    const content = type === 's' ? strings[Number(value)] : type === 'inlineStr' ? text(cell) : value
    if (!content?.trim()) continue
    if (!/^[A-G][1-9]\d{0,2}$/.test(ref) || Number(ref.slice(1)) > 501 || /[\t\r\n]/.test(content))
      throw Error(ref + ' 超出模板范围或含换行')
    if (ref.startsWith('A') && !['s','inlineStr','str'].includes(type))
      throw Error(ref + ' 工号须为文本，请核对是否丢失前导零')
    const index = Number(ref.slice(1)) - 1
    rows[index] ||= Array(7).fill('')
    rows[index][ref.charCodeAt(0) - 65] = content.trim()
  }
  if (rows[0]?.join('\t') !== headers.join('\t')) throw Error('请保留模板原始表头')
  return rows.map((r) => r.join('\t')).join('\n')
}

export function checkEmployees(input, state) {
  const rows = input.split(/\r?\n/).map((line, i) => ({
    line: i + 1, fields: line.split('\t').map((s) => s.trim()),
  })).filter((r) => r.fields.some(Boolean))
  if (rows[0]?.fields.join('\t') === headers.join('\t')) rows.shift()
  if (!rows.length || rows.length > 500) throw Error('每批请填写 1 至 500 人')
  const codes = new Set(state.users.map((u) => u.employee_no?.toUpperCase()))
  const seen = new Map()
  function find(list, name) {
    const matches = list.filter((r) => r.name === name)
    return matches.length === 1 ? matches[0].id : undefined
  }
  for (const r of rows) {
    const [code, name, department, position, duties, grade, level] = r.fields
    const key = code.toUpperCase()
    r.body = {
      displayName: name,
      departmentId: find(state.departments, department),
      positionId: find(state.positions, position),
      gradeId: find(state.grades, grade),
    }
    if (r.fields.length !== 7 || r.fields.some((x) => !x)) r.error = '请填写完整七列'
    else if (r.fields.some((x) => /^[=+@-]/.test(x))) r.error = '请使用纯文本，不能包含公式'
    else if (name.length > 100 || code.length > 40 || duties.length > 500 || level.length > 40)
      r.error = '字段过长，请核对'
    else if (codes.has(key)) r.error = '工号已存在'
    else if (!r.body.departmentId) r.error = '部门不存在或有重名'
    else if (!r.body.positionId) r.error = '岗位不匹配'
    else if (!r.body.gradeId) r.error = '职级不存在或有重名'
    if (code && seen.has(key)) {
      r.error = '表内重复工号'
      seen.get(key).error = r.error
    }
    seen.set(key, r)
  }
  return rows
}

export function addEmployees(demo, actorId, input) {
  const s = demo.read()
  const me = s.users.find((u) => u.id === actorId && u.active && u.roles.includes('ADMIN'))
  if (!me) throw Error('仅启用的组织发展部账号可批量建号')
  const rows = checkEmployees(input, s)
  if (rows.some((r) => r.error)) throw Error('名单或组织信息有变化，请重新预检')
  // Stage the existing single-account creation flow on one detached snapshot.
  // Temporary passwords are never stored or exported from the preview.
  const creation = createDemoContent({
    s, me, isAdmin: true,
    next: (list) => Math.max(0, ...list.map((r) => r.id)) + 1,
    admin: () => { if (!me.roles.includes('ADMIN')) throw Error('无权限') },
    fail: (message) => { throw Error(message) },
    log: (action, target, detail) => s.audit.push({
      id: (s.audit.at(-1)?.id || 0) + 1, actor_id: me.id, action, target, detail,
      created_at: new Date().toISOString(),
    }),
  })
  for (const { fields, body } of rows) {
    const { user } = creation.dispatch('/admin/employees', 'POST', body).result
    Object.assign(user, { employee_no: fields[0], duties: fields[4], grade_level: fields[6] })
  }
  demo.save(s)
  return rows.length
}
