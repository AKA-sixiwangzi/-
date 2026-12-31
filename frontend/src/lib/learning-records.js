import { zipSync, strToU8 } from 'fflate'

// Timestamps from SQL Server's datetime2 columns are UTC even without a suffix.
function localTime(value) {
  if (!value) return null
  const text = String(value).trim()
  const ms = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(text) ? text : text + 'Z')
  return Number.isFinite(ms) ? ms + 8 * 3600000 : null
}

export function completionText(row) {
  if (!row.completed) return '—'
  const ms = localTime(row.completed_at)
  return ms == null ? '未记录' : new Date(ms).toISOString().slice(0, 19).replace('T', ' ')
}

export function effectiveTimes(state) {
  // Cumulative reports include time spent on earlier versions of the same
  // course. Player progress continues to use only the current lesson ids.
  const archived = new Map((state.courses || []).filter(c => c.student_snapshot)
    .map(c => [c.id, c.replaced_by]))
  const course = new Map(state.lessons.map(lesson =>
    [lesson.id, archived.get(lesson.course_id) ?? lesson.course_id]))
  const seconds = new Map()
  for (const item of state.segments) {
    const id = course.get(item.lesson_id)
    if (id == null || item.valid === false || !(item.end > item.start)) continue
    const key = item.user_id + '/' + id
    seconds.set(key, (seconds.get(key) || 0) + item.end - item.start)
  }
  return row => seconds.get(row.user_id + '/' + row.course_id) || 0
}

const columns = [
  ['姓名', 16, r => r.display_name],
  ['工号', 18, r => r.employee_no],
  ['账号', 20, r => r.username],
  ['部门', 24, r => r.department || (r.department_id == null ? '' : '部门 #' + r.department_id)],
  ['课程编号', 15, r => r.course_id],
  ['课程名称', 42, r => r.title],
  ['加入时间（北京时间）', 28, r => r.enrolled_at, 'time'],
  ['有效播放时长（秒）', 23, r => r.effective_seconds, 'number'],
  ['完成状态', 15, r => r.completed ? '已完成' : '待完成'],
  ['学习完成时间（北京时间）', 30, r => r.completed ? r.completed_at : null, 'time'],
]
const xml = text => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + text)
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
const excel = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

// All user-entered fields use inline strings, including account codes starting
// with 0, =, +, -, or @. Only known numeric and timestamp fields have types.
function cell(value, address, type) {
  if (type === 'time') {
    const ms = localTime(value)
    return ms == null ? '' : '<c r="' + address + '" s="2"><v>' + (Math.floor(ms / 1000) / 86400 + 25569) + '</v></c>'
  }
  if (type === 'number') {
    return value != null && Number.isFinite(Number(value))
      ? '<c r="' + address + '"><v>' + Number(value).toFixed(2) + '</v></c>' : ''
  }
  const safe = String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
    .replace(/_x([\da-f]{4})_/gi, '_x005F_x$1_')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return '<c r="' + address + '" t="inlineStr" s="' + (type === 'header' ? 1 : 0) +
    '"><is><t xml:space="preserve">' + safe + '</t></is></c>'
}

export function learningWorkbook(records) {
  if (!records.length) throw new Error('没有符合筛选条件的学习记录')
  const header = columns.map(([label], i) => cell(label, String.fromCharCode(65+i) + '1', 'header')).join('')
  const rows = records.map((record, i) => '<row r="' + (i+2) + '">' +
    columns.map(([, , read, type], j) => cell(read(record), String.fromCharCode(65+j) + (i+2), type)).join('') +
    '</row>').join('')
  const widths = columns.map(([,width], i) =>
    `<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join('')
  return zipSync({
    '[Content_Types].xml': xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${excel}.sheet.main+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${excel}.styles+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${excel}.worksheet+xml"/></Types>`),
    '_rels/.rels': xml(`<Relationships xmlns="${pkg}">
      <Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': xml(`<workbook xmlns="${ns}" xmlns:r="${rel}">
      <sheets><sheet name="学习记录" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': xml(`<Relationships xmlns="${pkg}">
      <Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': xml(`<styleSheet xmlns="${ns}">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts>
      <fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font>
        <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
        <fill><patternFill patternType="solid"><fgColor rgb="FF003F98"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="1"><border/></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="3"><xf xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
        <xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
        <xf xfId="0" numFmtId="164" applyNumberFormat="1"/></cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
    'xl/worksheets/sheet1.xml': xml(`<worksheet xmlns="${ns}">
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="21"/><cols>${widths}</cols>
      <sheetData><row r="1" ht="28" customHeight="1">${header}</row>${rows}</sheetData>
      <autoFilter ref="A1:J${records.length + 1}"/></worksheet>`),
  }, { level: 4 })
}

export function downloadLearningRecords(records, label) {
  const blob = new Blob([learningWorkbook(records)], { type: excel + '.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = '旭能学院-' + label + '学习记录-' + new Date(Date.now() + 28800000).toISOString().slice(0,10) + '.xlsx'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
