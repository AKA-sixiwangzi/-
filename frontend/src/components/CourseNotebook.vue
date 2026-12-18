<script setup>
import { computed, ref, onMounted, onUnmounted, watch } from 'vue'
import { session, demo, toast } from '../lib/api.js'
import { readRoom, updateRoom } from '../lib/study-room.js'
import { dateText } from '../lib/rules.js'
import Icon from './Icon.vue'

const props = defineProps({
  courseId: Number,
  lesson: Object,
  lessons: Array,
  getTime: Function,
  section: String,
})
const emit = defineEmits(['jump'])
const notes = ref([]), posts = ref([]), error = ref('')
const draft = ref(''), topic = ref(''), replying = ref(null), reply = ref('')
const editing = ref(null), revised = ref('')
const lessonFor = (note) => props.lessons.find((item) => item.id === note.lesson_id)
function stamp(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map((v) => String(v).padStart(2, '0')).join(':')
}
const personal = computed(() => props.section === 'notes')
function refresh() {
  try {
    const room = readRoom(demo.read(), session.demoId, props.courseId)
    notes.value = room.notes
    posts.value = room.posts
    error.value = ''
  } catch (e) {
    notes.value = []
    posts.value = []
    error.value = e.message
  }
}
onMounted(() => {
  refresh()
  window.addEventListener('storage', refresh)
})
onUnmounted(() => window.removeEventListener('storage', refresh))
watch(() => props.section, refresh)
function save(item) {
  try {
    const state = demo.read()
    updateRoom(state, session.demoId, props.courseId, item)
    demo.save(state)
    refresh()
    return true
  } catch (e) {
    toast(e.message, 'error')
    refresh()
    return false
  }
}
function submit() {
  if (personal.value) {
    if (save({ kind: 'note', text: draft.value, lessonId: props.lesson?.id, seconds: props.getTime() }))
      draft.value = ''
  } else if (save({ kind: 'post', text: topic.value })) topic.value = ''
}
function remove(note) {
  if (window.confirm('确定删除这条个人笔记吗？')) save({ kind: 'remove', id: note.id })
}
</script>
<template>
  <p v-if="error" class="notice">{{ error }}</p>
  <div v-else class="writing">
    <div class="writing-caption">
      <Icon :name="personal ? 'lock' : 'users'" :size="15" />
      <span>{{ personal ? '个人笔记仅本人可见' : '本课程学员可在同一浏览器内交流，请勿发布试题或内部敏感信息。' }}</span>
    </div>
    <form @submit.prevent="submit">
      <textarea v-if="personal" v-model="draft" aria-label="写笔记" maxlength="2000" required placeholder="记下要点、疑问或行动清单…" />
      <textarea v-else v-model="topic" aria-label="发起讨论" maxlength="2000" required placeholder="你在工作中是怎样运用这节课的？" />
      <div class="writing-row">
        <small>{{ personal ? (lesson ? '保存时标记当前视频位置，点击时间可回看。' : '笔记保存在本课程下。') : '共 ' + posts.length + ' 个话题' }}</small>
        <button class="btn small" :disabled="!(personal ? draft : topic).trim()">
          <Icon :name="personal ? 'bookmark' : 'send'" :size="15" />{{ personal ? '保存笔记' : '发布讨论' }}
        </button>
      </div>
    </form>
    <template v-if="personal">
      <article v-for="note in notes" :key="note.id" class="entry">
        <div class="writing-row">
          <button v-if="lessonFor(note)" class="time-link" @click="emit('jump', lessonFor(note), note.seconds)">
            <Icon name="play" :size="13" />{{ stamp(note.seconds) }} · {{ lessonFor(note).title }}
          </button>
          <strong v-else>课程笔记</strong>
          <small>{{ dateText(note.updated_at || note.created_at) }}</small>
        </div>
        <form v-if="editing === note.id" @submit.prevent="save({ kind: 'edit', id: note.id, text: revised }) && (editing = null)">
          <textarea aria-label="编辑笔记" maxlength="2000" v-model="revised" required />
          <div class="writing-row">
            <button type="button" class="text-link" @click="editing = null">取消</button>
            <button class="btn small" :disabled="!revised.trim()">保存修改</button>
          </div>
        </form>
        <template v-else>
          <p>{{ note.text }}</p>
          <div class="btn-row">
            <button class="text-link" @click="editing = note.id; revised = note.text">编辑</button>
            <button class="text-link" @click="remove(note)">删除</button>
          </div>
        </template>
      </article>
    </template>
    <template v-else>
      <article v-for="post in posts" :key="post.id" class="entry">
        <div class="writing-row">
          <strong>{{ post.author }}{{ post.user_id === session.demoId ? '（我）' : '' }}</strong>
          <small>{{ dateText(post.created_at) }}</small>
        </div>
        <p>{{ post.text }}</p>
        <div v-for="(r, i) in post.replies" :key="i" class="reply">
          <div class="writing-row">
            <strong>{{ r.author }}</strong><small>{{ dateText(r.created_at) }}</small>
          </div>
          <p>{{ r.text }}</p>
        </div>
        <form v-if="replying === post.id" @submit.prevent="save({ kind: 'reply', id: post.id, text: reply }) && (replying = null)">
          <textarea v-model="reply" aria-label="回复内容" maxlength="2000" required :placeholder="'回复 ' + post.author" />
          <div class="writing-row">
            <button type="button" class="text-link" @click="replying = null">取消</button>
            <button class="btn small" :disabled="!reply.trim()">发送回复</button>
          </div>
        </form>
        <button class="text-link" v-else @click="replying = post.id; reply = ''">回复 · {{ post.replies.length }}</button>
      </article>
    </template>
  </div>
</template>
<style scoped>
.writing { font-size:13px; color:#203e5f; line-height:1.8; overflow-wrap:anywhere; }
.writing-row,.writing-caption,.time-link { display:flex; align-items:center; gap:8px; }
.writing-row { justify-content:space-between; flex-wrap:wrap; }
.writing-caption,.writing small { font-size:12px; color:#5a718b; }
.writing textarea { display:block; margin:14px 0; width:100%; }
.writing strong { color:#00274c; }
.entry { margin-top:20px; padding-top:20px; border-top:1px solid #e9eef5; }
.time-link { background:#eef5ff; color:#003f98; padding:6px 10px; font-size:12px; border-radius:6px; text-align:left; }
.entry p { white-space:pre-wrap; margin:10px 0; }
.reply { background:#f5f8fd; margin:8px 0; padding:12px; border-radius:8px; }
.reply p { margin-bottom:0; }
</style>
