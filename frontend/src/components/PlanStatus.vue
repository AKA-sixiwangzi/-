<script setup>
import { ref } from 'vue'
import { api, perform, ui, session } from '../lib/api.js'
import { planStatus, planStatuses } from '../lib/plan-status.js'
import Modal from './Modal.vue'
const props=defineProps({plan:Object, editable:Boolean})
const emit=defineEmits(['saved'])
const active=ref(false), value=ref('AUTO'), note=ref('')
function edit() {
  value.value = props.plan.execution_status || 'AUTO'
  note.value = ''
  active.value = true
}
async function save(){
  await perform(async()=>{
    await api('/plans/'+props.plan.id+'/execution','PUT',{status:value.value,note:note.value.trim()})
    active.value=false
    emit('saved')
  },'计划执行状态已更新')
}
</script>
<template>
  <div class="status-edit">
    <b :data-value="planStatus(plan)" :title="plan.execution_note || ''">{{ planStatus(plan) }}</b>
    <button v-if="editable && plan.status==='PUBLISHED' && session.mode==='demo'" class="text-link" @click="edit">调整状态</button>
  </div>
  <Modal v-if="active" title="调整计划执行状态" @close="active=false">
    <form @submit.prevent="save">
      <h2>{{plan.title}}</h2>
      <p class="notice">当前为{{planStatus(plan)}}。手动设置后会保持该状态，直到再次修改或恢复按时间自动判断。调整状态保留课程授权和历史记录。</p>
      <label class="field"><span>执行状态</span><select v-model="value">
        <option v-for="(label,key) in planStatuses" :key="key" :value="key">{{label}}</option>
      </select></label>
      <label class="field"><span>调整说明（选填）</span><textarea v-model="note" rows="3" maxlength="300" placeholder="例如，培训场地调整，延期一周"/></label>
      <p class="caption">已暂停、已取消或手动结束的计划停止催学，已产生的成绩仍可推送。</p>
      <footer class="form-actions"><button type="button" class="btn white" @click="active=false">取消</button>
        <button class="btn" :disabled="ui.busy>0 || value===(plan.execution_status||'AUTO')">保存状态</button></footer>
    </form>
  </Modal>
</template>
<style scoped>
.status-edit{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.status-edit b{font-size:12px;font-weight:600;padding:5px 10px;border-radius:6px;color:#526980;background:#edf2f8;white-space:nowrap}
.status-edit [data-value="进行中"]{color:#006e55;background:#e1f7ef}
.status-edit [data-value="已暂停"]{color:#855200;background:#fff4c5}
.status-edit [data-value="已取消"]{color:#aa3636;background:#ffe8e7}
form{display:grid;gap:18px}
</style>
