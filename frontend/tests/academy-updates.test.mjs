import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { categories } from '../src/lib/categories.js'
import { addNeed, processNeed } from '../src/lib/academy-catalog.js'
import { myLessons, rateLesson, instructorSummary } from '../src/lib/academy-points.js'
import { pendingTasks, notificationLink } from '../src/lib/reminders.js'
import { dateText } from '../src/lib/rules.js'

function setup() {
  let data
  const db = createDemo({getItem: () => data, setItem: (_, value) => { data = value }}, Date.now, true)
  const call = (path, userId, body, method = body ? 'POST' : 'GET') => db.dispatch(path, {userId, method, body})
  call('/me', 7)
  const tasks = uid => pendingTasks(db.read(), uid)
  const has = (uid, link) => tasks(uid).some(t => t.link === link)
  const update = fn => { const state = db.read(); fn(state); db.save(state) }
  return { db, call, tasks, has, update }
}

test('分类仅管理员可新增，处理空白、大小写和全角字符，创建后可用于新课', () => {
  const { db, call } = setup()
  const add = (name, uid = 1) => call('/admin/categories', uid, { name })
  for (const uid of [7,8,11]) assert.throws(() => add('设备点检',uid), {status:403})
  assert.throws(() => add('   '), {status:400})
  assert.throws(() => add('很'.repeat(41)), {status:400})
  assert.throws(() => add('安全生产'), {status:409})
  assert.equal(add(' 设备  SOP '), '设备 SOP')
  assert.throws(() => add('设备　ｓｏｐ'), {status:409})
  assert.ok(categories(db.read()).includes('设备 SOP'))
  const course = call('/courses',7,{title:'操作手册',category:'设备 SOP'})
  assert.equal(course.category, '设备 SOP')
  assert.ok(db.read().audit.some(row => row.action === 'CATEGORY_CREATE'))
})

test('新课需求消息与待办分开，读取消息不销单，处理后同步从两名管理员的待办移除', () => {
  const { call, has, update } = setup()
  update(s => addNeed(s,7,{title:'焊接手册',category:'工艺',audience:'生产人员',goal:'按规范操作'}))
  const link = '/needs?handle=1'
  for (const uid of [1,2]) assert.ok(has(uid, link))
  for (const uid of [7,8,11]) assert.ok(!has(uid,link))
  const n = call('/notifications',1).find(r=>r.body==='焊接手册')
  assert.equal(notificationLink(n),link)
  assert.throws(()=>call('/notifications/'+n.id+'/read',2,{}),{status:404})
  call('/notifications/'+n.id+'/read',1,{})
  assert.ok(has(1,link))
  update(s => processNeed(s,1,1,{ action:'ASSIGN', assignee:8, note:'请制作讲义' }))
  assert.ok(!has(1,link) && !has(2,link))
  const author = call('/notifications',8)[0]
  assert.ok(author.link.startsWith('/creation?edit=') && has(8, author.link))
  assert.equal(call('/notifications',7)[0].link,'/needs?request=1')
})

test('已加入课程可在未完成时评价，更新满意度不刷进度或重复计分，讲师得分有独立权限', () => {
  const { db, call, update } = setup()
  const feedback = (cid, rating) => call('/courses/'+cid+'/feedback',7,{rating, comment:'建议增加案例'})
  assert.throws(()=>feedback(7,4),{status:403})
  assert.throws(()=>feedback(9,4),{status:403})
  assert.throws(()=>feedback(1,6),{status:400})
  feedback(1,4)
  feedback(1,5)
  update(s=>{
    const target = myLessons(s,7).find(l=>l.courseId===1)
    rateLesson(s,7,target.key,[5,4,3])
    assert.throws(()=>rateLesson(s,7,target.key,[5,5,5]))
  })
  const s=db.read()
  assert.equal(s.feedback.length,1)
  assert.equal(s.feedback[0].rating,5)
  assert.equal(s.enrollments.find(e=>e.user_id===7 && e.course_id===1).completed,false)
  assert.deepEqual(instructorSummary(s,7),[])
  assert.deepEqual(instructorSummary(s,11),[])
  assert.equal(instructorSummary(s,1).find(r=>r.id===8).score,80)
  assert.equal(instructorSummary(s,8)[0].responses,1)
})

test('待办关联待阅卷、作业、预警、线下考勤，处理后删除并保留通知链接', () => {
  const { call, has, tasks, update } = setup()
  assert.ok(has(7,'/courses/1?tab=homework'))
  call('/assignments/1/submissions',7,{ content:'作业内容' })
  assert.ok(!has(7,'/courses/1?tab=homework'))
  assert.ok(has(8,'/teaching?course=1&learner=7'))
  assert.ok(has(8,'/offline-training?session=1'))
  assert.ok(has(1,'/reviews?course=6') && has(2,'/warnings?warning=1'))
  assert.ok(!tasks(7).some(t=>['教学','审批','预警'].includes(t.group)))
  const attempt = call('/exams/3/start',7,{}).attempt
  assert.ok(has(7,'/attempt/'+attempt.id))
  call('/attempts/'+attempt.id+'/submit',7,{})
  const link = '/assessment?grade='+attempt.id
  assert.ok(has(8,link) && has(1,link) && !has(7,link))
  for (const task of tasks(8)) if(task.date) assert.doesNotThrow(()=>dateText(task.date))
  update(s => {
    s.warnings[0].status='REVIEW'
    s.warnings[0].handler_id=1
    s.submissions[0].score=0
    s.offlineAttendance.forEach(a=>a.status='PRESENT')
  })
  assert.ok(!has(1,'/warnings?warning=1') && has(2,'/warnings?warning=1'))
  assert.ok(!has(8,'/teaching?course=1&learner=7') && !has(8,'/offline-training?session=1'))
  assert.ok(call('/notifications',8).some(n=>n.link==='/teaching?course=1&learner=7'))
})

test('课程收回公共范围不再催学，部门计划申请和加课待办按审批人权限显示', () => {
  const { call, has, update } = setup()
  call('/courses/9/join',7,{})
  assert.ok(has(7,'/courses/9'))
  call('/admin/courses/9/visibility',1,{public:false,reason:'部门培训调整'},'PUT')
  assert.ok(!has(7,'/courses/9'))
  call('/learning-requests',11,{courseIds:[8],userIds:[10],reason:'部门加课'})
  const link='/learning-requests?request=1'
  assert.ok(has(1,link) && !has(11,link))
  call('/learning-requests/1/review',1,{ approve:true, note:'同意' })
  assert.ok(!has(1,link) && has(10,'/courses/8'))
  update(s=>{ s.planReviews=[{id:3,ownerId:11,title:'部门培训',status:'待评审'}] })
  assert.ok(has(1,'/manage/plans?review=3') && !has(11,'/manage/plans?review=3'))
  assert.equal(call('/notifications',11)[0].link,link)
})

test('旧通知按主题回到相关模块，链接仅使用内部页面', () => {
  assert.equal(notificationLink({title:'学习异常预警 #3'}),'/warnings?warning=3')
  assert.equal(notificationLink({title:'线下培训安排 #2'}),'/offline-training?session=2')
  assert.equal(notificationLink({title:'个人加课申请待处理'}),'/learning-requests')
  assert.equal(notificationLink({title:'考试阅卷已完成',link:'https://example.com/'}),'/exams')
})
