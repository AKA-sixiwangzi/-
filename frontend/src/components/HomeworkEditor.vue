<script setup>
import { ref, computed } from 'vue'
import { api, upload, session, perform, ui, toast } from '../lib/api.js'
import { homeworkTypes, apiHomeworkTypes, describeSize, submissionFiles } from '../lib/demo-homework.js'
import { dateText } from '../lib/rules.js'
import Icon from './Icon.vue'
import HomeworkFiles from './HomeworkFiles.vue'
const props = defineProps({ task:Object, submission:Object, preview:Boolean })
const emit = defineEmits(['saved'])
const demo = session.mode === 'demo'
const accept = demo ? homeworkTypes : apiHomeworkTypes
const editing = ref(!props.submission)
const text = ref('')
const pending = ref([])
const dragging = ref(false)
const picker = ref()
const ready = computed(() => text.value.trim() || (demo && pending.value.length))
function edit() {
  text.value = props.submission?.content || ''
  pending.value = submissionFiles(props.submission).map(f => ({ id:f.id, name:f.name, size:f.size_bytes }))
  editing.value = true
}
function add(list) {
  dragging.value = false
  if (props.preview || ui.busy) return
  if (!demo && list.length > 1) return toast('请每次提交一份附件。','error')
  for (const file of list) {
    if (!file.size || !accept.split(',').includes('.' + file.name.split('.').pop().toLowerCase())) {
      toast(file.name + ' 为空或格式不支持。','error')
      continue
    }
    if (!demo) pending.value = []
    pending.value.push({ name:file.name, size:file.size, file })
  }
}
async function submit() {
  if (ui.busy || !ready.value || props.preview) return
  await perform(async () => {
    const ids = []
    for (const file of pending.value) {
      if (!file.id) file.id = (await upload(file.file)).id
      ids.push(file.id)
    }
    await api('/assignments/' + props.task.id + '/submissions', 'POST', {
      content: text.value.trim(),
      ...(demo ? {assetIds:ids} : {assetId:ids[0] || null}),
    })
    pending.value = []
    text.value = ''
    editing.value = false
    emit('saved')
  }, '作业已提交')
}
</script>
<template>
  <article class="material-block editor">
    <h3>{{ task.title }}</h3>
    <p class="prose">{{ task.instructions }}</p>
    <p v-if="preview" class="caption">预览模式下无需提交作业。</p>
    <form v-else-if="editing" @submit.prevent="submit">
      <label class="field"><span>作业内容</span>
        <textarea v-model="text" maxlength="4000" rows="4" placeholder="写下你的实践过程或作业内容" :disabled="!!ui.busy" />
      </label>
      <input ref="picker" type="file" aria-label="选择作业附件" hidden :accept="accept" :multiple="demo" @change="add($event.target.files);$event.target.value=''" />
      <button type="button" class="drop" :class="{dragging}" @dragover.prevent="dragging=true" @dragleave="dragging=false"
        @drop.prevent="add($event.dataTransfer.files)" @click="picker.click()" :disabled="!!ui.busy">
        <Icon name="upload" :size="17" />添加附件<span>或拖动文件到这里</span>
      </button>
      <small v-if="demo">文字和附件可单独提交或一起提交。支持 Word、Excel、PPT、PDF、TXT、图片和视频。演示附件在页面刷新后失效。</small>
      <small v-else>请填写文字说明，可附一份 PDF、PPT、TXT 或视频。</small>
      <div class="pending" v-for="(f,i) in pending" :key="i">
        <Icon name="file" :size="16" /><span>{{ f.name }}</span>{{ describeSize(f.size) }}
        <button type="button" class="text-link" :disabled="!!ui.busy" @click="pending.splice(i,1)">移除</button>
      </div>
      <p v-if="submission" class="caption">重新提交会覆盖上次内容，原评分和评语将清除。</p>
      <div class="btn-row">
        <button type="submit" class="btn" :disabled="ui.busy>0 || !ready">{{submission?'确认重新提交':'提交作业'}}</button>
        <button type="button" v-if="submission" class="btn white" :disabled="!!ui.busy" @click="editing=false">取消</button>
      </div>
    </form>
    <template v-else-if="submission">
      <div class="done">
        <strong>已提交　{{ dateText(submission.submitted_at) }}</strong>
        <button type="button" class="text-link" @click="edit">修改作业</button>
      </div>
      <p class="prose" v-if="submission.content">{{submission.content}}</p>
      <HomeworkFiles :submission="submission" />
      <p class="feedback">{{ submission.score == null ? '待讲师评价' : submission.score + ' 分　' + submission.feedback }}</p>
    </template>
  </article>
</template>
<style scoped>
.editor {overflow-wrap:anywhere}
.editor .text-link {color:#003f98;font-size:13px}
.editor form {display:grid;gap:10px;margin-top:14px}
.editor .prose,.feedback {white-space:pre-wrap;margin-top:8px}
.drop,.pending,.done {display:flex;align-items:center;gap:10px;font-size:13px}
.drop {justify-content:center;border:1px dashed #9eb9db;padding:18px 10px;border-radius:8px;background:#f6faff;color:#003f98;font-weight:600}
.drop span,.editor small {font-size:12px;font-weight:400;color:#61748e;line-height:1.6}
.drop:hover,.drop.dragging {border-color:#003f98;background:#eaf2ff}
.pending {color:#496581;background:#f3f7fc;border-radius:6px;padding:10px}
.pending span{flex:1}
.done {justify-content:space-between;color:#13665e;margin-top:16px;flex-wrap:wrap}
.feedback {color:#345374;background:#f6f9fd;border-left:3px solid #ffcb0b;padding:12px;font-size:13px}
</style>
