<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { api, perform, ui, upload } from '../lib/api.js'
import { fileFormat, allowedFiles } from '../lib/demo-material-batches.js'

const props = defineProps({ courseId: Number, supplement: Boolean })
const emit = defineEmits(['saved'])
const topic = ref(''), files = ref([]), hovering = ref(false)
let sequence = 0
const ready = computed(() => files.value.length && files.value.every(f => f.status === '已就绪'))
function measure(file, entry) {
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  video.preload = 'metadata'
  video.onloadedmetadata = () => {
    if (!entry.seconds && Number.isFinite(video.duration)) entry.seconds = Math.ceil(video.duration)
    URL.revokeObjectURL(url)
  }
  video.onerror = () => URL.revokeObjectURL(url)
  video.src = url
}
async function prepare(entry) {
  entry.status = '准备中'
  entry.error = ''
  if (!entry.type || !entry.file.size) {
    entry.error = !entry.type ? '格式暂不支持，请移除' : '文件为空，请移除'
    entry.status = '无效'
    return
  }
  try {
    const registered = await upload(entry.file)
    entry.assetId = registered.id
    if (entry.type === 'VIDEO' && !props.supplement) measure(entry.file, entry)
    entry.status = '已就绪'
  } catch (e) {
    entry.status = '失败'
    entry.error = e.message
  }
}
function append(batch) {
  hovering.value = false
  if (ui.busy) return
  for (const file of batch) {
    const [type] = fileFormat(file.name)
    files.value.push({key: ++sequence, file, type, title: file.name.replace(/\.[^.]+$/, '').slice(0,130),
      required: !props.supplement, seconds: null })
    prepare(files.value.at(-1))
  }
}
function moveUp(i) {
  const [entry] = files.value.splice(i,1)
  files.value.splice(i-1,0,entry)
}
async function save() {
  if (!ready.value) return
  await perform(async () => {
    await api('/courses/' + props.courseId + '/material-batches','POST',{
      topic:topic.value, supplement:props.supplement,
      items:files.value.map(({assetId,title,seconds,required})=>({assetId,title,seconds,required})),
    })
    files.value=[]
    topic.value=''
    emit('saved')
  }, props.supplement ? '已送组织发展部审核，原学习进度不变' : '课件已加入草稿，可继续添加或提交课程审核')
}
</script>
<template>
  <form @submit.prevent="save">
    <p v-if="supplement" class="notice">
      已发布课程只能追加选看资料。组织发展部审核通过后，所有获授权的学员可在课程资料中查看，原成绩和进度保持不变。
    </p>
    <p v-else class="notice">每个必修视频单独计入章节，默认有效时长和覆盖率均须达到 95%。选看视频归入课程资料。</p>
    <label class="field"><span>所属主题</span><input v-model.trim="topic" required maxlength="60" placeholder="例如　设备点检 · 现场示范"></label>
    <label class="upload-zone batch-drop" :class="{hovering}"
      @dragover.prevent="hovering=true" @dragleave="hovering=false" @drop.prevent="append($event.dataTransfer.files)">
      <Icon name="upload" :size="24"/>
      <strong>拖入多个视频或文档，或点击选择</strong>
      <p>MP4、WebM、Word、Excel、PPT、PDF、TXT</p>
      <input aria-label="批量选择课件" type="file" multiple :disabled="!!ui.busy" :accept="allowedFiles" @change="append($event.target.files); $event.target.value = ''">
    </label>
    <p class="notice gold">演示文件只在本次打开的页面内可用。请直接切换身份完成审核，刷新后需重新选择文件。</p>
    <div v-for="(entry,i) in files" :key="entry.key" class="batch-entry">
      <div class="batch-head">
        <strong>{{i+1}}　{{entry.file.name}}</strong>
        <span class="tag">{{entry.status}} · {{Math.ceil(entry.file.size/1024)}} KB</span>
        <button type="button" v-if="entry.status==='失败'" class="text-link" @click="prepare(entry)">重试</button>
        <button type="button" v-if="i>0" class="text-link" @click="moveUp(i)">上移</button>
        <button type="button" class="text-link" @click="files.splice(i,1)">移除</button>
      </div>
      <p v-if="entry.error" class="danger-text">{{entry.error}}</p>
      <div v-else class="batch-edits">
        <label class="field">标题<input v-model.trim="entry.title" required maxlength="130"></label>
        <label class="field" v-if="entry.type==='VIDEO' && entry.required">标准时长（秒）<input type="number" v-model.number="entry.seconds" required min="1" max="86400"></label>
        <label v-if="!supplement"><input type="checkbox" v-model="entry.required"> 必修</label>
      </div>
    </div>
    <footer class="form-actions">
      <span class="caption">共 {{files.length}} 份课件</span>
      <button class="btn" :disabled="!ready || ui.busy > 0">{{supplement ? '提交补充审核' : '批量加入课程'}}</button>
    </footer>
  </form>
</template>
<style scoped>
.batch-drop{margin:16px 0; color:#003f98; background:#f1f6ff;border-color:#95add7}
.batch-drop strong{display:block;font-size:14px;margin-bottom:6px}
.batch-drop.hovering{border-color:#003f98;background:#fff8da}
.batch-entry{padding:14px 0;border-bottom:1px solid #e5ebf4;font-size:12px;color:#315071}
.batch-head,.batch-edits{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.batch-head strong{flex:1;overflow-wrap:anywhere;min-width:120px}
.batch-edits{margin-top:10px}
.batch-edits .field:first-child{flex:1;min-width:160px}
.batch-edits .field:nth-child(2){width:124px}
</style>
