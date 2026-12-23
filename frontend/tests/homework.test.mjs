import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { homeworkMime } from '../src/lib/demo-homework.js'

function fixture() {
  let saved
  let now = Date.now()
  const db = createDemo({ getItem: () => saved, setItem: (_, value) => { saved = value } }, () => ++now, true)
  const call = (path, userId = 7, body, method = body ? 'POST' : 'GET') =>
    db.dispatch(path, { userId, method, body })
  const file = (id, name, userId = 7, content_type = homeworkMime(name)) =>
    call('/files', userId, { id, name, size_bytes: 12, content_type })
  const submit = (body, userId) => call('/assignments/1/submissions', userId, body)
  const grade = (id, body, userId = 8) => call('/submissions/' + id + '/grade', userId, body, 'PUT')
  return { call, file, submit, grade }
}

test('作业允许文字、纯附件、混合提交，提交人和讲师能获取本人所交文件', () => {
  const {call,file,submit} = fixture()
  const latest = () => call('/courses/1/coursework').submissions[0]
  submit({content:'文字说明'})
  assert.equal(latest().content,'文字说明')
  file('a','工作表.xlsx')
  file('b','讲义.PDF')
  submit({assetIds:['a']})
  assert.equal(latest().attachments[0].name,'工作表.xlsx')
  submit({content:'本次提交',assetIds:['a','b']})
  assert.deepEqual(call('/submissions/1/attachment',8),latest().attachments)
  assert.equal(latest().content,'本次提交')
  assert.equal(call('/courses/1/coursework').submissions.length,1)
  assert.equal(call('/submissions/1/attachment').length,2)
  assert.ok(call('/notifications',8).some(n=>n.title==='作业待评价' && n.body.includes('张楠')))
})

test('不得提交空作业、未授权附件、重复文件或伪造附件格式，不能查阅同学的提交', () => {
  const {call,file,submit} = fixture()
  file('a','检查表.docx')
  file('b','检查表.png',7,'application/octet-stream')
  assert.throws(()=>submit({content:'    ',assetIds:[]}),{status:400})
  assert.throws(()=>submit({assetIds:['a']},9),{status:403})
  assert.throws(()=>submit({assetIds:['a','a']}),{status:400})
  assert.throws(()=>submit({assetIds:['b']}),{status:400})
  assert.throws(()=>submit({content:'非参训学员'},11),{status:403})
  submit({assetIds:['a']})
  assert.equal(call('/courses/1/coursework',9).submissions.length,0)
  assert.throws(()=>call('/submissions/1/attachment',9),{status:403})
})

test('讲师能查看本课程学员的课程、考试及参训证据，权限独立校验', () => {
  const {call} = fixture()
  const path = '/courses/1/learners/7/study-record'
  const record = call(path,8)
  assert.equal(record.lessons.length,3)
  assert.equal(record.lessons.reduce((sum,l)=>sum+l.effective_seconds,0),40)
  assert.equal(record.exams[0].title,'岗位安全操作考核')
  assert.equal(record.attendance[0].status,'REGISTERED')
  assert.deepEqual(call(path,1),record)
  assert.throws(()=>call(path,9),{status:403})
  assert.throws(()=>call('/courses/1/learners/11/study-record',8),{status:404})
})

test('作业评价限授课人或管理员，重新提交后清空旧分数，旧稿不能误评', () => {
  const {call,submit,grade} = fixture()
  submit({content:'原稿'})
  const latest = () => call('/courses/1/coursework').submissions[0]
  const body = {score:0,feedback:'未覆盖重点',submittedAt:latest().submitted_at}
  assert.throws(()=>grade(1,body,9),{status:403})
  assert.throws(()=>grade(1,{...body,score:101}),{status:400})
  grade(1,body)
  assert.equal(latest().score,0)
  assert.equal(latest().feedback,body.feedback)
  submit({content:'修订稿'})
  assert.equal(latest().score,null)
  assert.equal(latest().feedback,null)
  assert.throws(()=>grade(1,body),{status:409})
  grade(1,{...body,submittedAt:latest().submitted_at,score:95},1)
  assert.equal(latest().score,95)
  assert.ok(call('/notifications').some(n=>n.title==='作业评价已发布'))
})
