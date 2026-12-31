<script setup>
import { useRoute, useRouter } from 'vue-router'
import { demo } from '../lib/api.js'
import { categories, defaultCategories } from '../lib/categories.js'
import { ref, computed } from 'vue'
import { api, upload, perform, ui, loadMe, session } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import AuthorCourse from '../components/AuthorCourse.vue'
import DraftContents from '../components/DraftContents.vue'
import CourseRevision from '../components/CourseRevision.vue'
import EditCourse from '../components/EditCourse.vue'
import { revision, revisionFor } from '../lib/academy-catalog.js'
import CourseBatch from '../components/CourseBatch.vue'
import Modal from '../components/Modal.vue'
import Icon from '../components/Icon.vue'
import Status from '../components/Status.vue'
import Empty from '../components/Empty.vue'
import LoadState from '../components/LoadState.vue'
const route = useRoute(), router = useRouter()
const local = session.mode === 'demo'
const editingEntry = ref(false)
const showDetails = local && route.query.detail
const categoryList = computed(() => [...new Set([...(session.mode==='demo' ? categories(demo.read()) : defaultCategories), form.value.category].filter(Boolean))])
let linked = false
const rows = ref([]),
  dialog = ref(false),
  supplement = ref(null),
  supplements = ref([]),
  selected = ref(null),
  detail = ref(null),
  form = ref({ title: '', category: '经验分享', description: '' }),
  lesson = ref({
    title: '',
    sortOrder: 1,
    durationSeconds: 30,
    videoAssetId: '',
    coverageThreshold: 0.95,
    timeThreshold: 0.95,
  }),
  material = ref(newMaterial()),
  materialUploadName = ref(''),
  uploadName = ref(''),
  step = ref('info')
const editingRevision = computed(() => local && rows.value.find(c =>
  c.id === Number(route.query.edit) && c.owner_edit && ['DRAFT', 'REJECTED'].includes(c.status)))
const canSubmit = computed(
  () =>
    !!detail.value?.lessons.length ||
    detail.value?.materials.some((m) => m.required === true || m.required === 1),
)
const materialAccept = computed(
  () =>
    ({
      TEXT: '.txt,text/plain',
      WORD: '.doc,.docx',
      EXCEL: '.xls,.xlsx',
      PDF: '.pdf,application/pdf',
      PPT: '.ppt,.pptx,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation',
    })[material.value.materialType],
)
function newMaterial() {
  return {
    title: '',
    content: '',
    assetId: null,
    materialType: 'TEXT',
    externalUrl: '',
    required: true,
  }
}
function materialLabel(type) {
  return (
    { TEXT: '文字 / TXT', PDF: 'PDF', PPT: 'PPT / PPTX', WORD: 'Word', EXCEL: 'Excel', VIDEO: '选看视频', LINK: '网页链接' }[type || 'TEXT'] || type
  )
}
function changeMaterialType() {
  material.value.assetId = null
  material.value.externalUrl = ''
  materialUploadName.value = ''
}
const { loading, error, reload } = useLoad(async () => {
  if (showDetails) return
  rows.value = await api('/teaching/courses')
  if (session.mode === 'demo') supplements.value = await api('/teaching/supplements')
  await loadMe()
  if (!linked && route.query.edit) {
    linked = true
    const target = rows.value.find(c => c.id === Number(route.query.edit) && ['DRAFT','REJECTED'].includes(c.status))
    if (target && !target.owner_edit) await open(target)
  }
})
async function open(c) {
  editingEntry.value = false
  selected.value = c || null
  step.value = 'info'
  form.value = c
    ? { title: c.title, category: c.category, description: c.description }
    : { title: '', category: '经验分享', description: '' }
  detail.value = c ? await api('/courses/' + c.id) : null
  material.value = newMaterial()
  materialUploadName.value = ''
  uploadName.value = ''
  lesson.value = {title:'', sortOrder:(detail.value?.lessons.length || 0) + 1, durationSeconds:30,
    videoAssetId:'', coverageThreshold:0.95, timeThreshold:0.95}
  dialog.value = true
}
async function refreshContents() {
  detail.value = await api('/courses/' + selected.value.id)
  selected.value = detail.value.course
  lesson.value.sortOrder = detail.value.lessons.length + 1
}
async function closeEditor() {
  dialog.value = false
  if (route.query.edit)
    await router.replace(route.query.from === 'teaching' ? '/teaching' : '/creation')
}
async function batchSaved() {
  if (supplement.value) {
    supplement.value = null
    await reload()
  } else {
    detail.value = await api('/courses/' + selected.value.id)
    lesson.value.sortOrder = detail.value.lessons.length + 1
    step.value = 'materials'
  }
}
async function persistInfo() {
  if (selected.value) await api('/courses/' + selected.value.id, 'PUT', form.value)
  else selected.value = await api('/courses', 'POST', form.value)
  await refreshContents()
}
async function saveInfo(leave = false) {
  await perform(async () => {
    await persistInfo()
    if (leave) await closeEditor()
    else step.value = 'content'
    if (!leave || !route.query.edit) await reload()
  }, leave ? '课程草稿已保存' : '课程基本信息已保存')
}
async function fileChange(e) {
  const f = e.target.files?.[0]
  if (!f) return
  await perform(async () => {
    if (!/\.(mp4|webm)$/i.test(f.name)) throw new Error('请选择 MP4 或 WebM 视频文件')
    const r = await upload(f)
    lesson.value.videoAssetId = r.id
    uploadName.value = f.name
    const url = URL.createObjectURL(f),
      v = document.createElement('video')
    v.preload = 'metadata'
    v.src = url
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) lesson.value.durationSeconds = Math.ceil(v.duration)
      URL.revokeObjectURL(url)
    }
    v.onerror = () => URL.revokeObjectURL(url)
  }, '视频已上传，请核对标准时长')
}
async function materialFileChange(e) {
  const file = e.target.files?.[0]
  if (!file) return
  await perform(async () => {
    const allowed = { WORD: /\.docx?$/i, EXCEL: /\.xlsx?$/i, TEXT: /\.txt$/i, PDF: /\.pdf$/i, PPT: /\.(ppt|pptx)$/i }
    if (!allowed[material.value.materialType]?.test(file.name))
      throw new Error('文件格式与所选资料类型不符，请重新选择')
    let text
    if (material.value.materialType === 'TEXT') {
      text = await file.text()
      if (text.length > 200000) throw new Error('TXT 正文超过20万字，请精简后上传')
    }
    const result = await upload(file)
    material.value.assetId = result.id
    materialUploadName.value = file.name
    if (text !== undefined) material.value.content = text
    if (!material.value.title)
      material.value.title = file.name.replace(/\.[^.]+$/, '').slice(0, 200)
  }, '资料已上传，请保存资料')
  e.target.value = ''
}
async function addLesson() {
  await perform(async () => {
    await api('/courses/' + selected.value.id + '/lessons', 'POST', lesson.value)
    detail.value = await api('/courses/' + selected.value.id)
    lesson.value = {
      title: '',
      sortOrder: detail.value.lessons.length + 1,
      durationSeconds: 30,
      videoAssetId: '',
      coverageThreshold: 0.95,
      timeThreshold: 0.95,
    }
    uploadName.value = ''
  }, '章节已添加')
}
async function addMaterial() {
  await perform(async () => {
    const value = { ...material.value, title: material.value.title.trim() }
    if (!value.title) throw new Error('请填写资料名称')
    if (value.materialType === 'LINK') {
      let url
      try {
        url = new URL(value.externalUrl.trim())
      } catch {
        throw new Error('请输入完整的 HTTP 或 HTTPS 网页地址')
      }
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        !url.hostname ||
        url.username ||
        url.password
      )
        throw new Error('网页链接仅支持不含账号密码的 HTTP 或 HTTPS 地址')
      value.externalUrl = url.href
      value.assetId = null
    } else {
      delete value.externalUrl
      if (value.materialType !== 'TEXT' && !value.assetId) throw new Error('请先上传对应资料文件')
      if (value.materialType === 'TEXT' && !value.content.trim() && !value.assetId)
        throw new Error('请填写文字正文或上传 TXT 附件')
    }
    await api('/courses/' + selected.value.id + '/materials', 'POST', value)
    detail.value = await api('/courses/' + selected.value.id)
    material.value = newMaterial()
    materialUploadName.value = ''
  }, '课程资料已保存')
}
async function archive(c) {
  if (window.confirm('下架后员工将无法继续学习，确认下架？'))
    await perform(async () => {
      await api('/courses/' + c.id + '/archive', 'POST')
      await reload()
    }, '课程已下架')
}
async function submit(c) {
  await perform(async () => {
    if (dialog.value && local) {
      if (editingEntry.value) throw new Error('请先保存或取消当前条目的修改')
      if (lesson.value.videoAssetId || material.value.title || material.value.assetId ||
        material.value.content || material.value.externalUrl) throw new Error('视频或资料尚未添加，请先保存内容再提交')
      await persistInfo()
    }
    await api('/courses/' + c.id + '/submit-review', 'POST')
    await closeEditor()
    if (!route.query.edit) await reload()
  }, c.revises ? '修改稿已提交组织发展部，审核通过前学员继续使用原版' : '课程已提交审核，发布后原账号将获得内训师身份')
}
</script>
<template>
  <AuthorCourse v-if="showDetails"/>
  <CourseRevision v-else-if="editingRevision" :course="editingRevision"/>
  <LoadState v-else-if="local && route.query.edit && (loading || error)" :loading="loading" :error="error" @retry="reload"/>
  <template v-else>
  <div class="page-heading">
    <div>
      <p class="eyebrow">EVERYONE CAN TEACH</p>
      <h1>我的课程创作</h1>
      <p>把工作中的好经验，变成团队都能学习的好方法。</p>
    </div>
    <button class="btn" @click="open()"><Icon name="plus" :size="17" />创建分享课程</button>
  </div>
  <div class="workspace-banner">
    <Icon name="ai" :size="28" />
    <div>
      <h3>每一位员工，都可以成为内训师</h3>
      <p>
        创建课程 → 添加视频、文档或网页资料 → 提交审核 →
        发布后兼任内训师，在同一账号查看课程学习情况。
      </p>
    </div>
  </div>
  <LoadState :loading="loading" :error="error" @retry="reload"
    ><div class="table-wrap" v-if="rows.length">
      <table>
        <thead>
          <tr>
            <th>课程名称</th>
            <th>分类</th>
            <th>审核状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in rows" :key="c.id">
            <td>
              <strong>{{ c.title }}{{ local ? " · V" + revision(c) : "" }}</strong>
              <p class="caption" v-if="c.revises && ['DRAFT','PENDING','REJECTED'].includes(c.status)">修改稿{{ c.change_note ? " · " + c.change_note : "" }}</p>
              <p v-if="c.review_note" class="caption">审核说明：{{ c.review_note }}</p>
            </td>
            <td>{{ c.category }}</td>
            <td><Status :value="c.status" /></td>
            <td>
              <div class="actions">
                <RouterLink v-if="local && c.status!=='ARCHIVED'" class="text-link" :to="{path:'/creation', query:{detail:c.id}}">课程详情</RouterLink>
                <EditCourse v-if="local && c.status==='PUBLISHED'" :course="c" :courses="rows" from="creation"/>
                <EditCourse v-if="c.owner_edit && ['DRAFT','REJECTED'].includes(c.status)" :course="c" :courses="rows" from="creation"/>
                <template v-else-if="['DRAFT', 'REJECTED'].includes(c.status)"
                  ><button class="text-link" @click="perform(() => open(c))">编辑内容</button
                  ><button class="text-link" :disabled="ui.busy > 0" @click="submit(c)">
                    提交审核
                  </button></template
                ><RouterLink v-else-if="c.status!=='ARCHIVED'" :to="'/courses/' + c.id + '?preview=1'" class="text-link"
                  >预览课程</RouterLink
                ><RouterLink v-if="c.status === 'PUBLISHED'" :to="{path:'/teaching',query:{course:c.id}}" class="text-link"
                  >学习统计</RouterLink
                ><button v-if="session.mode === 'demo' && c.status === 'PUBLISHED'" class="text-link" @click="supplement = c">补充资料</button>
                <button
                  v-if="c.status === 'PUBLISHED' && !revisionFor(rows, c)"
                  class="text-link danger-text"
                  @click="archive(c)"
                >
                  下架
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <Empty
      v-else
      title="你的经验，值得被更多人看见"
      text="从一段视频、一份讲义开始，创建你的第一门分享课程。"
      ><button class="btn" @click="open()">创建第一门课程</button></Empty
    ></LoadState
  >
  <section class="panel section-spacer" v-if="supplements.length">
    <h3>课件补充记录</h3>
    <div class="saved-material" v-for="item in supplements" :key="item.id">
      <div><strong>{{item.course_title}} · {{item.topic}}</strong>
        <small>{{item.items.length}} 份课件　{{item.note}}</small></div>
      <span class="tag">{{ ({PENDING:'待审核',APPROVED:'已发布',REJECTED:'已驳回'})[item.status] }}</span>
    </div>
  </section>
  <Modal v-if="supplement" :title="'补充资料 · ' + supplement.title" wide @close="supplement = null">
    <CourseBatch :course-id="supplement.id" supplement @saved="batchSaved" />
  </Modal>
  <Modal
    v-if="dialog"
    :title="selected ? '编辑课程 · ' + selected.title : '创建分享课程'"
    wide
    @close="closeEditor"
    ><div class="notice" v-if="selected?.revises">
      V{{ revision(selected) }} 修改稿 · 组织发展部审核通过后才会更新已发布课程。
      <p v-if="!selected.owner_edit">{{selected.change_note}}</p>
    </div>
    <div class="notice gold" v-if="selected?.review_note">上次审核意见　{{ selected.review_note }}</div>
    <div class="tabs page-tabs">
      <button :disabled="editingEntry" :class="{ active: step === 'info' }" @click="step = 'info'">01 基本信息</button
      ><button
        :disabled="!selected || editingEntry"
        :class="{ active: step === 'content' }"
        @click="step = 'content'"
      >
        02 视频章节（可选）</button
      ><button
        :disabled="!selected || editingEntry"
        :class="{ active: step === 'materials' }"
        @click="step = 'materials'"
      >
        03 课程资料
      </button>
      <button v-if="session.mode === 'demo'" :disabled="!selected || editingEntry"
        :class="{active:step==='batch'}" @click="step='batch'">批量拖入</button>
    </div>
    <CourseBatch v-if="session.mode === 'demo' && selected" v-show="step === 'batch'" :course-id="selected.id" @saved="batchSaved" />
    <form v-if="step === 'info'" @submit.prevent="saveInfo()">
      <div class="form-grid">
        <label class="field span-2"
          ><span>课程名称</span
          ><input
            v-model="form.title"
            required
            maxlength="200"
            placeholder="清楚说明你要分享的内容" /></label
        ><label class="field span-2"
          ><span>课程分类</span
          ><select v-model="form.category">
            <option v-for="label in categoryList" :key="label">{{label}}</option>
          </select></label
        ><label class="field span-2"
          ><span>课程介绍</span
          ><textarea
            v-model="form.description"
            maxlength="3000"
            placeholder="适合谁学习？学完能解决什么问题？"
          />
        </label>
      </div>
      <footer class="form-actions">
        <button v-if="local && selected" type="button" class="btn white" :disabled="!!ui.busy" @click="saveInfo(true)">保存草稿</button>
        <button class="btn" :class="{outline:local && selected}" :disabled="ui.busy > 0">
          {{local && selected ? '保存并编辑内容' : '保存并添加学习内容'}}<Icon name="arrow" :size="16" />
        </button>
        <button v-if="local && selected" type="button" class="btn" :disabled="!!ui.busy || !canSubmit" @click="submit(selected)">保存并提交审核</button>
      </footer>
    </form>
    <template v-if="step === 'content'"
      ><div class="notice">
        视频课程需核对标准时长与有效播放要求。也可跳过视频，直接添加必读文档、文字或网页资料，创建纯资料课程。
      </div>
      <DraftContents v-if="local && detail" :detail="detail" kind="lessons" @saved="refreshContents" @editing="editingEntry=$event"/>
      <div class="caption" v-for="l in (local ? [] : detail?.lessons)" :key="l.id">
        {{ l.sort_order }}. {{ l.title }} · {{ l.duration_seconds }} 秒
      </div>
      <form v-if="!editingEntry" class="section-spacer" @submit.prevent="addLesson">
        <div class="form-grid">
          <label class="field span-2"
            ><span>章节标题</span><input v-model="lesson.title" required maxlength="200" /></label
          ><label class="field"
            ><span>顺序</span
            ><input v-model.number="lesson.sortOrder" type="number" min="1" required /></label
          ><label class="field"
            ><span>标准时长（秒）</span
            ><input
              v-model.number="lesson.durationSeconds"
              type="number"
              min="1"
              max="86400"
              required /></label
          ><label class="upload-zone span-2"
            ><Icon name="upload" :size="26" />
            <p>{{ uploadName || '选择 MP4 / WebM 视频' }}</p>
            <input type="file" accept="video/mp4,video/webm" @change="fileChange" /></label
          ><label class="field"
            ><span>有效覆盖要求</span
            ><input
              v-model.number="lesson.coverageThreshold"
              type="number"
              min="0.5"
              max="1"
              step="0.01"
              required /></label
          ><label class="field"
            ><span>最低有效时长比例</span
            ><input
              v-model.number="lesson.timeThreshold"
              type="number"
              min="0.5"
              max="1"
              step="0.01"
              required
          /></label>
        </div>
        <footer class="form-actions">
          <button class="btn outline" :disabled="ui.busy > 0 || !lesson.videoAssetId">
            添加此章节</button
          ><button type="button" class="btn" @click="step = 'materials'">下一步：课程资料</button>
        </footer>
      </form></template
    ><template v-if="step === 'materials'"
      ><p class="notice">
        支持文字、PDF、PPT/PPTX<span v-if="session.mode==='demo'">、Word、Excel</span> 和网页链接。无需视频也能开课，至少添加一份必读资料即可提交。阅读完成需员工主动确认，不统计为视频播放时长。
      </p>
      <p v-if="session.mode === 'demo'" class="notice gold">
        演示上传文件仅在当前页面有效，刷新后需重新上传；资料名称和学习记录会保留。正式模式由服务器保存文件。
      </p>
      <DraftContents v-if="local && detail" :detail="detail" kind="materials" @saved="refreshContents" @editing="editingEntry=$event"/>
      <div v-for="m in (local ? [] : detail?.materials)" :key="m.id" class="saved-material">
        <Icon :name="m.material_type === 'LINK' ? 'external' : 'file'" :size="16" />
        <div>
          <strong>{{ m.title }}</strong
          ><small
            >{{ materialLabel(m.material_type) }}{{ m.file_name ? ' · ' + m.file_name : '' }}</small
          >
        </div>
        <span class="tag">{{ m.required ? '必读' : '选读' }}</span>
      </div>
      <form v-if="!editingEntry" class="section-spacer" @submit.prevent="addMaterial">
        <div class="form-grid">
          <label class="field"
            ><span>资料类型</span
            ><select
              v-model="material.materialType"
              :disabled="ui.busy > 0"
              @change="changeMaterialType"
            >
              <option value="TEXT">文字 / TXT</option>
              <option value="PDF">PDF 文档</option>
              <option value="PPT">PPT / PPTX 课件</option>
              <option v-if="session.mode === 'demo'" value="WORD">Word 文档</option>
              <option v-if="session.mode === 'demo'" value="EXCEL">Excel 表格</option>
              <option value="LINK">网页链接</option>
            </select></label
          >
          <label class="material-required"
            ><input type="checkbox" v-model="material.required" />必读资料（计入课程完成）</label
          >
          <label class="field span-2"
            ><span>资料名称</span><input v-model="material.title" required maxlength="200"
          /></label>
          <label v-if="material.materialType === 'LINK'" class="field span-2">
            <span>网页地址</span
            ><input
              v-model="material.externalUrl"
              type="url"
              required
              maxlength="2048"
              placeholder="https://example.com/training"
            />
            <small>仅支持 HTTP / HTTPS；请使用员工有权限访问的学习页面。</small>
          </label>
          <label v-else class="upload-zone span-2" :key="material.materialType">
            <Icon name="upload" :size="24" />
            <p>
              {{
                materialUploadName ||
                (material.materialType === 'TEXT'
                  ? '选择 TXT 文件（可选，UTF-8 编码）'
                  : '选择 ' + materialLabel(material.materialType) + ' 文件')
              }}
            </p>
            <input
              type="file"
              :accept="materialAccept"
              :disabled="ui.busy > 0"
              @change="materialFileChange"
            />
            <small v-if="materialUploadName"
              >已上传：{{ materialUploadName }}，保存资料后才会加入课程。</small
            >
          </label>
          <label class="field span-2"
            ><span>{{
              material.materialType === 'TEXT' ? '课程文字正文' : '补充讲稿 / 内容摘要（可选）'
            }}</span
            ><textarea
              v-model="material.content"
              :required="material.materialType === 'TEXT' && !material.assetId"
              maxlength="200000"
              rows="6"
              placeholder="课程助手使用这里的文字内容答疑；PDF、PPT、网页和视频不会自动提取全文。"
            />
          </label>
        </div>
        <p v-if="['WORD', 'EXCEL', 'PPT'].includes(material.materialType)" class="caption section-spacer">
          Office 课件下载后通过本机软件打开。
        </p>
        <footer class="form-actions">
          <button class="btn outline" :disabled="ui.busy > 0">保存课程资料</button
          ><button
            type="button"
            class="btn"
            :disabled="ui.busy > 0 || !canSubmit"
            @click="submit(selected)"
          >
            提交课程审核
          </button>
        </footer>
        <p v-if="!canSubmit" class="caption">
          请先保存至少一个视频章节或一份必读资料，再提交审核。
        </p>
      </form></template
    ></Modal
  >
  </template>
</template>
<style scoped>
.saved-material {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 0;
  border-bottom: 1px solid #edf1f7;
  color: #003f98;
}
.saved-material > div {
  flex: 1;
  min-width: 0;
}
.saved-material strong {
  display: block;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.saved-material small {
  display: block;
  color: #8294ad;
  font-size: 10px;
  margin-top: 5px;
  overflow-wrap: anywhere;
}
.material-required {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: #61748e;
  padding-top: 23px;
}
.upload-zone small,
.field small {
  color: #8093ad;
  font-size: 10px;
  line-height: 1.8;
}
@media (max-width: 600px) {
  .material-required {
    padding-top: 0;
  }
}
</style>
