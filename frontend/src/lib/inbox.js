import { computed, ref, onUnmounted } from 'vue'
import { api, demo, demoRevision, session } from './api.js'
import { pendingTasks, notificationLink } from './reminders.js'

export function useInbox() {
  const now = ref(Date.now())
  const timer = setInterval(() => { now.value = Date.now() }, 60000)
  onUnmounted(() => clearInterval(timer))
  const snapshot = computed(() => {
    void demoRevision.value
    return session.mode === 'demo' ? demo.read() : null
  })
  const tasks = computed(() => snapshot.value ? pendingTasks(snapshot.value, session.demoId, now.value) : [])
  const notices = computed(() => (snapshot.value?.notifications || [])
    .filter(n => n.user_id === session.demoId).reverse().map(n => ({...n, link: notificationLink(n)})))
  const unread = computed(() => notices.value.filter(n => !n.read_at))
  async function markRead(n) {
    if (!n.read_at) await api('/notifications/' + n.id + '/read', 'POST')
  }
  return { tasks, notices, unread, markRead }
}
