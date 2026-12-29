<script setup>
import { ref, computed } from 'vue'
import { api, demo, perform, ui, toast } from '../lib/api.js'
import { categories } from '../lib/categories.js'
import Icon from '../components/Icon.vue'
import Empty from '../components/Empty.vue'
const state = ref(demo.read()), name = ref(''), query = ref('')
const rows = computed(() => categories(state.value)
  .filter(label => label.toLowerCase().includes(query.value.trim().toLowerCase()))
  .map(label => {
    const courses = state.value.courses.filter(c => c.category === label)
    return { label, online: courses.filter(c => c.status === 'PUBLISHED').length, total: courses.length }
  }))
async function add() {
  await perform(async () => {
    const label = await api('/admin/categories', 'POST', {name:name.value})
    state.value = demo.read()
    query.value = name.value = ''
    toast('分类“' + label + '”已创建，可在课程创作时选择')
  })
}
</script>
<template>
  <div class="page-heading">
    <div><p class="eyebrow">COURSE CATEGORIES</p><h1>课程分类管理</h1>
      <p>新分类可在课程创作和新课需求中使用。课程中心只展示学员有权学习的课程所属分类。</p>
    </div>
    <RouterLink class="btn outline" to="/archive">全部课程与版本 <Icon name="right" :size="16"/></RouterLink>
  </div>
  <section class="panel">
    <form @submit.prevent="add">
      <label class="field"><span>新分类名称</span>
        <input v-model.trim="name" maxlength="40" placeholder="例如，设备运维" required/>
      </label>
      <button class="btn" :disabled="!name || ui.busy"><Icon name="plus" :size="16"/>新建分类</button>
    </form>
    <header class="panel-head">
      <h2>课程分类 · {{ rows.length }}</h2>
      <div class="search-input"><Icon name="search" :size="16"/><input type="search" aria-label="搜索分类" v-model="query" placeholder="搜索分类"/></div>
    </header>
    <div v-if="rows.length" class="table-wrap">
      <table><thead><tr><th>分类名称</th><th>已发布</th><th>全部版本</th><th>操作</th></tr></thead>
        <tbody><tr v-for="row of rows" :key="row.label">
          <td><strong>{{ row.label }}</strong></td><td>{{ row.online }}</td><td>{{ row.total }}</td>
          <td><RouterLink class="text-link" :to="{ path:'/archive', query:{category:row.label} }">查看课程</RouterLink></td>
        </tr></tbody>
      </table>
    </div>
    <Empty v-else title="没有匹配的分类" text="试试其他关键词。"/>
  </section>
</template>
<style scoped>
form{display:flex;align-items:flex-end;gap:12px;margin-bottom:24px;max-width:580px}
.field{flex:1;min-width:0}
.panel-head{flex-wrap:wrap;gap:12px}
td{overflow-wrap:anywhere}
</style>
