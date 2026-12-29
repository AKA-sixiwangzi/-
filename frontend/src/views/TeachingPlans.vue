<script setup>
import PlanStatus from '../components/PlanStatus.vue'
import { planStatus } from '../lib/plan-status.js'
import PlanReview from '../components/PlanReview.vue'
import PlanRoster from '../components/PlanRoster.vue'
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, perform, ui, session } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import { dateText } from '../lib/rules.js'
import Icon from '../components/Icon.vue'
import LoadState from '../components/LoadState.vue'
import Empty from '../components/Empty.vue'
import Status from '../components/Status.vue'
const route = useRoute()
const router = useRouter()
const rows = ref([])
const detail = ref(null)
const learnerId = ref(null)
const applications = ref(null)
const manager = session.mode === 'demo' && session.me.roles.includes('MANAGER') && !session.me.roles.includes('ADMIN')
const department = manager && (!session.me.roles.includes('INSTRUCTOR') || route.query.scope === 'department')
const listQuery = department ? { scope: 'department' } : {}
const canApply = computed(() => session.mode === 'demo'
  && (manager || session.me.roles.includes('INSTRUCTOR')) && !session.me.roles.includes('ADMIN'))
const isDetail = computed(() => 'plan' in route.query)
const selectedPlan = computed(() => rows.value.find(p => p.id === Number(route.query.plan)))

// Both the list and an individual plan are addressable, including from the company dashboard.
// Keep filters only on the current history entries, without putting names in the URL.
const owner = session.mode + '-' + session.me.user.id + (department ? '-department' : '')
const saved = window.history.state?.teachingPlans
const initial = saved?.owner === owner ? saved : {}
const search = ref(initial.search ?? '')
const filter = ref(initial.filter ?? '')
const showApplications = ref(!!route.query.review || (initial.showApplications ?? false))
const listState = computed(() => ({
  teachingPlans: { owner, search: search.value, filter: filter.value, showApplications: showApplications.value },
}))
async function openPlan(id) {
  const state = listState.value
  // Store the same filters for browser Back and the explicit return link.
  await router.replace({ path: route.path, query: listQuery, state, force: true })
  await router.push({ path: route.path, query: { ...listQuery, plan: id }, state })
}
const now = ref(Date.now())
const { loading, error, reload } = useLoad(async () => {
  applications.value?.refresh()
  const plans = await api('/teaching/plans')
  rows.value = department ? plans.filter(p => (p.responsible_user_id ?? p.owner_id) === session.me.user.id) : plans
  now.value = Date.now()
  detail.value = null
  if (isDetail.value && selectedPlan.value)
    detail.value = await api('/teaching/plans/' + selectedPlan.value.id)
  learnerId.value = null
})
const status = plan => planStatus(plan,now.value)
const ownerName = p => p.responsible_name || '员工 #' + (p.responsible_user_id ?? p.owner_id)
const visiblePlans = computed(() => {
  const query = search.value.trim().toLowerCase()
  return rows.value.filter(plan => {
    if (![plan.title, ownerName(plan)].join(' ').toLowerCase().includes(query)) return false
    if (filter.value === '待评阅') return plan.pending_grade > 0
    return !filter.value || status(plan) === filter.value
  })
})
const progress = p => p.assigned_tasks ? Math.round(100 * (p.completed_tasks || 0) / p.assigned_tasks) : 0
const visibleLearners = (course) =>
  course.learners.filter((u) => learnerId.value == null || u.id === learnerId.value)
const visibleExamResults = (exam) =>
  exam.results.filter((result) => learnerId.value == null || result.user_id === learnerId.value)
function gradeText(record) {
  if (record.status === 'GRADED')
    return `${record.score ?? '—'} 分${record.passed != null ? (record.passed ? ' · 已通过' : ' · 未通过') : ''}`
  return (
    {
      NOT_STARTED: '未参加',
      IN_PROGRESS: '考试中',
      PENDING_GRADE: '待人工阅卷',
      NOT_SUBMITTED: '未提交',
      SUBMITTED: '待评价',
    }[record.status] || record.status
  )
}
function canStudy(item) {
  return (
    session.me?.roles.includes('ADMIN') ||
    item.course.owner_id === session.me?.user.id ||
    item.learners.some((u) => u.id === session.me?.user.id)
  )
}
async function remind() {
  await perform(async () => {
    await api('/plans/' + detail.value.plan.id + '/remind', 'POST')
    await reload()
  }, '已检查学习提醒与结果推送，重复通知会自动合并')
}
</script>
<template>
  <div class="page-heading teaching-heading">
    <div v-if="isDetail">
      <RouterLink class="text-link back-link" :to="{path:'/teaching/plans', query:listQuery, state:listState}">
        <Icon name="arrow" :size="16" />返回计划列表
      </RouterLink>
      <h1>培训计划详情</h1>
    </div>
    <div v-else>
      <p class="eyebrow">TRAINING PLANS</p>
      <h1>{{department?'部门培训计划':'讲师培训计划'}}</h1>
      <p v-if="department">为授权部门的员工选课并拟定培训计划，组织发展部评审通过后可跟进学习情况。</p>
      <p v-else>选择计划查看学员达成情况、考试成绩、作业与出勤。</p>
    </div>
    <div class="btn-row" :class="{'list-actions':canApply && !isDetail}">
      <RouterLink v-if="!department" to="/offline-training" class="btn white">线下场次与出勤</RouterLink>
      <button class="btn white" :disabled="loading" @click="reload"><Icon name="refresh" :size="16" />刷新</button>
      <template v-if="canApply && !isDetail">
        <button class="btn outline" :aria-expanded="showApplications" aria-controls="plan-applications"
          @click="showApplications = !showApplications">我的申请 {{ applications?.requestCount || 0 }}
          <Icon name="down" :size="14" />
        </button>
        <button class="btn yellow" @click="applications.open()">
          <Icon name="plus" :size="16" />新建培训计划
        </button>
      </template>
    </div>
  </div>
  <div v-if="canApply && !isDetail" v-show="showApplications" id="plan-applications">
    <PlanReview ref="applications" embedded @open-plan="openPlan" @submitted="showApplications=true" />
  </div>
  <LoadState :loading="loading" :error="error" @retry="reload">
    <section v-if="!isDetail" class="panel plan-list">
      <header class="list-toolbar">
        <h2>计划列表 <small>{{ visiblePlans.length }} 项</small></h2>
        <div class="list-filters">
          <label class="search-input">
            <Icon name="search" :size="16" />
            <input type="search" v-model="search" aria-label="搜索计划名称或负责人" placeholder="搜索计划名称或负责人" />
          </label>
          <select v-model="filter" aria-label="筛选计划">
            <option value="">全部计划</option>
            <option v-for="scope in ['进行中','未开始','已暂停','已结束','已取消','草稿','待评阅']" :key="scope">{{scope}}</option>
          </select>
        </div>
      </header>
      <div v-if="visiblePlans.length" class="plan-grid list-head" aria-hidden="true">
        <span>培训计划</span><span>培训时间</span><span>课程与人员</span>
        <span>课程任务进度</span><span>待评阅</span><span>操作</span>
      </div>
      <button v-for="plan in visiblePlans" :key="plan.id" class="plan-grid plan-item" @click="openPlan(plan.id)">
        <span class="identity">
          <span class="calendar-icon"><Icon name="calendar" :size="21" /></span>
          <span>
            <strong>{{ plan.title }}</strong>
            <small><span class="phase" :data-status="status(plan)">{{ status(plan) }}</span>
              {{ plan.mode ? plan.mode + ' · ' : '' }}负责人 {{ ownerName(plan) }}
            </small>
          </span>
        </span>
        <span class="time-range">{{ dateText(plan.start_at) }} 至 <span>{{ dateText(plan.due_at) }}</span></span>
        <span class="size">{{ plan.course_count }} 门课 · {{ plan.member_count }} 人</span>
        <span class="task-count">
          <template v-if="plan.mode === '线下'">按出勤跟进</template>
          <template v-else-if="plan.assigned_tasks">
            <span><small>课程任务 </small>{{ plan.completed_tasks }} / {{ plan.assigned_tasks }} 项</span>
            <span class="meter"><span :style="{width: progress(plan)+'%'}" /></span>
          </template>
          <span v-else>暂无课程任务</span>
        </span>
        <span class="pending" :class="{ attention: plan.pending_grade }"><small>待评阅 </small>{{ plan.pending_grade || 0 }} 项</span>
        <span class="open-label">查看详情<Icon name="right" :size="16" /></span>
      </button>
      <Empty v-if="!rows.length" title="暂无需要跟进的培训计划"
        :text="department?'点击新建培训计划。送审后可在我的申请查看评审进度。':'成为计划负责人或课程加入培训计划后，可在这里查看教学与培训结果。'" />
      <Empty v-else-if="!visiblePlans.length" title="没有匹配的培训计划" text="尝试其他名称、负责人或计划状态。">
        <button class="btn outline" @click="search='';filter=''">清空筛选</button>
      </Empty>
      <p v-if="department && rows.length" class="list-note">本页显示由你负责的计划。部门计划的学员明细按当前管理范围展示。</p>
      <p v-else-if="rows.length" class="list-note">计划负责人可查看整项计划，内训师只看自己课程的参训情况。课程任务按每人每门课计一项。</p>
    </section>
    <template v-else-if="detail">
      <p v-if="detail.restricted_members" class="notice gold">人员或管理范围已变动，仅展示当前授权部门的成员。请联系组织发展部调整计划或发送提醒。</p>
      <section class="panel follow-banner">
        <div>
          <PlanStatus :plan="detail.plan" :editable="detail.can_manage_reminders" @saved="reload"/>
          <p v-if="detail.plan.execution_note">调整说明　{{detail.plan.execution_note}}</p>
          <h2>{{ detail.plan.title }}</h2>
          <p>
            负责人：{{
              detail.plan.responsible_name ||
              selectedPlan?.responsible_name ||
              '员工 #' + (detail.plan.responsible_user_id ?? detail.plan.owner_id)
            }}
          </p>
          <p>{{ dateText(detail.plan.start_at) }} — {{ dateText(detail.plan.due_at) }}</p>
        </div>
        <div v-if="detail.can_manage_reminders" class="btn-row">
          <RouterLink
            :to="(session.me?.roles.includes('ADMIN') ? '/manage/plans' : '/plans') + '?rules=' + detail.plan.id"
            class="btn outline"
            >负责人及提醒规则</RouterLink
          ><button
            v-if="detail.plan.status === 'PUBLISHED'"
            class="btn"
            :disabled="ui.busy > 0"
            @click="remind"
          >
            执行提醒与推送
          </button>
        </div>
      </section>
      <div class="follow-metrics">
        <article class="panel">
          <small>可查看课程</small><strong>{{ detail.courses.length }}<span>门</span></strong>
        </article>
        <article class="panel">
          <small>参训人员</small><strong>{{ detail.members.length }}<span>人</span></strong>
        </article>
        <article class="panel">
          <small>已完成课程任务</small
          ><strong
            >{{
              selectedPlan?.completed_tasks ??
              detail.courses.reduce(
                (sum, c) => sum + c.learners.filter((u) => u.completed).length,
                0,
              )
            }}<span>项</span></strong
          >
        </article>
        <article class="panel">
          <small>待评阅任务</small
          ><strong>{{ selectedPlan?.pending_grade ?? 0 }}<span>项</span></strong>
        </article>
      </div>
      <PlanRoster v-if="session.mode==='demo'" :detail="detail" :key="detail.plan.id"/>
      <details :open="session.mode!=='demo'"><summary style="cursor:pointer;font-weight:600;margin-bottom:18px;color:#003f98">按课程查看资料、考试和作业</summary>
      <div class="panel follow-filter">
        <label class="field"
          ><span>按参训人员查看</span
          ><select v-model="learnerId">
            <option :value="null">全部参训人员</option>
            <option v-for="person in detail.members" :key="person.id" :value="person.id">
              {{ person.display_name }}
            </option>
          </select></label
        >
        <p>选择员工后，下方课程、考试和作业结果会显示该员工的记录。</p>
      </div>
      <section v-for="item in detail.courses" :key="item.course.id" class="panel follow-course">
        <header class="panel-head">
          <div>
            <p class="eyebrow">COURSE {{ item.course.id }}</p>
            <h2>{{ item.course.title }}</h2>
          </div>
          <RouterLink v-if="canStudy(item)" :to="'/courses/' + item.course.id" class="text-link"
            >查看课程<Icon name="right" :size="14"
          /></RouterLink>
        </header>
        <div class="follow-content">
          <article>
            <h3>
              <Icon name="book" :size="15" />培训资料 <span>{{ item.materials.length }}</span>
            </h3>
            <p v-for="material in item.materials" :key="material.id">
              {{ material.title }}<small>{{ material.required ? '必修' : '选学' }}</small>
            </p>
            <p v-if="!item.materials.length" class="muted">暂无配套资料</p>
          </article>
          <article>
            <h3>
              <Icon name="exam" :size="15" />关联考试 <span>{{ item.exams.length }}</span>
            </h3>
            <p v-for="exam in item.exams" :key="exam.id">
              {{ exam.title }}<small>通过分数 {{ exam.pass_score }}</small>
            </p>
            <p v-if="!item.exams.length" class="muted">未关联考试</p>
          </article>
          <article>
            <h3>
              <Icon name="list" :size="15" />实践作业 <span>{{ item.assignments.length }}</span>
            </h3>
            <p v-for="assignment in item.assignments" :key="assignment.id">
              {{ assignment.title }}
            </p>
            <p v-if="!item.assignments.length" class="muted">未布置作业</p>
          </article>
        </div>
        <div v-if="visibleLearners(item).length" class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>参训员工</th>
                <th>课程状态</th>
                <th>考试结果</th>
                <th>作业结果</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="person in visibleLearners(item)" :key="person.id">
                <td>
                  <strong>{{ person.display_name }}</strong>
                </td>
                <td>
                  <Status :value="person.completed ? 'COMPLETED' : '待完成'" /><small
                    v-if="person.completed_at"
                    class="follow-cell-note"
                    >{{ dateText(person.completed_at) }}</small
                  >
                </td>
                <td>
                  <div
                    v-for="exam in person.exam_results"
                    :key="exam.exam_id"
                    class="follow-result"
                  >
                    <span>{{ exam.title }}</span
                    ><small :class="{ 'pending-mark': exam.status === 'PENDING_GRADE' }">{{
                      gradeText(exam)
                    }}</small>
                  </div>
                  <small v-if="!person.exam_results?.length" class="muted">无考试任务</small>
                </td>
                <td>
                  <div
                    v-for="assignment in person.assignment_results"
                    :key="assignment.assignment_id"
                    class="follow-result"
                  >
                    <span>{{ assignment.title }}</span
                    ><small>{{ gradeText(assignment) }}</small
                    ><small v-if="assignment.feedback">{{ assignment.feedback }}</small>
                  </div>
                  <small v-if="!person.assignment_results?.length" class="muted">无作业任务</small>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="caption">该员工没有可查看的课程任务。</p>
      </section>
      <section v-if="detail.plan_exams?.length" class="panel follow-course">
        <header class="panel-head">
          <div>
            <p class="eyebrow">PLAN ASSESSMENTS</p>
            <h2>计划关联考试汇总</h2>
          </div>
        </header>
        <article v-for="exam in detail.plan_exams" :key="exam.id" class="follow-plan-exam">
          <h3>{{ exam.title }}</h3>
          <div v-if="visibleExamResults(exam).length" class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>参训员工</th>
                  <th>考试进展与成绩</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="result in visibleExamResults(exam)" :key="result.user_id">
                  <td>
                    {{
                      detail.members.find((person) => person.id === result.user_id)?.display_name ||
                      '员工 #' + result.user_id
                    }}
                  </td>
                  <td>
                    <span :class="{ 'pending-mark': result.status === 'PENDING_GRADE' }">{{
                      gradeText(result)
                    }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="caption">暂无该员工的考试任务。</p>
        </article>
      </section>
      </details><section class="panel follow-course">
        <header class="panel-head">
          <div>
            <p class="eyebrow">OFFLINE TRAINING</p>
            <h2>关联线下培训</h2>
          </div>
        </header>
        <div v-for="item in detail.offline_sessions" :key="item.id" class="follow-offline">
          <Icon name="calendar" :size="18" />
          <div>
            <strong>{{ item.title }}</strong
            ><small>{{ dateText(item.start_at) }} — {{ dateText(item.end_at) }}</small
            ><small>{{ item.location }} · {{ item.instructor_name }}</small>
          </div>
          <RouterLink
            v-if="session.me?.roles.includes('ADMIN') || item.instructor_id === session.me?.user.id"
            :to="'/offline-training?session=' + item.id"
            class="text-link"
            >查看登记</RouterLink
          >
        </div>
        <p v-if="!detail.offline_sessions?.length" class="caption">本计划暂无线下培训安排。</p>
      </section>
    </template>
    <Empty v-else title="无法查看此计划" text="计划不存在或当前账号没有查看权限，请返回列表选择其他计划。" />
  </LoadState>
</template>
<style scoped>
.teaching-heading {
  flex-wrap: wrap;
}
.teaching-heading > div > p:last-child, .list-note { color: #60748d }
.back-link { margin-bottom: 8px; font-size: 13px; color: var(--blue) }
.back-link :deep(svg) { transform: rotate(180deg) }
.plan-list { padding: 0; border-radius: 13px; container: plans / inline-size }
.list-toolbar, .list-filters, .identity, .open-label, .calendar-icon { display: flex; align-items: center }
.list-toolbar { justify-content: space-between; gap: 14px; padding: 20px 24px; flex-wrap: wrap }
.list-toolbar h2 small { color: #61768f; margin-left: 7px; font-size: 13px; font-weight: 400 }
.list-filters { gap: 10px; max-width: 100% }
.list-filters select, .list-filters input { font-size: 13px; height: 39px }
.list-filters label { min-width: 0; flex: 1 }
.list-filters label:focus-within { outline: 2px solid #84b3ff }
.list-filters input { width: 215px; min-width: 0 }
.plan-grid {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(190px, 2fr) minmax(120px, 1.1fr) minmax(95px, 1fr) minmax(110px, 1fr) 75px 82px;
  width: 100%;
  gap: 18px;
  padding: 0 24px;
  text-align: left;
  font-size: 13px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  color: #35506f;
}
.list-head { background: #f4f7fc; font-size: 12px; padding-block: 12px; color: #58708e }
.plan-item { background: white; padding-block: 21px; border-bottom: 1px solid var(--line) }
.plan-item:hover, .plan-item:focus-visible { background: #f7faff; box-shadow: inset 4px 0 var(--yellow) }
.identity { gap: 13px }
.identity strong { font-size: 15px; color: var(--navy) }
.calendar-icon {
  background: #eaf2ff;
  border-radius: 10px;
  justify-content: center;
  width: 43px;
  height: 43px;
  color: var(--blue);
  flex: none;
}
.identity small { display: block; margin-top: 5px; color: #657994; font-size: 12px }
.phase { display: inline-block; color: #526782; background: #eef2f6; border-radius: 5px; padding: 1px 7px; margin-right: 6px }
.phase[data-status="进行中"] { color: #007054; background: #e6f8f2 }
.phase[data-status="未开始"] { color: var(--blue); background: #eaf2ff }
.time-range span { display: block }
.meter { display: block; height: 5px; border-radius: 5px; background: #e5edf8; margin-top: 6px; max-width: 128px }
.meter span { display: block; height: 100%; border-radius: inherit; background: var(--blue) }
.task-count small, .pending small { display: none }
.attention { color: #935900; font-weight: 600 }
.open-label { color: var(--blue); font-weight: 600; gap: 4px }
.list-note { padding: 16px 24px; font-size: 12px; line-height: 1.7 }
.follow-banner { overflow-wrap: anywhere }
@container plans (max-width: 900px) {
  .list-head { display: none }
  .plan-item { grid-template-columns: 1fr 1fr 1fr auto; gap: 12px }
  .identity { grid-column: span 2 }
  .time-range { grid-column: span 2; text-align: right }
  .time-range span { display: inline }
  .task-count small, .pending small { display: inline; font-size: inherit }
  .meter { display: none }
}
@media (max-width: 520px) {
  .list-actions { display: grid; width: 100%; grid-template-columns: repeat(2, 1fr) }
}
@container plans (max-width: 655px) {
  .list-toolbar, .plan-item { padding: 16px }
  .list-filters { width: 100% }
  .list-filters select { flex: none }
  .plan-item { grid-template-columns: 1fr auto; gap: 10px; font-size: 12px }
  .time-range { text-align: left }
  .size { grid-column: 1; grid-row: 3 }
  .pending { grid-column: 2; grid-row: 3 }
  .list-note { padding: 14px 16px }
}

.follow-banner {
  padding: 25px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin: 24px 0 20px;
  background: linear-gradient(120deg, #fff, #f1f6ff);
}
.follow-plan-exam {
  padding: 16px 0;
  border-top: 1px solid #edf2f8;
}
.follow-plan-exam h3 {
  font-size: 13px;
  color: #607d9e;
  margin-bottom: 13px;
}
.follow-plan-exam .pending-mark {
  color: #ad8a27;
}
.follow-banner h2 {
  font-size: 21px;
  margin: 13px 0;
}
.follow-banner p {
  font-size: 11px;
  color: #8197b3;
  line-height: 1.9;
}
.follow-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 21px;
}
.follow-metrics article {
  padding: 18px 20px;
}
.follow-metrics small {
  font-size: 11px;
  color: #8d9fb8;
}
.follow-metrics strong {
  display: block;
  font-size: 27px;
  color: #003f98;
  margin-top: 9px;
}
.follow-metrics strong span {
  font-size: 10px;
  font-weight: 400;
  color: #9aacbf;
  margin-left: 8px;
}
.follow-filter {
  padding: 18px 22px;
  display: flex;
  align-items: center;
  gap: 24px;
  margin-bottom: 22px;
}
.follow-filter label {
  width: 250px;
  max-width: 100%;
}
.follow-filter p {
  font-size: 11px;
  line-height: 1.8;
  color: #95a6bb;
}
.follow-course {
  padding: 24px;
  margin-bottom: 22px;
  min-width: 0;
}
.follow-course h2 {
  font-size: 17px;
}
.follow-content {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  background: #f7f9fd;
  border: 1px solid #edf2f8;
  padding: 18px;
  border-radius: 8px;
  margin: 18px 0 22px;
}
.follow-content article {
  min-width: 0;
}
.follow-content h3 {
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 7px;
  color: #607e9f;
  margin-bottom: 12px;
}
.follow-content h3 span {
  font-size: 10px;
  color: #9bacc1;
}
.follow-content p {
  font-size: 11px;
  color: #718baa;
  line-height: 1.9;
  overflow-wrap: anywhere;
}
.follow-content small {
  display: block;
  color: #9caec5;
  font-size: 10px;
}
.follow-result {
  margin-bottom: 9px;
  font-size: 11px;
  line-height: 1.8;
  max-width: 240px;
  overflow-wrap: anywhere;
}
.follow-result small,
.follow-cell-note {
  display: block;
  font-size: 10px;
  color: #8ea3bd;
}
.follow-result .pending-mark {
  color: #ad8a27;
}
.follow-offline {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 15px 0;
  border-top: 1px solid #edf2f8;
  color: #7892b3;
}
.follow-offline > div {
  flex: 1;
  min-width: 0;
}
.follow-offline strong {
  font-size: 12px;
  color: #587596;
}
.follow-offline small {
  display: block;
  font-size: 10px;
  line-height: 1.9;
  color: #98aac0;
}
.follow-course .muted {
  font-size: 10px;
}
@media (max-width: 800px) {
  .follow-banner,
  .follow-filter {
    align-items: flex-start;
    flex-direction: column;
  }
  .follow-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .follow-content {
    grid-template-columns: 1fr;
  }
  .follow-course {
    padding: 18px;
  }
  .follow-filter {
    gap: 12px;
  }
  .follow-offline {
    align-items: flex-start;
    flex-wrap: wrap;
  }
}
</style>
