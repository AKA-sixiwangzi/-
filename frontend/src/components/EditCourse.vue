<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { api, session, ui, perform } from '../lib/api.js'
import { revisionFor } from '../lib/academy-catalog.js'

const props = defineProps({
  course: { type: Object, required: true },
  courses: { type: Array, required: true },
  from: { type: String, default: 'teaching' },
  primary: Boolean,
})
const router = useRouter()
const draft = computed(() => revisionFor(props.courses, props.course))
const target = computed(() => draft.value || props.course)
const edit = id => ({ path:'/creation', query:{edit:id, from:props.from} })
const style = computed(() => props.primary ? 'btn' : 'text-link')

async function start() {
  if (ui.busy) return
  await perform(async () => {
    const result = await api('/courses/' + props.course.id + '/revisions', 'POST', {})
    await router.push(edit(result.id))
  })
}
</script>

<template>
  <template v-if="session.mode==='demo' && course.owner_id === session.demoId">
    <RouterLink v-if="['DRAFT','REJECTED'].includes(target.status)" :class="style" :to="edit(target.id)">
      {{ target.revises || target.status==='REJECTED' ? '继续修改' : '编辑课程' }}
    </RouterLink>
    <RouterLink v-else-if="draft?.status==='PENDING'" class="text-link"
      :to="{path: '/' + from, query:{detail:draft.id}}">查看送审稿</RouterLink>
    <button v-else-if="course.status==='PUBLISHED'" :class="style" :disabled="!!ui.busy" @click="start">修改课程</button>
  </template>
</template>
