<script setup>
import { perform } from '../lib/api.js'
import { downloadLearningRecords } from '../lib/learning-records.js'
import Icon from './Icon.vue'
defineProps({ records: { type:Array, required:true }, label: { type:String, required:true } })
</script>
<template>
  <button class="btn outline" :disabled="!records.length"
    :title="'导出筛选范围内的 ' + records.length + ' 条学习记录为 Excel'"
    @click="perform(() => downloadLearningRecords(records, label))">
    <Icon name="download" :size="16"/>导出学习记录
  </button>
</template>
