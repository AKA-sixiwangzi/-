<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'
import { api, resource, ui, perform } from '../lib/api.js'
import { acceptedSources, extractMaterial } from '../lib/material-text.js'
import { draftQuestions, checkedPaper } from '../lib/material-paper.js'
import notices from '../assets/material-notices.txt?raw'
import Modal from './Modal.vue'
import Icon from './Icon.vue'

const props = defineProps({ courses: Array, initialId: Number })
const emit = defineEmits(['saved', 'close'])
const courseId = ref(props.initialId || props.courses[0]?.id)
const materials = ref([])
const materialId = ref('')
const mode = ref('upload')
const format = ref('mixed')
const count = ref(5)
const source = ref('')
const content = ref('')
const title = ref('')
const error = ref('')
const reading = ref(false)
const saving = ref(false)
const dragging = ref(false)
const drafts = ref([])
const index = ref(0)
const reviewed = ref(false)
const current = computed(() => drafts.value[index.value])
let request = 0
onUnmounted(() => request++)

function resetReading() {
  source.value = content.value = error.value = ''
  reading.value = false
  return ++request
}

async function loadMaterials() {
  const key = resetReading()
  materials.value = []
  materialId.value = ''
  if (mode.value !== 'course') return
  reading.value = true
  try {
    const { materials: rows } = await api('/courses/' + courseId.value)
    if (key === request) {
      materials.value = rows.filter(r => r.content?.trim() ||
        (r.asset_id && acceptedSources.split(',').some(ext => r.file_name?.toLowerCase().endsWith(ext))))
    }
  } catch (e) {
    if (key === request) error.value = e.message
  } finally {
    if (key === request) reading.value = false
  }
}
watch([mode,courseId], loadMaterials)

async function readSource(file, material = null) {
  const key = resetReading()
  if (!material && !file) return
  reading.value = true
  try {
    if (material?.asset_id) {
      const url = await resource(material.asset_id)
      const blob = await (await fetch(url)).blob()
      file = new File([blob], material.file_name)
    }
    const text = file ? await extractMaterial(file) : material.content.trim()
    if (key === request) {
      content.value = text
      source.value = file?.name || material.title
      title.value = source.value.replace(/\.[a-z]+$/i, '').slice(0,185) + ' · 学习测验'
    }
  } catch (e) {
    if (key === request) error.value = e.message
  } finally {
    if (key === request) reading.value = false
  }
}
function dropped(files) {
  dragging.value = false
  if (files.length !== 1) {
    resetReading()
    error.value = '每次请选择一份出题资料。'
    return
  }
  readSource(files[0])
}
function generate() {
  drafts.value = draftQuestions(content.value, count.value, format.value)
  index.value = 0
  reviewed.value = false
  error.value = drafts.value.length ? '' : '没有可用于此题型的完整知识点。请试试混合题型或更换包含完整语句的资料。'
}
function remove() {
  drafts.value.splice(index.value,1)
  index.value = Math.max(0, Math.min(index.value, drafts.value.length - 1))
  reviewed.value = false
}
async function save() {
  if (saving.value || !reviewed.value) return
  error.value = ''
  const body = { title: title.value, source: source.value, questions: drafts.value, reviewed: true }
  try {
    checkedPaper(body)
  } catch (e) {
    error.value = e.message
    return
  }
  saving.value = true
  const paper = await perform(() => api('/courses/' + courseId.value + '/paper-from-material', 'POST', body))
  saving.value = false
  if (paper) emit('saved', paper, courseId.value)
}
</script>

<template>
  <Modal wide :title="current ? '核对题目与答案' : '从附件生成试卷'" @close="!saving && emit('close')">
    <div class="generator">
      <template v-if="!current">
        <label class="field"><span>关联课程</span>
          <select v-model="courseId" aria-label="出题关联课程">
            <option v-for="c in courses" :key="c.id" :value="c.id">{{ c.title }}</option>
          </select>
        </label>
        <div class="tabs">
          <button v-for="[v,t] in [['upload','上传新附件'],['course','已有课程资料']]" :key="v"
            :class="{active:mode===v}" @click="mode=v">{{t}}</button>
        </div>
        <label v-if="mode==='upload'" class="drop-area" :class="{dragging}" @dragover.prevent="dragging=true"
          @dragleave="dragging=false" @drop.prevent="dropped($event.dataTransfer.files)">
          <input type="file" aria-label="选择出题附件" :accept="acceptedSources"
            @change="dropped($event.target.files);$event.target.value=''" />
          <Icon name="upload" :size="24"/>
          <strong>{{ source || '点击选择或拖入附件' }}</strong>
          <small>支持 TXT、MD、DOCX、PPTX、XLSX 和文字型 PDF，单份不超过 20 MB</small>
        </label>
        <template v-else>
          <select v-model="materialId" aria-label="选择已有资料" @change="readSource(null, materials.find(m=>m.id===materialId))">
            <option value="">请选择已有资料</option>
            <option v-for="m in materials" :key="m.id" :value="m.id">{{m.title}}</option>
          </select>
          <p v-if="!reading && !materials.length && !error">此课程没有可读取的资料，请改用上传新附件。</p>
        </template>
        <p v-if="reading" role="status">正在读取正文…</p>
        <details v-else-if="content"><summary>已读取 {{content.length}} 字 · 查看正文摘录</summary>
          <p class="excerpt">{{content.slice(0,500)}}{{content.length>500?'…':''}}</p>
        </details>
        <div class="pair">
          <label class="field"><span>题型</span><select v-model="format">
            <option value="mixed">混合题型</option><option value="single">单选题</option>
            <option value="text">简答题（人工阅卷）</option>
          </select></label>
          <label class="field"><span>目标题量</span><select v-model="count">
            <option v-for="n in [1,3,5,10,15,20]" :key="n" :value="n">{{n}} 道题</option>
          </select></label>
        </div>
        <p>浏览器在本地提取原文中的数字、定义和关键词，按可用内容出题。保存时会在本机保留题目、答案和引用原文。图片与扫描件需先转为文字。</p>
        <details><summary>文件读取组件许可</summary><pre>{{notices}}</pre></details>
        <p v-if="error" class="problem" role="alert">{{error}}</p>
        <footer class="form-actions">
          <button class="btn white" @click="emit('close')">取消</button>
          <button class="btn" :disabled="!courseId || !content || reading" @click="generate">生成题目草稿<Icon name="arrow" :size="15"/></button>
        </footer>
      </template>

      <template v-else>
        <label class="field"><span>试卷名称</span><input v-model="title" maxlength="200"/></label>
        <div class="meta">
          <span>{{ drafts.length < count ? '当前保留 ' : '共 ' }}{{ drafts.length }} 道题 · 100 分</span>
          <button class="text-link" @click="drafts=[];error=''">重新选择资料</button>
        </div>
        <nav aria-label="选择待核对的题目">
          <button v-for="(_,i) in drafts" :key="i" class="btn small" :class="{white:i!==index}"
            :aria-label="'第 '+(i+1)+' 题'" :aria-pressed="i===index" @click="index=i">{{i+1}}</button>
        </nav>
        <div class="excerpt"><strong>{{source}} · 引用原文</strong><br />{{ current.excerpt }}</div>
        <div class="edit" @input="reviewed=false">
          <div class="meta">
            <strong>第 {{index+1}} 题　{{ current.type==='TEXT'?'简答':'单选' }} · {{ Math.floor(100 / drafts.length) + (index < 100 % drafts.length ? 1 : 0) }} 分</strong>
            <button class="text-link" @click="remove">删除本题</button>
          </div>
          <label class="field"><span>题干</span><textarea v-model="current.stem" rows="2" maxlength="4000"/></label>
          <label v-if="current.type==='TEXT'" class="field"><span>参考答案</span><textarea v-model="current.answer" rows="2" maxlength="2000"/></label>
          <template v-else>
            <small>勾选正确答案，可编辑选项内容</small>
            <div class="pair">
              <div v-for="(_,key) in current.options" :key="key" class="option">
                <label><input type="radio" v-model="current.answer" :value="key" name="correct"/>{{key}}</label>
                <input :aria-label="'选项 '+key" v-model="current.options[key]" maxlength="500" />
              </div>
            </div>
          </template>
          <label class="field"><span>解析</span><textarea v-model="current.explanation" rows="2" maxlength="4000"/></label>
        </div>
        <label class="confirm"><input type="checkbox" v-model="reviewed"/>我已核对全部题目、答案与解析，确认加入题库并保存试卷草稿。</label>
        <p v-if="error" class="problem" role="alert">{{error}}</p>
        <footer class="form-actions">
          <button class="btn white" :disabled="!index" @click="index--">上一题</button>
          <button class="btn white" :disabled="index===drafts.length-1" @click="index++">下一题</button>
          <button class="btn" :disabled="!reviewed || saving || ui.busy" @click="save">保存试卷草稿</button>
        </footer>
      </template>
    </div>
  </Modal>
</template>
<style scoped>
.generator, .edit { display:grid; gap:10px; grid-template-columns:minmax(0,1fr); font-size:13px; overflow-wrap:anywhere }
.pair { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px 16px }
.drop-area { border:1px dashed #98b9e3; padding:26px 16px; background:#f5f9ff; color:var(--blue); position:relative; display:grid; justify-items:center; gap:9px; text-align:center; border-radius:10px; cursor:pointer }
.drop-area input { position:absolute; inset:0; height:100%; width:100%; opacity:0; cursor:pointer }
.drop-area:hover,.drop-area.dragging,.drop-area:focus-within { background:#e5f1ff; border-color:var(--blue) }
small, p { line-height:1.75; font-size:12px; color:#526b88 }
summary { color:var(--blue); cursor:pointer; font-size:12px }
pre { white-space:pre-wrap; max-height:160px; overflow:auto; font-size:11px }
.excerpt { color:#375777; white-space:pre-wrap; font-size:13px; line-height:1.7; border-left:4px solid var(--yellow); background:#eff6ff; padding:10px 14px; border-radius:6px }
.meta, .option, .option label, .confirm, nav { display:flex; align-items:center; gap:9px }
.meta { justify-content:space-between }
nav,.form-actions { flex-wrap:wrap }
nav .btn { min-width:32px; font-size:13px }
.option > input { width:100%; min-width:0; font-size:13px }
.generator textarea { min-height:54px; resize:vertical }
.confirm { line-height:1.6; color:#214362 }
.problem { color:#a53725 }
.form-actions { margin-top:0; padding-top:12px }
.generator .text-link { color:var(--blue); font-size:12px }
@media(max-width:620px){.pair { grid-template-columns:minmax(0,1fr) } .option label { flex-shrink:0 }}
</style>
