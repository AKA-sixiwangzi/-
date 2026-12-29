<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'
import { departmentScopeLabel, isAllDepartments } from '../lib/department-scope.js'
import Icon from './Icon.vue'
const props = defineProps({
  paths: Array, departments: Array, active: Number, manage: Boolean,
})
const emit = defineEmits(['choose','empty'])
const search = ref(''), status = ref(''), department = ref(null), page = ref(1)
const width = ref(window.innerWidth)
const syncWidth = () => { width.value = window.innerWidth }
window.addEventListener('resize', syncWidth)
onUnmounted(() => window.removeEventListener('resize', syncWidth))
const pageSize = computed(() => width.value <= 500 ? 2 : width.value <= 920 ? 4 : 6)
const filtered = computed(() => {
  const words = search.value.trim().toLowerCase().split(/\s+/)
  return props.paths.filter(p =>
    (!status.value || Boolean(p.published) === (status.value === 'published')) &&
    (!department.value || isAllDepartments(p) || p.department_ids?.includes(department.value)) &&
    words.every(word => p.title.toLowerCase().includes(word)))
})
const pages = computed(() => Math.ceil(filtered.value.length / pageSize.value))
const visible = computed(() => filtered.value.slice((page.value-1)*pageSize.value, page.value*pageSize.value))
function go(n) {
  page.value = n
  if (visible.value.length) emit('choose',visible.value[0].id)
}
function clear() {
  search.value = status.value = ''
  department.value = null
}
watch([filtered, pageSize], ([list, size]) => {
  const index = list.findIndex(p => p.id === props.active)
  page.value = index < 0 ? 1 : Math.floor(index/size)+1
  if (index < 0 && list.length) emit('choose',list[0].id)
  emit('empty', !list.length)
}, { immediate: true })
</script>
<template>
  <aside class="panel directory" aria-label="路线列表">
    <header><h2>路线列表</h2><span>共 {{ filtered.length }} 条</span></header>
    <label class="search-input"><Icon name="search" :size="16"/>
      <input type="search" aria-label="搜索路线" v-model="search" placeholder="搜索路线名称"/>
    </label>
    <div v-if="manage" class="filters">
      <select aria-label="按路线状态筛选" v-model="status">
        <option value="">全部状态</option>
        <option value="draft">草稿</option>
        <option value="published">已发布</option>
      </select>
      <select aria-label="按适用部门筛选" v-model="department">
        <option :value="null">全部部门</option>
        <option v-for="d of departments" :key="d.id" :value="d.id">{{d.name}}</option>
      </select>
    </div>
    <div class="summary" v-if="department || search || status">
      <button class="text-link" @click="clear">清除筛选</button>
    </div>
    <div class="choices">
      <button v-for="p of visible" :key="p.id" :aria-pressed="p.id===active" @click="emit('choose',p.id)">
        <span class="title" :title="p.title">{{p.title}}</span>
        <small><b v-if="manage" :class="{draft:!p.published}">{{ p.published?'已发布':'草稿' }}</b>
          <span>{{departmentScopeLabel(p,departments)}}</span>
        </small>
      </button>
    </div>
    <footer v-if="pages>1">
      <button class="btn white small" :disabled="page<=1" @click="go(page-1)">上一页</button>
      {{page}} / {{pages}}
      <button class="btn white small" :disabled="page>=pages" @click="go(page+1)">下一页</button>
    </footer>
  </aside>
</template>
<style scoped>
.directory{padding:18px;align-self:start;font-size:12px;display:grid;grid-template-columns:minmax(0,1fr);gap:13px}
header,footer,.filters,.summary{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#657e9b}
header h2 {font-size:16px;color:var(--navy)}
.summary{justify-content:flex-end}
.filters select{flex:1;min-width:0;padding:8px 5px}
.search-input input{width:100%;padding-left:0;font-size:12px}
.search-input:focus-within{outline:2px solid #b6d0ff}
.choices{display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
.choices button{display:grid;grid-template-columns:minmax(0,1fr);text-align:left;color:var(--navy);background:#f8fafd;border-radius:7px;border:1px solid transparent;padding:12px;font-size:13px;line-height:1.6;gap:4px}
.choices button:hover{border-color:#9bb7df}
.choices button[aria-pressed=true]{color:var(--blue);background:#eef4ff;border-color:#91b2e2;box-shadow:inset 3px 0 var(--blue)}
.title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-weight:600;overflow-wrap:anywhere}
small{display:flex;align-items:center;gap:8px;color:#617b9a;font-size:11px}
small span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
small b{flex:none;color:#197355;font-weight:500}
small .draft{color:#8a6100}
@media(max-width:920px){
  .choices{grid-template-columns:repeat(2,minmax(0,1fr));}
  .choices button{padding:9px}
}
@media(max-width:500px){
  .directory{padding:14px}
  .choices{grid-template-columns:minmax(0,1fr)}
  .title{-webkit-line-clamp:1}
}
</style>
