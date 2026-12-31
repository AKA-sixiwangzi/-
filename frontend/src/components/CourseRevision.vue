<script setup>
import { computed, nextTick, ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { api, demo, perform, session, toast, ui } from '../lib/api.js'
import { categories } from '../lib/categories.js'
import { hasCourseChanges, revision } from '../lib/academy-catalog.js'
import { useLoad } from '../lib/load.js'
import CourseBatch from './CourseBatch.vue'
import CourseChanges from './CourseChanges.vue'
import DraftContents from './DraftContents.vue'
import Icon from './Icon.vue'
import LoadState from './LoadState.vue'
import Modal from './Modal.vue'

const props = defineProps({ course: { type: Object, required: true } })
const router = useRouter()
const teaching = useRoute().query.from === 'teaching'
const back = teaching ? '/teaching' : '/creation'
const path = '/courses/' + props.course.id
const categoryList = [...new Set([...categories(demo.read()), props.course.category])]
const original = ref(null), detail = ref(null), info = ref({})
const batch = ref(null), editing = ref(''), addition = ref(null)
const appendKind = ref(''), uploader = ref(null), resources = ref(null)
const groups = [
  { kind: 'materials', title: '课程资料', action: '新增资料' },
  { kind: 'lessons', title: '视频章节', action: '新增视频' },
]
const reviewing = ref(false), note = ref(props.course.change_note || '')
let leaving = false

async function refresh() {
  detail.value = await api(path)
}
async function showAdded() {
  const before = detail.value
  appendKind.value = ''
  await refresh()
  await nextTick()
  // Optional videos go into materials. Find the first new row in either list.
  for (const { kind } of groups) {
    const index = before[kind].length
    if (detail.value[kind].length > index) {
      resources.value?.querySelectorAll('[data-list="' + kind + '"] article')[index]
        ?.scrollIntoView({ block: 'nearest' })
      break
    }
  }
}
const { loading, error, reload } = useLoad(async () => {
  original.value = await api('/courses/' + props.course.revises)
  await refresh()
  const { title, category, description } = detail.value.course
  info.value = { title, category, description: description || '' }
})

const metadataChanged = computed(() => detail.value && Object.entries(info.value)
  .some(([key, value]) => value !== (detail.value.course[key] || '')))
const changed = computed(() => detail.value && hasCourseChanges(original.value, {
  ...detail.value, course: { ...detail.value.course, ...info.value },
}))
const pending = computed(() => batch.value?.pending || 0)
const hasContent = computed(() => detail.value?.lessons.length || detail.value?.materials.some(m => m.required))
const hint = computed(() => {
  if (editing.value) return '请先保存或取消正在编辑的条目。'
  if (pending.value && !batch.value.ready) return '请核对文件状态、标题及视频时长。'
  if (!info.value.title?.trim()) return '请填写课程名称。'
  if (!changed.value && !pending.value) return '请先上传资料、调整视频或修改课程信息。'
  if (!hasContent.value && !pending.value) return '送审前至少保留一个视频章节或一份必读资料。'
  return ''
})
const locked = computed(() => !!ui.busy || !!editing.value || (pending.value && !batch.value.ready))
function add(type) {
  addition.value = { materialType: type, title: '', content: '', externalUrl: '', required: true }
}
async function saveAddition() {
  await perform(async () => {
    await api(path + '/materials', 'POST', addition.value)
    addition.value = null
    await showAdded()
  }, '已加入修改稿')
}

async function save(forReview) {
  if (locked.value || (forReview && hint.value)) return
  await perform(async () => {
    if (!info.value.title.trim()) throw new Error('请填写课程名称')
    // Save ready uploads even when the author goes straight to the review step.
    if (pending.value) {
      await batch.value.addToDraft()
      await refresh()
    }
    if (detail.value.course.status === 'REJECTED' || metadataChanged.value ||
        note.value !== (detail.value.course.change_note || '')) {
      await api(path, 'PUT', { ...info.value, change_note: note.value })
      await refresh()
      info.value.title = detail.value.course.title
      info.value.description = detail.value.course.description
    }
    if (forReview) {
      if (hint.value) throw new Error(hint.value)
      reviewing.value = true
    } else {
      leaving = true
      await router.replace(back)
      toast('修改稿已保存，可从“继续修改”接着编辑')
    }
  })
}
async function submit() {
  if (ui.busy || !note.value.trim()) return
  await perform(async () => {
    await api(path + '/submit-review', 'POST', { change_note: note.value.trim() })
    reviewing.value = false
    leaving = true
    await router.replace(back)
  }, '修改稿已提交组织发展部，审核通过前学员继续使用原版')
}

async function leaveEditor() {
  if (leaving || !detail.value || props.course.owner_id !== session.demoId) return
  const unsaved = pending.value || uploader.value?.pending || editing.value || addition.value || metadataChanged.value ||
    note.value !== (detail.value.course.change_note || '')
  if (unsaved && !window.confirm('还有未保存的内容。离开会丢失这些修改，已加入修改稿的文件仍会保留。确认离开？'))
    return false
  // Do not leave a duplicate copy in the author's tasks just for opening the page.
  if (detail.value.course.discardable) {
    try {
      await api(path + '/discard-empty-revision', 'POST')
    } catch (e) {
      if (e.status !== 409 && e.status !== 404) toast(e.message, 'error')
    }
  }
}
onBeforeRouteLeave(leaveEditor)
onBeforeRouteUpdate(leaveEditor)
</script>

<template>
  <LoadState :loading="loading" :error="error" @retry="reload">
    <section v-if="detail" class="revision-editor">
      <RouterLink class="back-link" :to="back">
        <Icon name="right" :size="15"/>{{ teaching ? '返回我的课程' : '返回课程创作' }}
      </RouterLink>
      <header class="revision-heading">
        <h1>修改课程</h1>
        <span class="course-name">{{ original.course.title }}</span>
        <span class="version">V{{ revision(original.course) }} → V{{ revision(detail.course) }} 修改稿</span>
      </header>
      <div v-if="course.review_note" class="notice gold previous">上次审核意见　{{ course.review_note }}</div>
      <div class="revision-grid">
        <div ref="resources" class="panel resources">
          <div class="resource-head">
            <h2>课程资料与视频</h2>
            <div class="btn-row">
              <button class="text-link" :disabled="!!editing || !!ui.busy" @click="add('TEXT')">
                <Icon name="plus" :size="15"/>添加文字
              </button>
              <button class="text-link" :disabled="!!editing || !!ui.busy" @click="add('LINK')">
                <Icon name="external" :size="15"/>添加链接
              </button>
            </div>
          </div>
          <CourseBatch ref="batch" :course-id="course.id" revision :disabled="!!editing" @saved="showAdded"/>
          <div v-for="{kind, title, action} in groups" :key="kind" class="block" :data-list="kind">
            <div class="list-head">
              <h3>{{ title }}<span>{{ detail[kind].length }}</span></h3>
              <button type="button" class="btn small" :disabled="!!editing || !!ui.busy" @click="appendKind=kind">
                <Icon name="plus" :size="16"/>{{ action }}
              </button>
            </div>
            <DraftContents :detail="detail" :kind="kind" :disabled="!!editing && editing !== kind"
              @editing="editing = $event ? kind : ''" @saved="refresh"/>
            <p v-if="!detail[kind].length" class="caption">{{ kind === 'materials' ? '暂无资料，点击“新增资料”上传文档。' : '暂无章节，点击“新增视频”上传必修视频。' }}</p>
          </div>
          <p class="local-tip">演示文件仅在本次打开的页面内可用。请直接切换身份完成审核，刷新后需重新上传。</p>
        </div>
        <aside class="panel basics">
          <h2>基本信息</h2>
          <label class="field"><span>课程名称</span>
            <input v-model="info.title" maxlength="200" required>
          </label>
          <label class="field"><span>课程分类</span>
            <select v-model="info.category">
              <option v-for="category in categoryList" :key="category">{{ category }}</option>
            </select>
          </label>
          <label class="field"><span>课程介绍</span>
            <textarea v-model="info.description" rows="5" maxlength="3000" placeholder="介绍课程内容与学习目标"></textarea>
          </label>
          <div class="review-tip"><Icon name="shield" :size="17"/>组织发展部审核通过后更新，学员可继续学习当前版本。</div>
          <div class="submit-actions">
            <button class="btn outline" :disabled="!!locked || (!changed && !pending && !metadataChanged && !!detail.course.discardable)" @click="save(false)">保存草稿</button>
            <button class="btn" :disabled="!!locked || !!hint" @click="save(true)">核对并送审<Icon name="arrow" :size="16"/></button>
          </div>
          <div class="hint" role="status">{{ hint || '下一步核对改动并填写修改说明。' }}</div>
        </aside>
      </div>
      <Modal v-if="appendKind" :title="appendKind === 'lessons' ? '新增视频' : '新增资料'" wide @close="appendKind=''">
        <CourseBatch ref="uploader" :course-id="course.id" revision :append-kind="appendKind"
          @saved="showAdded" @cancel="appendKind=''"/>
      </Modal>
      <Modal v-if="addition" :title="addition.materialType === 'TEXT' ? '添加文字资料' : '添加网页链接'" @close="addition=null">
        <form @submit.prevent="saveAddition">
          <label class="field"><span>资料名称</span><input v-model.trim="addition.title" required maxlength="200"></label>
          <label v-if="addition.materialType === 'TEXT'" class="field section-spacer"><span>课程文字正文</span>
            <textarea v-model="addition.content" rows="6" maxlength="200000" required></textarea>
          </label>
          <label v-else class="field section-spacer"><span>网页地址</span>
            <input type="url" v-model.trim="addition.externalUrl" maxlength="2048" placeholder="https://example.com" required>
          </label>
          <label class="material-required section-spacer"><input type="checkbox" v-model="addition.required">设为必读</label>
          <footer class="form-actions">
            <button type="button" class="btn white" @click="addition=null">取消</button>
            <button class="btn" :disabled="!!ui.busy">加入修改稿</button>
          </footer>
        </form>
      </Modal>
      <Modal v-if="reviewing" title="核对修改并提交审核" wide @close="reviewing=false">
        <CourseChanges :original="original" :draft="detail" author/>
        <form class="section-spacer" @submit.prevent="submit">
          <label class="field"><span>修改说明</span>
            <textarea v-model="note" rows="3" required maxlength="500" placeholder="请说明本次调整的内容及原因，便于组织发展部审核。"></textarea>
          </label>
          <footer class="form-actions">
            <button type="button" class="btn white" @click="reviewing=false">返回编辑</button>
            <button class="btn" :disabled="!!ui.busy || !note.trim()"><Icon name="send" :size="15"/>提交组织发展部审核</button>
          </footer>
        </form>
      </Modal>
    </section>
  </LoadState>
</template>

<style scoped>
.revision-editor{color:var(--navy);overflow-wrap:anywhere}
.back-link{margin-bottom:14px;color:#476684}
.revision-heading,.resource-head,.review-tip,h3{display:flex;align-items:center;gap:12px}
.revision-heading,.resource-head{flex-wrap:wrap}
.revision-heading,.previous{margin-bottom:20px}
.course-name{font-size:16px;border-left:1px solid #c8d6e7;padding-left:14px;color:#3d5c7c}
.version,h3 span{font-size:12px;color:var(--blue);background:#e6effc;border-radius:5px;padding:4px 8px}
.revision-grid{display:grid;grid-template-columns:minmax(0,1.8fr) minmax(325px,1fr);align-items:start;gap:20px}
h2,h3{margin:0;font-size:17px;font-weight:600}
.resource-head{justify-content:space-between}
.resource-head .btn-row{gap:16px}
.block{margin-top:22px}
.list-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.list-head .btn{font-size:13px;font-weight:600;min-height:34px;padding:7px 13px;gap:5px}
.block :deep(article){scroll-margin-block:105px 20px}
h3{font-size:14px;gap:8px}
h3 span{padding:2px 7px}
.resources :deep(.draft-contents){margin:3px 0 0}
.resources :deep(.line:last-child){border:0}
.local-tip,.hint{font-size:12px;color:#5a708b;line-height:1.65}
.local-tip{border-top:1px solid var(--line);margin:14px 0 0;padding-top:14px}
.basics{position:sticky;top:94px;display:grid;gap:18px}
.basics .field,.basics input,.basics textarea,.basics select{min-width:0;width:100%}
.basics textarea{line-height:1.65;resize:vertical}
.review-tip{background:#f0f6ff;align-items:flex-start;color:#3f5f85;font-size:13px;line-height:1.65;padding:12px;border-radius:6px;gap:8px}
.review-tip svg{flex-shrink:0;margin-top:2px;color:var(--blue)}
.submit-actions{display:grid;grid-template-columns:1fr 1.35fr;gap:10px}
.submit-actions .btn{padding:11px 9px;font-size:13px}
.hint{text-align:center;margin-top:-9px}
@media(max-width:930px){
  .revision-grid{grid-template-columns:minmax(0,1fr);gap:14px}
  .basics{position:static}
}
@media(max-width:600px){
  .revision-heading{gap:8px}
  .course-name{width:100%;border:0;padding:0;font-size:14px;order:3}
  .resource-head .btn-row{gap:12px}
  .review-tip,.submit-actions .btn{font-size:12px}
  .submit-actions .btn{padding-inline:4px;gap:4px}
}
</style>
