import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { fileFormat } from '../src/lib/demo-material-batches.js'
import { newRevision } from '../src/lib/academy-catalog.js'

function fixture() {
  let saved
  const demo = createDemo({ getItem: () => saved, setItem: (_, value) => { saved = value } })
  const call = (path, method = 'GET', body = {}, userId = 7) =>
    demo.dispatch(path, { method, body, userId })
  const file = (name, owner = 7) => call('/files', 'POST', {
    id: name, name, content_type: fileFormat(name)[1], size_bytes: 80,
  }, owner).id
  return { demo, call, file }
}

test('只有创建人能修改、移除、送审草稿，其他课程的条目和送审中的课程受保护', () => {
  const { call } = fixture()
  for (const user of [1, 8, 9]) {
    assert.throws(() => call('/courses/5/lessons/50','PUT',{title:'修改'},user), {status:403})
    assert.throws(() => call('/courses/5/materials/5','DELETE',{},user), {status:403})
    assert.throws(() => call('/courses/5/submit-review','POST',{},user), {status:403})
  }
  assert.throws(() => call('/courses/5/materials/1','DELETE'), {status:404})
  assert.throws(() => call('/courses/1/lessons/10','PUT',{title:'修改'},8), {status:409})
  call('/courses/5/submit-review','POST')
  assert.throws(() => call('/courses/5/lessons/50','DELETE'), {status:409})
  assert.throws(() => call('/courses/5/materials/5','PUT',{title:'修改'}), {status:409})
  call('/admin/courses/5/review','POST',{approve:false, note:'请修订'},1)
  call('/courses/5/materials/5','PUT',{title:'已修改'})
  call('/courses/5/submit-review','POST')
  assert.equal(call('/courses/5').course.status, 'PENDING')
})

test('视频可重排与替换，顺序、时长、比例和附件验证失败不改变草稿', () => {
  const { call, file } = fixture()
  const url = '/courses/5/lessons/52'
  const before = call('/courses/5').lessons
  for (const body of [{title:' '}, {sortOrder:4}, {durationSeconds:0}, {coverageThreshold:0.1},
    {timeThreshold:1.1}, {videoAssetId:file('文档.pdf')}])
    assert.throws(() => call(url,'PUT',body), {status:400})
  assert.throws(() => call(url,'PUT',{ videoAssetId:file('他人.webm',8) }), {status:403})
  assert.deepEqual(call('/courses/5').lessons, before)
  call(url,'PUT',{sortOrder:1,title:'新章节',durationSeconds:120,videoAssetId:file('新视频.mp4')})
  const lessons = call('/courses/5').lessons
  assert.deepEqual(lessons.map(l=>l.id),[52,50,51])
  assert.equal(lessons[0].video_asset_id,'新视频.mp4')
  assert.equal(lessons[0].duration_seconds,120)
  call('/courses/5/lessons/50','DELETE')
  assert.deepEqual(call('/courses/5').lessons.map(l=>l.sort_order), [1,2])
})

test('资料编辑支持文档替换、选看视频、链接与必读标记，校验附件归属和协议', () => {
  const { call, file } = fixture()
  const url = '/courses/5/materials/5'
  for (const name of ['讲义.pdf','模板.docx','记录表.xlsx','介绍.pptx','说明.txt','演示.webm']) {
    const type = fileFormat(name)[0]
    const row = call(url,'PUT',{materialType:type,assetId:file(name),required:type!=='VIDEO'})
    assert.equal(row.file_name,name)
    assert.equal(row.required,type!=='VIDEO')
  }
  assert.throws(() => call(url,'PUT',{required:true}),{status:400})
  assert.throws(() => call(url,'PUT',{assetId:file('他人.pdf',8), materialType:'PDF'}),{status:403})
  assert.throws(() => call(url,'PUT',{materialType:'PPT'}),{status:400})
  assert.throws(() => call(url,'PUT',{materialType:'LINK',assetId:null,externalUrl:'file:///abc'}),{status:400})
  const link = call(url,'PUT',{materialType:'LINK',assetId:null,externalUrl:'https://example.org',required:true})
  assert.equal(link.external_url,'https://example.org')
  assert.equal(link.file_name,null)
})

test('修订稿只修改自己的副本，来源标识与原版内容不受影响，修改原因必填且通知审核人', () => {
  const { call, demo } = fixture()
  const s = demo.read()
  const v = newRevision(s,8,1,'更新培训课程')
  demo.save(s)
  const read = id => call('/courses/'+id,'GET',{},8)
  const published = read(1)
  const item = read(v.id).materials[0]
  const base = '/courses/'+v.id
  const result = call(base+'/materials/'+item.id,'PUT',{
    content:'修订后的正文',id:1,course_id:1,source_item_id:700,
  },8)
  assert.equal(result.source_item_id,1)
  assert.equal(result.course_id,v.id)
  assert.equal(result.id,item.id)
  call(base+'/lessons/'+read(v.id).lessons[0].id,'DELETE',{},8)
  assert.deepEqual(read(1),published)
  const draft = demo.read()
  draft.courses.find(c=>c.id===v.id).change_note = ' '
  demo.save(draft)
  assert.throws(() => call(base+'/submit-review','POST',{},8),{status:400})
  draft.courses.find(c=>c.id===v.id).change_note = '补充作业要求'
  demo.save(draft)
  call(base+'/submit-review','POST',{},8)
  const notices = demo.read().notifications.filter(n => n.link === '/reviews?course='+v.id)
  assert.deepEqual(notices.map(n=>n.user_id).sort(),[1,2])
  assert.ok(notices.every(n=>n.title==='课程修订待审核'))
})

test('删除草稿全部必修内容之后必须补齐才可提交审核', () => {
  const { call } = fixture()
  for (const row of call('/courses/5').lessons) call('/courses/5/lessons/'+row.id,'DELETE')
  assert.throws(() => call('/courses/5/submit-review','POST'),{status:400})
  call('/courses/5/materials/5','PUT',{content:'必读讲义',required:true})
  call('/courses/5/submit-review','POST')
  assert.equal(call('/courses/5').course.status,'PENDING')
})

test('旧版完成学员阅读新版资料后保留完成状态与原时间，未完成学员仍按必修项目计算', () => {
  const { demo, call } = fixture()
  const s = demo.read()
  const credited = s.enrollments.find(e=>e.course_id===2 && e.user_id===7)
  const other = s.enrollments.find(e=>e.course_id===2 && e.user_id===9)
  credited.completed_revision = 1
  other.completed = false
  s.materials.push({id:600,course_id:2,required:true,material_type:'TEXT',title:'新资料',content:'正文'})
  demo.save(s)
  const url = '/courses/2/learning-status'
  assert.equal(call(url).completed,true)
  assert.equal(call(url).percent,100)
  assert.equal(call(url).materials.find(m=>m.id===600).acknowledged,false)
  assert.equal(call(url,'GET',{},9).completed,false)
  const after = call('/materials/600/acknowledge','POST')
  assert.equal(after.completed,true)
  assert.equal(after.materials.find(m=>m.id===600).acknowledged,true)
  assert.deepEqual(demo.read().enrollments.find(e=>e.course_id===2 && e.user_id===7),credited)
})
