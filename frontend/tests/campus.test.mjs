import { passFirstStage } from './fixtures.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { academicCatalog,searchCatalog } from '../src/lib/campus.js'
import { learnerPoints } from '../src/lib/academy-points.js'
import { readRoom,updateRoom } from '../src/lib/study-room.js'
import { submitPlan,reviewPlan } from '../src/lib/demo-plan-review.js'

function demoApp(){
  const store = new Map()
  const db = createDemo({getItem:key=>store.get(key),setItem:(key,v)=>store.set(key,v)},()=>Date.now(),true)
  const call=(path,userId=7,body)=>db.dispatch(path,{userId,method:body?'POST':'GET',body})
  call('/me')
  return {db,call}
}

test('课程中心同时展示分配课与开放选修，私有、草稿和待审课程不可自行开通',()=>{
  const {db,call}=demoApp()
  const rows = academicCatalog(db.read(),7)
  assert.equal(rows.filter(c=>c.joined).length,4)
  assert.equal(searchCatalog(rows,'陈知行','能源技术','open').length,1)
  assert.equal(searchCatalog(rows,'','','done').length,1)
  for(const id of [5,6,7,8]){
    assert.ok(!rows.find(c=>c.id===id))
    assert.throws(()=>call('/courses/'+id+'/join',7,{}),{status:403})
  }
})

test('选修加入与阅读确认可重试，学习成果及积分只计一次',()=>{
  const {db,call}=demoApp()
  for(let i=0;i<2;i++) call('/courses/9/join',7,{})
  assert.equal(db.read().enrollments.filter(e=>e.course_id===9).length,1)
  const before=learnerPoints(db.read(),7)
  for(const item of call('/courses/9').materials){
    for(let i=0;i<2;i++) call('/materials/'+item.id+'/acknowledge',7,{})
  }
  assert.equal(learnerPoints(db.read(),7),before+10)
  assert.ok(academicCatalog(db.read(),7).find(c=>c.id===9).complete)
  assert.equal(call('/courses/9',9).course.id,9)
  assert.ok(!db.read().enrollments.some(e=>e.course_id===9 && e.user_id===9))
})

test('私人笔记按用户隔离，讨论在同课学员间共享，未授权人不能访问',()=>{
  const {db}=demoApp()
  passFirstStage(db,7)
  passFirstStage(db,9)
  const state=db.read()
  updateRoom(state,7,1,{kind:'note',text:'笔记',seconds:3,lessonId:10})
  updateRoom(state,7,1,{kind:'post',text:'话题'})
  assert.equal(readRoom(state,9,1).notes.length,0)
  assert.equal(readRoom(state,9,1).posts.length,1)
  assert.throws(()=>readRoom(state,11,1))
  assert.throws(()=>updateRoom(state,9,1,{kind:'remove',id:1}))
})

test('一次离屏重复上报只算一次，第 3 次进预警中心并自动交卷',()=>{
  const {db,call}=demoApp()
  const id=call('/exams/1/start',7,{}).attempt.id
  const report=event=>call('/attempts/'+id+'/events',7,{event})
  const cases=()=>call('/warnings',1).filter(w=>w.attempt_id===id)
  for(let i=0;i<2;i++){report('BLUR');report('BLUR');report('FOCUS')}
  assert.equal(cases().length,0)
  report('BLUR');report('FOCUS');report('BLUR')
  assert.equal(cases().length,1)
  assert.equal(db.read().attempts[0].status,'GRADED')
  assert.equal(db.read().attempts[0].submit_reason,'SCREEN_LIMIT')
  assert.equal(db.read().attempts[0].events.length,5)
})

test('线下计划批前无授权，批准后排期、人员与课程联动，重复审批不会再次发放',()=>{
  const {db,call}=demoApp()
  const date=h=>new Date(Date.now()+3600000*h).toISOString()
  submitPlan(db,8,{title:'实训班',userIds:[7],courseIds:[8],examIds:[],mode:'线下',location:'实训室',
    startAt:date(-4),dueAt:date(72),roomStart:date(-3),roomEnd:date(-2)})
  assert.throws(()=>call('/courses/8'),{status:403})
  reviewPlan(db,1,1,true,'批准')
  assert.throws(()=>reviewPlan(db,1,1,true,'重复'))
  assert.equal(call('/courses/8').course.id,8)
  const plan=db.read().plans.at(-1)
  const summary=()=>call('/dashboards/company',1).plans.find(r=>r.id===plan.id)
  assert.equal(summary().completed_people,0)
  db.dispatch('/offline-sessions/'+plan.requiredSessionId+'/attendance',{method:'PUT',userId:8,
    body:{records:[{userId:7,status:'PRESENT'}],reason:'实训签到'}})
  assert.equal(summary().completed_people,1)
})
