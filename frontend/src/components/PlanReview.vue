<script setup>
import ParticipantPicker from './ParticipantPicker.vue'
import { ref, computed } from 'vue'
import { useRoute } from 'vue-router'
import { inPlanScope, planCourses, planCandidates, planExams } from '../lib/department-plan.js'
import { session, demo, perform, ui } from '../lib/api.js'
import { submitPlan, reviewPlan } from '../lib/demo-plan-review.js'
import { dateText } from '../lib/rules.js'
import Modal from './Modal.vue'
import Icon from './Icon.vue'
const props = defineProps({ admin: Boolean, embedded: Boolean })
const emit = defineEmits(['refresh', 'submitted', 'open-plan'])
const uid = session.me.user.id
const route = useRoute()
const manager = session.me.roles.includes('MANAGER')
const teacher = session.me.roles.includes('INSTRUCTOR')
const defaultDepartment = manager && (!teacher || route.query.scope === 'department')
const source = ref(demo.read()), draft = ref(), selected = ref(), reason = ref('')
const responsible = computed(() => source.value.users.find(u => u.id === uid))
const requests = computed(() => (source.value.planReviews || [])
  .filter(r => props.admin || (r.ownerId === uid && (r.proposalRole === 'DEPARTMENT' ? manager : teacher))))
if (route.query.review) selected.value = requests.value.find(r => r.id === Number(route.query.review))
function refresh() { source.value = demo.read() }
defineExpose({ open, refresh, requestCount: computed(() => requests.value.length) })
const courseSearch = ref(''), dep = ref(null), job = ref(null), stage = ref(0)
const department = computed(() => draft.value?.proposalRole === 'DEPARTMENT')
const departments = computed(() => source.value.departments.filter(d => !department.value || responsible.value?.scopes?.includes(d.id)))
const courses = computed(() => planCourses(source.value, uid, department.value))
const firstCourse = computed(() => courses.value.find(c => c.id === draft.value?.courseIds[0]))
const visibleCourses = computed(() => courses.value.filter(c =>
  [c.title,c.category,'XN-'+String(c.id).padStart(3,'0')].join(' ').toLowerCase().includes(courseSearch.value.trim().toLowerCase())))
const learners = computed(() => planCandidates(source.value, uid, department.value)
  .filter(u => department.value || (u.department_id != null && u.position_id != null)))
const exams = computed(() => planExams(source.value, uid, department.value, draft.value?.courseIds || []))
const name = (id) => source.value.users.find(u => u.id === id)?.display_name || '员工 #'+id
const title = (id) => source.value.courses.find(c => c.id === id)?.title || '课程 #'+id
const memberName = (request, id) => {
  const user = source.value.users.find(u => u.id === id)
  if (!props.admin && request.proposalRole === 'DEPARTMENT' && !inPlanScope(responsible.value, user)) return '已移出管理范围'
  const dept = source.value.departments.find(d => d.id === user?.department_id)
  return name(id) + (dept ? '（' + dept.name + '）' : '')
}
const local = (offset) => new Date(Date.now() + (8 + offset) * 3600000).toISOString().slice(0,16)
function open(old) {
  source.value = demo.read()
  draft.value = old ? JSON.parse(JSON.stringify(old)) : {
    proposalRole: defaultDepartment ? 'DEPARTMENT' : 'INSTRUCTOR',
    title: '', mode:'线上', startAt:local(0), dueAt:local(168), roomStart:local(24), roomEnd:local(26),
    location:'', courseIds:[], userIds:[], examIds:[], remindBeforeHours:72, remindEveryHours:24, pushResults:true,
  }
  if (old) {
    for (const key of ['startAt','dueAt','roomStart','roomEnd']) {
      if (old[key]) draft.value[key] = new Date(Date.parse(old[key])+28800000).toISOString().slice(0,16)
    }
    draft.value.proposalRole ||= 'INSTRUCTOR'
    draft.value.userIds = old.userIds.filter(id => learners.value.some(u => u.id === id))
    draft.value.courseIds = old.courseIds.filter(id => courses.value.some(c => c.id === id))
  }
  for (const key of ['id','reviewerId','status','reason','reviewedAt','createdAt']) delete draft.value[key]
  stage.value = 0
  dep.value = job.value = null
  courseSearch.value = ''
}
function resetSelections() {
  draft.value.courseIds = []
  draft.value.userIds = []
  draft.value.examIds = []
  dep.value = job.value = null
  courseSearch.value = ''
}
function submit() {
  if (stage.value < 2) {
    if (stage.value === 0) draft.value.examIds = draft.value.examIds.filter(id => exams.value.some(e => e.id === id))
    stage.value++
    return
  }
  perform(() => {
    const data = { ...draft.value }
    for (const key of ['startAt','dueAt','roomStart','roomEnd']) data[key] = new Date((data[key] || data.startAt.slice(0,16))+'+08:00').toISOString()
    submitPlan(demo, uid, data)
    draft.value = null
    refresh()
    emit('submitted')
  },'已提交组织发展部，评审通过后将下发任务')
}
function decide(approve) {
  perform(async () => {
    reviewPlan(demo, uid, selected.value.id, approve, reason.value)
    selected.value = null
    source.value = demo.read()
    emit('refresh')
  },approve ? '评审通过，已发布计划并通知参训人员' : '已退回，并通知提交人')
}
</script>
<template>
<section class="panel review">
  <div class="review-line">
    <div><h2>{{admin?'培训计划申请与评审':'我的计划申请'}}</h2>
    <p class="caption">{{admin?'审核内训师及部门负责人提交的课程、人员和场次，批准后自动下发。':'先选课程，再拟名单。组织发展部评审通过后正式发布。'}}</p></div>
    <button v-if="!admin && !embedded" class="btn yellow" @click="open()"><Icon name="plus" :size="16"/>新建培训计划</button>
    <button v-else-if="admin" class="text-link" @click="refresh">刷新申请</button>
  </div>
  <p v-if="embedded && !requests.length" class="caption">还没有提交过计划申请。</p>
  <div v-for="r in requests" :key="r.id" class="review-line item">
    <div><strong>{{r.title}}</strong><p class="caption">{{name(r.ownerId)}} · {{r.proposalRole==='DEPARTMENT'?'部门负责人':'内训师'}} · {{r.mode}} · {{r.courseIds.length}} 门课 · {{r.userIds.length}} 人</p></div>
    <div class="btn-row"><span class="tag">{{r.status}}</span>
    <button v-if="embedded && r.planId" class="text-link" @click="emit('open-plan',r.planId)">查看执行</button>
    <RouterLink v-else-if="r.planId" class="text-link" :to="'/teaching/plans?plan='+r.planId">查看执行</RouterLink>
    <button v-if="!admin&&r.status==='已退回'" class="text-link" @click="open(r)">修订重提</button>
    <button class="text-link" @click="selected=r;reason=''">{{admin&&r.status==='待评审'?'查看并评审':'申请详情'}}</button></div>
  </div>
</section>
<Modal v-if="draft" title="新建培训计划" wide @close="draft=null">
<form @submit.prevent="submit">
  <div class="review-steps"><span v-for="(label,i) in ['01  排期选课','02  拟参训名单','03  确认送审']" :key="i" :class="{current:stage===i}">{{label}}</span></div>
  <div v-if="stage===0" class="form-grid">
    <label v-if="teacher && manager" class="field span-2"><span>申请身份（切换后需重新选择课程和人员）</span>
      <select v-model="draft.proposalRole" @change="resetSelections"><option value="INSTRUCTOR">内训师</option><option value="DEPARTMENT">部门负责人</option></select>
    </label>
    <p v-if="department" class="notice span-2">部门培训计划 · {{departments.map(d=>d.name).join('、') || '暂无授权部门，请联系组织发展部设置管理范围'}}。获批后为选中员工开通课程。</p>
    <label class="field"><span>计划名称</span><input v-model.trim="draft.title" required maxlength="200" placeholder="例如 安全操作实训 · 第二期"/></label>
    <label class="field"><span>培训形式</span><select v-model="draft.mode"><option>线上</option><option>线下</option><option>混合</option></select></label>
    <label class="field"><span>开始时间（北京时间）</span><input type="datetime-local" required v-model="draft.startAt"/></label>
    <label class="field"><span>截止时间</span><input type="datetime-local" required v-model="draft.dueAt"/></label>
    <template v-if="draft.mode!=='线上'">
      <label class="field span-2"><span>线下场次地点</span><input v-model.trim="draft.location" required maxlength="200"/></label>
      <label class="field"><span>场次开始</span><input type="datetime-local" v-model="draft.roomStart" required/></label>
      <label class="field"><span>场次结束</span><input type="datetime-local" v-model="draft.roomEnd" required/></label>
      <p class="caption span-2">场次关联首门所选课程，要求全员出勤。{{firstCourse?'现场讲师为'+name(firstCourse.owner_id)+'。':''}}时间应在计划内，单场不超过 24 小时。</p>
    </template>
    <div class="field span-2"><span>{{department?'已发布课程':'我的已发布课程'}} · 已选 {{draft.courseIds.length}} 门</span>
      <input v-model="courseSearch" placeholder="搜索课程名称、编号或分类" aria-label="搜索可排课程"/>
      <div class="check-list"><label v-for="c in visibleCourses" :key="c.id"><input type="checkbox" v-model="draft.courseIds" :value="c.id"/>{{c.title}}<small v-if="department"> · {{name(c.owner_id)}}</small></label>
      <small v-if="!visibleCourses.length">没有匹配的已发布课程</small></div>
    </div>
    <div class="field span-2" v-if="exams.length"><span>可关联的考试</span><div class="check-list"><label v-for="e in exams" :key="e.id"><input type="checkbox" v-model="draft.examIds" :value="e.id"/>{{e.title}}</label></div></div>
  </div>
  <div v-if="stage===1" class="form-grid">
    <label class="field"><span>部门</span><select v-model="dep"><option :value="null">全部部门</option><option v-for="d in departments" :key="d.id" :value="d.id">{{d.name}}</option></select></label>
    <label class="field"><span>岗位</span><select v-model="job"><option :value="null">全部岗位</option><option v-for="j in source.positions" :key="j.id" :value="j.id">{{j.name}}</option></select></label>
    <div class="field span-2">
      <span>拟参训人 · {{department?'只可选择授权部门的员工':'可跨部门和岗位追加'}}</span>
      <p v-if="department && !learners.length" class="caption">暂无可选员工，请核对部门授权和在职员工名单。</p>
      <ParticipantPicker v-model="draft.userIds" :users="learners" :departments="departments"
        :department-id="dep" :position-id="job" label="参训员工" initial-open />
    </div>
  </div>
  <div v-if="stage===2" class="form-grid">
    <div class="notice span-2"><div>{{draft.title}} · {{draft.mode}} · {{name(uid)}} 负责<br/>{{draft.startAt.replace('T',' ')}} 至 {{draft.dueAt.replace('T',' ')}}<br/>{{draft.courseIds.map(title).join('、')}}<br/>{{draft.userIds.map(id=>memberName(draft,id)).join('、')}} · 共 {{draft.courseIds.length*draft.userIds.length}} 项课程任务<br/>关联考试 {{draft.examIds.length}} 场 {{draft.mode==='线上'?'':' · 线下地点 '+draft.location+' · 现场讲师 '+name(firstCourse?.owner_id)}}</div></div>
    <label class="field"><span>截止前提醒（小时）</span><input type="number" v-model.number="draft.remindBeforeHours" min="0" max="8760" required/></label>
    <label class="field"><span>提醒间隔（小时）</span><input type="number" v-model.number="draft.remindEveryHours" min="1" max="720" required/></label>
    <label class="span-2 caption"><input type="checkbox" v-model="draft.pushResults"/> 向负责人推送学习和考核结果</label>
  </div>
  <footer class="form-actions"><button type="button" class="btn white" @click="stage?stage--:draft=null">{{stage?'上一步':'取消'}}</button>
    <button class="btn" :disabled="ui.busy>0||!draft.courseIds.length||(stage>0&&!draft.userIds.length)">{{stage===2?'提交组织发展部':'下一步'}}</button></footer>
</form>
</Modal>
<Modal v-if="selected" title="培训计划评审" @close="selected=null">
  <div class="review-details">
    <strong>{{selected.title}} · {{selected.mode}}</strong>
    <p>提交人及负责人　{{name(selected.ownerId)}} · {{selected.proposalRole==='DEPARTMENT'?'部门负责人':'内训师'}}</p>
    <p>计划时间　{{dateText(selected.startAt)}} 至 {{dateText(selected.dueAt)}}</p>
    <p>课程　{{selected.courseIds.map(title).join('、')}}</p>
    <p>考试　{{source.exams.filter(e=>selected.examIds.includes(e.id)).map(e=>e.title).join('、')||'无'}}</p>
    <p>名单　{{selected.userIds.map(id=>memberName(selected,id)).join('、')}}</p>
    <p v-if="selected.mode!=='线上'">线下场次　{{selected.location}} · 现场讲师 {{name(selected.instructorId || selected.ownerId)}} · {{dateText(selected.roomStart)}} 至 {{dateText(selected.roomEnd)}}</p>
    <p>提醒　截止前 {{selected.remindBeforeHours}} 小时开始，每 {{selected.remindEveryHours}} 小时一次。结果推送{{selected.pushResults?'开启':'关闭'}}。</p>
    <p v-if="selected.reviewerId">评审人　{{name(selected.reviewerId)}} · {{dateText(selected.reviewedAt)}} · {{selected.status}} {{selected.reason}}</p>
  </div>
  <template v-if="admin&&selected.status==='待评审'">
    <label class="field"><span>评审意见（退回时必填）</span><textarea v-model="reason" maxlength="500"/></label>
    <footer class="form-actions"><button class="btn white" @click="decide(false)">退回</button><button class="btn" :disabled="ui.busy>0" @click="decide(true)">批准并下发</button></footer>
  </template>
</Modal>
</template>
<style scoped>
.check-list input[type=checkbox]{width:auto;flex:0 0 auto}.check-list{max-height:220px;overflow:auto}
.review{padding:20px 22px;margin-bottom:18px}
.review-line,.review-steps{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.review-line h2{font-size:16px;margin-bottom:6px}
.review-line.item{border-top:1px solid #e6edf7;margin-top:14px;padding-top:14px;font-size:14px;overflow-wrap:anywhere}
.review-steps{margin-bottom:20px;gap:4px}
.review-steps span{flex:1;text-align:center;padding:10px 0;font-size:13px;color:#607697;border-bottom:3px solid #edf2f8}
.review-steps span.current{color:#003f98;font-weight:700;border-color:#ffcb0b}
.review-details{font-size:14px;color:#314e75;line-height:1.8;overflow-wrap:anywhere;margin-bottom:20px}
.review-details p{margin-top:9px}
</style>
