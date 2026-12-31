<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, session, ui, perform } from '../lib/api.js'
import { revision, revisionFor } from '../lib/academy-catalog.js'
import Modal from './Modal.vue'

const props = defineProps({
  course: { type: Object, required: true },
  courses: { type: Array, required: true },
  from: { type: String, default: 'teaching' },
  primary: Boolean,
})
const router = useRouter()
const show = ref(false), reason = ref('')
const draft = computed(() => revisionFor(props.courses, props.course))
const target = computed(() => draft.value || props.course)
const edit = id => ({ path:'/creation', query:{edit:id, from:props.from} })
const style = computed(() => props.primary ? 'btn' : 'text-link')

async function start() {
  await perform(async () => {
    const result = await api('/courses/' + props.course.id + '/revisions', 'POST', {reason:reason.value.trim()})
    show.value = false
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
    <button v-else-if="course.status==='PUBLISHED'" :class="style" @click="show=true">修改课程</button>
    <Modal v-if="show" title="修改课程" @close="show=false">
      <form @submit.prevent="start">
        <h3>{{ course.title }}</h3>
        <p class="notice section-spacer">将从当前 V{{ revision(course) }} 复制一份 V{{ revision(course)+1 }} 草稿。学员继续学习当前版本，组织发展部审核通过后才会更新。</p>
        <label class="field section-spacer">
          <span>修改说明</span>
          <textarea v-model="reason" required rows="4" maxlength="500" placeholder="例如，更新巡检步骤并替换第二节视频"></textarea>
        </label>
        <footer class="form-actions">
          <button type="button" class="btn white" @click="show=false">取消</button>
          <button class="btn" :disabled="!!ui.busy || !reason.trim()">开始修改</button>
        </footer>
      </form>
    </Modal>
  </template>
</template>
