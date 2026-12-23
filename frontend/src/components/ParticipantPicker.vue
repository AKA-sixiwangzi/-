<script setup>
import { ref, computed, onMounted, onUnmounted, watch, useId } from 'vue'
import { api } from '../lib/api.js'
import { participantIndex, matchingParticipants, participantTree, toggleParticipants } from '../lib/participant-picker.js'
import Icon from './Icon.vue'

const props = defineProps({
  users: { type: Array, required: true },
  departments: Array,
  label: { type: String, default: '参训员工' },
  departmentId: [Number, String],
  positionId: [Number, String],
  initialOpen: Boolean,
})
const ids = defineModel({ type: Array, required: true })
const fallback = ref([]), open = ref(props.initialOpen), tree = ref(false)
const selectedOnly = ref(false), query = ref(''), root = ref(), search = ref(), list = ref()
const expanded = ref(new Set()), limit = ref(60)
const listId = useId()
const people = computed(() => participantIndex(props.users, props.departments ?? fallback.value))
const selected = computed(() => new Set(ids.value))
const choices = computed(() => people.value.filter(p => selected.value.has(p.id)))
const filtered = computed(() => selectedOnly.value
  ? matchingParticipants(choices.value, query.value)
  : matchingParticipants(people.value, query.value, props.departmentId, props.positionId))
const rows = computed(() => tree.value
  ? participantTree(filtered.value, expanded.value, selected.value)
  : filtered.value.map(user => ({ user, depth: 0 })))
const all = computed(() => filtered.value.length && filtered.value.every(u => selected.value.has(u.id)))
function toggle(values) { ids.value = toggleParticipants(ids.value, values) }
function expand(id) {
  if (expanded.value.has(id)) expanded.value.delete(id)
  else expanded.value.add(id)
}
function showSelected() {
  selectedOnly.value = !selectedOnly.value
  query.value = ''
  open.value = true
  tree.value = false
}
function close() { open.value = false }
function outside(e) {
  if (!props.initialOpen && !e.composedPath().includes(root.value)) close()
}
function escape(e) {
  if (open.value) {
    e.stopPropagation()
    e.preventDefault()
    search.value?.focus()
    close()
  }
}
watch([() => props.departmentId, () => props.positionId], () => {
  selectedOnly.value = false
  query.value = ''
  open.value = true
})
watch([query, tree, selectedOnly, () => props.departmentId, () => props.positionId], () => {
  limit.value = 60
  if (list.value) list.value.scrollTop = 0
})
onMounted(async () => {
  document.addEventListener('click', outside)
  if (!props.departments) {
    try { fallback.value = (await api('/organization')).departments }
    catch { /* Keep the scoped roster usable via name and department ID. */ }
  }
})
onUnmounted(() => document.removeEventListener('click', outside))
</script>
<template>
  <div ref="root" class="people" @keydown.esc="escape">
    <div class="people-line">
      <label class="people-query">
        <Icon name="search" :size="15" />
        <input ref="search" v-model="query" type="search" :aria-label="'搜索' + label"
          :aria-expanded="!!open" :aria-controls="listId" autocomplete="off"
          :placeholder="selectedOnly ? '搜索已选人员' : '姓名、工号、账号或部门'"
          @focus="open = true" @click="open = true" @input="open = true" @keydown.enter.prevent
          @keydown.down.prevent="open = true; $nextTick(() => list?.querySelector('input')?.focus())" />
        <Icon name="down" :size="14" />
      </label>
      <button type="button" class="people-tree" :aria-pressed="tree && open"
        @click="tree = !tree || !open; open = true; selectedOnly = false">
        <Icon :name="tree && open ? 'list' : 'building'" :size="15" />{{ tree && open ? '按人员' : '组织架构' }}
      </button>
    </div>
    <div v-if="open" class="people-panel">
      <div class="people-line controls">
        <span>匹配 {{ filtered.length }} 人</span>
        <button type="button" :disabled="!filtered.length" @click="toggle(filtered.map(u => u.id))">{{ all ? '取消全选' : '全选结果' }}</button>
        <button type="button" @click="close">收起</button>
      </div>
      <div :id="listId" ref="list" class="people-list choices" role="group" :aria-label="label">
        <p v-if="!rows.length">{{ selectedOnly ? '暂无匹配的已选人员' : '没有匹配的员工，请调整筛选。' }}</p>
        <div v-for="{user,node,depth} in rows.slice(0,limit)" :key="node ? 'dep' + node.id : user.id"
          :style="{ paddingInlineStart: Math.min(depth, 5) * 13 + 'px' }">
          <div v-if="node" class="department">
            <button type="button" :aria-expanded="expanded.has(node.id)" :aria-label="(expanded.has(node.id) ? '收起' : '展开') + node.name" @click="expand(node.id)">
              <Icon :name="expanded.has(node.id) ? 'down' : 'right'" :size="16" />
            </button>
            <label>
              <input type="checkbox" :checked="node.count === node.ids.length" :aria-label="'选择部门 ' + node.name"
                :indeterminate.prop="node.count > 0 && node.count < node.ids.length" @change="toggle(node.ids)" />
              <span>{{ node.name }}</span><small>{{ node.count }} / {{ node.ids.length }} 人</small>
            </label>
          </div>
          <label v-else class="person" :class="{ picked: selected.has(user.id) }">
            <input type="checkbox" :checked="selected.has(user.id)" :value="user.id" @change="toggle([user.id])" />
            <span>{{ user.name }} <em>{{ user.code }}</em></span><small>{{ user.department }}</small>
          </label>
        </div>
        <button v-if="rows.length > limit" type="button" class="more" @click="limit += 60">显示更多</button>
      </div>
    </div>
    <div class="people-line chosen">
      <span aria-live="polite">已选 <b>{{ ids.length }}</b> 人</span>
      <button type="button" :aria-pressed="selectedOnly" @click="showSelected">{{ selectedOnly ? '查看全部' : '只看已选' }}</button>
      <button v-if="ids.length" type="button" @click="ids = []">清空</button>
    </div>
    <div v-if="choices.length" class="tags">
      <button type="button" v-for="p in choices.slice(0,5)" :key="p.id" :aria-label="'移除' + p.name" :title="p.name+' · '+p.code+' · '+p.department" @click="toggle([p.id])">
        {{ p.name }} <Icon name="x" :size="12" />
      </button>
      <button v-if="choices.length > 5" type="button" @click="selectedOnly = true;tree = false;query = '';open = true">另 {{ choices.length - 5 }} 人</button>
    </div>
  </div>
</template>
<style scoped>
.people { min-width:0; font-size:13px; color:#304e71; }
.people button { background:transparent; font-size:12px; color:var(--blue); padding:3px; }
.people button:hover { background:#eef5ff; border-radius:5px; }
.people-line,.people-query,.people-tree,.person,.department,.department label,.tags,.tags button { display:flex; align-items:center; gap:8px; }
.people-query { flex:1; min-width:0; color:#6382a5; border:1px solid #d9e3ef; border-radius:7px; background:white; padding:0 9px; }
.people-query:focus-within { box-shadow:0 0 0 2px #c5dcfa; }
.people .people-query input { width:100%; border:0; outline:none; padding:9px 0; font-size:13px; }
.people .people-tree { border:1px solid #cbdaee; border-radius:7px; background:#f6faff; height:36px; padding:0 10px; white-space:nowrap; gap:5px; }
.people .people-tree[aria-pressed=true] { background:#eaf3ff; border-color:#98b9e8; }
.people-panel { background:white; border:1px solid #d9e3ef; border-radius:8px; margin-top:5px; padding:5px; box-shadow:0 3px 10px #0c346008; }
.people-line span { margin-right:auto; }
.controls,.chosen { flex-wrap:wrap; font-size:12px; color:#53708f; }
.controls { padding:0 4px 5px; border-bottom:1px solid #e5ecf5; }
.people-list { max-height:176px; overflow:auto; padding-top:3px; }
.people-list p { font-size:12px; color:#607892; padding:18px 8px; text-align:center; margin:0; }
.person,.department label { padding:8px 7px; cursor:pointer; border-radius:5px; overflow-wrap:anywhere; }
.person:hover,.department:hover { background:#f6f9ff; }
.picked { background:#edf5ff; color:var(--blue); }
.people input[type=checkbox] { flex:0 0 auto; width:15px; height:15px; margin:0; padding:0; }
.people small,.people em { font-size:12px; font-style:normal; color:#617892; }
.people small { margin-left:auto; text-align:right; }
.department { gap:0; }
.department label { flex:1; }
.department button { display:flex; padding:5px; }
.chosen { margin-top:7px; }
.chosen b { color:var(--blue); }
.tags { flex-wrap:wrap; gap:5px; margin-top:5px; }
.tags button { background:#eaf3ff; border-radius:5px; gap:5px; padding:4px 8px; overflow-wrap:anywhere; max-width:100%; }
.tags button:hover { background:#d8e8ff; }
.more { width:100%; }
@media (max-width:500px) {
  .people-line { gap:5px; }
  .people .people-tree { padding:0 6px; }
  .people-query { gap:4px; padding:0 6px; }
}
</style>
