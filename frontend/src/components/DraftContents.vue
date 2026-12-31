<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { api, perform, session, ui, upload } from '../lib/api.js'
import { allowedFiles, fileFormat } from '../lib/demo-material-batches.js'
import Icon from './Icon.vue'

const props = defineProps({
  detail: { type: Object, required: true },
  kind: { type: String, required: true, validator: value => ['lessons', 'materials'].includes(value) },
  disabled: Boolean,
})
const emit = defineEmits(['saved', 'editing'])
const lesson = computed(() => props.kind === 'lessons')
const revision = computed(() => props.detail.course.owner_edit)
const replaceLabel = computed(() => lesson.value ? '替换视频' : '替换附件')
const accept = computed(() => lesson.value ? formats.VIDEO[1] : allowedFiles)
const hovering = ref(null)
const label = computed(() => lesson.value ? '章节' : '资料')
const rows = computed(() => props.detail[props.kind] || [])
const editable = computed(() => props.detail.course.owner_id === session.demoId &&
  ['DRAFT', 'REJECTED'].includes(props.detail.course.status))
const formats = {
  TEXT: ['文字 / TXT', '.txt'], PDF: ['PDF', '.pdf'], PPT: ['PPT / PPTX', '.ppt,.pptx'],
  WORD: ['Word', '.doc,.docx'], EXCEL: ['Excel', '.xls,.xlsx'], VIDEO: ['选看视频', '.mp4,.webm'],
  LINK: ['网页链接', ''],
}
const selected = ref(null), removing = ref(false), form = ref(null), fileName = ref('')
const fileType = computed(() => lesson.value ? 'VIDEO' : form.value.materialType)
function start(row, remove = false) {
  hovering.value = null
  selected.value = row
  removing.value = remove
  form.value = lesson.value ? {
    title: row.title, sortOrder: row.sort_order, durationSeconds: row.duration_seconds,
    videoAssetId: row.video_asset_id, coverageThreshold: row.coverage_threshold, timeThreshold: row.time_threshold,
  } : {
    title: row.title, materialType: row.material_type, content: row.content,
    externalUrl: row.external_url, assetId: row.asset_id, required: row.required,
  }
  fileName.value = row.file_name || (lesson.value ? '当前章节视频' : '')
  emit('editing', true)
}
function cancel() {
  selected.value = null
  emit('editing', false)
}
onBeforeUnmount(() => { if (selected.value) emit('editing', false) })
function clearAttachment() {
  fileName.value = ''
  form.value.assetId = null
  form.value.externalUrl = ''
  if (form.value.materialType === 'VIDEO') form.value.required = false
}
function changeType() {
  clearAttachment()
  if (revision.value) form.value.content = ''
}
function replace(files, row) {
  hovering.value = null
  if (!files?.length || ui.busy || (row && props.disabled)) return
  const file = files[0]
  perform(async () => {
    if (files.length !== 1) throw new Error('每次只能替换一个文件')
    if (!file.size) throw new Error('文件为空，请重新选择')
    const [type] = fileFormat(file.name)
    if (!type || (lesson.value && type !== 'VIDEO') || (!revision.value && type !== fileType.value))
      throw new Error(lesson.value ? '请上传 MP4 或 WebM 视频' : '请选择支持的资料文件')
    if (row) start(row)
    const data = form.value
    const text = type === 'TEXT' ? await file.text() : null
    if (text && text.length > 200000) throw new Error('TXT 正文请控制在 20 万字以内')
    const asset = await upload(file)
    fileName.value = file.name
    if (!lesson.value) {
      if (revision.value) {
        if (data.materialType !== type) data.content = ''
        data.externalUrl = ''
        data.materialType = type
        if (type === 'VIDEO') data.required = false
      }
      if (text !== null) data.content = text
      data.assetId = asset.id
      return
    }
    data.videoAssetId = asset.id
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    video.onloadedmetadata = () => {
      if (data.videoAssetId === asset.id && Number.isFinite(video.duration) && video.duration > 0)
        data.durationSeconds = Math.ceil(video.duration)
      URL.revokeObjectURL(url)
    }
    video.onerror = () => URL.revokeObjectURL(url)
    video.preload = 'metadata'
    video.src = url
  }, '已选新文件，请核对后保存修改')
}
function save() {
  const removingItem = removing.value
  const path = '/courses/' + props.detail.course.id + '/' + props.kind + '/' + selected.value.id
  perform(async () => {
    await api(path, removingItem ? 'DELETE' : 'PUT', removingItem ? {} : form.value)
    cancel()
    emit('saved')
  }, removingItem ? '已从草稿移除' : '修改已保存到草稿')
}
</script>

<template>
  <section v-if="rows.length" class="draft-contents" :class="{ revision }">
    <div v-if="!revision" class="summary">已有{{ label }} · {{ rows.length }}</div>
    <article v-for="row in rows" :key="row.id">
      <div class="line">
        <Icon :name="lesson || row.material_type === 'VIDEO' ? 'video' : 'file'" :size="18"/>
        <div class="info">
          <strong>{{ lesson ? row.sort_order + '. ' : '' }}{{ row.title }}</strong>
          <span v-if="revision && row.source_item_id == null" class="added">新增</span>
          <small v-if="lesson">{{ row.file_name ? row.file_name + ' · ' : '' }}{{ row.duration_seconds }} 秒　覆盖率 {{ Math.round(row.coverage_threshold * 100) }}%　有效时长 {{ Math.round(row.time_threshold * 100) }}%</small>
          <small v-else>{{ formats[row.material_type]?.[0] }} · {{ row.required ? '必读' : '选读' }} {{ row.file_name }}</small>
        </div>
        <div v-if="editable && !selected" class="tools">
          <label v-if="revision" class="file quick" :class="{ hovering: hovering === row.id, disabled: disabled || ui.busy }"
            :title="replaceLabel + '，可点击选择或拖入单个文件'"
            @dragover.stop.prevent="hovering = row.id" @dragleave="hovering = null"
            @drop.stop.prevent="replace($event.dataTransfer.files, row)">
            <Icon name="upload" :size="14"/>{{ replaceLabel }}
            <input type="file" :aria-label="replaceLabel + ' · ' + row.title" :accept="accept" :disabled="disabled || !!ui.busy"
              @change="replace($event.target.files, row); $event.target.value = ''"/>
          </label>
          <button type="button" class="text-link" :disabled="disabled || !!ui.busy" @click="start(row)">编辑{{ label }}</button>
          <button type="button" class="text-link danger-text" :disabled="disabled || !!ui.busy" @click="start(row, true)">移除</button>
        </div>
      </div>
      <form v-if="editable && row.id === selected?.id" class="edit" @submit.prevent="save" @keydown.esc.stop.prevent="cancel">
        <p v-if="removing">确认从本次草稿移除该{{ label }}？<template v-if="detail.course.revises">当前发布版不受影响。</template></p>
        <div v-else class="form-grid">
          <label class="field span-2"><span>{{ lesson ? '章节标题' : '资料名称' }}</span>
            <input v-model.trim="form.title" maxlength="200" required/>
          </label>
          <template v-if="lesson">
            <label class="field"><span>章节顺序</span>
              <input v-model.number="form.sortOrder" type="number" min="1" :max="rows.length" required/>
            </label>
            <label class="field"><span>标准时长（秒）</span>
              <input v-model.number="form.durationSeconds" type="number" min="1" max="86400" required/>
            </label>
            <label class="field"><span>有效覆盖要求</span>
              <input v-model.number="form.coverageThreshold" type="number" min="0.5" max="1" step="0.01" required/>
            </label>
            <label class="field"><span>最低有效时长比例</span>
              <input v-model.number="form.timeThreshold" type="number" min="0.5" max="1" step="0.01" required/>
            </label>
          </template>
          <template v-else>
            <label class="field"><span>资料类型</span>
              <select aria-label="资料类型" v-model="form.materialType" :disabled="!!ui.busy" @change="changeType">
                <option v-for="([name], key) in formats" :key="key" :value="key">{{ name }}</option>
              </select>
            </label>
            <label class="required"><input v-model="form.required" type="checkbox" :disabled="fileType === 'VIDEO'"/>
              {{ fileType === 'VIDEO' ? '选看视频不计入完成进度' : '设为必读' }}
            </label>
          </template>
          <label v-if="fileType === 'LINK'" class="field span-2"><span>网页地址</span>
            <input v-model.trim="form.externalUrl" type="url" maxlength="2048" required/>
          </label>
          <div v-else class="span-2">
            <label class="file" @dragover.prevent @drop.stop.prevent="replace($event.dataTransfer.files)">
              <Icon name="upload" :size="16"/>
              <span>{{ fileName ? '替换文件' : '选择文件' }}（{{ formats[fileType][1] }}）</span>
              <input type="file" :aria-label="lesson ? '替换章节视频' : '选择资料附件'" :accept="revision ? accept : formats[fileType][1]" :disabled="!!ui.busy"
                @change="replace($event.target.files); $event.target.value = ''"/>
            </label>
            <small v-if="fileName">{{ fileName }}</small>
            <button v-if="fileType === 'TEXT' && form.assetId" class="text-link" type="button" @click="clearAttachment">仅保留正文</button>
          </div>
          <label v-if="!lesson" class="field span-2">
            <span>{{ fileType === 'TEXT' ? '课程文字正文' : '补充讲稿 / 内容摘要（可选）' }}</span>
            <textarea v-model="form.content" rows="5" maxlength="200000" :required="fileType === 'TEXT' && !form.assetId" />
          </label>
        </div>
        <footer class="actions">
          <button type="button" class="btn outline small" :disabled="!!ui.busy" @click="cancel">取消</button>
          <button class="btn small" :disabled="!!ui.busy">{{ removing ? '确认移除' : '保存' + label + '修改' }}</button>
        </footer>
      </form>
    </article>
  </section>
</template>

<style scoped>
.draft-contents{margin:18px 0;color:var(--navy)}
.draft-contents.revision{margin:0}
.revision article:last-child .line{border-bottom:0}
.summary{font-weight:600;font-size:13px}
.line,.required,.file,.actions,.tools{display:flex;align-items:center;gap:10px}
.line{padding:13px 0;border-bottom:1px solid var(--line);font-size:13px}
.line svg,.file{color:var(--blue)}
.tools{flex-wrap:wrap}
.revision .text-link{font-size:12px;white-space:nowrap}
.revision .text-link:not(.danger-text){color:var(--blue)}
.file.quick{padding:7px 9px;font-size:12px;gap:5px;border-style:solid;background:#f5f9ff;white-space:nowrap}
.quick:hover,.quick.hovering{border-color:var(--blue);background:#fff7d6}
.quick.disabled{opacity:.45;pointer-events:none}
.info{min-width:0;flex:1;overflow-wrap:anywhere}
.added{display:inline-block;background:#e2f6ed;color:#096545;border-radius:4px;padding:2px 6px;margin-left:7px;font-size:11px;font-weight:600}
small{display:block;overflow-wrap:anywhere;font-size:12px;line-height:1.6;color:#5a728c;margin-top:4px}
.edit{border:1px solid #d8e6f9;background:#f7faff;padding:16px;border-radius:10px;margin:6px 0 12px}
.file{position:relative;justify-content:center;padding:12px;font-size:13px;border:1px dashed #afc7ed;border-radius:8px;cursor:pointer;background:#fff}
.file:focus-within{outline:2px solid var(--blue)}
.file input{opacity:0;position:absolute;inset:0;width:100%;height:100%;cursor:pointer}
.actions{margin-top:12px;justify-content:flex-end}
@media (max-width:520px){
  .line{flex-wrap:wrap}
  .info{flex-basis:calc(100% - 30px)}
  .tools{margin-left:28px}
  .edit{padding:10px}
}
</style>
