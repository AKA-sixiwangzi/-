<script setup>
import PathDirectory from '../components/PathDirectory.vue'
import AccessRoster from '../components/AccessRoster.vue'
import ParticipantPicker from '../components/ParticipantPicker.vue'
import { ref, computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, perform, ui, session } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import LoadState from '../components/LoadState.vue'
import Empty from '../components/Empty.vue'
import { positionLabel } from '../lib/organization.js'
import {
  departmentScopeLabel,
  isAllDepartments,
  userMatchesDepartmentScope,
} from '../lib/department-scope.js'
const route = useRoute(),
  manage = computed(() => route.path.startsWith('/manage')),
  rows = ref([]),
  detail = ref(null),
  courses = ref([]),
  users = ref([]),
  org = ref({ departments: [], positions: [], grades: [] }),
  roster = ref(false),
  dialog = ref(''),
  form = ref({}),
  selected = ref(null)
const demo = session.mode === 'demo'
const manager = demo && manage.value && !session.me.roles.includes('ADMIN')
const pathBase = demo && manage.value ? '/paths/manage' : '/paths'
const chosenStage = ref(null), courseSearch = ref(''), noResults = ref(false)
const publishReady = computed(() => detail.value?.stages.length &&
  detail.value.stages.every(t => t.courses.length && (!demo || t.courses.length === t.stage.courseIds.length)))
const scopedMembers = computed(() => users.value.filter(user => detail.value?.path.users?.includes(user.id)))
const filteredCourses = computed(() => courses.value.filter(c =>
  (c.title + ' ' + (c.category || '')).toLowerCase().includes(courseSearch.value.trim().toLowerCase())))
const selectedDepartments = computed(() =>
  org.value.departments.filter((department) => form.value.departmentIds?.includes(department.id)),
)
const eligibleUsers = computed(() =>
  users.value.filter(
    (user) =>
      user.active &&
      userMatchesDepartmentScope(user, selected.value) &&
      user.department_id === form.value.departmentId &&
      user.position_id === form.value.positionId &&
      (!selected.value?.position_id || user.position_id === selected.value.position_id),
  ),
)
const eligibleDepartments = computed(() =>
  org.value.departments.filter(
    (department) =>
      isAllDepartments(selected.value) || selected.value?.department_ids?.includes(department.id),
  ),
)
const eligiblePositions = computed(() =>
  org.value.positions.filter(
    (position) => !selected.value?.position_id || position.id === selected.value.position_id,
  ),
)
watch(
  () => [form.value.departmentId, form.value.positionId],
  () => {
    if (dialog.value === 'assign') form.value.userIds = []
  },
)
const invalidDepartmentSelection = computed(
  () => dialog.value === 'path' && !form.value.allDepartments && !form.value.departmentIds?.length,
)
function setDepartmentMode(all) {
  form.value.allDepartments = all
  if (all) form.value.departmentIds = []
}
let preferred = Number(route.query.path)
const { loading, error, reload } = useLoad(async () => {
  noResults.value = false
  const [list, options] = await Promise.all([api(pathBase), api(manage.value && demo ? '/paths/options' : '/organization')])
  rows.value = list
  org.value = options
  if (manage.value) {
    if (demo) {
      courses.value = options.courses
      users.value = options.users
    } else [courses.value, users.value] = await Promise.all([api('/courses'), api('/admin/users')])
  }
  const initial = rows.value.find(row => row.id === preferred) || rows.value[0]
  detail.value = initial ? await api(pathBase + '/' + initial.id) : null
})
async function choose(id) {
  preferred = id
  await perform(async () => {
    const result = await api(pathBase + '/' + id)
    if (preferred === id) detail.value = result
  })
}
function open(type, p, stage) {
  roster.value = false
  selected.value = p
  chosenStage.value = stage
  courseSearch.value = ''
  if (type === 'path') {
    form.value = {
      title: p?.title || '', positionId: p?.position_id ?? null, gradeId: p?.grade_id ?? null,
      allDepartments: p ? isAllDepartments(p) : !manager,
      departmentIds: p ? [...p.department_ids] : manager && org.value.departments.length === 1 ? [org.value.departments[0].id] : [],
    }
  } else if (type === 'stage') {
    form.value = {
      title: stage?.title || '', sortOrder: stage?.sort_order ?? detail.value.stages.length + 1,
      courseIds: stage?.courseIds.filter(id => courses.value.some(c => c.id === id)) || [],
    }
  } else form.value = { userIds: [], departmentId: null, positionId: p.position_id || null }
  dialog.value = type
}
async function publish() {
  await perform(async () => {
    preferred = detail.value.path.id
    await api('/paths/' + preferred + '/publish', 'POST')
    await reload()
  }, '路线已发布，可分配员工')
}
async function submit() {
  await perform(async () => {
    const id = selected.value?.id
    const base = '/paths/' + id
    const stage = chosenStage.value
    let pathId = id
    if (dialog.value === 'path') {
      if (invalidDepartmentSelection.value) throw new Error('请至少选择一个适用部门')
      if (id) await api(base, 'PUT', form.value)
      else pathId = (await api('/paths', 'POST', form.value)).id
    }
    if (dialog.value === 'stage')
      await api(base + '/stages' + (stage ? '/' + stage.id : ''), stage ? 'PUT' : 'POST', form.value)
    if (dialog.value === 'remove') await api(base + '/stages/' + stage.id, 'DELETE')
    if (dialog.value === 'assign') await api(base + '/assign', 'POST', form.value)
    dialog.value = ''
    preferred = pathId
    await reload()
  }, '操作已保存')
}
</script>
<template>
  <div class="page-heading">
    <div>
      <p class="eyebrow">CAREER DEVELOPMENT</p>
      <h1>{{ manage ? '成长路线管理' : '我的成长路线' }}</h1>
      <p>{{ manage ? (manager ? '管理自己创建的部门路线。先配置阶段和课程，发布后再分配部门员工。' : '先创建路线并配置阶段，发布后再按部门和岗位分配员工。') : '从岗位基础到专业进阶，清楚知道下一步往哪里走。' }}</p>
    </div>
    <button v-if="manage" class="btn" :disabled="loading || !!error || (manager && !org.departments.length)" @click="open('path')">
      <Icon name="plus" :size="16" />新建路线
    </button>
  </div>
  <LoadState :loading="loading" :error="error" @retry="reload"
  >
    <div class="path-layout" :class="{ multiple: rows.length > 1 }">
      <PathDirectory v-if="rows.length > 1" :paths="rows" :departments="org.departments"
        :manage="manage" :active="detail?.path.id" @choose="choose" @empty="noResults = $event"/>
      <div v-if="detail && !noResults" class="path-content">
        <section class="panel path-banner">
        <div>
          <span class="tag">{{ manage ? (detail.path.published ? '已发布' : '草稿') : '岗位成长计划' }}</span>
          <h2>{{ detail.path.title }}</h2>
          <p class="scope-summary">
            <Icon name="building" :size="14" />适用部门：{{
              departmentScopeLabel(detail.path, org.departments)
            }}
          </p>
          <p class="scope-summary">
            适用岗位：{{
              detail.path.position_id
                ? positionLabel(org.positions.find((p) => p.id === detail.path.position_id))
                : '不限定岗位'
            }}
          </p>
          <p v-if="detail.path.grade_id" class="scope-summary">
            适用职级：{{ org.grades.find(g => g.id === detail.path.grade_id)?.name }}
          </p>
          <RouterLink
            v-if="session.me?.roles.includes('MANAGER')"
            to="/learning-requests"
            class="text-link"
            >申请补充课程<Icon name="right" :size="13"
          /></RouterLink>
          <p v-if="manage" class="caption">
            {{detail.path.published ? '按部门和岗位分配参训人，已分配的员工会保留学习进度。'
              : '可修改路线信息、课程和阶段顺序。发布后锁定路线内容，不会自动分配人员。'}}
          </p>
          <p v-else class="caption">
            {{session.mode==='demo'?'已授权课程可随时学习。阶段考试和通关按顺序开放，提前完成的课程会保留进度。':'完成阶段课程并通过关联考试，即可解锁下一阶段。'}}
          </p>
        </div>
        <div class="btn-row route-actions" v-if="manage">
          <template v-if="!detail.path.published">
            <button v-if="demo" class="btn white" @click="open('path',detail.path)">编辑草稿</button>
            <button class="btn outline" @click="open('stage', detail.path)">
              <Icon name="plus" :size="15"/>增加阶段
            </button>
            <button class="btn" :disabled="ui.busy || !publishReady" @click="publish">发布路线</button>
          </template>
          <template v-else>
            <button v-if="demo && !manager" class="btn outline" @click="roster = true">
              <Icon name="users" :size="16"/>路线成员（{{ detail.path.users.length }}）
            </button>
            <button class="btn" @click="open('assign', detail.path)">分配员工</button>
          </template>
        </div>
        <button
          v-else
          class="btn yellow"
          :disabled="!detail.stages.length || !detail.stages.every(t => t.unlocked && t.passed)"
          @click="
            perform(
              () => api('/paths/' + detail.path.id + '/certificate', 'POST'),
              '已领取路线证书',
            )
          "
        >
          <Icon name="award" :size="17" />领取通关证书
        </button>
      </section>
      <details v-if="manager && detail.path.published" class="panel assigned">
        <summary>已分配的部门员工（{{scopedMembers.length}}）</summary>
        <p v-if="!scopedMembers.length">当前授权部门暂无在岗员工参加此路线。</p>
        <span class="tag" v-for="u of scopedMembers" :key="u.id">{{u.display_name}} · {{u.employee_no || u.username}}</span>
      </details>
      <p v-if="manage && !detail.stages.length" class="notice">已保存草稿。请点击“增加阶段”设置阶段名称和课程。</p>
      <div class="path-stages">
        <article
          v-for="(item, i) in detail.stages"
          :key="item.stage.id"
          class="path-stage"
          :class="{ locked: !item.unlocked && !manage }"
        >
          <div class="stage-number">
            <Icon v-if="item.unlocked && item.passed" name="check" :size="23" /><Icon
              v-else-if="!item.unlocked && !manage"
              name="lock"
              :size="20"
            /><span v-else>{{ String(i + 1).padStart(2, '0') }}</span>
          </div>
          <section class="panel">
            <header class="panel-head">
              <div>
                <small class="eyebrow">STAGE {{ String(i + 1).padStart(2, '0') }}</small>
                <h2>{{ item.stage.title }}</h2>
              </div>
              <div v-if="manage && demo && !detail.path.published" class="btn-row">
                <span class="tag">阶段 ID {{item.stage.id}}</span>
                <button class="btn outline small" @click="open('stage',detail.path,item.stage)">编辑阶段</button>
                <button class="btn danger small" @click="open('remove',detail.path,item.stage)">删除阶段</button>
              </div>
              <span v-else class="tag">{{
                manage
                  ? '阶段 ID ' + item.stage.id
                  : item.unlocked && item.passed
                    ? '已通关'
                    : item.unlocked
                      ? '当前阶段'
                      : session.mode==='demo' ? '可提前学习' : '完成前序阶段后解锁'
              }}</span>
            </header>
            <div v-if="!manage && !item.unlocked" class="locked-summary">
              <Icon name="lock" :size="16"/>
              <div>
                <strong>{{ item.stage_lock || '请先通过前序阶段' }}</strong>
                <span v-if="session.mode==='demo'">已授权课程可提前学习{{ item.exams.length?'，阶段考试暂未开放':'' }}</span>
                <span v-else>通关后开放 {{ item.courses.length }} 门课程</span>
              </div>
            </div>
            <template v-if="manage || item.unlocked || session.mode==='demo'">
            <p v-if="manage && demo && item.courses.length < item.stage.courseIds.length" class="notice gold">
              本阶段含未授权的课程，请联系组织发展部或重新配置草稿。
            </p>
            <div class="stage-courses">
              <RouterLink v-for="c in item.courses" :key="c.id" :to="'/courses/' + c.id + (manage && demo ? '?preview=1' : '')"
                ><span class="stage-course-icon"><Icon name="book" :size="20" /></span>
                <div>
                  <h3>{{ c.title }}</h3>
                  <small>{{ manage ? c.category || '阶段课程' : c.completed ? '课程已完成' : '完成必修课程' }}</small>
                </div>
                <Icon :name="c.completed ? 'success' : 'right'" :size="17"
              /></RouterLink>
            </div>
            <div class="stage-exams" v-for="e in item.exams" :key="e.id">
              <Icon name="exam" :size="17" /><span>{{ e.title }}</span
              ><small v-if="!manage && !item.unlocked">待前序通关</small>
              <RouterLink v-else :to="session.mode === 'demo' ? '/exams?exam=' + e.id : '/exams'" class="text-link"
                >{{ e.passed ? '已通过' : '前往考试中心' }}<Icon name="right" :size="13"
              /></RouterLink>
            </div>
            </template>
          </section>
        </article>
      </div>
      </div>
      <Empty v-else-if="noResults" title="未找到匹配的路线" text="请调整筛选条件或清除搜索内容。" />
      <Empty v-else-if="manage" title="尚未创建成长路线" icon="route"
        :text="manager && !org.departments.length ? '请联系组织发展部设置可管理的部门。' : '点击新建路线，先保存草稿，再配置课程。'" />
      <Empty v-else title="成长路线尚未开启" text="管理员或部门负责人会根据岗位配置成长阶段，发布后分配给你。" />
    </div>
  </LoadState>
  <AccessRoster v-if="manage && roster && detail" kind="paths" :id="detail.path.id"
    @close="roster = false" @manage="open('assign', detail.path)" />
  <Modal
    v-if="dialog"
    :title="
      dialog === 'path' ? (selected ? '编辑路线草稿' : '新建岗位成长路线') :
      dialog === 'stage' ? (chosenStage ? '编辑阶段' : '配置学习阶段') : dialog === 'remove' ? '删除阶段' : '分配成长路线'
    "
    @close="dialog = ''"
    ><form @submit.prevent="submit">
      <div class="form-grid">
        <template v-if="dialog === 'path'"
          ><label class="field span-2"
            ><span>路线名称</span><input v-model="form.title" required maxlength="200"
          /></label>
          <fieldset class="department-scope span-2">
            <legend>适用部门</legend>
            <div v-if="!manager" class="department-modes">
              <label :class="{ active: form.allDepartments }">
                <input
                  type="radio"
                  name="route-department-mode"
                  :checked="form.allDepartments"
                  @change="setDepartmentMode(true)"
                />所有部门
              </label>
              <label :class="{ active: !form.allDepartments }">
                <input
                  type="radio"
                  name="route-department-mode"
                  :checked="!form.allDepartments"
                  @change="setDepartmentMode(false)"
                />指定部门（可多选）
              </label>
            </div>
            <template v-if="!form.allDepartments">
              <div v-if="org.departments.length" class="department-options">
                <label v-for="department in org.departments" :key="department.id">
                  <input type="checkbox" v-model="form.departmentIds" :value="department.id" />
                  {{ department.name }}
                </label>
              </div>
              <p v-else class="scope-empty">暂无可选部门，请先在“组织与人员”中新增部门。</p>
              <div v-if="selectedDepartments.length" class="department-selected" aria-live="polite">
                <small>已选 {{ selectedDepartments.length }} 个部门</small>
                <span v-for="department in selectedDepartments" :key="department.id" class="tag">{{
                  department.name
                }}</span>
              </div>
              <p v-else class="scope-validation" role="status">请至少选择一个适用部门。</p>
            </template>
            <p class="scope-hint">
              {{manager ? '可多选本人获授权的部门。' : '指定部门后，分配员工时仅显示这些部门的员工。'}}发布路线后再选择参训人员。
            </p>
          </fieldset>
          <label class="field"
            ><span>适用岗位</span
            ><select v-model="form.positionId">
              <option :value="null">不限定</option>
              <option v-for="p in org.positions" :value="p.id" :key="p.id">{{ p.name }}</option>
            </select></label
          ><label class="field"
            ><span>适用职级</span
            ><select v-model="form.gradeId">
              <option :value="null">不限定</option>
              <option v-for="p in org.grades" :value="p.id" :key="p.id">{{ p.name }}</option>
            </select></label
          ></template
        ><template v-if="dialog === 'stage'"
          ><label class="field"><span>阶段名称</span><input v-model.trim="form.title" required maxlength="200" /></label
          ><label class="field"
            ><span>阶段顺序</span
            ><input v-model.number="form.sortOrder" type="number" min="1" :max="demo ? detail.stages.length+(chosenStage ? 0 : 1) : undefined" required
          /></label>
          <div class="field span-2">
            <span>阶段课程 · 已选 {{form.courseIds.length}} 门</span>
            <input v-model.trim="courseSearch" type="search" aria-label="搜索阶段课程" placeholder="按课程名称或分类搜索" />
            <div class="check-list">
              <label v-for="c in filteredCourses" :key="c.id"
                ><input type="checkbox" v-model="form.courseIds" :value="c.id" />{{
                  c.title
                }}{{manager ? (c.elective ? ' · 公共课' : ' · 需授权') : ''}}</label
              >
              <p v-if="!filteredCourses.length" class="scope-empty">没有匹配的可选课程。</p>
            </div>
          </div>
          <p class="notice span-2">
            {{ manager ? '仅可选择你有权限的课程。分配指定课程前，请先为参训人员申请课程权限。' : '如需关联阶段考试，请在题库与考试中使用阶段 ID 配置。' }}
          </p></template
        >
        <p v-if="dialog === 'remove'" class="notice gold span-2">
          确认删除“{{ chosenStage.title }}”？后续阶段会自动前移，课程本身会保留。
        </p>
        <template v-if="dialog === 'assign'">
          <p class="notice span-2">
            先选择部门和岗位，再勾选参加人员。适用部门：{{
              departmentScopeLabel(selected, org.departments)
            }}。{{manager ? '指定课程需先为参训人员申请权限。' : ''}}
          </p>
          <label class="field"
            ><span>部门</span
            ><select v-model="form.departmentId" aria-label="部门" required>
              <option :value="null" disabled>请选择部门</option>
              <option
                v-for="department in eligibleDepartments"
                :key="department.id"
                :value="department.id"
              >
                {{ department.name }}
              </option>
            </select></label
          >
          <label class="field"
            ><span>岗位</span
            ><select v-model="form.positionId" aria-label="岗位" required>
              <option :value="null" disabled>请选择岗位</option>
              <option v-for="position in eligiblePositions" :key="position.id" :value="position.id">{{ position.name }}</option>
            </select></label
          >
          <div class="field span-2">
            <span>选择员工</span>
            <ParticipantPicker v-if="eligibleUsers.length" v-model="form.userIds" :users="eligibleUsers"
              :departments="org.departments" label="路线员工" />
            <p v-if="!eligibleUsers.length" class="scope-empty">
              {{
                !form.departmentId || !form.positionId
                  ? '请选择部门和岗位后查看员工。'
                  : '该部门和岗位下暂无可分配的启用员工，请先维护员工的部门和岗位。'
              }}
            </p>
          </div></template
        >
      </div>
      <footer class="form-actions">
        <button type="button" class="btn white" @click="dialog = ''">取消</button
        ><button
          class="btn"
          :disabled="
            ui.busy > 0 ||
            invalidDepartmentSelection ||
            (dialog === 'stage' && !form.courseIds.length) ||
            (dialog === 'assign' &&
              (!form.departmentId || !form.positionId || !form.userIds?.length))
          "
        >
          {{dialog === 'remove' ? '确认删除' : dialog === 'path' ? '保存草稿' : '保存'}}
        </button>
      </footer>
    </form></Modal
  >
</template>
<style scoped>
.path-layout.multiple {display:grid;grid-template-columns:268px minmax(0,1fr);gap:22px}
.path-content,.path-banner>div,.stage-courses>a,.path-stage .panel,.path-stage .panel-head>div {min-width:0;overflow-wrap:anywhere}
.route-actions {flex-shrink:0;max-width:45%;justify-content:flex-end}
.assigned {margin:-10px 0 26px;padding:16px 20px;font-size:13px}
.assigned summary {cursor:pointer;color:var(--blue)}
.assigned span,.assigned p {margin:10px 6px 0 0}
.notice {overflow-wrap:anywhere}
.path-stage .panel-head {flex-wrap:wrap;gap:10px}
.multiple .path-stage {grid-template-columns:46px minmax(0,1fr);gap:12px}
.multiple .path-stages {margin-left:0}
@media (max-width:1120px) {
  .multiple .path-banner {align-items:flex-start;flex-direction:column}
  .multiple .route-actions {max-width:100%;justify-content:flex-start}
  .multiple .stage-courses {grid-template-columns:1fr}
}
@media (max-width:1000px) {
  .route-actions {max-width:100%;justify-content:flex-start}
}
@media (max-width:920px) {
  .path-layout.multiple {grid-template-columns:minmax(0,1fr)}
}
@media (max-width:600px) {
  .multiple .path-stage {grid-template-columns:35px minmax(0,1fr);gap:10px}
  .path-banner .route-actions .btn {padding:8px 10px}
  .stage-exams {flex-wrap:wrap}
}

.scope-summary {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 11px;
  color: #6c86a7;
  line-height: 1.8;
  margin: 9px 0;
}
.scope-summary svg {
  margin-top: 3px;
}
.department-scope {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.department-scope legend {
  font-size: 12px;
  font-weight: 500;
  color: #61748e;
  padding: 0;
  margin-bottom: 9px;
}
.department-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
}
.department-modes label {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid #dce5f1;
  border-radius: 6px;
  padding: 10px 13px;
  font-size: 11px;
  color: #8093ad;
  cursor: pointer;
}
.department-modes label.active {
  border-color: #86a8d4;
  background: #f0f5fd;
  color: #003f98;
}
.department-modes input,
.department-options input {
  margin: 0;
}
.department-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 11px;
  border: 1px solid #e2eaf5;
  background: #fafcff;
  border-radius: 7px;
  padding: 14px;
  margin-top: 12px;
  max-height: 180px;
  overflow: auto;
}
.department-options label {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  color: #5d7799;
  line-height: 1.7;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.department-options input {
  margin-top: 4px;
  flex-shrink: 0;
}
.department-selected {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 10px;
}
.department-selected small {
  color: #8c9eb6;
  font-size: 10px;
}
.scope-hint,
.scope-empty {
  font-size: 10px;
  line-height: 1.9;
  color: #94a5bb;
  margin-top: 9px;
}
.scope-validation {
  font-size: 10px;
  color: #b18b39;
  line-height: 1.9;
  margin-top: 9px;
}
.path-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20px;
  padding: 26px;
  margin-bottom: 28px;
  background: linear-gradient(110deg, #fff, #f0f5ff);
}
.path-banner h2 {
  font-size: 21px;
  margin: 12px 0 9px;
}
.path-stages {
  margin-left: 20px;
}
.path-stage {
  position: relative;
  display: grid;
  grid-template-columns: 60px 1fr;
  gap: 20px;
  padding-bottom: 28px;
}
.path-stage:before {
  content: '';
  position: absolute;
  left: 21px;
  top: 45px;
  bottom: 0;
  border-left: 2px dashed #dae3ef;
}
.path-stage:last-child:before {
  display: none;
}
.stage-number {
  width: 44px;
  height: 44px;
  border: 5px solid #e4edf9;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #003f98;
  color: #fff;
  font-size: 14px;
  margin-top: 10px;
  z-index: 1;
}
.locked-summary {
  margin-bottom:14px;
  display:flex;
  gap:12px;
  align-items:center;
  color:#536e8a;
  background:#f4f7fb;
  padding:14px 16px;
  border-radius:8px;
  font-size:13px;
}
.locked-summary > div { display:flex; flex-wrap:wrap; gap:6px 18px; }
.locked .stage-number {
  background: #eef2f7;
  color: #a8b5c7;
  border-color: #e9eef5;
}
.stage-courses {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.stage-courses > a {
  border: 1px solid #e8edf5;
  border-radius: 7px;
  padding: 15px;
  display: flex;
  gap: 12px;
  align-items: center;
  background: #fbfcff;
}
.stage-course-icon {
  width: 38px;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #eaf1fb;
  color: #7595bd;
  border-radius: 8px;
}
.stage-courses > a > div {
  flex: 1;
}
.stage-courses h3 {
  font-size: 14px;
  font-weight: 500;
}
.stage-courses small {
  font-size: 12px;
  color: #60748c;
  display: block;
  margin-top: 5px;
}
.stage-courses > a > svg {
  color: #a3b5cc;
}
.stage-exams {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: #465f7e;
  margin-top: 17px;
}
.stage-exams .text-link {
  font-size: 13px;
  font-weight: 600;
  color: var(--blue);
  flex-shrink: 0;
  margin-left: auto;
}
@media (max-width: 1000px) {
  .stage-courses {
    grid-template-columns: 1fr;
  }
  .path-banner {
    align-items: flex-start;
    flex-direction: column;
  }
}
@media (max-width: 600px) {
  .department-options {
    grid-template-columns: 1fr;
  }
  .path-stages {
    margin-left: 0;
  }
  .path-stage {
    grid-template-columns: 35px 1fr;
    gap: 10px;
  }
  .stage-number {
    width: 34px;
    height: 34px;
    font-size: 11px;
  }
  .path-stage:before {
    left: 16px;
  }
  .path-stage .panel {
    padding: 14px;
  }
  .stage-courses > a {
    padding: 12px;
    gap: 9px;
  }
  .stage-course-icon {
    display: none;
  }
  .stage-courses h3 {
    font-size: 11px;
  }
  .path-stage .panel-head {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
