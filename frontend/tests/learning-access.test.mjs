import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { academicCatalog } from '../src/lib/campus.js'
import { readRoom } from '../src/lib/study-room.js'
import { passFirstStage } from './fixtures.mjs'

function fixture() {
  let data
  let now = Date.now()
  const db = createDemo({ getItem: () => data, setItem: (_, v) => data = v }, () => now, true)
  const call = (path, body, userId = 7, method = body ? 'POST' : 'GET') =>
    db.dispatch(path, { userId, method, body })
  const edit = fn => { const state = db.read(); fn(state); db.save(state) }
  call('/me')
  return { db, call, edit, advance: ms => now += ms }
}

test('阶段进度约束课程详情、资料确认、课时、笔记、讨论、作业、问答和考试，培训计划不绕过阶段', () => {
  const { db, call } = fixture()
  const stages = call('/paths/1').stages
  assert.deepEqual(stages.map(t => t.unlocked), [true, false, false])
  assert.match(call('/plans/1').progress[0].stage_lock, /融入与认知/)
  const locked = academicCatalog(db.read(),7).find(c => c.id === 1)
  assert.equal(locked.locked_path_id, 1)
  assert.equal(locked.materials.length + locked.lessons.length + locked.assignments.length, 0)
  for (const path of ['/courses/1','/courses/1/coursework','/courses/1/learning-status','/courses/1/progress'])
    assert.throws(() => call(path), { status: 403 })
  for (const path of ['/lessons/12/sessions','/materials/1/acknowledge','/assignments/1/submissions','/courses/1/ai/ask'])
    assert.throws(() => call(path, {}), { status: 403 })
  assert.throws(() => readRoom(db.read(),7,1), /融入与认知/)
  assert.equal(call('/exams')[1].zone, 'LEARNING_REQUIRED')
  assert.match(call('/exams')[1].stage_lock, /融入与认知/)
  assert.throws(() => call('/paths/1/certificate',{}))
  assert.equal(call('/courses/1', undefined, 8).lessons.length, 3)
  assert.ok(call('/courses/9/join',{}))
})

test('前序通关仅开放下一阶段，其他用户保持原状，阶段按序号而非录入顺序计算', () => {
  const { db, call, edit } = fixture()
  edit(s => s.paths[0].stages.reverse())
  passFirstStage(db)
  assert.deepEqual(call('/paths/1').stages.map(t => t.unlocked), [true, true, false])
  assert.equal(call('/courses/1').lessons.length, 3)
  assert.ok(call('/lessons/12/sessions',{}).sessionId)
  assert.throws(() => call('/courses/1',undefined,9), {status:403})
  assert.throws(() => call('/courses/4'), /岗位基本功/)
  edit(s => s.enrollments.filter(e => e.user_id === 7 && [1,3].includes(e.course_id)).forEach(e => e.completed = true))
  assert.throws(() => call('/courses/4'), /岗位基本功/)
  const {attempt} = call('/exams/2/start',{})
  call('/attempts/'+attempt.id+'/answers',{questionId:103,answer:'B'},7,'PUT')
  call('/attempts/'+attempt.id+'/submit',{})
  assert.equal(call('/courses/4').course.id, 4)
})

test('多条路线复用同一门当前必修课时不互相封锁，未分配的考试不阻塞该员工', () => {
  const { db, call, edit } = fixture()
  edit(s => {
    s.paths[0].stages[2].courseIds.push(2)
    s.paths.push({id:99,published:true,users:[7],stages:[{id:4,courseIds:[1],sort_order:1}]})
    s.exams[2].stage_id = 1
    s.exams[2].userIds = [9]
  })
  assert.equal(call('/courses/1').course.id, 1)
  assert.equal(call('/courses/2').course.id, 2)
  assert.throws(() => call('/courses/4'), /融入与认知/)
  passFirstStage(db)
  assert.ok(call('/paths/1').stages[1].unlocked)
})

test('保留旧尝试与零分，超过原上限后仍能重考，通过即停止且每次记录独立', () => {
  const { db, call, edit } = fixture()
  edit(s => s.exams[0].max_attempts = 2)
  const ids = new Set()
  for(let n=1;n<=4;n++) {
    const {attempt} = call('/exams/1/start',{})
    assert.equal(attempt.attempt_no,n)
    assert.equal(call('/exams/1/start',{}).attempt.id,attempt.id)
    ids.add(attempt.id)
    const url='/attempts/'+attempt.id
    call(url+'/answers',{questionId:101,answer:'A'},7,'PUT')
    const view = call(url+'/submit',{})
    assert.equal(view.attempt.score,0)
    assert.deepEqual(view.answers.map(a=>a.answer), ['A',''])
    assert.equal(call('/exams')[0].zone,'RETAKE')
    assert.equal(call('/paths/1').stages[1].unlocked,false)
  }
  assert.equal(ids.size,4)
  const success = passFirstStage(db)
  assert.equal(success.attempt.score,100)
  assert.equal(success.attempt.attempt_no,5)
  assert.equal(call('/exams')[0].zone,'COMPLETED')
  assert.throws(()=>call('/exams/1/start',{}), /已经通过/)
  const first='/attempts/'+[...ids][0]
  assert.equal(call(first).attempt.score,0)
  assert.throws(()=>call(first,undefined,9),{status:403})
  assert.ok(call(first).questions.every(q=>!('answer' in q) && !('explanation' in q)))
})

test('含简答题的试卷先返回客观题分数，全部批完后发布评语及成绩，等待期间不可重考', () => {
  const {call}=fixture()
  const {attempt} = call('/exams/3/start',{})
  const url='/attempts/'+attempt.id
  call(url+'/answers',{questionId:301,answer:'B'},7,'PUT')
  call(url+'/answers',{questionId:302,answer:'核验资料'},7,'PUT')
  const submitted=call(url+'/submit',{})
  assert.equal(submitted.answers[0].score,40)
  const grade=(questionId,score)=>call('/teaching'+url+'/grade',{questionId,score,feedback:'已核实'},8,'PUT')
  grade(302,20)
  assert.equal(call(url).attempt.score,null)
  assert.equal(call(url).answers[1].score,null)
  assert.equal(call(url).answers[1].grading_feedback,null)
  assert.ok(!('answers' in call('/exams')[2].attempts[0]))
  assert.throws(()=>call('/exams/3/start',{}), /等待阅卷/)
  grade(303,0)
  assert.equal(call(url).answers[1].grading_feedback,'已核实')
  assert.equal(call(url).attempt.score,60)
  assert.equal(call('/exams/3/start',{}).attempt.attempt_no,2)
})

test('考试到时自动交卷，开放期结束后仍可查看成绩，不能重考', () => {
  const {call,advance}=fixture()
  const {attempt}=call('/exams/1/start',{})
  advance(16*60000)
  assert.equal(call('/exams')[0].zone,'RETAKE')
  advance(16*86400000)
  assert.equal(call('/attempts/'+attempt.id).attempt.score,0)
  assert.throws(()=>call('/exams/1/start',{}), /开放时间/)
})

test('内训师安排考试需覆盖试卷课程，检索勾选后仅向选中员工发放，不改变课程授权', () => {
  const {call}=fixture()
  const exam = {
    title:'混合技能考核', paperId:1, passScore:80, durationMinutes:45,
    startAt:new Date(Date.now()-10000).toISOString(), endAt:new Date(Date.now()+86400000).toISOString(),
    prerequisiteCourseIds:[2,1], userIds:[7,7], maxAttempts:1,
  }
  assert.throws(()=>call('/exams',{...exam,prerequisiteCourseIds:[1]},8), /覆盖试卷/)
  assert.throws(()=>call('/exams',{...exam,stageId:1},8), {status:403})
  assert.throws(()=>call('/exams',{...exam,stageId:1},1), /已发布路线/)
  const scheduled=call('/exams',exam,8)
  assert.ok(!('max_attempts' in scheduled) && !('maxAttempts' in scheduled))
  assert.deepEqual(scheduled.userIds,[7])
  assert.equal(call('/exams').at(-1).exam.id,scheduled.id)
  assert.equal(call('/exams').at(-1).zone,'LEARNING_REQUIRED')
  assert.ok(!call('/exams',undefined,9).some(row=>row.exam.id===scheduled.id))
  assert.throws(()=>call('/exams/'+scheduled.id+'/start',{},9),{status:403})
})
