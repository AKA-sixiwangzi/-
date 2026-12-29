<script setup>
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, perform, session } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import { useInbox } from '../lib/inbox.js'
import { dateText } from '../lib/rules.js'
import Icon from '../components/Icon.vue'
import LoadState from '../components/LoadState.vue'
import Empty from '../components/Empty.vue'

const router = useRouter(), route = useRoute()
const local = session.mode === 'demo'
const { tasks, notices, unread, markRead } = useInbox()
const remote = ref([])
const { loading, error, reload } = useLoad(async () => {
  if (!local) remote.value = await api('/notifications')
})
const tab = ref(local && route.query.tab !== 'notices' ? 'tasks' : 'notices')
const group = ref('全部'), query = ref('')
const rows = computed(() => local ? notices.value : remote.value)
const count = computed(() => rows.value.filter(n => !n.read_at).length)
const groups = computed(() => ['全部', ...new Set(tasks.value.map(t => t.group))])
const matches = (a, b) => (a + ' ' + (b || '')).toLowerCase().includes(query.value.trim().toLowerCase())
const pending = computed(() => tasks.value.filter(t => (group.value==='全部' || t.group===group.value) && matches(t.title,t.text)))
const history = computed(() => rows.value.filter(n => (tab.value !== 'unread' || !n.read_at) && matches(n.title,n.body)))
const icons = {审批:'shield',学习:'book',考试:'exam',作业:'file',教学:'teach',管理:'route',预警:'warning',创作:'plus'}
function change(next) {
  tab.value = next
  query.value = ''
  group.value = '全部'
}
function read(n, link) {
  perform(async () => {
    if (n) await markRead(n)
    if (link) await router.push(link)
    else if (!local) await reload()
  })
}
function openTask(t) {
  read(unread.value.find(n => n.link === t.link), t.link)
}
</script>
<template>
  <div class="page-heading">
    <div><p class="eyebrow">NOTIFICATIONS</p><h1>{{ local ? '提醒中心' : '消息中心' }}</h1>
      <p v-if="local">点击待办直接处理。通知读过后仍可回看，待办会在处理完成后移除。</p>
    </div>
    <div class="search-input"><Icon name="search" :size="16"/><input v-model="query" type="search" aria-label="搜索提醒" placeholder="搜索任务、人员或课程"/></div>
  </div>
  <LoadState :loading="loading" :error="error" @retry="reload">
    <div class="tabs page-tabs">
      <button v-if="local" :class="{active:tab==='tasks'}" @click="change('tasks')">我的待办 {{tasks.length}}</button>
      <button :class="{active:tab==='notices'}" @click="change('notices')">通知中心 {{rows.length}}</button>
      <button :class="{active:tab==='unread'}" @click="change('unread')">未读 {{count}}</button>
    </div>
    <section class="panel inbox" v-if="tab==='tasks'">
      <nav aria-label="待办分类">
        <button v-for="g of groups" :key="g" :aria-pressed="group===g" @click="group=g">{{g}}</button>
      </nav>
      <button class="line task" v-for="(t,i) of pending" :key="t.link+i" @click="openTask(t)">
        <i><Icon :name="icons[t.group]" :size="19"/></i>
        <span class="body"><strong>{{t.title}}</strong><span>{{t.text}}</span></span>
        <small v-if="t.date">{{ dateText(t.date) }}</small>
        <Icon name="right" :size="17"/>
      </button>
      <Empty v-if="!pending.length" :title="tasks.length?'没有匹配的待办':'当前没有待办'" text="新事项将在这里显示。"/>
    </section>
    <section v-else-if="history.length" class="panel inbox">
      <article v-for="n of history" :key="n.id" class="line" :class="{unread:!n.read_at}">
        <button class="task" :title="local?'打开对应事项':'标为已读'" @click="read(n,n.link)">
          <i><Icon name="bell" :size="19"/></i>
          <span class="body"><strong>{{n.title}}</strong><span>{{n.body}}</span><small>{{dateText(n.created_at)}}</small></span>
          <Icon v-if="n.link" name="right" :size="17"/>
        </button>
        <button v-if="!n.read_at" class="text-link" @click="read(n)">标为已读</button>
        <small v-else>已读</small>
      </article>
    </section>
    <Empty v-else title="暂无匹配的通知" text="可查看全部通知或更换搜索关键词。"/>
  </LoadState>
</template>
<style scoped>
.inbox{padding-block:10px}
nav,.task,.line{display:flex;align-items:center;gap:16px}
nav{flex-wrap:wrap;padding:12px 0;gap:6px}
nav button{padding:7px 17px;background:#f3f6fb;font-size:13px;border-radius:18px;color:#547292}
nav [aria-pressed=true]{background:var(--blue);color:white}
.line+.line,nav+.line{border-top:1px solid var(--line)}
.line .text-link,.line small{flex:none}
.task{background:none;width:100%;min-width:0;text-align:left;padding:17px 6px;color:var(--navy)}
.task:hover{background:#f7faff}
.task i{position:relative;display:grid;place-items:center;flex:none;color:var(--blue);width:38px;height:38px;border-radius:12px;background:#eef5ff}
.unread i:before{position:absolute;content:'';border-radius:50%;width:9px;height:9px;right:0;top:0;background:#ffba08}
.body{flex:1;overflow-wrap:anywhere;line-height:1.7}
.body span,small{display:block;color:#5d7492;margin-top:3px;font-size:13px}
small{font-size:12px}
@media(max-width:600px){.task,.line{gap:8px}.task i{display:none}.line.task{flex-wrap:wrap}.task small{font-size:11px}.page-heading .search-input{max-width:100%}}
</style>
