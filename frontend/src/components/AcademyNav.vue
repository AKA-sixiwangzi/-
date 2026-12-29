<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { session, ui } from '../lib/api.js'
import { navigationGroups, topNavigation, currentFunction, activeSection } from '../lib/academy-navigation.js'
import CampusSearch from './CampusSearch.vue'
import ReminderBell from './ReminderBell.vue'
import Icon from './Icon.vue'

defineProps({ managerId:Number })
defineEmits(['switch'])
const route = useRoute()
const roles = computed(() => session.me?.roles || [])
const roleName = computed(() => roles.value.includes('ADMIN') ? '组织发展部'
  : roles.value.includes('MANAGER') ? '部门负责人'
    : roles.value.includes('INSTRUCTOR') ? '内训师' : '普通员工')
const groups = computed(() => navigationGroups(roles.value))
const sections = computed(() => topNavigation(groups.value))
const current = computed(() => currentFunction(groups.value, route))
const active = computed(() => activeSection(sections.value, current.value, route))
const studyPage = computed(() => ['/dashboard','/results','/scores','/offline-training'].includes(route.path))
const exam = computed(() => route.path.startsWith('/attempt/') && ui.activeAttemptId === route.params.id)
const nav = ref(null), expanded = ref('')
function close() {
  expanded.value = ''
}
function toggle(name) {
  expanded.value = expanded.value === name ? '' : name
}
function outside(event) {
  if (!nav.value?.contains(event.target)) close()
}
function escape() {
  nav.value?.querySelector('[aria-expanded="true"]')?.focus()
  close()
}
async function focusFirst(event, name) {
  const button = event.currentTarget
  expanded.value = name
  await nextTick()
  button.parentElement.querySelector('.nav-dropdown a')?.focus()
}
function move(event, delta) {
  const links = [...event.currentTarget.querySelectorAll('a')]
  const i = links.indexOf(document.activeElement)
  links[(i + delta + links.length) % links.length]?.focus()
}
watch([() => route.fullPath, () => session.demoId, exam], close)
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('focusin', outside)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('focusin', outside)
})
</script>

<template>
<header class="campus-bar">
  <div class="campus-row" :class="{ dense: sections.length > 8 }">
    <RouterLink class="academy-name" to="/">
      <svg width="43" height="42" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="14" r="10" fill="#ffcb0b"/><path d="M2 16L20 23V39L2 32Z" fill="#003f98"/><path d="M42 16L24 23V39L42 32Z" fill="#286fcd"/><path d="M5 21L16 25M28 26L39 22" stroke="#fff" stroke-width="2"/></svg>
      <span>旭能学院<small>XUNENG ACADEMY</small></span>
    </RouterLink>
    <nav ref="nav" v-if="!exam" class="campus-nav" aria-label="主导航" @keydown.esc.stop.prevent="escape">
      <div v-for="(section, i) in sections" :key="section.name" class="nav-entry"
        :class="{ work: section.work, isHere: active === section.name, shown: expanded === section.name }"
        @focusout="event => { if (expanded === section.name && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close() }">
        <RouterLink v-if="section.to" class="direct" :to="section.to" @click="close">{{ section.name }}</RouterLink>
        <button v-if="section.items.length" type="button" :class="section.to ? 'expand' : 'work-toggle'"
          :aria-label="section.to ? '展开' + section.name : section.name"
          :aria-expanded="expanded === section.name" :aria-controls="'nav-panel-' + i"
          @click="toggle(section.name)" @keydown.down.prevent="focusFirst($event, section.name)">
          <template v-if="!section.to">{{ section.name }}</template>
          <Icon name="down" :size="15"/>
        </button>
        <div v-if="section.items.length" v-show="expanded === section.name" :id="'nav-panel-' + i"
          class="nav-dropdown" @keydown.down.prevent="move($event, 1)" @keydown.up.prevent="move($event, -1)">
          <RouterLink v-for="item in section.items" :key="item.to" :to="item.to" :aria-label="item.label"
            :aria-description="item.hint" :class="{ current: current === item.to }" @click="close">
            <Icon :name="item.icon" :size="19"/>
            <span>{{ item.label }}<small>{{ item.hint }}</small></span>
          </RouterLink>
        </div>
      </div>
    </nav>
    <div v-else class="focus-label">考试进行中　·　退出页面不会停止计时</div>
    <div class="campus-profile" v-if="!exam">
      <CampusSearch :key="session.demoId" :groups="groups"/>
      <ReminderBell/>
      <RouterLink to="/settings" aria-label="运行与账户设置" title="运行与账户设置" class="icon-btn campus-settings">
        <Icon name="settings" :size="19"/>
      </RouterLink>
      <label class="campus-person">
        <span class="avatar">{{ session.me?.user.display_name[0] }}</span>
        <span>{{session.me?.user.display_name}}<small>{{roleName}}</small></span><Icon name="down" :size="14"/>
        <select aria-label="演示身份" :value="session.demoId" :disabled="ui.busy>0" @change="$emit('switch',$event)">
         <option value="7">普通员工 · 张楠</option><option value="9">普通员工 · 王怡</option>
         <option value="8">内训师 · 陈知行</option><option :value="managerId">部门负责人 · 赵</option>
         <option value="1">组织发展部 · 林</option><option value="2">组织发展部 · 周（复核）</option>
        </select>
      </label>
    </div>
  </div>
</header>
<nav v-if="studyPage" class="study-return" aria-label="学习页面导航">
  <RouterLink class="btn outline" to="/study"><Icon name="arrow" :size="16"/>返回我的学习</RouterLink>
</nav>
</template>
<style scoped>
.campus-bar{background:white;box-shadow:0 1px 6px #16365b0b;position:relative;z-index:9}
.campus-row,.academy-name,.campus-nav,.campus-person,.campus-profile,.nav-entry,.direct,
.expand,.work-toggle,.nav-dropdown a{display:flex;align-items:center}
.campus-row{position:relative;min-height:78px;gap:clamp(20px,2vw,36px);white-space:nowrap}
.focus-label{font-size:13px;white-space:normal;flex:1;color:#506985}
.academy-name{font-size:22px;line-height:1.2;font-weight:800;letter-spacing:2px;gap:9px;color:var(--navy)}
.academy-name small{display:block;font:bold 8px/1.5 Arial;color:var(--blue);letter-spacing:1.75px;margin-top:3px}
.campus-nav{font-size:15px;gap:clamp(15px,1.55vw,26px);align-self:stretch;position:relative}
.nav-entry{position:relative;align-self:stretch;font-weight:500}
.direct,.work-toggle,.expand{align-self:stretch;justify-content:center}
.nav-entry button{background:none;color:inherit;padding:0}
.nav-entry .expand{color:#67809d;width:18px}
.nav-entry .work-toggle{gap:4px;font-weight:600;color:var(--blue)}
.nav-entry:not(.work) + .work::before{content:'';width:1px;height:19px;margin-right:clamp(15px,1.55vw,26px);background:#d5e1ef}
.nav-entry.shown button svg{transform:rotate(180deg)}
.nav-entry.shown,.nav-entry .direct:hover,.expand:hover,.nav-entry.isHere{color:var(--blue)}
.nav-entry.isHere,.nav-entry.shown{font-weight:700}
.nav-entry:is(.isHere,.shown)::after{content:'';height:4px;position:absolute;inset:auto 0 0;background:var(--yellow);border-radius:3px}
.nav-entry.shown::after{background:var(--blue)}
.nav-dropdown{position:absolute;top:calc(100% - 5px);left:-18px;width:290px;padding:8px;background:white;max-height:calc(100dvh - 96px);overflow:auto;overscroll-behavior:contain;border-radius:13px;box-shadow:0 12px 32px #00274c22,0 2px 6px #00274c09;border:1px solid #e0e8f3;z-index:6}
.work .nav-dropdown{left:auto;right:-18px}
.nav-dropdown a{gap:13px;padding:11px 12px;line-height:1.5;white-space:normal;font-size:14px;font-weight:600;color:var(--navy);border-radius:8px}
.nav-dropdown svg{color:var(--blue);flex-shrink:0}
.nav-dropdown small{display:block;color:#58718e;font-weight:400;font-size:12px;margin-top:2px}
.nav-dropdown a:is(:hover,:focus-visible,.current){background:#edf4ff;color:var(--blue);outline-offset:-2px}
.campus-profile{margin-left:auto;gap:10px;flex:1;justify-content:flex-end}
.campus-person{gap:7px;position:relative;font-weight:600;font-size:13px;margin-left:5px}
.campus-person small{display:block;color:#62758d;font-weight:400;margin-top:3px}
.campus-person select{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}
.campus-person:focus-within{outline:2px solid var(--blue)}
.campus-bar :deep(.notification-btn),.campus-settings{display:inline-flex;color:#49647f}
.campus-settings.router-link-active{color:var(--blue);background:#edf4ff}
.dense .campus-nav{gap:15px;font-size:14px}
.dense{gap:20px}
.dense .campus-profile{gap:6px}
.dense .nav-entry:not(.work) + .work::before{margin-right:16px}
@media(min-width:1211px) and (max-width:1380px){
  .dense .campus-nav{gap:14px}
  .dense .academy-name{font-size:20px;gap:6px}
  .dense .nav-entry:not(.work) + .work::before{margin-right:14px}
}
@media(min-width:1211px) and (max-width:1279px){
  .dense .campus-person span:nth-child(2){display:none}
}
@media(min-width:1211px) and (max-width:1300px){
  .campus-nav{font-size:14px;gap:16px}
  .campus-profile{gap:6px}
  .dense .campus-nav{gap:11px}
  .dense{gap:15px}
}
@media(max-width:1210px){
  .campus-row{flex-wrap:wrap;gap:3px 14px;padding-top:10px}
  .campus-nav,.dense .campus-nav{order:3;width:100%;justify-content:space-between;gap:5px;min-height:47px;font-size:14px}
  .dense .nav-entry:not(.work) + .work::before{margin-right:10px}
  .nav-dropdown{max-height:calc(100dvh - 120px);left:0;top:100%}
  .work .nav-dropdown{right:0}
}
@media(max-width:920px){
  .campus-nav,.dense .campus-nav{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:2px 5px;padding:5px 0 8px}
  .campus-row:not(.dense) .campus-nav{grid-template-columns:repeat(4,minmax(0,1fr))}
  .nav-entry{position:static;justify-content:center;min-height:38px}
  .nav-entry .direct,.work-toggle{flex:1}
  .nav-entry .direct:has(+button){flex:none}
  .nav-entry:not(.work) + .work::before,.nav-entry:is(.isHere,.shown)::after{display:none}
  .nav-entry.work{background:#f0f5fd;border-radius:7px}
  .nav-entry.isHere{background:#fff7d8;border-radius:7px;box-shadow:inset 0 -3px var(--yellow)}
  .nav-entry.shown{background:var(--blue);border-radius:7px;color:white}
  .nav-entry.shown button,.nav-entry.shown .direct:hover{color:white}
  .nav-entry .expand{width:24px}
  .nav-dropdown,.work .nav-dropdown{top:100%;left:0;right:0;width:100%;max-height:calc(100dvh - 178px);display:grid;grid-template-columns:1fr 1fr}
}
@media(max-width:740px){
  .campus-nav,.dense .campus-nav{font-size:13px;grid-template-columns:repeat(4,minmax(0,1fr))}
  .academy-name{font-size:18px;gap:5px;letter-spacing:1px}
  .academy-name svg{width:33px;height:33px}
  .academy-name small{font-size:7px;letter-spacing:1px}
  .campus-profile,.dense .campus-profile{gap:4px}
  .campus-person{gap:3px}
  .nav-dropdown,.work .nav-dropdown{max-height:calc(100dvh - 205px)}
}
@media(max-width:550px){
  .campus-person span:nth-child(2){display:none}
  .nav-dropdown,.work .nav-dropdown{grid-template-columns:1fr}
  .nav-dropdown a{padding:9px 12px}
  .nav-entry .work-toggle{gap:2px}
}
@media(max-width:365px){
  .campus-nav,.dense .campus-nav{font-size:12px;gap:2px}
  .campus-row{column-gap:3px}
  .campus-profile,.dense .campus-profile{gap:1px}
  .campus-person{margin-left:0}
  .nav-entry .expand{margin:0;width:22px}
}
@media(max-height:500px){
  .nav-dropdown,.work .nav-dropdown{position:fixed;inset:auto 3% 5px;width:auto;max-height:60dvh;box-shadow:0 0 0 100vmax #00274c40}
}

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
