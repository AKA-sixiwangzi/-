<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { session, ui } from '../lib/api.js'
import FunctionMenu from './FunctionMenu.vue'
import ReminderBell from './ReminderBell.vue'
import Icon from './Icon.vue'
defineProps({ managerId:Number })
defineEmits(['switch'])
const route=useRoute(),router=useRouter()
const keyword=ref('')
const roles=computed(()=>session.me?.roles||[])
const admin=computed(()=>roles.value.includes('ADMIN'))
const teaching=computed(()=>roles.value.includes('INSTRUCTOR') || admin.value)
const manager=computed(()=>roles.value.includes('MANAGER'))
const links=computed(()=>[
  ['/','学院首页'],['/courses','课程中心'],['/study','我的学习'],['/paths','成长路线'],['/plans','培训计划'],['/exams','考试中心']
])
const roleName=computed(()=>admin.value?'组织发展部':manager.value?'部门负责人':teaching.value?'内训师':'普通员工')
const studyPage=computed(()=> ['/dashboard','/results','/scores','/offline-training'].includes(route.path))
const attempt=computed(()=>route.path.startsWith('/attempt/'))
const exam=computed(()=>attempt.value && ui.activeAttemptId===route.params.id)
const activePage=computed(()=>{
  if (attempt.value) return route.query.from==='results'?'/study':'/exams'
  if (studyPage.value) return '/study'
  if (/^\/(courses|intro)\//.test(route.path)) return '/courses'
  return route.path
})
watch(()=>[route.fullPath,session.demoId],()=>{keyword.value=route.query.q||''},{immediate:true})
function submit(){router.push({path:'/courses',query:keyword.value.trim()?{q:keyword.value.trim()}:{}})}
</script>
<template>
<header class="campus-bar">
  <div class="campus-row">
    <RouterLink class="academy-name" to="/">
      <svg width="43" height="42" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="14" r="10" fill="#ffcb0b"/><path d="M2 16L20 23V39L2 32Z" fill="#003f98"/><path d="M42 16L24 23V39L42 32Z" fill="#286fcd"/><path d="M5 21L16 25M28 26L39 22" stroke="#fff" stroke-width="2"/></svg>
      <span>旭能学院<small>XUNENG ACADEMY</small></span>
    </RouterLink>
    <nav v-if="!exam" class="campus-nav" aria-label="主导航">
      <RouterLink v-for="[path,label] in links" :key="path" :to="path"
       :class="{isHere:activePage===path}">{{label}}</RouterLink>
    </nav>
    <div v-else class="focus-label">考试进行中　·　退出页面不会停止计时</div>
    <div class="campus-profile" v-if="!exam">
      <form role="search" class="campus-search" @submit.prevent="submit">
        <input v-model="keyword" placeholder="搜索课程、讲师" aria-label="全站搜索课程或讲师"/>
        <button aria-label="搜索" type="submit"><Icon name="search" :size="18"/></button>
      </form>
      <ReminderBell/>
      <label class="campus-person">
        <span class="avatar">{{ session.me?.user.display_name[0] }}</span>
        <span>{{session.me?.user.display_name}}<small>{{roleName}}</small></span><Icon name="down" :size="14"/>
        <select aria-label="演示身份" :value="session.demoId" :disabled="ui.busy>0" @change="$emit('switch',$event)">
         <option value="7">普通员工 · 张楠</option><option value="9">普通员工 · 王怡</option>
         <option value="8">内训师 · 陈知行</option><option :value="managerId">部门负责人 · 赵</option>
         <option value="1">组织发展部 · 林</option><option value="2">组织发展部 · 周（复核）</option>
        </select>
      </label>
      <FunctionMenu :roles="roles" :identity="session.demoId" :role-name="roleName"/>
    </div>
  </div>
</header>
<nav v-if="studyPage" class="study-return" aria-label="学习页面导航">
  <RouterLink class="btn outline" to="/study"><Icon name="arrow" :size="16"/>返回我的学习</RouterLink>
</nav>
</template>
<style scoped>
.study-return {
  width: 94%;
  max-width: 1350px;
  margin: 18px auto 0;
}
.study-return .btn {
  min-height: 35px;
  padding: 7px 13px;
  font-size: 13px;
}
.study-return svg { transform: rotate(180deg); }
</style>
