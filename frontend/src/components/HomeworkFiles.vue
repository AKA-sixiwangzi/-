<script setup>
import { computed, ref } from 'vue'
import { api, perform, resource, session, ui } from '../lib/api.js'
import { describeSize, submissionFiles } from '../lib/demo-homework.js'
import Icon from './Icon.vue'

const props = defineProps({ submission: { type: Object, required: true } })
const files = computed(() => submissionFiles(props.submission))
const preview = ref(null)
const canPreview = file => /^(image\/(png|jpeg)|text\/plain|application\/pdf|video\/(mp4|webm))$/.test(file.content_type)

async function open(file, download) {
  if (!download && file.id === preview.value?.id) {
    preview.value = null
    return
  }
  await perform(async () => {
    if (session.mode === 'demo') {
      const current = await api('/submissions/' + props.submission.id + '/attachment')
      if (!current.some(f => f.id === file.id)) throw Error('作业已更新，请刷新后查看附件。')
    }
    const url = await resource(file.id)
    if (download) {
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      link.rel = 'noopener'
      link.target = '_blank'
      link.click()
      return
    }
    const item = { id: file.id, url, name: file.name, type: file.content_type }
    if (item.type === 'text/plain') item.text = await (await fetch(url)).text()
    preview.value = item
  })
}
</script>
<template>
  <div v-if="files.length" class="files">
    <div class="attachment" v-for="file in files" :key="file.id">
      <Icon name="file" :size="17" />
      <strong>{{ file.name }}</strong>
      <small>{{ describeSize(file.size_bytes) }}</small>
      <button v-if="canPreview(file)" type="button" class="text-link" :disabled="ui.busy > 0" @click="open(file, false)">
        {{ preview?.id === file.id ? '收起预览' : '预览' }}
      </button>
      <button type="button" class="text-link" :disabled="ui.busy > 0" @click="open(file, true)">下载</button>
    </div>
    <div v-if="preview" class="asset">
      <img v-if="preview.type.startsWith('image/')" :src="preview.url" :alt="preview.name" />
      <video v-else-if="preview.type.startsWith('video/')" :src="preview.url" controls playsinline />
      <iframe v-else-if="preview.type === 'application/pdf'" :src="preview.url" :title="preview.name" />
      <pre v-else>{{ preview.text }}</pre>
    </div>
  </div>
</template>
<style scoped>
.files {display:grid;gap:6px;margin-top:10px}
.attachment {display:flex;align-items:center;gap:10px;padding:11px;background:#f3f7fc;color:#294972;border-radius:7px;font-size:13px}
.attachment strong {flex:1;min-width:0;overflow-wrap:anywhere;font-weight:500}
.attachment small {color:#667b95}
.attachment button {white-space:nowrap;flex:none;font-size:13px;color:#003f98}
.asset {padding:12px;border:1px solid #dce7f4;border-radius:8px}
.asset img,.asset video {display:block;max-width:100%;max-height:520px;margin:auto}
.asset iframe {width:100%;height:480px;border:0}
.asset pre {white-space:pre-wrap;overflow-wrap:anywhere;max-height:400px;overflow:auto;font:inherit;font-size:14px;line-height:1.8}
@media(max-width:500px){.attachment small{display:none}}
</style>
