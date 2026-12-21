<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { api, perform, session, ui } from '../lib/api.js'
import { examPayload, matchesSearch, mergeLearners } from '../lib/paper-management.js'
import Icon from './Icon.vue'

const props = defineProps({ paper: Object, courses: Array })
const emit = defineEmits(['cancel', 'saved'])
const demo = session.mode === 'demo'
const now = Date.now()
const beijing = (days) => new Date(now + (days * 24 + 8) * 3600000).toISOString().slice(0, 16)
const form = reactive({
  title: (props.paper.title + ' · 考核').slice(0, 200),
  startAt: beijing(0),
  endAt: beijing(7),
  passScore: Math.max(1, Math.ceil(props.paper.total * 0.8)),
  durationMinutes: 30,
  stageId: null,
  prerequisiteCourseIds: [...props.paper.courseIds],
  userIds: [],
  ...(demo ? {} : { maxAttempts: 2 }),
})
const courseQuery = ref(''), learnerQuery = ref(''), selectedOnly = ref(false)
const required = (id) => props.paper.courseIds.includes(id)
const unavailable = props.paper.courseIds.some((id) => !props.courses.some((c) => c.id === id))
const matchingCourses = computed(() =>
  props.courses.filter((c) => matchesSearch(courseQuery.value, c.title, '#' + c.id, 'XN-' + String(c.id).padStart(3, '0'), c.category))
    .sort((a, b) => Number(required(b.id)) - Number(required(a.id))),
)

const learners = ref([]), loading = ref(false), error = ref('')
const cached = new Map()
let revision = 0, departments
async function loadRoster() {
  const key = ++revision
  loading.value = true
  error.value = ''
  try {
    if (!departments) {
      const org = await api('/organization')
      departments = new Map(org.departments.map((d) => [d.id, d.name]))
    }
    const lists = await Promise.all(form.prerequisiteCourseIds.map(async (id) => {
      if (!cached.has(id)) cached.set(id, await api('/courses/' + id + '/learners'))
      return cached.get(id)
    }))
    if (key !== revision) return
    learners.value = mergeLearners(lists, departments)
    const members = new Set(learners.value.map((u) => u.id))
    form.userIds = form.userIds.filter((id) => members.has(id))
  } catch (e) {
    if (key === revision) error.value = e.message
  } finally {
    if (key === revision) loading.value = false
  }
}
if (!unavailable) watch(() => form.prerequisiteCourseIds, loadRoster, { immediate: true })
const selected = computed(() => new Set(form.userIds))
const matchingLearners = computed(() => learners.value.filter((u) =>
  (!selectedOnly.value || selected.value.has(u.id)) &&
  matchesSearch(learnerQuery.value, u.display_name, u.employee_no, u.username, '#' + u.id, u.department),
))
const missing = computed(() => learners.value.filter((u) =>
  selected.value.has(u.id) && u.enrolled < form.prerequisiteCourseIds.length).length,
)
const allChecked = computed(() => matchingLearners.value.every((u) => selected.value.has(u.id)))
function toggleAll() {
  const ids = new Set(form.userIds)
  for (const user of matchingLearners.value) {
    if (allChecked.value) ids.delete(user.id)
    else ids.add(user.id)
  }
  form.userIds = [...ids]
}
async function submit() {
  if (ui.busy || loading.value || error.value || unavailable) return
  await perform(async () => {
    await api('/exams', 'POST', examPayload(form, props.paper))
    emit('saved')
  }, '考试已安排')
}
</script>
<template>
  <form class="scheduler" @submit.prevent="submit">
    <div class="paper-strip">
      <Icon name="file" :size="19" />
      <strong>{{ paper.title }}</strong>
      <span>{{ paper.items.length }} 题 · {{ paper.total }} 分</span>
      <b v-if="demo">开放期内可重考至通过</b>
    </div>
    <div class="settings">
      <label class="field name"><span>考试名称</span>
        <input v-model="form.title" required maxlength="200" /></label>
      <label class="field"><span>开放时间（北京时间）</span>
        <input v-model="form.startAt" type="datetime-local" required /></label>
      <label class="field"><span>关闭时间（北京时间）</span>
        <input v-model="form.endAt" type="datetime-local" required /></label>
      <label class="field"><span>时长（分钟）</span>
        <input v-model.number="form.durationMinutes" type="number" required min="1" max="480" /></label>
      <label class="field"><span>合格分数</span>
        <input v-model.number="form.passScore" type="number" required min="1" :max="paper.total" /></label>
      <label v-if="!demo" class="field"><span>最大尝试次数</span>
        <input v-model.number="form.maxAttempts" type="number" required min="1" max="10" /></label>
      <label v-if="session.me?.roles.includes('ADMIN')" class="field"><span>关联阶段 ID（可选）</span>
        <input v-model.number="form.stageId" type="number" min="1" placeholder="仅未发布的成长路线" /></label>
    </div>

    <p v-if="unavailable" class="notice error">试卷所用的课程已下架或无管理权限，请核对后再安排考试。</p>
    <div v-else class="pickers">
      <section>
        <header><Icon name="book" :size="17" /><h3>前置课程</h3>
          <span>已选 {{ form.prerequisiteCourseIds.length }} 门</span>
        </header>
        <label class="query"><Icon name="search" :size="15" />
          <input v-model="courseQuery" type="search" aria-label="搜索课程"
            placeholder="搜索课程名称、编号或分类" @keydown.enter.prevent />
        </label>
        <div class="choices">
          <label v-for="c in matchingCourses" :key="c.id" :class="{ picked: form.prerequisiteCourseIds.includes(c.id) }">
            <input v-model="form.prerequisiteCourseIds" type="checkbox" :value="c.id" :disabled="required(c.id)" />
            <span>{{ c.title }}</span>
            <small v-if="required(c.id)"><Icon name="lock" :size="12" />试卷必需</small>
            <small v-else>#{{ c.id }}</small>
          </label>
          <p v-if="!matchingCourses.length">没有匹配的课程</p>
        </div>
      </section>
      <section>
        <header><Icon name="users" :size="17" /><h3>参试人员</h3>
          <button type="button" :aria-pressed="selectedOnly" @click="selectedOnly = !selectedOnly">
            {{ selectedOnly ? '查看全部' : '只看已选' }}
          </button>
          <button type="button" :disabled="loading || !!error || !matchingLearners.length" @click="toggleAll">
            {{ allChecked && matchingLearners.length ? '取消全选' : '全选结果' }}
          </button>
        </header>
        <label class="query"><Icon name="search" :size="15" />
          <input v-model="learnerQuery" type="search" aria-label="搜索参试人员"
            :placeholder="demo ? '搜索姓名、工号、账号或部门' : '搜索姓名、员工 ID 或部门'" @keydown.enter.prevent />
        </label>
        <div class="choices">
          <p v-if="loading">正在读取课程学员…</p>
          <p v-else-if="error">{{ error }} <button type="button" @click="loadRoster">重试</button></p>
          <p v-else-if="!learners.length">所选课程暂无学员，请先分配学习任务。</p>
          <p v-else-if="!matchingLearners.length">{{ selectedOnly ? '没有匹配的已选人员' : '没有匹配的学员' }}</p>
          <template v-else>
            <label v-for="u in matchingLearners" :key="u.id" :class="{ picked: selected.has(u.id) }">
              <input v-model="form.userIds" type="checkbox" :value="u.id" />
              <span>{{ u.display_name }} <em>{{ u.employee_no || u.username || '#' + u.id }}</em></span>
              <small>{{ u.department }}</small>
            </label>
          </template>
        </div>
      </section>
    </div>
    <p v-if="missing" class="notice gold">{{ missing }} 名已选考生尚未获分配全部前置课程，请联系管理员补充分配。</p>
    <footer class="form-actions">
      <span aria-live="polite">已选 <b>{{ form.userIds.length }}</b> 人 · 完成全部前置课程后可作答</span>
      <button class="btn white" type="button" @click="emit('cancel')">取消</button>
      <button class="btn" :disabled="ui.busy > 0 || loading || !!error || unavailable || !form.userIds.length">
        确认安排考试
      </button>
    </footer>
  </form>
</template>
<style scoped>
.scheduler { color: var(--navy); font-size: 13px; }
.paper-strip, header, .query, .choices label, small {
  display: flex;
  align-items: center;
  gap: 8px;
}
.paper-strip {
  flex-wrap: wrap;
  color: var(--blue);
  padding: 12px 14px;
  background: #eef5ff;
  border-left: 4px solid var(--yellow);
  border-radius: 8px;
}
.paper-strip strong { overflow-wrap: anywhere; font-size: 14px; }
.paper-strip span, .paper-strip b { font-size: 12px; }
.paper-strip b { margin-left: auto; }
.settings, .pickers { display: grid; gap: 14px; margin: 18px 0; }
.settings { grid-template-columns: 1.8fr 1.8fr 1fr 1fr; }
.field { min-width: 0; gap: 6px; }
.field span, .field input { color: #344f6c; font-size: 13px; }
.field input { height: 37px; padding: 8px; }
.name { grid-column: 1/-1; }
.pickers { grid-template-columns: repeat(2,minmax(0,1fr)); }
.pickers section { padding: 12px; border: 1px solid #dfe8f2; border-radius: 9px; }
header { color: var(--blue); flex-wrap: wrap; }
header h3 { margin-right: auto; font-size: 14px; }
header span, .form-actions span, .choices p { color: #5c728e; font-size: 12px; }
.pickers button { color: var(--blue); padding: 0; font-size: 12px; background: none; }
.pickers button:hover { text-decoration: underline; }
.query { border: 1px solid #dce3ed; padding: 0 10px; margin: 10px 0 8px; color: #6b829d; border-radius: 7px; }
.query:focus-within { outline: 2px solid #b6d0ff; }
.query input { width: 100%; padding: 8px 0; border: none; outline: none; }
.choices { height: 132px; overflow-y: auto; }
.choices label { cursor: pointer; padding: 9px 6px; border-radius: 6px; overflow-wrap: anywhere; }
.choices label:hover { background: #f6f8fb; }
.choices label.picked { background: #edf5ff; color: var(--blue); }
.choices input { flex: none; width: 15px; height: 15px; margin: 0; }
.choices p { text-align: center; padding: 18px 0; }
.choices em, small { color: #657991; font-size: 12px; font-style: normal; }
small { margin-left: auto; gap: 4px; overflow-wrap: anywhere; }
.choices label:has(input:disabled) { cursor: default; }
.choices label:has(input:disabled) small { white-space: nowrap; }
.form-actions { margin-top: 0; flex-wrap: wrap; }
.form-actions span { margin-right: auto; }
.form-actions b { color: var(--blue); font-size: 15px; }
@media(max-width: 790px) {
  .settings { grid-template-columns: repeat(2,minmax(0,1fr)); }
}
@media(max-width: 650px) {
  .pickers { grid-template-columns: 1fr; }
  .paper-strip b { margin-left: 0; }
  .field:has([type=datetime-local]), .form-actions span { grid-column: 1/-1; width: 100%; }
}
</style>
