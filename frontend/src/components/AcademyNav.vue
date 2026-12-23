<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { session, ui } from '../lib/api.js'
import Icon from './Icon.vue'
defineProps({ unread:Number, managerId:Number })
defineEmits(['switch'])
const route=useRoute(),router=useRouter()
const panel=ref(null), keyword=ref(''), search=ref(null)
const roles=computed(()=>session.me?.roles||[])
const admin=computed(()=>roles.value.includes('ADMIN'))
const teaching=computed(()=>roles.value.includes('INSTRUCTOR') || admin.value)
const manager=computed(()=>roles.value.includes('MANAGER'))
const links=computed(()=>[
  ['/','学院首页'],['/courses','课程中心'],['/study','我的学习'],['/paths','成长路线'],['/plans','培训计划'],['/exams','考试中心']
])
const groups=computed(()=>[
  ['学习与成长', [['/dashboard','home','学习工作台'],['/courses','book','课程中心'],['/study','folder','我的学习'],['/paths','route','成长路线'],['/plans','calendar','培训计划'],['/offline-training','teach','线下培训与出勤']]],
  ['学习记录', [['/exams','exam','考试中心'],['/study?tab=work','list','课后作业'],['/study?tab=notes','file','学习笔记'],['/study?tab=saved','bookmark','收藏课程'],['/results','award','培训成果与证书'],['/scores','trend','学习积分榜']]],
  ['共创与服务', [['/creation','plus','我的课程创作'],['/needs','send','个人加课与新课需求'],['/messages','bell','消息中心'],['/settings','settings','运行与账户设置']]],
  ...(teaching.value ? [['授课与考核',[['/teaching','teach','我的课程 · 授课工作台'],['/teaching/plans','calendar','讲师培训计划'],['/assessment','exam','题库、考试与阅卷'],['/scores?tab=teacher','chart','内训师得分']]]] : []),
  ...(admin.value ? [['组织发展部',[['/company','chart','公司培训看板'],['/archive','layers','全部课程与版本'],['/manage/plans','calendar','计划管理与评审'],['/manage/paths','route','成长路线管理'],['/learning-requests','book','加课申请与授权'],['/reviews','shield','课程与资料审核'],['/warnings','warning','预警中心'],['/users','users','组织与人员']]]] :
    manager.value ? [['我的部门',[['/company','chart','部门培训看板'],['/learning-requests','book','加课申请与授权']]]] : [])
])
const studyPage=computed(()=> ['/dashboard','/results','/scores','/offline-training'].includes(route.path))
const attempt=computed(()=>route.path.startsWith('/attempt/'))
const exam=computed(()=>attempt.value && ui.activeAttemptId===route.params.id)
const activePage=computed(()=>{
  if (attempt.value) return route.query.from==='results'?'/study':'/exams'
  if (studyPage.value) return '/study'
  if (/^\/(courses|intro)\//.test(route.path)) return '/courses'
  return route.path
})
watch(()=>[route.fullPath,session.demoId],()=>{panel.value?.close();keyword.value=route.query.q||''},{immediate:true})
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
        <input ref="search" v-model="keyword" placeholder="搜索课程、讲师" aria-label="全站搜索课程或讲师"/>
        <button aria-label="搜索" type="submit"><Icon name="search" :size="18"/></button>
      </form>
      <RouterLink to="/messages" class="icon-btn notification-btn" aria-label="消息中心"><Icon name="bell"/><i v-if="unread"/></RouterLink>
      <label class="campus-person">
        <span class="avatar">{{ session.me?.user.display_name[0] }}</span>
        <span>{{session.me?.user.display_name}}<small>{{admin?'组织发展部':teaching?'内训师':manager?'部门负责人':'普通员工'}}</small></span><Icon name="down" :size="14"/>
        <select aria-label="演示身份" :value="session.demoId" :disabled="ui.busy>0" @change="$emit('switch',$event)">
         <option value="7">普通员工 · 张楠</option><option value="9">普通员工 · 王怡</option>
         <option value="8">内训师 · 陈知行</option><option :value="managerId">部门负责人 · 赵</option>
         <option value="1">组织发展部 · 林</option><option value="2">组织发展部 · 周（复核）</option>
        </select>
      </label>
      <button class="campus-menu" @click="panel.showModal()"><Icon name="home" :size="17"/>全部功能</button>
    </div>
  </div>
  <div v-if="!exam && (admin||teaching||manager)" class="campus-extra">
    <div class="campus-row"><b>{{admin?'组织发展部':manager?'部门管理':'授课中心'}}</b>
       <template v-for="group in groups.slice(3).reverse()" :key="group[0]">
         <RouterLink v-for="[to,icon,title] in group[1]" :key="to" :to="to">{{title}}</RouterLink>
       </template>
    </div>
  </div>
</header>
<nav v-if="studyPage" class="study-return" aria-label="学习页面导航">
  <RouterLink class="btn outline" to="/study"><Icon name="arrow" :size="16"/>返回我的学习</RouterLink>
</nav>
<dialog ref="panel" class="all-apps" @click.self="panel.close()">
 <div>
  <div class="panel-head"><h2>全部功能</h2><button class="icon-btn" aria-label="关闭全部功能" @click="panel.close()"><Icon name="x"/></button></div>
  <div class="app-columns">
   <section v-for="[title,items] in groups" :key="title"><h3>{{title}}</h3>
     <RouterLink v-for="[to,icon,text] in items" :key="to" :to="to" @click="panel.close()"><Icon :name="icon" :size="17"/>{{text}}</RouterLink>
   </section>
  </div>
  <p>当前为本地评审版，可从右上角切换演示身份。请使用虚构数据进行体验。</p>
 </div>
</dialog>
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
