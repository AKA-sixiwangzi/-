<script setup>
import { computed } from 'vue'
import { revision } from '../lib/academy-catalog.js'
import { demo } from '../lib/api.js'

const props = defineProps({ original: Object, draft: Object, author: Boolean })
const files = new Map(demo.read().files.map(file => [file.id, file.name]))
const retained = computed(() => {
  const base = props.draft.course.base_material_ids
  if (!props.draft.course.owner_edit || !base) return []
  const source = new Set(base)
  return props.original.materials.filter(item => !source.has(item.id))
})
const percent = value => Math.round(value * 10000) / 100 + '%'
function summary(item, video) {
  if (!item) return ''
  if (video) {
    return [
      '第 ' + item.sort_order + ' 节 · ' + item.title,
      item.duration_seconds + ' 秒 · 覆盖 ' + percent(item.coverage_threshold) + ' · 时长 ' + percent(item.time_threshold),
      files.get(item.video_asset_id),
    ].filter(Boolean).join('\n')
  }
  return [
    item.title,
    item.material_type + ' · ' + (item.required ? '必读' : '选读'),
    item.file_name, item.external_url, item.content,
  ].filter(Boolean).join('\n')
}

function compareItems(field) {
  const video = field === 'lessons'
  const kind = video ? '视频章节' : '课程资料'
  const asset = video ? 'video_asset_id' : 'asset_id'
  const old = new Map(props.original[field].map(item => [item.id, item]))
  // Supplements approved during editing stay with the published course.
  if (!video) for (const item of retained.value) old.delete(item.id)
  const results = []
  for (const item of props.draft[field]) {
    // Old revision drafts have sample_id only. New ones record the immediate source.
    const source = old.get(item.source_item_id ?? item.sample_id)
    const before = summary(source, video), after = summary(item, video)
    const replaced = source && source[asset] !== item[asset]
    if (source) old.delete(source.id)
    if (!source || replaced || before !== after) {
      const change = !source ? '新增' : replaced ? '更换附件' : '修改'
      results.push({ label: kind + ' · ' + change, before, after })
    }
  }
  for (const item of old.values()) {
    results.push({ label: kind + ' · 移除', before: summary(item, video), after: '' })
  }
  return results
}
const changes = computed(() => {
  const rows = []
  for (const [field, label] of [['title','课程名称'], ['category','课程分类'], ['description','课程介绍']]) {
    const before = props.original.course[field], after = props.draft.course[field]
    if (before !== after) rows.push({ label, before, after })
  }
  return [...rows, ...compareItems('lessons'), ...compareItems('materials')]
})
</script>

<template>
  <section class="comparison">
    <h3>本次修订 <small>V{{ revision(original.course) }} → V{{ revision(draft.course) }}</small></h3>
    <p v-if="!author" class="reason"><b>修改说明</b>{{ draft.course.change_note || '未填写' }}</p>
    <p v-if="retained.length" class="caption">另行审核通过的补充资料将保留，包括{{ retained.map(m => '《' + m.title + '》').join('、') }}。</p>
    <p v-if="!changes.length" class="caption">课程信息、视频和资料未见变化，请向作者确认修订内容。</p>
    <div v-for="(row, index) in changes" :key="index" class="change">
      <h4>{{ row.label }}</h4>
      <div class="pair">
        <div><small>当前发布版</small><p>{{ row.before || '—' }}</p></div>
        <div><small>本次送审稿</small><p>{{ row.after || '—' }}</p></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.comparison{color:var(--navy);overflow-wrap:anywhere}
h3{display:flex;align-items:center;gap:12px;margin:18px 0 8px;font-size:15px}
h3 small{color:var(--blue)}
.reason{margin:0 0 14px;white-space:pre-wrap;font-size:13px;line-height:1.7}
.reason b{margin-right:12px}
.change{margin-top:12px}
h4{font-size:13px;margin:0 0 6px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.pair>div{min-width:0;padding:10px 13px;background:#f5f7fa;border-radius:7px;color:#536982}
.pair>div+div{color:var(--blue);background:#edf5ff}
.pair small{font-size:12px;font-weight:600}
.pair p{color:var(--navy);font-size:13px;margin:5px 0 0;line-height:1.6;white-space:pre-wrap;max-height:165px;overflow:auto}
@media(max-width:580px){.pair{grid-template-columns:1fr}}
</style>
