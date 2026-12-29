import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { completionText, effectiveTimes, learningWorkbook } from '../src/lib/learning-records.js'
import { createDemo } from '../src/lib/demo.js'

test('完成时间统一按北京时间显示，历史缺失标记未记录，未完成不显示旧时间', () => {
  for (const completed_at of ['2026-12-31T16:05:03Z', '2026-12-31 16:05:03', '2027-01-01T00:05:03+08:00'])
    assert.equal(completionText({ completed: 1, completed_at }), '2027-01-01 00:05:03')
  for (const completed_at of [null, '无时间']) assert.equal(completionText({ completed: true, completed_at }), '未记录')
  assert.equal(completionText({ completed: false, completed_at: '2026-12-31T16:05:03Z' }), '—')
})

test('有效时长按员工和课程独立汇总，剔除无效、未知课时及倒退区间', () => {
  const segment = {user_id: 7, lesson_id: 10, start: 0, end: 2.5}
  const seconds = effectiveTimes({
    lessons: [{id:10, course_id:1}, {id:11, course_id:1}, {id:20, course_id:2}],
    segments: [segment, {...segment, lesson_id:11}, {...segment, lesson_id:20}, {...segment, lesson_id:21},
      {...segment, valid:false}, {...segment, start:10}, {...segment, user_id:9}],
  })
  assert.equal(seconds({user_id:7, course_id:1}), 5)
  assert.equal(seconds({user_id:7, course_id:2}), 2.5)
  assert.equal(seconds({user_id:9, course_id:1}), 2.5)
  assert.equal(seconds({user_id:9, course_id:2}), 0)
})

test('学习记录工作簿保留工号前导零和文本，时间与秒数为数值，未完成及缺失日期留空', () => {
  assert.throws(() => learningWorkbook([]), /没有符合筛选条件/)
  const row = {display_name:'张楠', employee_no:'0007', username:'=1+1', department:'总经办', course_id:1,
    title:'安全 <上篇> & 下篇', completed:true, completed_at:'2026-12-31T16:00:00Z', effective_seconds:12.85}
  const data = learningWorkbook([row, {...row, completed:false}, {...row, completed_at:null}])
  const book = unzipSync(data)
  const sheet = strFromU8(book['xl/worksheets/sheet1.xml'])
  assert.match(strFromU8(book['xl/workbook.xml']), /sheet name="学习记录"/)
  assert.match(sheet, /学习完成时间（北京时间）/)
  assert.match(sheet, /r="B2" t="inlineStr"[^<]*><is><t[^>]*>0007<\/t>/)
  assert.match(sheet, /r="C2" t="inlineStr"[^<]*><is><t[^>]*>=1\+1<\/t>/)
  assert.match(sheet, /安全 &lt;上篇&gt; &amp; 下篇/)
  assert.doesNotMatch(sheet, /<f>/)
  assert.match(sheet, /r="H2"><v>12.85<\/v>/)
  const serial = Date.UTC(2027,0,1) / 86400000 + 25569
  assert.ok(sheet.includes('r="J2" s="2"><v>' + serial + '</v>'))
  assert.doesNotMatch(sheet, /r="J[34]"/)
  assert.match(sheet, /autoFilter ref="A1:J4"/)
})

test('导出来源限制在本人、本人课程或授权部门，公司成员和时长保持一致', () => {
  let data
  const db = createDemo({getItem:()=>data, setItem:(_,v)=>{data = v}}, Date.now, true)
  const get = (path, userId) => db.dispatch(path, {userId})
  const personal = get('/dashboards/personal',7).courses
  const full = get('/dashboards/company',1).details
  const scoped = get('/dashboards/company',11).details
  const learners = get('/courses/1/learners',8)
  assert.ok(personal.length && personal.every(r => r.user_id === 7))
  assert.ok(scoped.length && scoped.every(r => r.department_id === 2))
  assert.ok(learners.length && learners.every(r => r.course_id === 1))
  for (const rows of [personal, full, learners]) {
    assert.equal(rows.find(r=>r.user_id===7 && r.course_id===1).effective_seconds,40)
  }
  assert.throws(()=>get('/dashboards/company',7),{status:403})
  assert.throws(()=>get('/courses/1/learners',7),{status:403})
})
