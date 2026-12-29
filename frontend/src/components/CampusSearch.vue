<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { findFunctions } from '../lib/academy-navigation.js'
import Icon from './Icon.vue'

const props = defineProps({ groups: Array })
const router = useRouter(), route = useRoute()
const box = ref(null), input = ref(null), trigger = ref(null)
const query = ref(''), open = ref(false)
const keyword = computed(() => query.value.trim())
const results = computed(() => findFunctions(props.groups, keyword.value))
const catalog = computed(() => ({ path: '/courses', query: keyword.value ? {q: keyword.value} : {} }))

function close() {
  open.value = false
}
async function reveal() {
  open.value = true
  await nextTick()
  input.value.focus()
}
function dismiss() {
  close()
  if (trigger.value.offsetWidth) trigger.value.focus()
  else input.value.blur()
}
function keyboard(event) {
  if (event.isComposing) return
  event.preventDefault()
  // Keep free-text searches (e.g. a lecturer name) in the course catalogue.
  const target = results.value.length === 1 ? results.value[0].to : catalog.value
  dismiss()
  router.push(target)
}
function outside(event) {
  if (!box.value?.contains(event.target)) close()
}
watch(() => route.fullPath, () => {
  close()
  query.value = route.path === '/courses' ? String(route.query.q || '') : ''
}, {immediate:true})
onMounted(() => document.addEventListener('pointerdown', outside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside))
</script>

<template>
  <div ref="box" class="campus-search" role="search" @keydown.esc.stop.prevent="dismiss"
    @focusout="e => { if (e.relatedTarget && !box.contains(e.relatedTarget)) close() }">
    <button ref="trigger" class="icon-btn search-toggle" aria-label="打开搜索" :aria-expanded="open"
      @click="open ? dismiss() : reveal()"><Icon name="search" :size="19"/></button>
    <div class="search-box" :class="{open}">
      <div class="campus-query">
        <input ref="input" v-model="query" aria-label="搜索课程、讲师或功能" placeholder="课程、讲师、功能" autocomplete="off"
          @focus="open = true" @input="open = true" @click="open = true"
          @keydown.enter="keyboard" @keydown.down.prevent="box.querySelector('a')?.focus()"/>
        <button aria-label="搜索课程和讲师" @click="router.push(catalog); dismiss()"><Icon name="search" :size="17"/></button>
      </div>
      <div class="suggestions" v-if="open && keyword">
        <RouterLink :to="catalog" @click="close">
          <Icon name="search" :size="16"/><span>在课程和讲师中搜索“{{ keyword }}”</span>
        </RouterLink>
        <div v-if="results.length" class="caption">功能入口 · {{ results.length }}</div>
        <RouterLink v-for="r in results" :key="r.to" :to="r.to" @click="close">
          <Icon :name="r.icon" :size="17"/><span>{{ r.label }}</span><small>{{ r.hint }}</small>
        </RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.campus-search{position:relative;min-width:33px;max-width:210px;flex:1;container: lookup / inline-size}
.search-toggle{display:none;margin-left:auto}
.campus-query{display:flex;align-items:center;background:#f3f6fa;border:1px solid #e5ecf5;border-radius:22px;width:100%}
.campus-query:focus-within{background:#fff;border-color:#81a8d8;box-shadow:0 0 0 3px #eef4ff}
.campus-query input,.campus-query button{border:0;background:transparent;font-size:13px;color:var(--navy)}
.campus-query input{outline:0;width:100%;min-width:0;padding:10px 0 10px 13px}
.campus-query input::placeholder{color:#667d98}
.campus-query button{display:flex;align-items:center;padding:9px 11px 9px 6px;color:var(--blue)}
.suggestions{position:absolute;right:0;top:calc(100% + 10px);width:min(395px,90vw);border-radius:12px;background:white;border:1px solid #dae5f2;box-shadow:0 12px 30px #00274c20;padding:7px;max-height:min(410px,55dvh);overflow:auto;white-space:normal;z-index:8}
.suggestions a{display:flex;align-items:center;padding:11px 9px;color:var(--navy);gap:8px;border-radius:7px;font-size:13px}
.suggestions a:hover,.suggestions a:focus-visible{color:var(--blue);background:#eef5ff;outline-offset:-2px}
.suggestions svg{flex-shrink:0;color:var(--blue)}
.suggestions span{overflow-wrap:anywhere}
.suggestions small,.caption{color:#637991;font-size:12px}
.suggestions small{margin-left:auto;max-width:53%}
.caption{border-top:1px solid var(--line);margin:4px 9px 0;padding-top:8px}
@container lookup (max-width:165px){
  .campus-query input{font-size:12px;padding-left:9px}
}
@container lookup (max-width:143px){
  .search-toggle{display:flex;color:var(--navy)}
  .search-box{display:none}
  .search-box.open{position:absolute;top:calc(100% + 10px);right:0;display:block;width:min(395px,94vw);background:white;border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 25px #00274c22;padding:12px;z-index:8}
  .campus-query{width:100%}
  .campus-query input{font-size:16px}
  .suggestions{position:static;padding:6px 0 0;width:auto;border:0;box-shadow:none}
}
@media(max-width:740px){
  .campus-search{flex:none}
  .search-box.open{position:fixed;top:54px;right:3vw}
}
</style>
