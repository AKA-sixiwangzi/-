<script setup>
import { computed, ref } from 'vue'
import { api, perform, ui } from '../lib/api.js'
import Modal from './Modal.vue'
import ParticipantPicker from './ParticipantPicker.vue'
const props=defineProps({course:Object,state:Object})
const emit=defineEmits(['close','saved'])
const visibility=ref(props.course.elective?'PUBLIC':'ASSIGNED')
const publicCourse=computed(()=>visibility.value==='PUBLIC')
const assigned = computed(() => new Set(props.state.enrollments
  .filter(e => e.course_id === props.course.id && e.source !== 'PUBLIC').map(e => e.user_id)))
const available=computed(()=>props.state.users.filter(user=>user.active&&!assigned.value.has(user.id)))
const currentNames=computed(()=>props.state.users.filter(user=>user.active && assigned.value.has(user.id)).map(u=>u.display_name))
const people=ref([]),reason=ref('')
async function save(){
  await perform(async()=>{
    await api('/admin/courses/'+props.course.id+'/visibility','PUT',{
      public:publicCourse.value,userIds:people.value,reason:reason.value.trim() || (publicCourse.value?'设为全员公共课':'限定授权学习范围')
    })
    emit('saved')
  },'课程权限已保存')
}
</script>
<template>
  <Modal title="课程权限" wide @close="emit('close')">
    <form @submit.prevent="save" class="visibility">
      <h2>{{course.title}}</h2>
      <div class="options">
        <label v-for="[value,label,note] in [['ASSIGNED','仅授权可见','只对已分配或单独授权的员工开放'],['PUBLIC','公共课程','所有在职员工可查看并自主加入学习']]" :key="value" :class="{chosen:visibility===value}">
          <input v-model="visibility" type="radio" :value="value"/>
          <span><strong>{{label}}</strong><small>{{note}}</small></span>
        </label>
      </div>
      <p v-if="course.elective && !publicCourse" class="notice gold">改为仅授权后，只有公共课报名记录的员工将无法再访问。学习记录保留，重新授权后可继续。</p>
      <details v-if="currentNames.length"><summary>已有 {{currentNames.length}} 名在职员工获定向授权（含路线和计划分配）</summary><p>{{currentNames.join('、')}}</p></details>
      <ParticipantPicker v-model="people" :users="available" :departments="state.departments" label="新增授权员工" />
      <small>单独授权持续有效，公共课程转为仅授权时也会保留。</small>
      <label class="field"><span>调整说明（选填）</span><input v-model="reason" maxlength="300" placeholder="例如，新员工入职学习，全员开放"/></label>
      <footer class="form-actions">
        <button type="button" class="btn white" @click="emit('close')">取消</button>
        <button class="btn" :disabled="ui.busy>0 || (publicCourse===!!course.elective && !people.length)">保存权限</button>
      </footer>
    </form>
  </Modal>
</template>
<style scoped>
.visibility {display:grid;gap:15px}
.options {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px}
.options label {display:flex;gap:10px;font-size:15px;align-items:center;padding:16px;border-radius:10px;background:#f9fbfe;border:1px solid #dfe7f2;cursor:pointer}
.options .chosen {border-color:var(--blue);color:var(--blue);background:#edf5ff}
small,details{display:block;color:#536985;font-size:13px;line-height:1.7}
details summary {cursor:pointer}
</style>
