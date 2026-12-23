<script setup>
import { computed, ref, watch } from 'vue'
import { api } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import { matchingParticipants, participantIndex } from '../lib/participant-picker.js'
import Modal from './Modal.vue'
import LoadState from './LoadState.vue'
import Empty from './Empty.vue'
import Icon from './Icon.vue'

const props = defineProps({ kind: { type: String, required: true }, id: { type: Number, required: true } })
defineEmits(['close', 'manage'])
const path = props.kind === 'paths'
const roster = ref({ rows: [] }), org = ref({ departments: [], positions: [] })
const { loading, error, reload } = useLoad(async () => {
  const [result, directory] = await Promise.all([
    api('/admin/' + props.kind + '/' + props.id + '/members'), api('/organization'),
  ])
  org.value = directory
  roster.value = result
})
const sources = {
  PATH: '成长路线', PLAN: '培训计划', DIRECT: '直接授权', PERSONAL_REQUEST: '个人加课',
  DEPARTMENT_REQUEST: '部门加课', ASSIGNED: '已有分配', PUBLIC: '公共课程',
}
const statuses = computed(() => ({
  ALL: path ? '全部成员' : '有权限',
  ...(roster.value.isPublic ? { NOT_JOINED: '未加入' } : {}),
  NOT_STARTED: '未开始', LEARNING: '学习中', COMPLETED: path ? '已通关' : '已完成',
}))
const status = ref('ALL'), query = ref(''), department = ref(null), position = ref(null), scope = ref('')
const page = ref(1), pageSize = 10
const members = computed(() => {
  const rows = new Map(roster.value.rows.map(row => [row.id, row]))
  const positions = new Map(org.value.positions.map(p => [p.id, p.name]))
  return participantIndex(roster.value.rows, org.value.departments, { includeInactive: path }).map(person => ({
    ...person, record: rows.get(person.id), job: positions.get(person.positionId) || '未设置岗位',
  }))
})
const departments = computed(() => org.value.departments.filter(d => members.value.some(p => p.departmentId === d.id)))
const positions = computed(() => org.value.positions.filter(o => members.value.some(p => p.positionId === o.id)))
const scopes = computed(() => path ? roster.value.stages || [] : Object.entries(sources)
  .filter(([key]) => roster.value.rows.some(row => row.sources.includes(key)))
  .map(([id, title]) => ({ id, title })))
const matching = computed(() =>
  matchingParticipants(members.value, query.value, department.value, position.value)
    .filter(({ record }) => scope.value === '' || (path
      ? record.currentStageId === scope.value : record.sources.includes(scope.value))))
const counts = computed(() => {
  const result = { ALL: matching.value.length }
  for (const { record } of matching.value) result[record.status] = (result[record.status] || 0) + 1
  return result
})
const results = computed(() => matching.value.filter(p => status.value === 'ALL' || p.record.status === status.value))
const visible = computed(() => results.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const pages = computed(() => Math.ceil(results.value.length / pageSize))
const filtered = computed(() => !!query.value || department.value != null || position.value != null ||
  scope.value !== '' || status.value !== 'ALL')
watch([query, department, position, scope, status], () => { page.value = 1 })
function reset() {
  query.value = scope.value = ''
  department.value = position.value = null
  status.value = 'ALL'
}
function activity(r) {
  const parts = []
  if (r.effectiveSeconds) {
    const seconds = Math.max(1, Math.round(r.effectiveSeconds))
    parts.push('有效播放 ' + (seconds >= 60 ? Math.floor(seconds / 60) + ' 分 ' : '') + seconds % 60 + ' 秒')
  }
  if (r.readCount) parts.push('已读 ' + r.readCount + ' 份资料')
  return parts.join(' · ')
}
</script>

<template>
  <Modal wide :title="path ? '路线成员' : '课程权限名单'" @close="$emit('close')">
    <LoadState :loading="loading" :error="error" @retry="reload">
      <section class="roster">
        <div class="subject">
          <div>
            <h2>{{ roster.title }}</h2>
            <p v-if="path">按实际分配列出成员。当前阶段是该员工还未通过的第一个阶段。</p>
            <p v-else-if="roster.isPublic">公共课程对全部启用账号开放。未加入的员工也有查看权限。</p>
            <p v-else>仅列出当前有学习权限的员工。多种授权来源合并显示，管理预览不计入。</p>
          </div>
          <button class="btn small" @click="$emit('manage')">
            <Icon :name="path ? 'plus' : 'settings'" :size="15"/>{{ path ? '分配员工' : '设置权限' }}
          </button>
        </div>
        <template v-if="members.length">
          <div class="metrics" aria-label="按学习状态筛选">
            <button v-for="(label, key) of statuses" :key="key" :aria-pressed="status === key" @click="status = key">
              <strong>{{ counts[key] || 0 }}</strong>{{ label }}
            </button>
          </div>
          <div class="filters">
            <label><Icon name="search" :size="16" />
              <input type="search" v-model="query" aria-label="搜索名单" placeholder="姓名、工号或账号" />
            </label>
            <select v-model="department" aria-label="筛选部门">
              <option :value="null">全部部门</option>
              <option v-for="d in departments" :key="d.id" :value="d.id">{{ d.name }}</option>
              <option v-if="members.some(m => m.departmentId == null)" value="unset">未设置部门</option>
            </select>
            <select v-model="position" aria-label="筛选岗位">
              <option :value="null">全部岗位</option>
              <option v-for="job in positions" :key="job.id" :value="job.id">{{ job.name }}</option>
              <option v-if="members.some(m => m.positionId == null)" value="unset">未设置岗位</option>
            </select>
            <select v-model="scope" :aria-label="path ? '筛选当前阶段' : '筛选权限来源'">
              <option value="">{{ path ? '全部阶段' : '全部来源' }}</option>
              <option v-for="s in scopes" :key="s.id" :value="s.id">{{ s.title }}</option>
            </select>
          </div>
          <div class="summary">
            <span aria-live="polite">符合条件 {{ results.length }} 人　/　共 {{ members.length }} 人</span>
            <button class="text-link" :disabled="!filtered" @click="reset">清除筛选</button>
          </div>
          <div v-if="visible.length" class="list">
            <div class="grid labels">
              <span>姓名 / 工号或账号</span><span>部门 / 岗位</span>
              <span>{{ path ? '当前阶段 / 通关进度' : '权限来源' }}</span><span>学习情况</span>
            </div>
            <article v-for="{ id, name, code, department: dept, job, record: r } of visible" :key="id" class="grid member">
              <div class="identity">
                <span class="avatar">{{ name.slice(0, 1) }}</span>
                <div><b>{{ name }}</b><em v-if="!r.active">已停用</em><small>{{ code }}</small></div>
              </div>
              <div class="job">{{ dept }}<small>{{ job }}</small></div>
              <div v-if="path" class="stage">
                <span>{{ r.currentStage || '全部阶段已通关' }}</span>
                <small>已通关 {{ r.completedStages }} / {{ r.totalStages }} 阶段{{ r.awaitingExam ? ' · 待通过考试' : '' }}</small>
              </div>
              <div v-else class="origins">
                <div v-for="source of r.sources" :key="source">
                  <details v-if="r.sourceTitles[source]?.length">
                    <summary>{{ sources[source] }}</summary>
                    <p v-for="title of r.sourceTitles[source]" :key="title">{{ title }}</p>
                  </details>
                  <span v-else>{{ sources[source] }}</span>
                </div>
              </div>
              <div class="progress-cell">
                <span :class="['state', r.status]">{{ statuses[r.status] }}</span>
                <small v-if="path">已完成 {{ r.completedCourses }} / {{ r.totalCourses }} 门课</small>
                <small v-else-if="activity(r)">{{ activity(r) }}</small>
              </div>
            </article>
          </div>
          <Empty v-else title="没有匹配的人员" text="请修改关键词或清除筛选条件。" icon="search" />
          <footer v-if="pages > 1">
            <button class="btn small outline" :disabled="page === 1" @click="page--">上一页</button>
            第 {{ page }} / {{ pages }} 页
            <button class="btn small outline" :disabled="page === pages" @click="page++">下一页</button>
          </footer>
        </template>
        <Empty v-else :title="path ? '尚未分配路线成员' : '暂无员工拥有学习权限'" icon="users"
          :text="path ? '点击分配员工，按部门和岗位选择成员。' : '点击设置权限，向员工授权或将课程设为公共课程。'"/>
      </section>
    </LoadState>
  </Modal>
</template>

<style scoped>
.roster {color:var(--navy);line-height:1.55;overflow-wrap:anywhere}
.subject,.summary,footer,.identity,.filters label,.metrics button {display:flex;align-items:center;gap:10px}
.subject,.summary {justify-content:space-between}
.subject h2 {font-size:17px}
.subject p,.summary,small,footer {font-size:12px;color:#627690}
.subject p,small {display:block;margin-top:4px}
.subject button {flex-shrink:0}
.metrics {display:flex;background:#f4f7fc;border-radius:9px;padding:4px;gap:3px;margin:18px 0 15px}
.metrics button {flex:1;justify-content:center;flex-wrap:wrap;gap:0 8px;border-radius:7px;padding:7px 2px;background:transparent;color:#546a86;font-size:12px}
.metrics strong {font-size:21px;line-height:1.35;font-variant-numeric:tabular-nums}
.metrics button:hover {background:#e3ecff}
.metrics button[aria-pressed=true] {background:var(--blue);color:#fff}
.metrics button[aria-pressed=true] strong {color:var(--yellow)}
.filters {display:grid;grid-template-columns:1.85fr 1fr 1fr 1.2fr;gap:9px;font-size:13px}
.filters label {border:1px solid #dce3ed;border-radius:7px;padding-left:10px;color:#657791;gap:4px}
.filters label:focus-within {outline:2px solid #b6d0ff}
.filters input {width:100%;border:none;padding-left:3px;outline:none}
.summary {margin:12px 0}
.grid {display:grid;grid-template-columns:1.1fr .9fr 1.45fr 1fr;gap:12px;padding:15px 12px;align-items:center;font-size:13px}
.grid>* {min-width:0}
.labels {background:#f1f5fb;color:#526c8a;border-radius:6px;padding-block:10px;font-size:12px}
.member {border-bottom:1px solid var(--line)}
.avatar {display:grid;place-items:center;width:33px;height:33px;flex:none;border-radius:50%;color:var(--blue);background:#eaf2ff;font-weight:600}
.identity em {font-size:11px;padding-left:4px;font-style:normal;color:#b24725}
.origins {display:flex;gap:5px;flex-wrap:wrap}
.origins>div {color:var(--blue);background:#edf4ff;border-radius:5px;padding:3px 7px;font-size:12px}
.origins summary {cursor:pointer}
.origins p {padding:4px 0;color:#485f7c}
.state {display:inline-block;padding:2px 8px;font-size:12px;border-radius:5px;background:#edf2f6;color:#52667f}
.LEARNING {background:#fff5cf;color:#825e00}
.COMPLETED {background:#e2f7ed;color:#12764c}
footer {justify-content:center;margin-top:16px}
@media(max-width:720px){
  .filters {grid-template-columns:repeat(3,minmax(0,1fr))}
  .filters label {grid-column:1/-1}
  .filters select {padding:9px 3px;font-size:12px}
  .subject {align-items:flex-start;flex-wrap:wrap}
  .metrics button {flex-direction:column;font-size:11px}
  .metrics strong {font-size:17px}
  .labels {display:none}
  .member {grid-template-columns:minmax(0,1fr) minmax(0,.86fr);gap:10px;padding:14px 0}
  .job,.progress-cell {text-align:right}
  .avatar {display:none}
  .origins:before,.stage:before {display:block;width:100%;font-size:11px;color:#627690}
  .stage:before {content:'当前阶段'}
  .origins:before {content:'权限来源'}
}
</style>
