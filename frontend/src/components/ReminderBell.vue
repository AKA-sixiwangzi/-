<script setup>
import { computed, ref, watch, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useInbox } from '../lib/inbox.js'
import { perform, session } from '../lib/api.js'
import Icon from './Icon.vue'

const route = useRoute()
const { tasks, unread, markRead } = useInbox()
const reminder = ref(null), seen = new Set()
let timer
function dismiss() {
  clearTimeout(timer)
  reminder.value = null
}
const requests = computed(() => {
  if (!session.me?.roles?.includes('ADMIN')) return []
  return unread.value.filter(n => /^\/needs\?handle=/.test(n.link) && tasks.value.some(t => t.link === n.link))
})
watch([requests, () => session.demoId, () => route.path], ([pending, uid, path]) => {
  if (path === '/messages' || path === '/needs' || path === '/learning-requests') return dismiss()
  const next = pending[0]
  if (!next) return dismiss()
  const key = [uid, next.id, next.created_at].join('/')
  if (seen.has(key)) return
  seen.add(key)
  dismiss()
  reminder.value = next
  timer = setTimeout(dismiss, 12000)
}, { immediate: true })
onUnmounted(dismiss)
function open() {
  const n = reminder.value
  dismiss()
  if (n) perform(() => markRead(n))
}
</script>
<template>
  <div class="bell">
    <RouterLink to="/messages" class="icon-btn notification-btn" aria-label="提醒中心"
      :title="tasks.length + ' 项待办，' + unread.length + ' 条未读通知'">
      <Icon name="bell"/>
      <b v-if="tasks.length || unread.length">{{ (tasks.length || unread.length) > 99 ? '99+' : tasks.length || unread.length }}</b>
    </RouterLink>
    <aside v-if="reminder" role="status" aria-live="polite" class="callout">
      <button class="icon-btn" aria-label="关闭提醒" @click="dismiss"><Icon name="x" :size="16"/></button>
      <strong>{{ reminder.title }}</strong><p>{{ reminder.body }}</p>
      <RouterLink class="text-link" :to="reminder.link" @click="open">立即受理 <Icon name="right" :size="14"/></RouterLink>
      <RouterLink v-if="requests.length>1" class="text-link" to="/messages" @click="dismiss">查看全部 {{ requests.length }} 条</RouterLink>
    </aside>
  </div>
</template>
<style scoped>
.bell{position:relative;display:flex;flex-shrink:0}
.notification-btn b{background:var(--yellow);position:absolute;right:-3px;top:-4px;padding:1px 4px;line-height:16px;border-radius:12px;min-width:18px;font-size:10px;color:var(--navy)}
.callout{position:absolute;z-index:5;top:calc(100% + 10px);right:0;background:white;border:1px solid var(--line);border-top:3px solid var(--yellow);border-radius:10px;box-shadow:0 10px 34px #0a326320;width:294px;padding:17px;text-align:left;white-space:normal;overflow-wrap:anywhere}
.callout .icon-btn{position:absolute;top:5px;right:5px}
.callout p{color:#526987;font-size:13px;margin:9px 0;line-height:1.65}
.callout a{margin-right:10px}
@media(max-width:740px){.callout{position:fixed;right:12px;top:105px;width:min(320px,94vw)}}
</style>
