import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { hasCourseChanges, newRevision, revisionFor } from '../src/lib/academy-catalog.js'

function fixture() {
  let saved
  const demo = createDemo({ getItem: () => saved, setItem: (_, value) => { saved = value } }, Date.now, true)
  demo.reset()
  const call = (path, method = 'GET', body = {}, userId = 8) =>
    demo.dispatch(path, { method, body, userId })
  const edit = (id = 1) => call('/courses/' + id + '/revisions', 'POST', { reason: '更新培训规范' })
  const submit = id => call('/courses/' + id + '/submit-review', 'POST')
  const review = (id, approve = true, note = '已核对', user = 1) =>
    call('/admin/courses/' + id + '/review', 'POST', { approve, note }, user)
  const read = (id, user) => call('/courses/' + id, 'GET', {}, user)
  const file = (name, content_type = 'video/mp4') =>
    call('/files', 'POST', { id: name, name, content_type, size_bytes: 80 }).id
  return { demo, call, edit, submit, review, read, file }
}

test('创建人只能生成一份独立修改稿，不能直接改发布版或通过编辑变更课程权限', () => {
  const { call, edit, submit, read } = fixture()
  const original = read(1)
  for (const uid of [1, 7, 9]) {
    assert.throws(() => call('/courses/1/revisions', 'POST', { reason: '越权' }, uid), {status:403})
  }
  assert.throws(() => call('/courses/1', 'PUT', { title: '直接修改' }))
  assert.throws(() => call('/courses/1/revisions', 'POST', {reason:'长'.repeat(501)}), /修改说明/)
  const draft = edit()
  assert.throws(edit, /已有修订稿/)
  assert.throws(() => call('/courses/1/archive', 'POST'), /修订稿/)
  const url = '/courses/' + draft.id
  assert.throws(() => call(url, 'PUT', { title: '代改' }, 1), {status:403})
  const updated = call(url, 'PUT', {
    title: ' 更新安全规范 ', change_note: '规范化标题', status: 'PUBLISHED',
    owner_id: 7, elective: true, revises: 2, id: 999, revision: 99,
  })
  assert.equal(updated.title, '更新安全规范')
  assert.equal(updated.change_note, '规范化标题')
  for (const key of ['id', 'status', 'owner_id', 'elective', 'revision', 'revises'])
    assert.equal(updated[key], draft[key])
  submit(draft.id)
  assert.throws(() => call(url, 'PUT', { title: '送审后修改' }))
  assert.throws(() => read(draft.id, 7), {status:403})
  assert.deepEqual(read(1, 7), original)
  assert.equal(revisionFor(call('/teaching/courses'), original.course).status, 'PENDING')
})

test('组织发展部独立退回并复核同一份修改稿，批准后保留课程关联及审核记录', () => {
  const { demo, call, edit, submit, review, read } = fixture()
  const start = demo.read()
  const original = read(1)
  const {id} = edit()
  const url = '/courses/' + id
  const lesson = read(id).lessons[0]
  call(url + '/lessons/' + lesson.id, 'PUT', { title: '安全操作准备' })
  submit(id)
  assert.throws(() => review(id, true, '自行审核', 8), {status:403})
  // A course owner who also belongs to the review team cannot approve or reject it.
  const state = demo.read()
  const adminOwner = structuredClone(state)
  adminOwner.users.find(u => u.id === 8).roles.push('ADMIN')
  demo.save(adminOwner)
  assert.throws(() => review(id, true, '自行审核', 8), /不能审核自己的课程/)
  assert.throws(() => review(id, false, '自行退回', 8), /不能审核自己的课程/)
  demo.save(state)
  assert.throws(() => review(id, true, '  '))
  review(id, false, '请更新课程介绍')
  assert.equal(read(id).course.review_note, '请更新课程介绍')
  assert.deepEqual(read(1), original)
  call(url, 'PUT', { description: '班前检查、操作规范与异常处理' })
  submit(id)
  review(id, true, '确认发布', 2)
  const after = demo.read()
  const current = read(1, 7)
  assert.equal(current.course.revision, 3)
  assert.equal(current.course.description, '班前检查、操作规范与异常处理')
  assert.equal(current.lessons[0].title, '安全操作准备')
  assert.equal(current.lessons[0].id, original.lessons[0].id)
  for (const key of ['enrollments','plans','paths','exams','assignments','segments','attempts','submissions'])
    assert.deepEqual(after[key], start[key], key)
  assert.deepEqual(call('/courses/1/reviews').map(r => r.action), ['REJECT', 'APPROVE'])
  assert.equal(after.notifications.at(-1).link, '/teaching?detail=1')
  assert.equal(after.notifications.at(-1).user_id, 8)
  const archived = after.courses.find(c => c.family_id === 1 && c.status === 'ARCHIVED')
  assert.equal(read(archived.id, 1).lessons[0].title, original.lessons[0].title)
  for (const uid of [7, 8]) {
    assert.throws(() => read(archived.id, uid), {status:403})
    assert.throws(() => call('/courses/' + archived.id + '/learning-status', 'GET', {}, uid), {status:403})
  }
  assert.ok(!call('/teaching/courses').some(c => [id, archived.id].includes(c.id)))
  const next = edit()
  assert.equal(next.revision, 4)
  call('/courses/' + next.id, 'PUT', {title:'安全规范与培训实务'})
  submit(next.id)
  review(next.id)
  const v3 = demo.read().courses.find(c => c.status === 'ARCHIVED' && c.revision === 3)
  assert.equal(call('/courses/' + v3.id + '/reviews', 'GET', {}, 1).length, 2)
  assert.equal(call('/courses/1/reviews').length, 1)
})

test('替换视频与正文后不沿用旧内容进度，累计播放时间在三类报表中一致', () => {
  const { demo, call, edit, submit, review, read, file } = fixture()
  const before = call('/courses/1/learners').find(e => e.user_id === 7).effective_seconds
  assert.ok(before > 0)
  const { sessionId } = call('/lessons/10/sessions', 'POST', {}, 7)
  call('/materials/1/acknowledge', 'POST', {}, 7)
  const {id} = edit()
  const {lessons, materials} = read(id)
  call('/courses/' + id + '/lessons/' + lessons[0].id, 'PUT', {videoAssetId: file('新版.mp4')})
  call('/courses/' + id + '/materials/' + materials[0].id, 'PUT', {content:'新版讲义', required:true})
  submit(id)
  review(id)
  assert.equal(demo.read().sessions.find(s => s.id === sessionId).active, false)
  const current = read(1, 7)
  assert.notEqual(current.lessons[0].id, 10)
  assert.equal(current.materials[0].acknowledged, false)
  assert.equal(call('/courses/1/progress','GET',{},7)[0].effective_seconds, 0)
  const personal = call('/dashboards/personal','GET',{},7).courses
  const company = call('/dashboards/company/details','GET',{},1)
  for (const records of [personal, company, call('/courses/1/learners')]) {
    const row = records.find(e => e.user_id === 7 && e.course_id === 1)
    assert.equal(row.effective_seconds, before)
    assert.equal(row.completed, false)
  }
})

test('替换已完成课程的内容仍保留完课时间，新版增加的必读资料可单独阅读', () => {
  const { call, edit, submit, review, read } = fixture()
  const credit = () => call('/learning/courses','GET',{},7).find(c => c.id === 2)
  const before = credit()
  const {id} = edit(2)
  call('/courses/' + id + '/materials', 'POST', {title:'新手册',content:'新内容',required:true})
  submit(id)
  review(id)
  const status = () => call('/courses/2/learning-status','GET',{},7)
  assert.equal(status().completed, true)
  assert.equal(status().percent, 100)
  const added = read(2,7).materials.find(m => m.title === '新手册')
  assert.equal(added.acknowledged, false)
  call('/materials/' + added.id + '/acknowledge', 'POST', {}, 7)
  assert.equal(credit().completed_at, before.completed_at)
  assert.equal(credit().completed_revision, 1)
})

test('删减必修内容后立即同步已达标学员的完课和考试先修状态', () => {
  const { call, edit, submit, review, read } = fixture()
  const {id} = edit()
  for (const lesson of read(id).lessons.slice(1))
    call('/courses/' + id + '/lessons/' + lesson.id, 'DELETE')
  submit(id)
  const record = () => call('/learning/courses', 'GET', {}, 7).find(c => c.id === 1)
  const prerequisite = () => call('/exams', 'GET', {}, 7).flatMap(e => e.prerequisites).find(c => c.id === 1)
  assert.equal(prerequisite().completed, 0)
  assert.equal(record().completed, false)
  review(id)
  assert.equal(record().completed, true)
  assert.equal(prerequisite().completed, 1)
  assert.ok(record().completed_at)
  assert.equal(call('/courses/1/learning-status','GET',{},7).percent, 100)
  assert.ok(call('/courses/1/learners').some(row => row.user_id === 7 && row.completed))
})

test('并行审核的补充资料与管理员最新授权不会被较早的修订稿覆盖', () => {
  const { call, edit, submit, review, read, file } = fixture()
  const {id} = edit()
  call('/courses/' + id, 'PUT', {title:'安全操作与自查'})
  submit(id)
  call('/admin/courses/1/visibility','PUT',{public:true,reason:'全员可见'},1)
  const extra = call('/courses/1/material-batches','POST',{
    supplement:true, topic:'课后练习', items:[{ title:'练习',assetId:file('练习.pdf','application/pdf') }],
  })
  call('/admin/supplements/'+extra.id+'/review','POST',{approve:true,note:'批准练习'},1)
  const pdf = read(1).materials.at(-1)
  review(id)
  assert.equal(read(1).course.elective, true)
  assert.deepEqual(read(1).materials.at(-1),pdf)
  assert.equal(read(1).materials.filter(m => m.id === pdf.id).length, 1)
})

test('创建人先上传文档和视频，无需填写说明即可保存，提交时才要求说明', () => {
  const { demo, call, submit, review, read, file } = fixture()
  const original = read(1)
  const {id, change_note} = call('/courses/1/revisions', 'POST')
  assert.equal(change_note, '')
  const url = '/courses/' + id
  assert.equal(hasCourseChanges(original, read(id)), false)
  call(url + '/material-batches', 'POST', {
    topic:'新版操作流程', supplement:false, items:[
      {title:'检查单',assetId:file('检查单.pdf','application/pdf'),required:true},
      {title:'示范',assetId:file('示范.mp4'),required:true,seconds:45},
    ],
  })
  call(url, 'PUT', {change_note:'  '})
  const saved = read(id)
  assert.equal(saved.course.change_note, '')
  assert.equal(saved.materials.at(-1).file_name, '检查单.pdf')
  assert.equal(saved.lessons.at(-1).file_name, '示范.mp4')
  assert.equal(hasCourseChanges(original, saved), true)
  assert.throws(() => submit(id), /修改说明/)
  assert.throws(() => call(url + '/submit-review', 'POST', {change_note:'长'.repeat(501)}), /修改说明/)
  assert.equal(read(id).course.status, 'DRAFT')
  assert.ok(!demo.read().notifications.some(n => n.link === '/reviews?course=' + id))
  call(url + '/submit-review', 'POST', {change_note:' 更新示范和检查单 '})
  assert.equal(read(id, 1).course.change_note, '更新示范和检查单')
  assert.deepEqual(read(1,7), original)
  review(id)
  assert.equal(read(1,7).materials.at(-1).file_name, '检查单.pdf')
  assert.equal(read(1,7).lessons.at(-1).video_asset_id, '示范.mp4')
})

test('只写说明、未关联的文件、改后还原和其他人审核通过的补充材料都不构成修改', () => {
  const { demo, call, edit, submit, read, file } = fixture()
  const {id} = edit()
  const url = '/courses/' + id
  const draft = read(id)
  const lesson = draft.lessons[0]
  const item = url + '/lessons/' + lesson.id
  call(item, 'PUT', {sortOrder:2})
  assert.equal(hasCourseChanges(read(1), read(id)), true)
  call(item, 'PUT', {sortOrder:1})
  file('未使用.mp4')
  assert.throws(() => submit(id), /请先修改/)
  const extra = call('/courses/1/material-batches','POST',{
    supplement:true,topic:'补充',items:[{title:'补充',assetId:file('补充.pdf','application/pdf')}],
  })
  call('/admin/supplements/' + extra.id + '/review', 'POST', {approve:true,note:'批准'},1)
  assert.equal(hasCourseChanges(read(1), read(id)), false)
  assert.throws(() => submit(id), /请先修改/)
  assert.equal(read(id).course.status, 'DRAFT')
  assert.ok(!demo.read().notifications.some(n => n.link === '/reviews?course=' + id))
  call(url + '/materials/' + draft.materials[0].id, 'PUT', {required:!draft.materials[0].required})
  submit(id)
  assert.equal(read(id,1).course.status, 'PENDING')
})

test('核对真实变化兼容原始行与接口数据，附件更换、正文、链接和观看要求均可独立送审', () => {
  const { demo, edit, read } = fixture()
  const {id} = edit()
  const s = demo.read()
  const original = {
    course:s.courses.find(c => c.id === 1),
    lessons:s.lessons.filter(l => l.course_id === 1),
    materials:s.materials.filter(m => m.course_id === 1),
  }
  const draft = read(id)
  assert.equal(hasCourseChanges(original, draft), false)
  for (const [field, value] of [
    ['course',{category:'新分类'}], ['course',{title:'新课名'}], ['course',{description:'新介绍'}],
    ['lessons',{coverage_threshold:0.8}], ['lessons',{time_threshold:0.8}],
    ['lessons',{duration_seconds:40}], ['lessons',{video_asset_id:'新视频'}],
    ['materials',{asset_id:'新附件'}], ['materials',{external_url:'https://example.org/'}],
    ['materials',{content:'新版讲稿'}], ['materials',{material_type:'PDF'}],
  ]) {
    const next = structuredClone(draft)
    Object.assign(field === 'course' ? next.course : next[field][0], value)
    assert.equal(hasCourseChanges(original, next), true, Object.keys(value)[0])
  }
})

test('离开时仅清理本人新开的空修改稿和它的副本，管理员独立修订仍需说明', () => {
  const { demo, call, read } = fixture()
  const before = demo.read()
  assert.throws(() => newRevision(before, 1, 1, ' '), /修改说明/)
  const draft = call('/courses/1/revisions','POST',{reason:' '})
  assert.equal(draft.discardable, true)
  const discard = '/courses/' + draft.id + '/discard-empty-revision'
  for (const uid of [1,7,9]) assert.throws(() => call(discard,'POST',{},uid), {status:403})
  assert.throws(() => call('/courses/1/discard-empty-revision','POST'), {status:409})
  assert.throws(() => call('/courses/5/discard-empty-revision','POST',{},7), {status:409})
  call(discard,'POST')
  assert.throws(() => read(draft.id), {status:404})
  const after = demo.read()
  for (const field of ['courses','lessons','materials','enrollments','reviews','notifications'])
    assert.deepEqual(after[field], before[field])
  assert.equal(call('/courses/1/revisions','POST').status, 'DRAFT')
})

test('清理接口不移除保存过、改过又还原、已送审或已退回的稿件', () => {
  const { call, submit, review, read } = fixture()
  const {id} = call('/courses/1/revisions','POST')
  const url = '/courses/' + id
  const discard = () => call(url + '/discard-empty-revision','POST')
  const row = read(id).materials[0]
  call(url + '/materials/' + row.id,'PUT',{content:'更新讲义'})
  assert.throws(discard, {status:409})
  call(url + '/materials/' + row.id,'PUT',{content:row.content})
  assert.throws(discard, {status:409})
  const originalTitle = read(1).course.title
  call(url,'PUT',{title:'新课名',change_note:'更新规范'})
  submit(id)
  assert.throws(discard, {status:409})
  review(id, false, '请重新核对名称')
  assert.throws(discard, {status:409})
  call(url,'PUT',{title:originalTitle,change_note:''})
  assert.throws(discard, {status:409})
  assert.equal(read(id).course.review_note,'请重新核对名称')
})

test('修改稿可直接加入无主题课件，沿用文件标题，已加入的文件不会被空稿清理', () => {
  const { call, read, file } = fixture()
  const { id } = call('/courses/1/revisions', 'POST')
  const url = '/courses/' + id
  const batch = {supplement:false, topic:'', items:[
    {title:'班前准备', assetId:file('班前准备.pdf','application/pdf'), required:true},
    {title:'操作示范', assetId:file('操作示范.mp4'), required:true, seconds:30},
  ]}
  assert.equal(call(url + '/material-batches', 'POST', batch).count, 2)
  const updated = read(id)
  assert.equal(updated.materials.at(-1).title, '班前准备')
  assert.equal(updated.lessons.at(-1).title, '操作示范')
  assert.ok(!updated.course.discardable)
  assert.throws(() => call(url + '/discard-empty-revision','POST'),{status:409})
  assert.throws(() => call('/courses/1/material-batches','POST',{...batch,supplement:true}), /主题/)
  call(url + '/submit-review','POST',{change_note:'补充班前检查培训材料'})
  assert.equal(read(id).course.status, 'PENDING')
})

test('分批追加同名附件时按文件编号保留两份，送审和发布均不覆盖已有讲义', () => {
  const { call, edit, read, submit, review } = fixture()
  const original = read(1, 7)
  const { id } = edit()
  const title = original.materials[0].title
  const ids = ['upload-1', 'upload-2']
  for (const assetId of ids) {
    call('/files', 'POST', { id: assetId, name: '讲义.pdf', content_type: 'application/pdf', size_bytes: 80 })
    call('/courses/' + id + '/material-batches', 'POST', {
      supplement: false, items: [{ title, assetId, required: false }],
    })
  }
  const check = detail => {
    assert.equal(detail.materials[0].content, original.materials[0].content)
    const added = detail.materials.slice(original.materials.length)
    assert.deepEqual(added.map(m => m.asset_id), ids)
    assert.ok(added.every(m => m.title === title && m.file_name === '讲义.pdf'))
    assert.notEqual(added[0].id, added[1].id)
  }
  check(read(id))
  submit(id)
  check(read(id, 1))
  assert.deepEqual(read(1, 7), original)
  review(id)
  check(read(1, 7))
})

test('追加必修和选看视频后仅新增必修章节计入进度，原章节记录和历史版保持不变', () => {
  const { demo, call, edit, submit, review, read, file } = fixture()
  const original = read(1, 7)
  const progress = () => call('/courses/1/progress', 'GET', {}, 7)
  const before = progress()
  const { id } = edit()
  const title = original.lessons[0].title
  const required = file('实操.mp4'), optional = file('拓展.mp4')
  call('/courses/' + id + '/material-batches', 'POST', {
    supplement: false, items: [
      { title, assetId: required, required: true, seconds: 40 },
      { title: '拓展', assetId: optional, required: false },
    ],
  })
  submit(id)
  review(id)
  const current = read(1, 7)
  const after = progress()
  assert.equal(after.length, before.length + 1)
  const progressFields = l => [l.id, l.video_asset_id, l.effective_seconds, l.covered_seconds, l.completed]
  assert.deepEqual(after.slice(0, before.length).map(progressFields), before.map(progressFields))
  assert.equal(after.at(-1).video_asset_id, required)
  assert.equal(after.at(-1).sort_order, before.length + 1)
  assert.equal(after.at(-1).effective_seconds, 0)
  assert.equal(after.at(-1).completed, 0)
  const extra = current.materials.at(-1)
  assert.equal(extra.asset_id, optional)
  assert.equal(extra.material_type, 'VIDEO')
  assert.equal(extra.required, false)
  const archived = demo.read().courses.find(c => c.replaced_by === 1 && c.status === 'ARCHIVED')
  const old = read(archived.id, 1)
  assert.deepEqual(old.lessons.map(l => l.video_asset_id), original.lessons.map(l => l.video_asset_id))
  assert.deepEqual(old.materials.map(m => m.asset_id), original.materials.map(m => m.asset_id))
})
