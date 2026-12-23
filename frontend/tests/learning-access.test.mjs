import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { academicCatalog } from '../src/lib/campus.js'
import { readRoom } from '../src/lib/study-room.js'
import { addNeed, processNeed } from '../src/lib/academy-catalog.js'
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

test('所有已授权课程可提前学习，阶段只约束考试与通关', () => {
  const { db, call } = fixture()
  const stages = call('/paths/1').stages
  assert.deepEqual(stages.map(t => t.unlocked), [true, false, false])
  assert.equal(call('/plans/1').progress[0].stage_lock, undefined)
  const available = academicCatalog(db.read(),7).find(c => c.id === 1)
  assert.equal(available.lessons.length, 3)
  assert.ok(available.materials.length && available.assignments.length)
  for (const path of ['/courses/1','/courses/1/coursework','/courses/1/learning-status','/courses/1/progress'])
    assert.ok(call(path))
  assert.ok(call('/lessons/12/sessions',{}).sessionId)
  call('/materials/1/acknowledge',{})
  call('/assignments/1/submissions',{content:'学习心得'})
  assert.ok(call('/courses/1/ai/ask',{question:'操作前如何准备？'}).answer)
  assert.ok(readRoom(db.read(),7,1))
  assert.equal(call('/exams')[1].zone, 'LEARNING_REQUIRED')
  assert.match(call('/exams')[1].stage_lock, /融入与认知/)
  assert.throws(() => call('/paths/1/certificate',{}))
  assert.equal(call('/courses/1', undefined, 8).lessons.length, 3)
  assert.ok(call('/courses/9/join',{}))
})

test('前序通关仅开放下一阶段考核，其他用户保持原状，阶段按序号而非录入顺序计算', () => {
  const { db, call, edit } = fixture()
  edit(s => s.paths[0].stages.reverse())
  passFirstStage(db)
  assert.deepEqual(call('/paths/1').stages.map(t => t.unlocked), [true, true, false])
  assert.equal(call('/courses/1').lessons.length, 3)
  assert.ok(call('/lessons/12/sessions',{}).sessionId)
  assert.equal(call('/courses/1',undefined,9).lessons.length, 3)
  assert.deepEqual(call('/paths/1',undefined,9).stages.map(t => t.unlocked), [true, false, false])
  assert.equal(call('/courses/4').course.id, 4)
  assert.equal(call('/paths/1').stages[2].unlocked, false)
  edit(s => s.enrollments.filter(e => e.user_id === 7 && [1,3].includes(e.course_id)).forEach(e => e.completed = true))
  assert.equal(call('/courses/4').course.id, 4)
  assert.equal(call('/paths/1').stages[2].unlocked, false)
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
  assert.equal(call('/courses/4').course.id, 4)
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

test('公共课改回指定后保留历史和单独授权，其他自主加入者无法继续访问', () => {
  const {db,call} = fixture()
  const change = (open, userIds = [], actor = 1) => call('/admin/courses/7/visibility',
    {public:open,userIds,reason:'培训对象调整'},actor,'PUT')
  const hidden = uid => {
    assert.ok(!academicCatalog(db.read(),uid).some(c=>c.id===7))
    assert.ok(!call('/courses',undefined,uid).some(c=>c.id===7))
    assert.throws(()=>call('/courses/7',undefined,uid),{status:403})
    assert.throws(()=>readRoom(db.read(),uid,7))
  }
  hidden(7)
  assert.throws(()=>change(true,[],8),{status:403})
  change(true)
  for (const uid of [7,9]) call('/courses/7/join',{},uid)
  const lesson = call('/courses/7',undefined,9).lessons[0]
  const {sessionId} = call('/lessons/'+lesson.id+'/sessions',{},9)
  change(false,[7])
  assert.equal(call('/courses/7').course.id,7)
  hidden(9)
  assert.ok(db.read().enrollments.some(e=>e.course_id===7 && e.user_id===9))
  assert.ok(!db.read().sessions.find(s=>s.id===sessionId).active)
  assert.throws(()=>call('/lessons/'+lesson.id+'/sessions',{},9),{status:403})
  change(true)
  call('/courses/7/join',{},9)
  assert.equal(db.read().enrollments.filter(e=>e.course_id===7 && e.user_id===9).length,1)
})

test('个人加课通知组织发展部，受理后仅给申请人授权，防止自审或重复授权', () => {
  const {db,call,edit} = fixture()
  const form={kind:'ACCESS',title:'学习质量复盘方法',category:'个人加课',audience:'本人',goal:'改善工作质量'}
  const grant={action:'GRANT',courseId:7,note:'符合培训需求'}
  edit(s=>{
    const request = addNeed(s,7,form)
    assert.ok(s.notifications.some(n=>n.user_id===1 && n.title==='个人加课申请待处理'))
    assert.throws(()=>processNeed(s,8,request.id,grant))
    assert.throws(()=>processNeed(s,1,request.id,{...grant,courseId:5}))
    processNeed(s,1,request.id,grant)
    assert.throws(()=>processNeed(s,1,request.id,grant))
    const own = addNeed(s,1,form)
    assert.throws(()=>processNeed(s,1,own.id,grant))
  })
  assert.equal(call('/courses/7').course.id,7)
  assert.throws(()=>call('/courses/7',undefined,9),{status:403})
  assert.ok(db.read().notifications.some(n=>n.user_id===7 && n.title==='个人加课处理进度'))
})

test('计划执行状态仅负责人及管理员可调整，更新有留痕，不影响课程授权和发布状态', () => {
  const {db,call} = fixture()
  const set = (status,actor) => call('/plans/1/execution',{status,note:'调整安排'},actor,'PUT')
  assert.throws(()=>set('PAUSED',7),{status:403})
  assert.throws(()=>set('INVALID',1),{status:400})
  assert.equal(set('PAUSED',8).execution_status,'PAUSED')
  assert.equal(set('PAUSED',8).status,'PUBLISHED')
  assert.equal(db.read().audit.filter(a=>a.action==='PLAN_EXECUTION').length,1)
  assert.ok(db.read().notifications.some(n=>n.user_id===7 && n.title==='培训计划状态更新'))
  assert.equal(call('/courses/1').course.id,1)
  assert.equal(set('AUTO',1).execution_status,'AUTO')
})

test('升级 V2.1 选修数据时区分自主加入与后续授权，兼容早期文字审计记录', () => {
  const {db,call,edit} = fixture()
  for (const uid of [7,9]) call('/courses/9/join',{},uid)
  edit(s => {
    delete s.accessVersion
    for (const e of s.enrollments) delete e.source
    s.audit.push({action:'COURSE_GRANT',target:'9',detail:'旧记录'})
    s.audit.push({action:'COURSE_GRANT',target:'7,10',detail:JSON.stringify({courseIds:[9]})})
  })
  call('/admin/courses/9/visibility',{public:false,reason:'仅限指定人员'},1,'PUT')
  assert.equal(call('/courses/9').course.id,9)
  assert.throws(()=>call('/courses/9',undefined,9),{status:403})
  assert.equal(db.read().enrollments.filter(e=>e.course_id===9).length,2)
})
