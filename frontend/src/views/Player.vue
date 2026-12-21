<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { useRoute, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { api, demo, media, resource, session, perform, toast, ui } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import { sampleLesson } from '../lib/course-videos.js'
function lessonMedia(lesson) {
  if (session.mode === 'demo' && lesson.video_asset_id === 'demo-video') {
    const url = sampleLesson(lesson.sample_id ?? lesson.id)
    if (url) return url
  }
  return media(lesson.video_asset_id)
}
import { dateText } from '../lib/rules.js'
import CourseNotebook from '../components/CourseNotebook.vue'
import Status from '../components/Status.vue'
import Icon from '../components/Icon.vue'
import LoadState from '../components/LoadState.vue'
import Empty from '../components/Empty.vue'
const route = useRoute(),
  id = Number(route.params.id),
  detail = ref(null),
  progress = ref([]),
  learning = ref(null),
  materialPreviews = ref({}),
  materialErrors = ref({}),
  selected = ref(null),
  video = ref(),
  src = ref(''),
  playing = ref(false),
  buffering = ref(false),
  networkError = ref(''),
  preview = ref(false),
  tab = ref('materials'),
  tabsPanel = ref(null),
  optionalVideo = ref(null),
  replay = ref(null),
  exams = ref([]),
  examError = ref(''),
  instructor = ref(''),
  question = ref(''),
  answer = ref(null),
  asking = ref(false),
  work = ref({ assignments: [], submissions: [] }),
  submissions = ref({}),
  rating = ref(5),
  comment = ref('')
let sid = '',
  seq = 1,
  draining = null,
  outbox = [],
  heartbeat,
  refreshTicket,
  internalSeek = false,
  started = false,
  leaving = false
const total = computed(
    () => detail.value?.lessons.reduce((a, l) => a + l.duration_seconds, 0) || 1,
  ),
  covered = computed(() => progress.value.reduce((a, l) => a + l.covered_seconds, 0)),
  effective = computed(() => progress.value.reduce((a, l) => a + l.effective_seconds, 0)),
  videoPercent = computed(() => Math.min(100, Math.round((covered.value / total.value) * 100))),
  percent = computed(() => Math.min(100, Math.round(learning.value?.percent || 0))),
  materials = computed(
    () =>
      detail.value?.materials.map((m) => ({
        ...m,
        ...learning.value?.materials?.find((item) => item.id === m.id),
      })) || [],
  ),
  requiredCount = computed(() => materials.value.filter((m) => m.required).length)
function setReplayVideo(node) { optionalVideo.value = node }
const notebook = computed(() => !preview.value && session.mode === 'demo')
const tabs = computed(() => [
  ['materials', '课程资料'],
  ...(notebook.value ? [['notes', '学习笔记'], ['discussion', '课程讨论']] : []),
  ['homework', '课后作业'],
  ...(!preview.value ? [['exams', '课程考试']] : []),
  ['feedback', '学习评价'],
])
function duration(value) {
  const minutes = Math.floor(value / 60)
  const seconds = Math.round(value % 60)
  return (minutes ? minutes + ' 分 ' : '') + (seconds ? seconds + ' 秒' : '')
}
function currentPosition() {
  return video.value?.currentTime || 0
}
async function jump(lesson, seconds) {
  if (lesson.id !== selected.value?.id) await choose(lesson)
  await nextTick()
  if (!video.value || selected.value?.id !== lesson.id || !src.value) return
  const v = video.value
  // Use the usual video seeking events. Notes cannot grant credit for skipped intervals.
  const seekToNote = () => {
    if (v === video.value && selected.value?.id === lesson.id) v.currentTime = Math.min(seconds, v.duration)
  }
  v.pause()
  if (v.readyState) seekToNote()
  else v.addEventListener('loadedmetadata', seekToNote, { once: true })
  v.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
async function showMaterial(m) {
  tab.value = 'materials'
  await nextTick()
  document.getElementById('material-' + m.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
async function loadExams() {
  if (preview.value) return
  examError.value = ''
  try {
    exams.value = (await api('/exams')).filter((row) =>
      row.prerequisites.some((c) => Number(c.id) === id),
    )
  } catch (e) {
    examError.value = e.message
  }
}
const { loading, error, reload } = useLoad(async () => {
  detail.value = await api('/courses/' + id)
  progress.value = []
  learning.value = null
  preview.value = route.query.preview === '1'
  src.value = ''
  networkError.value = ''
  materialPreviews.value = {}
  materialErrors.value = {}
  try {
    progress.value = await api('/courses/' + id + '/progress')
  } catch (e) {
    if (e.status === 403 || e.status === 409) preview.value = true
    else throw e
  }
  learning.value = await api('/courses/' + id + '/learning-status')
  work.value = await api('/courses/' + id + '/coursework')
  if (session.mode === 'demo') {
    const owner = demo.read().users.find((u) => u.id === detail.value.course.owner_id)
    instructor.value = owner?.display_name || ''
  }
  const initial = route.query.tab === 'work' ? 'homework' : route.query.tab
  tab.value = tabs.value.some(([key]) => key === initial) ? initial : 'materials'
  selected.value =
    detail.value.lessons.find((l) => !progress.value.find((p) => p.id === l.id)?.completed) ||
    detail.value.lessons[0]
  if (selected.value) {
    try {
      src.value = await lessonMedia(selected.value)
    } catch (e) {
      networkError.value = e.message
    }
  }
})
watch(loading, async (value) => {
  if (!value && route.query.tab) {
    await nextTick()
    tabsPanel.value?.scrollIntoView({ block: 'start' })
  }
})
watch(tab, (value) => {
  if (value === 'exams') void loadExams()
  if (value !== 'materials') replay.value = null
})
watch(() => learning.value?.completed, () => {
  if (tab.value === 'exams') void loadExams()
})
async function refreshLearningStatus() {
  learning.value = await api('/courses/' + id + '/learning-status')
}
function flush() {
  if (!draining && sid && outbox.length) draining = drain().finally(() => { draining = null })
  return draining
}
async function drain() {
  while (outbox.length) {
    const entry = outbox[0]
    try {
      const r = await api('/learning/sessions/' + sid + '/events', 'POST', { ...entry, seq })
      seq++
      outbox.shift()
      if (entry.event === 'END') {
        sid = ''
        seq = 1
      }
      networkError.value = ''
      if (r?.lessons) {
        const completed = progress.value
          .filter((p) => p.completed)
          .map((p) => p.id)
          .join(',')
        progress.value = r.lessons
        if (
          completed !==
          r.lessons
            .filter((p) => p.completed)
            .map((p) => p.id)
            .join(',')
        )
          void refreshLearningStatus().catch((e) => toast(e.message, 'error'))
      }
    } catch (e) {
      networkError.value = e.message
      video.value?.pause()
      playing.value = false
      break
    }
  }
}
function report(event) {
  if (preview.value || !sid || outbox.some((entry) => entry.event === 'END')) return
  outbox.push({
    position: Math.max(0, video.value?.currentTime || 0),
    event,
    visible: document.visibilityState === 'visible',
    rate: video.value?.playbackRate || 1,
  })
  void flush()
}
async function onPlaying() {
  if (internalSeek || leaving) return
  optionalVideo.value?.pause()
  playing.value = true
  buffering.value = false
  if (preview.value) return
  try {
    if (!sid) {
      if (started) return
      started = true
      const r = await api('/lessons/' + selected.value.id + '/sessions', 'POST')
      if (r.conflict) throw new Error(r.message)
      sid = r.sessionId
      seq = r.nextSeq || 1
    }
    report('PLAY')
  } catch (e) {
    networkError.value = e.message
    video.value?.pause()
  } finally {
    started = false
  }
}
function pause() {
  playing.value = false
  if (!internalSeek) report('PAUSE')
}
function wait() {
  buffering.value = true
  report('PAUSE')
}
function seek() {
  if (internalSeek || preview.value) return
  report('SEEK')
  toast('拖动位置已记录，跳过的片段不计入有效进度。', 'info')
}
function seeked() {
  if (internalSeek) {
    internalSeek = false
    return
  }
  if (!video.value?.paused) report('PLAY')
}
function ended() {
  playing.value = false
  report('END')
}
async function closeSession() {
  video.value?.pause()
  optionalVideo.value?.pause()
  if (sid) {
    report('END')
    await flush()
    if (outbox.length) throw new Error('学习记录尚未同步，请先重试同步后再离开。')
    await api('/learning/stop', 'POST')
    sid = ''
    seq = 1
    outbox = []
  }
}
async function choose(l) {
  if (l.id === selected.value?.id) return
  await perform(async () => {
    await closeSession()
    selected.value = l
    src.value = ''
    networkError.value = ''
    playing.value = false
    try {
      src.value = await lessonMedia(l)
    } catch (e) {
      networkError.value = e.message
    }
  })
}
async function retry() {
  if (!sid) {
    try {
      if (selected.value) src.value = await lessonMedia(selected.value)
      networkError.value = ''
    } catch (e) {
      networkError.value = e.message
    }
    return
  }
  await flush()
  if (!outbox.length) toast('学习记录已同步，可继续播放')
}
function visibility() {
  if (document.visibilityState === 'hidden') {
    video.value?.pause()
    optionalVideo.value?.pause()
    playing.value = false
  }
}
function materialLabel(m) {
  return (
    { TEXT: '文字 / TXT', PDF: 'PDF 文档', PPT: 'PPT / PPTX 课件', LINK: '网页链接', WORD: 'Word 文档', EXCEL: 'Excel 表格', VIDEO: '选看回放' }[
      m.material_type || 'TEXT'
    ] || '学习资料'
  )
}
function externalLink(value) {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) &&
      url.hostname &&
      !url.username &&
      !url.password
      ? url.href
      : null
  } catch {
    return null
  }
}
async function previewPdf(m) {
  materialErrors.value[m.id] = ''
  try {
    materialPreviews.value[m.id] = await resource(m.asset_id)
  } catch (e) {
    materialErrors.value[m.id] = e.message
  }
}
async function playReplay(m) {
  materialErrors.value[m.id] = ''
  replay.value = null
  try {
    const url = await media(m.asset_id)
    video.value?.pause()
    replay.value = { id: m.id, url }
  } catch (e) {
    materialErrors.value[m.id] = e.message
  }
}
async function saveOfficeFile(m) {
  materialErrors.value[m.id] = ''
  try {
    const link = document.createElement('a')
    link.href = await resource(m.asset_id)
    link.download = m.file_name || m.title
    link.click()
  } catch (e) {
    materialErrors.value[m.id] = e.message
  }
}
async function openAsset(m) {
  const popup = window.open('about:blank', '_blank')
  if (popup) popup.opener = null
  try {
    const url = await resource(m.asset_id)
    if (popup) {
      popup.location.href = url
    } else throw new Error('浏览器阻止了新窗口，请允许本站弹窗后重试。')
  } catch (e) {
    popup?.close()
    materialErrors.value[m.id] = e.message
    toast(e.message, 'error')
  }
}
async function acknowledge(m) {
  if (preview.value || m.acknowledged) return
  await perform(async () => {
    learning.value = await api('/materials/' + m.id + '/acknowledge', 'POST')
  }, '已确认完成阅读')
}
async function ask() {
  if (!question.value.trim()) return
  asking.value = true
  try {
    answer.value = await api('/courses/' + id + '/ai/ask', 'POST', { question: question.value })
    question.value = ''
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    asking.value = false
  }
}
async function renew() {
  if (session.mode === 'demo' || !selected.value) return
  const v = video.value
  if (!v) return
  const pos = v.currentTime,
    active = !v.paused
  v.pause()
  try {
    src.value = await lessonMedia(selected.value)
    v.addEventListener(
      'loadedmetadata',
      () => {
        internalSeek = true
        v.currentTime = pos
        if (active) void v.play().catch(() => {})
      },
      { once: true },
    )
  } catch (e) {
    networkError.value = e.message
  }
}
onMounted(() => {
  heartbeat = setInterval(() => {
    if (playing.value && !buffering.value && !video.value?.seeking) report('HEARTBEAT')
  }, 10000)
  refreshTicket = setInterval(renew, 840000)
  document.addEventListener('visibilitychange', visibility)
})
async function finishLearning() {
  leaving = true
  try {
    await closeSession()
    return true
  } catch (e) {
    toast(e.message, 'error')
    leaving = false
    return window.confirm('还有学习记录未同步。确认离开吗？未同步部分可能不计入进度。')
  }
}
onBeforeRouteLeave(finishLearning)
onBeforeRouteUpdate(finishLearning)
onUnmounted(() => {
  clearInterval(heartbeat)
  clearInterval(refreshTicket)
  document.removeEventListener('visibilitychange', visibility)
})
</script>
<template>
  <RouterLink to="/courses" class="back-link"
    ><Icon name="arrow" :size="15" />返回课程中心</RouterLink
  ><LoadState :loading="loading" :error="error" @retry="reload"
    ><template v-if="detail"
      ><div class="page-heading">
        <div>
          <p class="eyebrow">COURSE CLASSROOM</p>
          <h1>{{ detail.course.title }}</h1>
          <p>
            {{ detail.course.category }} ·
            <template v-if="instructor">主讲 {{ instructor }} · </template>
            {{ detail.lessons.length ? detail.lessons.length + ' 个视频章节 · ' : ''
            }}{{ detail.materials.length }} 份课程资料
          </p>
        </div>
        <span class="tag">{{
          preview ? '内容预览 · 不记录学习' : learning?.completed ? '课程已完成' : '岗位学习'
        }}</span>
      </div>
      <div v-if="session.mode === 'demo'" class="notice gold">
        演示学习仅保存在当前浏览器。必读资料需主动确认，临时上传的课件刷新后需重新上传。
      </div>
      <div v-if="networkError" class="notice error">
        {{ networkError }} <button class="text-link" @click="retry">重试同步</button>
      </div>
      <div class="player-layout">
        <section>
          <div v-if="selected" class="lesson-now">
            <span>第 {{ detail.lessons.indexOf(selected) + 1 }} 节</span>
            <strong>{{ selected.title }}</strong>
            <small>{{ duration(selected.duration_seconds) }}</small>
          </div>
          <div v-if="detail.lessons.length" class="video-frame">
            <video
              v-if="src"
              ref="video"
              :src="src"
              controls
              playsinline
              preload="metadata"
              controlslist="nodownload noplaybackrate"
              @playing="onPlaying"
              @pause="pause"
              @waiting="wait"
              @seeking="seek"
              @seeked="seeked"
              @ended="ended"
              @ratechange="
                () => {
                  if (video.playbackRate !== 1) {
                    video.playbackRate = 1
                    toast('首次学习仅支持1倍速', 'info')
                  }
                }
              "
              @error="networkError = '视频加载失败，请检查资源或重新获取播放凭证。'"
            /><Empty v-else title="视频资源暂不可用" text="请联系课程创作者检查视频文件。" />
          </div>
          <div v-else class="document-hero">
            <div class="document-hero-icon"><Icon name="file" :size="34" /></div>
            <span class="eyebrow">READ · UNDERSTAND · APPLY</span>
            <h2>从这份资料开始学习</h2>
            <p>
              本课程包含 {{ detail.materials.length }} 份学习资料，其中
              {{ requiredCount }} 份必读。阅读资料后，主动确认完成。
            </p>
            <span class="tag">{{
              preview
                ? '当前为只读预览'
                : learning?.completed
                  ? '已完成全部必读资料'
                  : '资料阅读课程'
            }}</span>
          </div>
          <div v-if="detail.lessons.length" class="player-status">
            <span
              ><i :class="{ playing }" />{{
                preview
                  ? '预览不记录个人进度'
                  : networkError
                    ? '记录同步异常'
                    : playing
                      ? '正在记录有效播放'
                      : '播放视频以记录有效学习'
              }}</span
            ><span>视频已覆盖 {{ videoPercent }}% · 有效 {{ Math.floor(effective) }} 秒</span>
          </div>
          <div ref="tabsPanel" class="panel section-spacer course-tools">
            <div class="tabs page-tabs" role="group" aria-label="课程学习工具">
              <button v-for="[key, title] in tabs" :key="key" :class="{ active: tab === key }" :aria-pressed="tab === key" @click="tab = key">
                {{ title }}
              </button>
            </div>
            <CourseNotebook
              v-if="notebook"
              v-show="tab === 'notes' || tab === 'discussion'"
              :course-id="id"
              :section="tab"
              :lesson="selected"
              :lessons="detail.lessons"
              :get-time="currentPosition"
              @jump="jump"
            />
            <template v-if="tab === 'exams' && !preview">
              <div class="panel-head">
                <h2>与本课程关联的考试</h2>
                <RouterLink class="text-link" to="/exams">考试中心 <Icon name="right" :size="14" /></RouterLink>
              </div>
              <p v-if="examError" class="notice error">{{ examError }} <button class="text-link" @click="loadExams">重试</button></p>
              <Empty v-else-if="!exams.length" title="暂无关联考试" text="分配给你的本课程考核将在此显示。" />
              <article v-for="row in exams" :key="row.exam.id" class="material-block">
                <div class="material-heading">
                  <h3>{{ row.exam.title }}</h3>
                  <Status :value="row.zone" />
                </div>
                <p class="caption">{{ row.exam.duration_minutes }} 分钟 · {{ row.exam.pass_score }} 分及格 · 截至 {{ dateText(row.exam.end_at) }}</p>
                <div v-for="pre in row.prerequisites.filter((c) => !c.completed)" :key="pre.id" class="caption">
                  需先完成《{{ pre.title }}》
                  <RouterLink v-if="pre.stage_lock" class="text-link" :to="'/paths?path=' + pre.locked_path_id">查看解锁条件</RouterLink>
                  <RouterLink v-else-if="Number(pre.id) !== id" class="text-link" :to="'/courses/' + pre.id">去学习</RouterLink>
                </div>
                <RouterLink class="btn small section-spacer" :to="{ path: '/exams', query: { exam: row.exam.id } }">查看考试安排 <Icon name="right" :size="15"/></RouterLink>
              </article>
            </template>
            <template v-if="tab === 'materials'"
              ><p class="notice material-notice">
                {{
                  preview
                    ? '当前为内容预览，不记录个人阅读完成状态。'
                    : '必读资料请在阅读后点击“确认已完成阅读”。仅打开或下载附件不会增加进度。'
                }}
              </p>
              <article v-for="m in materials" :id="'material-' + m.id" :key="m.id" class="material-block">
                <header class="material-heading">
                  <h3>
                    <Icon :name="m.material_type === 'LINK' ? 'external' : 'file'" :size="17" />{{
                      m.title
                    }}
                  </h3>
                  <span class="tag" :class="{ 'material-done': m.acknowledged && !preview }">{{
                    m.material_type === 'VIDEO' ? '选看' : m.acknowledged && !preview ? '已确认阅读' : m.required ? '必读' : '选读'
                  }}</span>
                </header>
                <p class="caption">
                  {{ materialLabel(m) }}{{ m.file_name ? ' · ' + m.file_name : '' }}
                </p>
                <p v-if="m.content" class="prose">{{ m.content }}</p>
                <template v-if="m.material_type === 'LINK'">
                  <a
                    v-if="externalLink(m.external_url)"
                    class="text-link resource-action"
                    :href="externalLink(m.external_url)"
                    target="_blank"
                    rel="noopener noreferrer"
                    >打开学习网页<Icon name="external" :size="14"
                  /></a>
                  <p v-else class="caption danger-text">网页地址无效，请联系课程创作者。</p>
                </template>
                <div v-else-if="m.asset_id" class="resource-actions">
                  <button v-if="m.material_type === 'PDF'" class="text-link" @click="previewPdf(m)">
                    <Icon name="file" :size="14" />{{
                      materialPreviews[m.id] ? '重新获取 PDF 预览' : '预览 PDF'
                    }}
                  </button>
                  <template v-if="m.material_type === 'VIDEO'">
                    <button class="text-link" @click="playReplay(m)"><Icon name="play" :size="15" />打开回放</button>
                    <small class="caption">回放仅供复习，不增加必修进度。</small>
                    <video v-if="replay?.id === m.id" :ref="setReplayVideo" :src="replay.url" controls playsinline class="replay" @play="video?.pause()" />
                  </template>
                  <button v-else-if="['WORD','EXCEL'].includes(m.material_type)" class="text-link" @click="saveOfficeFile(m)">
                    下载{{ materialLabel(m) }}<Icon name="download" :size="14" />
                  </button>
                  <button v-else class="text-link" @click="openAsset(m)">
                    {{ m.material_type === 'PPT' ? '下载 / 打开课件' : '在新窗口打开附件'
                    }}<Icon name="external" :size="14" />
                  </button>
                </div>
                <p v-if="m.material_type === 'PPT'" class="caption section-spacer">
                  PPT / PPTX 请下载后使用 Office 或兼容软件打开；此页面不提供原生翻页预览。
                </p>
                <p v-if="materialErrors[m.id]" class="notice error section-spacer" role="alert">
                  {{ materialErrors[m.id] }}
                </p>
                <iframe
                  v-if="m.material_type === 'PDF' && materialPreviews[m.id]"
                  :src="materialPreviews[m.id]"
                  :title="m.title + ' PDF 预览'"
                  class="pdf-preview"
                  loading="lazy"
                />
                <p
                  v-if="m.material_type === 'PDF' && materialPreviews[m.id]"
                  class="caption section-spacer"
                >
                  若浏览器无法显示 PDF，请在新窗口打开附件。
                </p>
                <div v-if="m.material_type !== 'VIDEO'" class="material-confirm">
                  <button
                    v-if="!preview"
                    class="btn outline"
                    :disabled="ui.busy > 0 || !!m.acknowledged"
                    @click="acknowledge(m)"
                  >
                    <Icon :name="m.acknowledged ? 'check' : 'book'" :size="15" />{{
                      m.acknowledged ? '已确认完成阅读' : '确认已完成阅读'
                    }}
                  </button>
                  <span v-else class="caption">内容预览不提供阅读确认</span>
                </div>
              </article>
              <Empty v-if="!detail.materials.length" title="讲师尚未添加课程资料" /></template
            ><template v-if="tab === 'homework'"
              ><article class="material-block" v-for="a in work.assignments" :key="a.id">
                <h3>{{ a.title }}</h3>
                <p class="prose">{{ a.instructions }}</p>
                <textarea
                  v-model="submissions[a.id]"
                  class="full-input"
                  :disabled="preview"
                  placeholder="写下你的实践过程或作业内容"
                /><button
                  class="btn section-spacer"
                  :disabled="preview || ui.busy > 0 || !submissions[a.id]?.trim()"
                  @click="
                    perform(async () => {
                      await api('/assignments/' + a.id + '/submissions', 'POST', {
                        content: submissions[a.id] || '',
                        assetId: null,
                      })
                      work = await api('/courses/' + id + '/coursework')
                    }, '作业已提交')
                  "
                >
                  提交作业
                </button>
                <p
                  class="caption section-spacer"
                  v-for="s in work.submissions.filter((s) => s.assignment_id === a.id)"
                  :key="s.id"
                >
                  已提交：{{ s.content }} ·
                  {{ s.score == null ? '待讲师评价' : s.score + '分 · ' + s.feedback }}
                </p>
              </article>
              <Empty
                v-if="!work.assignments.length"
                title="本课程暂无作业"
                text="你可以先复习讲义，再参加关联考试。"
            /></template>
            <form
              v-if="tab === 'feedback'"
              @submit.prevent="
                perform(
                  () =>
                    api('/courses/' + id + '/feedback', 'POST', {
                      rating: Number(rating),
                      comment,
                    }),
                  '评价已提交',
                )
              "
            >
              <div class="field">
                <span>课程满意度</span
                ><select v-model="rating" :disabled="preview">
                  <option v-for="n in 5" :key="n" :value="n">{{ n }} 星</option></select
                ><textarea
                  v-model="comment"
                  :disabled="preview"
                  placeholder="你的建议，将帮助讲师改进课程。"
                  maxlength="2000"
                />
              </div>
              <button class="btn section-spacer" :disabled="!learning?.completed || preview">
                提交评价
              </button>
              <p class="caption section-spacer">完成课程后可提交评价，最终以服务端完成状态为准。</p>
              <RouterLink v-if="notebook && learning?.completed" class="text-link" to="/scores?tab=rate">评价本课内训师 <Icon name="right" :size="14" /></RouterLink>
            </form>
          </div>
        </section>
        <aside class="stack">
          <section class="panel chapter-panel">
            <header class="panel-head">
              <h2>课程目录</h2>
              <span class="tag">{{ preview ? '预览' : percent + '%' }}</span>
            </header>
            <div class="progress"><i :style="{ width: percent + '%' }" /></div>
            <p class="caption completion-summary">
              {{
                preview
                  ? '仅查看课程内容'
                  : '已完成视频 ' +
                    (learning?.videoCompleted || 0) +
                    '/' +
                    (learning?.videoTotal || 0) +
                    ' · 必读资料 ' +
                    (learning?.materialCompleted || 0) +
                    '/' +
                    (learning?.materialTotal || 0)
              }}
            </p>
            <button
              v-for="(l, i) in detail.lessons"
              :key="l.id"
              class="chapter"
              :class="{ active: l.id === selected?.id }"
              @click="choose(l)"
            >
              <span class="chapter-index"
                ><Icon
                  v-if="progress.find((p) => p.id === l.id)?.completed"
                  name="check"
                  :size="15"
                /><b v-else>{{ String(i + 1).padStart(2, '0') }}</b></span
              ><span
                ><b>{{ l.title }}</b
                ><small
                  >{{ duration(l.duration_seconds) }} ·
                  {{ progress.find((p) => p.id === l.id)?.completed ? '已完成' : '待完成' }}</small
                ></span
              ><Icon :name="l.id === selected?.id ? 'play' : 'right'" :size="14" />
            </button>
            <button
              v-for="m in materials"
              :key="'material-' + m.id"
              class="chapter material-chapter" @click="showMaterial(m)"
            >
              <span class="chapter-index"
                ><Icon :name="m.acknowledged && !preview ? 'check' : 'file'" :size="15"
              /></span>
              <span
                ><b>{{ m.title }}</b
                ><small
                  >{{ materialLabel(m) }} ·
                  {{ m.material_type === 'VIDEO' ? '选看' : m.acknowledged && !preview ? '已确认阅读' : m.required ? '必读' : '选读' }}</small
                ></span
              >
            </button>
          </section>
          <section class="panel ai-panel">
            <header class="panel-head">
              <h2><Icon name="ai" :size="18" />课程学习助手</h2>
              <span class="tag">AI</span>
            </header>
            <p class="caption">围绕本课程资料提问，答案附来源。正式考试期间暂停答疑。</p>
            <div v-if="answer" class="ai-answer">
              <p>{{ answer.answer }}</p>
              <small v-for="r in answer.citations" :key="r.id"
                ><Icon name="file" :size="12" />资料 #{{ r.id }} · {{ r.title }}</small
              >
            </div>
            <form @submit.prevent="ask">
              <textarea
                v-model="question"
                :disabled="preview"
                required
                maxlength="1000"
                placeholder="例如：本课程有哪些操作要点？"
              /><button class="btn full" :disabled="asking || preview">
                <Icon :name="asking ? 'clock' : 'send'" :size="15" />{{
                  asking ? '正在查阅资料…' : '向课程助手提问'
                }}
              </button>
            </form>
          </section>
        </aside>
      </div></template
    ></LoadState
  >
</template>
<style scoped>
.player-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 22px;
}
.document-hero {
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  border: 1px solid #dae5f3;
  border-radius: 9px;
  padding: 32px;
  background: linear-gradient(120deg, #edf4ff, #fff 85%);
}
.document-hero-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 62px;
  height: 62px;
  border-radius: 14px;
  background: #003f98;
  color: #ffcb0b;
  margin-bottom: 20px;
}
.document-hero h2 {
  font-size: 23px;
  margin: 12px 0;
  color: #00274c;
}
.document-hero p {
  font-size: 12px;
  color: #7085a1;
  line-height: 1.9;
  margin-bottom: 18px;
}
.completion-summary {
  line-height: 1.8;
  margin-top: 12px;
}
.material-notice {
  margin-bottom: 24px;
}
.material-heading {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}
.material-heading h3 {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.material-heading .tag {
  flex-shrink: 0;
}
.material-done {
  background: #edf7f1;
  color: #3c8a64;
}
.material-block .prose {
  margin-top: 14px;
  overflow-wrap: anywhere;
}
.resource-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
  margin-top: 16px;
}
.resource-action {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-top: 16px;
  overflow-wrap: anywhere;
}
.material-confirm {
  margin-top: 20px;
}
.material-confirm .btn {
  font-size: 11px;
}
.pdf-preview {
  display: block;
  width: 100%;
  height: 520px;
  margin-top: 20px;
  border: 1px solid #dbe4f0;
  border-radius: 6px;
}
.lesson-now {
  display:flex;
  align-items:center;
  gap:12px;
  background:#00274c;
  color:white;
  padding:14px 18px;
  border-radius:10px 10px 0 0;
  font-size:14px;
}
.lesson-now span { color:#ffcb0b; white-space:nowrap; font-weight:600; }
.lesson-now strong { overflow-wrap:anywhere; }
.lesson-now small { margin-left:auto; color:#cbdaec; white-space:nowrap; }
.course-tools { scroll-margin-top:95px; }
.course-tools .page-tabs { border-bottom:1px solid #dfebf6; gap:6px; }
.course-tools .page-tabs button {
  border-radius:0;
  padding:9px 8px;
  border-bottom:3px solid transparent;
  color:#526881;
  font-size:13px;
}
.course-tools .page-tabs .active { color:#003f98; background:none; border-bottom-color:#ffcb0b; }
.replay { display:block; width:100%; max-height:390px; background:#00274c; border-radius:8px; }
.player-layout > *, .player-layout .panel { min-width:0; }
.player-layout .caption, .player-layout .chapter small, .player-layout .player-status { color:#596f89; font-size:12px; }
.player-layout .chapter b { color:#355477; font-size:13px; overflow-wrap:anywhere; }
.player-layout .chapter-index b { color:#003f98; }
.player-layout .chapter.active .chapter-index b { color:white; }
.player-layout .chapter.active > span:nth-child(2) b { color:#003f98; font-weight:700; }
.player-layout .chapter:hover { background:#f4f8ff; }
.player-layout .ai-panel textarea,.player-layout .ai-panel .btn { font-size:13px; }
.course-tools .material-block { scroll-margin-top:100px; }
@media (max-width:620px) {
  .course-tools .page-tabs { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); }
  .course-tools .page-tabs button { padding-inline:3px; }
  .player-layout .player-status { flex-wrap:wrap; }
}
.video-frame {
  background: #001c3c;
  border-radius: 0 0 9px 9px;
  overflow: hidden;
  aspect-ratio: 16/9;
  display: flex;
  align-items: center;
  justify-content: center;
}
.video-frame video {
  width: 100%;
  height: 100%;
  display: block;
}
.player-status {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 10px;
  color: #91a1b6;
  margin-top: 13px;
}
.player-status > span {
  display: flex;
  gap: 7px;
  align-items: center;
}
.player-status i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #aab6c5;
}
.player-status i.playing {
  background: #4b9e7c;
}
.chapter {
  width: 100%;
  background: transparent;
  padding: 15px 0;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  border-bottom: 1px solid #eef2f8;
  color: #9aa9bc;
}
.chapter.active {
  color: #003f98;
}
.chapter > span:nth-child(2) {
  flex: 1;
}
.chapter b {
  font-size: 11px;
  font-weight: 500;
  line-height: 1.8;
}
.chapter small {
  display: block;
  color: #a3afbf;
  font-size: 9px;
  margin-top: 3px;
}
.chapter-index {
  background: #edf3fc;
  border-radius: 5px;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.chapter.active .chapter-index {
  background: #003f98;
  color: #fff;
}
.ai-panel h2 {
  display: flex;
  gap: 8px;
  align-items: center;
}
.ai-panel textarea {
  margin: 17px 0 10px;
  width: 100%;
  font-size: 11px;
}
.ai-answer {
  background: #f5f8fd;
  border-radius: 7px;
  padding: 13px;
  margin-top: 15px;
}
.ai-answer p {
  font-size: 11px;
  line-height: 1.9;
  white-space: pre-wrap;
  color: #6983a4;
}
.ai-answer small {
  display: flex;
  gap: 4px;
  font-size: 9px;
  color: #9aabc1;
  margin-top: 13px;
  line-height: 1.6;
}
.material-block + .material-block {
  border-top: 1px solid #e8edf4;
  margin-top: 20px;
  padding-top: 20px;
}
.material-block h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  margin-bottom: 15px;
}
.full-input {
  width: 100%;
}
.ai-panel .btn {
  font-size: 10px;
}
@media (max-width: 1050px) {
  .player-layout {
    grid-template-columns: minmax(0,1fr);
  }
  .player-layout > aside {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
}
@media (max-width: 620px) {
  .document-hero {
    padding: 24px;
  }
  .document-hero h2 {
    font-size: 19px;
  }
  .pdf-preview {
    height: 380px;
  }
  .material-heading {
    flex-wrap: wrap;
  }
  .player-layout > aside {
    display: flex;
  }
  .player-status {
    font-size: 8px;
  }
}
</style>
