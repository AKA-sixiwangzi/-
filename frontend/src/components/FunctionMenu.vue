<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { currentFunction, findFunctions, navigationGroups } from '../lib/academy-navigation.js'
import Icon from './Icon.vue'

const props = defineProps({ roles: Array, identity: Number, roleName: String })
const route = useRoute(), router = useRouter()
const panel = ref(null), search = ref(null), content = ref(null)
const opened = ref(false), selected = ref(''), query = ref(''), page = ref(0)
const groups = computed(() => navigationGroups(props.roles))
const current = computed(() => currentFunction(groups.value, route))
const active = computed(() => groups.value.find(g => g.name === selected.value) || groups.value[0])
const searching = computed(() => !!query.value.trim())
const results = computed(() => findFunctions(groups.value, query.value))
const size = 6
const pages = computed(() => Math.ceil(results.value.length / size))
const entries = computed(() => searching.value
  ? results.value.slice(page.value * size, (page.value + 1) * size)
  : active.value.items)
const example = computed(() => props.roles.includes('ADMIN') ? '建号、加课、阅卷'
  : props.roles.includes('MANAGER') ? '部门计划、加课'
    : props.roles.includes('INSTRUCTOR') ? '阅卷、考勤' : '作业、证书、加课')

function close() {
  panel.value?.close()
}
function choose(group) {
  query.value = ''
  selected.value = group.name
}
async function open() {
  choose(groups.value.find(g => g.items.some(item => item.to === current.value)) || groups.value[0])
  opened.value = true
  await nextTick()
  panel.value.showModal()
  // Avoid opening the software keyboard before someone chooses to search.
  if (window.matchMedia('(pointer: fine)').matches) search.value.focus()
}
function clear() {
  query.value = ''
  search.value.focus()
}
function enter(event) {
  if (event.isComposing) return
  // Closing the dialog restores focus to the trigger. Do not activate it again.
  event.preventDefault()
  if (!entries.value.length) return
  if (results.value.length === 1) {
    close()
    router.push(entries.value[0].to)
  } else {
    content.value.querySelector('a')?.focus()
  }
}
watch(query, () => { page.value = 0 })
watch([active, query, page, opened], () => { if (content.value) content.value.scrollTop = 0 })
watch([() => route.fullPath, () => props.identity], close)
</script>

<template>
  <button class="campus-menu" aria-haspopup="dialog" aria-controls="function-menu"
    :aria-expanded="opened" @click="open">
    <Icon name="grid" :size="17"/>全部功能<Icon name="down" :size="14"/>
  </button>
  <dialog id="function-menu" ref="panel" class="all-apps" aria-labelledby="function-title"
    @click.self="close" @close="opened = false" @keydown.esc.prevent="close">
    <div class="menu-body">
      <header>
        <h2 id="function-title">功能导航</h2>
        <span class="role">{{ roleName }}</span>
        <div class="lookup" role="search">
          <Icon name="search" :size="17"/>
          <input ref="search" v-model="query" aria-label="搜索功能" :placeholder="'搜索功能，如' + example"
            inputmode="search" autocomplete="off" @keydown.enter="enter"/>
          <button v-if="query" aria-label="清空搜索" @click="clear"><Icon name="x" :size="15"/></button>
        </div>
        <button class="dismiss" autofocus aria-label="关闭全部功能" @click="close"><Icon name="x"/></button>
      </header>
      <div class="browse">
        <nav aria-label="功能分类">
          <button v-for="(group, index) in groups" :key="group.name"
            :class="{split: index && groups[index-1].work && !group.work}"
            :aria-pressed="!searching && group.name === active.name" @click="choose(group)">
            <Icon :name="group.icon" :size="18"/>{{ group.name }}<Icon name="right" :size="15"/>
          </button>
        </nav>
        <section :aria-label="searching ? '功能搜索结果' : active.name">
          <div v-if="searching" class="matches">
            <span role="status">找到 {{ results.length }} 项功能</span>
            <div v-if="pages > 1">
              <button aria-label="上一页" :disabled="page === 0" @click="page--"><Icon name="right" :size="15"/></button>
              {{ page + 1 }} / {{ pages }}
              <button aria-label="下一页" :disabled="page + 1 >= pages" @click="page++"><Icon name="right" :size="15"/></button>
            </div>
          </div>
          <div ref="content" class="destinations">
            <RouterLink v-for="entry in entries" :key="entry.to" :to="entry.to"
              :aria-label="entry.label" :aria-description="entry.hint"
              :class="{here: current === entry.to}" @click="close">
              <span class="symbol"><Icon :name="entry.icon" :size="21"/></span>
              <span>
                <strong>{{ entry.label }}</strong>
                <small v-if="searching" class="source">{{ entry.group }}</small>
                <small>{{ entry.hint }}</small>
              </span>
            </RouterLink>
            <div v-if="!entries.length" class="no-match">
              <Icon name="search" :size="26"/>
              <strong>没有找到相关功能</strong>
              <span>换个关键词，或选择分类浏览</span>
              <button @click="clear">清空搜索</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.campus-menu:hover,.campus-menu[aria-expanded=true]{background:#e2edff}
.campus-menu[aria-expanded=true] svg:last-child{transform:rotate(180deg)}
.all-apps {
  position:fixed;
  inset:70px max(3%, (100% - 1350px) / 2) auto auto;
  margin:0;
  width:min(94%, 790px);
  max-width:none;
  max-height:none;
  padding:0;
  border:1px solid #dce5f1;
  border-radius:16px;
  background:white;
  color:var(--navy);
  overflow:hidden;
  box-shadow:0 16px 50px #00274c24, 0 4px 16px #00274c0a;
  white-space:normal;
}
.all-apps::backdrop{background:#001d3e38}
.menu-body{display:flex;flex-direction:column;max-height:calc(100dvh - 90px)}
header,.lookup,.matches,.matches div,.all-apps button,nav button,section a{display:flex;align-items:center}
header{gap:14px;border-bottom:1px solid var(--line);padding:16px 18px 16px 24px}
h2{font-size:18px;font-weight:700;margin:0;white-space:nowrap}
.role{font-size:13px;line-height:1.2;padding-left:14px;color:#60758e;border-left:1px solid #d5deec;white-space:nowrap}
.lookup{flex:1;margin-left:auto;max-width:320px;gap:8px;border:1px solid #d9e3ef;border-radius:9px;color:#627793;padding:0 11px}
.lookup:focus-within{border-color:#5885c5;box-shadow:0 0 0 3px #edf4ff}
.lookup input{border:0;outline:none;min-width:0;flex:1;background:none;height:36px;font-size:13px;color:var(--navy);padding:0}
.lookup input::placeholder{color:#75869b}
.all-apps button{justify-content:center;padding:0;background:none;color:inherit;border-radius:7px}
.all-apps button:hover:not(:disabled):not([aria-pressed=true]){color:var(--blue);background:#eaf2ff}
.lookup button{height:22px;width:22px}
.all-apps .dismiss{width:32px;height:32px;color:#566e88}
.browse{display:grid;grid-template-columns:166px minmax(0,1fr);min-height:0}
nav{background:#f5f8fc;padding:16px 12px;display:flex;flex-direction:column;gap:5px;overflow:auto}
.all-apps nav button{gap:11px;justify-content:flex-start;padding:0 13px;min-height:42px;font-weight:500;color:#415b75;position:relative}
nav button svg:last-child{margin-left:auto;visibility:hidden}
.all-apps nav button[aria-pressed=true]{background:var(--blue);color:white;font-weight:600}
nav [aria-pressed=true] svg:first-child{color:var(--yellow)}
nav [aria-pressed=true] svg:last-child{visibility:visible}
nav .split{margin-top:22px}
nav .split::before{content:'';position:absolute;top:-14px;left:9px;right:9px;height:1px;background:#dee6f1}
section{min-width:0;min-height:0;display:flex;flex-direction:column}
.destinations{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:minmax(90px,auto);align-content:start;gap:6px 10px;min-height:0;flex:1;padding:18px;overflow:auto;overscroll-behavior:contain}
section a{padding:15px 11px;gap:12px;border-radius:10px;line-height:1.5}
section a:hover,section a:focus-visible,section a.here{background:#f2f7ff;color:var(--blue)}
.symbol{display:grid;place-items:center;border-radius:11px;width:42px;height:42px;flex-shrink:0;background:#edf4ff;color:var(--blue)}
section a:hover .symbol,section a:focus-visible .symbol{background:#dbeaff}
section a.here .symbol{background:var(--blue);color:white}
strong{display:block;font-weight:650;font-size:15px}
small{display:block;font-size:12px;color:#5e748d;margin-top:4px}
.source{display:inline;color:var(--blue);font-size:12px}
.source+small{display:inline;text-wrap:pretty}
.source+small:before{content:' · '}
.matches{padding:10px 25px 0;justify-content:space-between;font-size:13px;color:#5b7088;min-height:34px}
.matches div{gap:8px}
.matches button{width:28px;height:26px}
.matches button:disabled{opacity:.32}
.matches button:first-child svg{transform:rotate(180deg)}
.no-match{grid-column:1/-1;grid-row:span 2;display:grid;place-content:center;justify-items:center;gap:9px;color:#657a92;font-size:13px}
.no-match strong{color:var(--navy)}
.all-apps .no-match button{color:var(--blue);padding:6px 10px}
@media(max-width:940px){
  .all-apps{top:65px}
}
@media(max-width:790px){
  .browse{grid-template-columns:144px minmax(0,1fr)}
  .all-apps nav button{padding:0 9px;gap:7px}
  .destinations{padding:12px;gap:4px}
  section a{padding:10px 7px;gap:8px}
  strong{font-size:14px}
  .symbol{width:34px;height:34px;border-radius:9px}
}
@media(max-width:700px){
  .all-apps{inset:12px 3% auto;border-radius:13px}
  .menu-body{max-height:calc(100dvh - 26px)}
  header{flex-wrap:wrap;padding:10px 14px 13px;gap:9px 12px;border:0}
  h2{font-size:17px}
  .role{padding-left:12px}
  .dismiss{margin-left:auto}
  .lookup{order:3;flex:1 0 100%;max-width:none}
  .lookup input{font-size:16px}
  .lookup input::placeholder{font-size:13px}
  .browse{display:flex;flex-direction:column}
  nav{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;padding:8px 12px;flex-shrink:0}
  .all-apps nav button{justify-content:center;font-size:13px;padding:0;gap:4px;min-height:36px}
  nav .split{margin-top:0}
  nav .split::before,nav button svg:last-child,.campus-menu svg:last-child{display:none}
  .destinations{grid-template-columns:1fr;grid-auto-rows:auto;gap:0;padding:7px 10px}
  section a{padding:11px 9px;gap:13px;border-radius:0}
  section a+a{border-top:1px solid #edf1f6}
  .symbol{width:37px;height:37px}
  small{margin-top:2px}
  .matches{padding:8px 15px 0}
  .no-match{padding:20px 0}
}
@media(max-width:365px){
  nav button svg,.campus-menu svg:last-child{display:none}
  .campus-menu{gap:2px;padding:7px 6px}
}
@media(max-width:700px) and (max-height:630px){
  section a{padding-block:6px}
  .symbol{width:32px;height:32px}
  nav{padding-block:5px}
  .all-apps nav button{min-height:33px}
}
@media(max-height:475px){
  .all-apps{top:6px}
  .menu-body{max-height:calc(100dvh - 15px)}
  header{padding-block:6px}
  .browse{overflow:auto;display:block}
  nav{display:grid;grid-template-columns:repeat(3,1fr);padding:5px}
  .all-apps nav button{justify-content:center;min-height:32px}
  nav .split{margin-top:0}
  nav .split::before,nav button svg:last-child{display:none}
}
</style>
