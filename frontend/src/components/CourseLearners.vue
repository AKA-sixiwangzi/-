<script setup>
import LearningExport from './LearningExport.vue'
import { completionText } from '../lib/learning-records.js'
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api, perform, session, ui } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import { dateText } from '../lib/rules.js'
import Icon from './Icon.vue'
import Empty from './Empty.vue'
import LoadState from './LoadState.vue'
import Modal from './Modal.vue'
import HomeworkFiles from './HomeworkFiles.vue'

const props = defineProps({ courseId: Number })
const route = useRoute()
const id = Number(route.query.learner)
const planId = Number(route.query.plan)
const course = ref(null), learners = ref([]), departments = ref([])
const work = ref({assignments:[], submissions:[]}), record = ref(null)
const score = ref({}), feedback = ref({})
const creating = ref(false), assignment = ref({ title:'', instructions:'' })
const search = ref(''), filter = ref('all')
const base = '/courses/' + props.courseId
const {loading, error, reload} = useLoad(async () => {
  const [people, org, tasks] = await Promise.all([
    api(base + '/learners'), api('/organization'), api(base + '/coursework'),
  ])
  course.value = tasks.course || (await api(base)).course
  learners.value = people
  departments.value = org.departments
  work.value = tasks
  if (id) {
    if (!people.some(u => u.id === id)) throw new Error('学员未参加本课程')
    if (session.mode === 'demo') record.value = await api(base + '/learners/' + id + '/study-record')
    for (const sub of tasks.submissions.filter(s => s.user_id === id)) {
      score.value[sub.id] = sub.score ?? ''
      feedback.value[sub.id] = sub.feedback || ''
    }
  }
})
const students = computed(() => learners.value.map(person => {
  const submissions = work.value.submissions.filter(s => s.user_id === person.id)
  return {
    ...person,
    department: departments.value.find(d => d.id === person.department_id)?.name || '未设置部门',
    count: submissions.length,
    pending: submissions.filter(s => s.score == null).length,
    evaluated: submissions.filter(s => s.score != null).length,
  }
}))
const student = computed(() => students.value.find(u => u.id === id))
const tasks = computed(() => work.value.assignments.map(a => ({
  ...a, submission: work.value.submissions.find(s => s.assignment_id === a.id && s.user_id === id),
})))
const visible = computed(() => students.value.filter(u => {
  const match = [u.display_name,u.department,u.employee_no,u.username].join(' ').toLowerCase().includes(search.value.trim().toLowerCase())
  return match && (filter.value === 'all' || (filter.value === 'pending' && u.pending) ||
    (filter.value === 'missing' && u.count < work.value.assignments.length) ||
    (filter.value === 'graded' && u.evaluated && u.evaluated === work.value.assignments.length))
}))
const records = computed(() => (student.value ? [student.value] : visible.value).map(u => ({
  ...u, course_id: props.courseId, title: course.value.title,
})))
const pendingCount = computed(() => work.value.submissions.filter(s => s.score == null).length)
const time = seconds => {
  const n = Math.floor(seconds || 0)
  return n < 60 ? n + ' 秒' : Math.floor(n/60) + ' 分 ' + (n%60) + ' 秒'
}
const attendance = {REGISTERED:'待签到',PRESENT:'已出勤',ABSENT:'缺席',EXCUSED:'已请假'}
function examText(r) {
  if (r.status === 'GRADED') return r.score + ' 分 · ' + (r.passed ? '通过' : '未通过')
  return r.status === 'IN_PROGRESS' ? '考试中' : r.status === 'PENDING_GRADE' ? '待阅卷' : '未考试'
}
async function publish() {
  await perform(async () => {
    await api(base + '/assignments','POST',assignment.value)
    creating.value = false
    assignment.value = {title:'', instructions:''}
    await reload()
  },'作业已发布')
}
function valid(sub) {
  return Number.isInteger(score.value[sub.id]) && score.value[sub.id] >= 0 && score.value[sub.id] <= 100 &&
    feedback.value[sub.id]?.trim()
}
async function grade(sub) {
  if (!valid(sub) || ui.busy) return
  await perform(async () => {
    await api('/submissions/' + sub.id + '/grade', 'PUT', {
      score: score.value[sub.id], feedback: feedback.value[sub.id].trim(),
      ...(session.mode === 'demo' ? { submittedAt: sub.submitted_at ?? null } : {}),
    })
    work.value = await api(base + '/coursework')
  },'作业评价已保存')
}
</script>
<template>
  <div class="learner-view">
    <div class="btn-row back">
      <RouterLink v-if="id" :to="{path:'/teaching',query:{course:courseId}}" class="text-link"><span aria-hidden="true">←</span> 返回学员列表</RouterLink>
      <RouterLink v-else to="/teaching" class="text-link"><span aria-hidden="true">←</span> 返回我的课程</RouterLink>
      <RouterLink v-if="planId" :to="{path:'/teaching/plans',query:{plan:planId}}" class="text-link">返回培训计划</RouterLink>
    </div>
    <LoadState :loading="loading" :error="error" @retry="reload">
      <header class="page-heading">
        <div>
          <p class="eyebrow">{{student?'LEARNER PROFILE':'COURSE ROSTER'}}</p>
          <h1>{{student ? student.display_name + ' · 学习档案' : course.title}}</h1>
          <p v-if="student">{{student.department}}　·　{{course.title}}</p>
          <p v-else>参训 {{students.length}} 人　·　已布置 {{work.assignments.length}} 项作业　·　待评价 {{pendingCount}} 份</p>
        </div>
        <div class="btn-row">
          <LearningExport :records="records" label="课程" />
          <button v-if="!student && course.status!=='ARCHIVED'" class="btn" @click="creating=true"><Icon name="plus" :size="16"/>布置新作业</button>
        </div>
      </header>
      <section v-if="!student" class="panel">
        <header class="heading">
          <h2>学员学习与作业</h2>
          <div class="btn-row">
            <input type="search" aria-label="搜索学员" v-model="search" placeholder="搜索姓名、工号或部门"/>
            <select aria-label="筛选作业状态" v-model="filter">
              <option value="all">全部学员</option><option value="pending">有待评价作业</option>
              <option value="missing">有未交作业</option><option value="graded">全部已评价</option>
            </select>
          </div>
        </header>
        <div v-if="visible.length" class="people">
          <div class="person head"><span>学员 / 部门</span><span>学习状态</span><span>有效时长</span><span>学习完成时间</span><span>已交 / 应交</span><span>待评价</span><span>操作</span></div>
          <RouterLink v-for="u in visible" :key="u.id" class="person" :to="{path:'/teaching',query:{course:courseId,learner:u.id}}">
            <span><strong>{{u.display_name}}</strong><small>{{u.department}}{{u.employee_no ? ' · '+u.employee_no : ''}}</small></span>
            <span>{{u.completed ? '已完成':'待完成'}}</span>
            <span>{{time(u.effective_seconds)}}</span>
            <span class="completed-at"><em>学习完成时间　</em>{{completionText(u)}}</span>
            <span><em>已交 </em>{{u.count}} / {{work.assignments.length}} 份</span>
            <span :class="{attention:u.pending}"><em>待评价 </em>{{u.pending}} 份</span>
            <b>查看详情 <Icon name="right" :size="14"/></b>
          </RouterLink>
        </div>
        <Empty v-else :title="students.length?'没有匹配的学员':'尚未有员工分配到本课程'"/>
      </section>

      <template v-else>
        <div class="overview">
          <div>课程状态<strong>{{student.completed?'已完成':'待完成'}}</strong></div>
          <div>有效播放时长<strong>{{time(student.effective_seconds)}}</strong></div>
          <div>已提交作业<strong>{{student.count}} / {{tasks.length}} 份</strong></div>
          <div>待评价<strong>{{student.pending}} 份</strong></div>
        </div>
        <div class="columns">
          <section class="panel">
            <h2>作业与评价</h2>
            <article v-for="task in tasks" :key="task.id" class="task">
              <header class="heading">
                <h3>{{task.title}}</h3>
                <span class="tag">{{!task.submission?'未提交':task.submission.score==null?'待评价':task.submission.score+' 分'}}</span>
              </header>
              <p class="instructions">{{task.instructions}}</p>
              <template v-if="task.submission">
                <small>学员提交　{{dateText(task.submission.submitted_at)}}</small>
                <p v-if="task.submission.content">{{ task.submission.content }}</p>
                <HomeworkFiles :key="task.submission.submitted_at" :submission="task.submission"/>
                <form v-if="student.id!==session.me.user.id" @submit.prevent="grade(task.submission)">
                  <label class="field"><span>评分（0—100）</span>
                    <input type="number" v-model.number="score[task.submission.id]" min="0" max="100" required /></label>
                  <label class="field"><span>评价反馈</span>
                    <textarea v-model="feedback[task.submission.id]" rows="2" maxlength="2000" placeholder="填写改进建议" required /></label>
                  <button class="btn" :disabled="!!ui.busy || !valid(task.submission)">保存评价</button>
                </form>
                <p v-else>{{ task.submission.feedback || '本人作业须由其他老师评价。' }}</p>
              </template>
            </article>
            <Empty v-if="!tasks.length" title="本课程尚未布置作业" />
          </section>
          <aside class="panel">
            <h2>课程学习情况</h2>
            <div class="line"><span>学习完成时间</span>{{completionText(student)}}</div>
            <template v-if="record">
              <div class="line" v-for="lesson in record.lessons" :key="lesson.id">
                <span>{{lesson.title}}<small>有效时长 {{time(lesson.effective_seconds)}}</small></span>
                <b>{{lesson.completed?'已完成':'待完成'}}</b>
              </div>
              <div class="line" v-for="m in record.materials" :key="'m'+m.id">
                <span>{{m.title}}</span><b>{{m.acknowledged?'已读':'未读'}}</b>
              </div>
              <template v-if="record.exams.length">
                <h3>课程考试</h3>
                <div class="line" v-for="e in record.exams" :key="'e'+e.id">
                  <span>{{e.title}}</span><b>{{examText(e)}}</b>
                </div>
              </template>
              <template v-if="record.attendance.length">
                <h3>线下参训</h3>
                <div class="line" v-for="event in record.attendance" :key="'s'+event.id">
                  <span>{{event.title}}</span><b>{{attendance[event.status]}} {{event.score!=null?event.score+' 分':''}}</b>
                </div>
              </template>
            </template>
            <p v-else>{{student.completed?'课程已完成':'课程待完成'}}，累计有效学习 {{time(student.effective_seconds)}}。</p>
          </aside>
        </div>
      </template>
    </LoadState>

    <Modal v-if="creating" title="布置新作业" @close="creating=false">
      <form class="form-grid" @submit.prevent="publish">
        <label class="field span-2"><span>作业标题</span><input v-model="assignment.title" required maxlength="200" /></label>
        <label class="field span-2"><span>实践要求</span><textarea v-model="assignment.instructions" required maxlength="3000" /></label>
        <button class="btn" :disabled="!!ui.busy || !assignment.title.trim() || !assignment.instructions.trim()">发布作业</button>
      </form>
    </Modal>
  </div>
</template>

<style scoped>
.learner-view {overflow-wrap:anywhere;color:#294768}
.learner-view .back {margin-bottom:18px}
.learner-view .back a {font-size:13px;color:#003f98}
.learner-view .page-heading p:last-child,.learner-view small {color:#607590;font-size:13px}
.learner-view .page-heading {flex-wrap:wrap}
.learner-view h2 {font-size:17px}
.heading,.line {display:flex;gap:12px;align-items:center;justify-content:space-between}
.heading {flex-wrap:wrap}
.heading .btn-row input,.heading .btn-row select {font-size:13px;max-width:100%}
.people {margin-top:16px}
.person {display:grid;align-items:center;gap:10px;grid-template-columns:1.6fr .8fr 1fr 1.6fr 1fr .7fr 95px;border-bottom:1px solid #eef2f7;padding:18px;font-size:14px}
.person:not(.head):hover {background:#f5f9ff}
.person.head {font-size:12px;color:#607590;background:#f4f7fb;padding-block:13px}
.person strong,.person b {color:var(--blue)}
.person b {display:flex;align-items:center;justify-content:space-between;font-size:13px}
.person em {display:none;font-style:normal}
.person .attention {color:#945b00;font-weight:600}
.learner-view small {display:block;margin-top:6px;font-size:12px}
.overview {display:grid;grid-template-columns:repeat(4,1fr);border-radius:12px;padding:22px 0;background:linear-gradient(110deg,#00274c,#003f98);color:#d2e2ff;font-size:13px}
.overview div {padding:0 25px;border-right:1px solid #ffffff30}
.overview strong {display:block;margin-top:8px;color:white;font-size:21px}
.overview div:last-child strong {color:#ffcb0b}
.columns {margin-top:18px;display:grid;align-items:start;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:18px}
.task,.line {border-top:1px solid #edf1f7;margin-top:15px;padding-top:15px}
.task .tag {font-size:13px;color:#003f98}
.task p,aside p {white-space:pre-wrap;font-size:14px;line-height:1.8;margin-top:10px}
.task .instructions {font-size:13px;color:#59718e;margin-bottom:20px}
.task form {display:grid;grid-template-columns:138px minmax(0,1fr);gap:14px;margin-top:16px;padding-top:14px;border-top:1px dashed #d8e5f4}
.task form .btn {grid-column:1/-1;justify-self:end}
.task textarea {min-height:62px}
.line {font-size:13px}
.line b {flex:none;color:var(--blue)}
aside h3 {margin-top:28px}
@media(max-width:960px) {
  .completed-at {grid-column:1/-1;grid-row:3;color:#607590}
  .columns {grid-template-columns:minmax(0,1fr)}
  .person {grid-template-columns:1.3fr 1fr 1fr;font-size:12px;padding:14px 0}
  .person.head {display:none}
  .person em {display:inline}
  .overview {grid-template-columns:repeat(2,1fr);row-gap:20px}
  .overview div {padding-inline:16px}
  .overview strong {font-size:17px}
}
@media(max-width:550px) {
  .task form {grid-template-columns:1fr}
  .heading .btn-row {width:100%}
  .heading .btn-row input {width:100%}
}
</style>
