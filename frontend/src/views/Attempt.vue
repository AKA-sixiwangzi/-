<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, onBeforeRouteLeave } from 'vue-router'
import { api, perform, toast, ui, session } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import { blurLimitSeconds, screenLimit, switchCount } from '../lib/exam-report.js'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import LoadState from '../components/LoadState.vue'
import Status from '../components/Status.vue'
import AttemptReview from '../components/AttemptReview.vue'
const route = useRoute(),
  id = route.params.id,
  demo = session.mode === 'demo',
  rule = demo ? '第 ' + screenLimit + ' 次有效离屏将自动交卷，并通知管理员。' : '第 3 次有效离屏将提醒管理员核实。',
  data = ref(null),
  answers = ref({}),
  saveStatus = ref('答案修改后自动保存'),
  now = ref(Date.now()),
  confirm = ref(false),
  focusMode = ref(route.query.focus === '1'),
  away = ref(false),
  softBlur = ref(false),
  interruptions = ref(0),
  eventWarning = ref(''),
  needFallback = ref(false)
let timer,
  saving = Promise.resolve(),
  failed = new Set()
const { loading, error, reload } = useLoad(async () => {
  data.value = await api('/attempts/' + id)
  interruptions.value = switchCount(data.value.attempt)
  away.value = (focusMode.value && !document.fullscreenElement) || data.value.attempt.events?.at(-1)?.type === 'BLUR'
  if (document.hidden) leaveExam()
  data.value.answers.forEach((a) => {
    const q = data.value.questions.find((q) => q.id === a.paper_question_id)
    answers.value[a.paper_question_id] =
      q?.type === 'MULTIPLE' ? a.answer.split(',').filter(Boolean) : a.answer
  })
})
const active = computed(() => data.value?.attempt.status === 'IN_PROGRESS'),
  left = computed(() =>
    Math.max(0, Math.ceil(((data.value?.attempt.deadline_ms || 0) - now.value) / 1000)),
  ),
  clock = computed(
    () =>
      `${String(Math.floor(left.value / 60)).padStart(2, '0')}:${String(left.value % 60).padStart(2, '0')}`,
  )
function save(q) {
  const value = Array.isArray(answers.value[q.id])
    ? answers.value[q.id].join(',')
    : answers.value[q.id] || ''
  saveStatus.value = '正在保存…'
  saving = saving.then(async () => {
    try {
      await api('/attempts/' + id + '/answers', 'PUT', { questionId: q.id, answer: value })
      saveStatus.value = '答案已保存'
      failed.delete(q.id)
      if (failed.size) saveStatus.value = '有答案保存失败，请重新修改对应题目'
    } catch (e) {
      failed.add(q.id)
      saveStatus.value = '保存失败：' + e.message
      toast('答案未保存，请修改后重试或检查网络。', 'error')
    }
  })
}
async function submit() {
  await perform(async () => {
    await saving
    if (failed.size) throw new Error('还有未保存的答案，请先重试保存。')
    data.value = await api('/attempts/' + id + '/submit', 'POST')
    confirm.value = false
  }, session.mode === 'demo' ? '' : '已交卷，成绩以最终阅卷结果为准')
}
async function tick() {
  now.value = Date.now()
  if (data.value && active.value && left.value === 0) {
    try {
      await saving
      data.value = await api('/attempts/' + id + '/submit', 'POST')
    } catch (e) {
      saveStatus.value = '到时交卷同步中：' + e.message
    }
  }
}
const covered = computed(() => active.value && (away.value || softBlur.value))
async function report(event) {
  try {
    // Flush edits queued by the final keystroke before the third event is settled.
    if (demo) await saving
    const result = await api('/attempts/' + id + '/events', 'POST', { event })
    if (demo) {
      interruptions.value = result.interruptions
      if (result.submitted) data.value = result.submitted
    }
    eventWarning.value = ''
  } catch {
    eventWarning.value = '离屏事件未能同步，请检查网络并告知监考人。'
  }
}
function leaveExam() {
  if (!active.value || away.value) return
  clearBlur()
  away.value = true
  confirm.value = false
  interruptions.value++
  return report('BLUR')
}
function visibility() {
  if (document.hidden) leaveExam()
}
function screenChange() {
  if (focusMode.value && !document.fullscreenElement) leaveExam()
}
// Switching windows can leave this document visible. Count sustained loss of
// focus once, including when the browser throttles background timers.
let blurStarted = null, blurTimer
function clearBlur() {
  clearTimeout(blurTimer)
  blurStarted = null
  softBlur.value = false
}
function windowBlur() {
  if (!active.value || away.value || softBlur.value) return
  softBlur.value = true
  if (!demo) return
  blurStarted = performance.now()
  blurTimer = setTimeout(leaveExam, blurLimitSeconds * 1000)
}
function windowFocus() {
  if (blurStarted != null && performance.now() - blurStarted >= blurLimitSeconds * 1000) leaveExam()
  clearBlur()
}
async function resume() {
  if (focusMode.value && !document.fullscreenElement) {
    try {
      await document.documentElement.requestFullscreen()
    } catch {
      needFallback.value = true
      return
    }
  }
  if (document.hidden || !active.value) return
  away.value = false
  clearBlur()
  needFallback.value = false
  void report('FOCUS')
}
function exitExamScreen() {
  if (focusMode.value && document.fullscreenElement) {
    void document.exitFullscreen().catch(() => {})
  }
}
watch(active, (value) => {
  if (session.mode === 'demo') ui.activeAttemptId = value ? id : null
  if (value) {
    now.value = Date.now()
    timer = setInterval(tick, 1000)
  } else {
    clearInterval(timer)
    clearBlur()
    confirm.value = false
    exitExamScreen()
    if (session.mode === 'demo') window.scrollTo(0, 0)
  }
})
onMounted(() => {
  document.addEventListener('visibilitychange', visibility)
  document.addEventListener('fullscreenchange', screenChange)
  window.addEventListener('blur', windowBlur)
  window.addEventListener('focus', windowFocus)
})
onUnmounted(() => {
  if (ui.activeAttemptId === id) ui.activeAttemptId = null
  clearInterval(timer)
  clearBlur()
  document.removeEventListener('visibilitychange', visibility)
  document.removeEventListener('fullscreenchange', screenChange)
  window.removeEventListener('blur', windowBlur)
  window.removeEventListener('focus', windowFocus)
  exitExamScreen()
})
onBeforeRouteLeave(async () => {
  if (!active.value) return true
  const message = demo ? '离开答题页将记录一次离屏，计时继续。' + rule : '考试计时不会停止。未成功保存的答案可能丢失。'
  if (!window.confirm(message + '确定离开吗？')) return false
  if (demo) await leaveExam()
  return true
})
</script>
<template>
  <div v-if="active && focusMode" class="exam-focus" />
  <LoadState :loading="loading" :error="error" @retry="reload"
    >
    <template v-if="demo && data && !active">
      <p v-if="data.attempt.submit_reason === 'SCREEN_LIMIT'" class="notice gold section-spacer" role="alert">
        本次作答累计 {{ screenLimit }} 次有效离屏，系统已自动交卷并通知管理员。已保存的答案按正常规则评分。
      </p>
      <AttemptReview :data="data" />
    </template>
    <template v-else-if="data"
      ><div class="page-heading">
        <div>
          <p class="eyebrow">FOCUS & DO YOUR BEST</p>
          <h1>{{ data.exam.title }}</h1>
          <p>请独立作答，课程助手暂时停用。{{ rule }}</p>
        </div>
        <Status :value="data.attempt.status" />
      </div>
      <div class="exam-toolbar" v-if="active">
        <div>
          <p class="caption">剩余时间</p>
          <b class="exam-timer">{{ clock }}</b>
        </div>
        <span class="caption">{{ saveStatus }}</span
        ><button class="btn" :disabled="ui.busy > 0" @click="confirm = true">
          交卷<Icon name="check" :size="16" />
        </button>
      </div>
      <div class="panel section-spacer" v-else>
        <div class="result-hero">
          <span><Icon name="award" :size="36" /></span>
          <div>
            <h2>
              {{
                data.attempt.status === 'PENDING_GRADE'
                  ? '已交卷，等待人工阅卷'
                  : data.attempt.passed
                    ? '恭喜，考核已通过'
                    : '本次考核尚未通过'
              }}
            </h2>
            <p class="caption">
              {{
                data.attempt.score == null
                  ? '主观题阅卷完成后发布最终成绩。'
                  : '本次成绩：' +
                    data.attempt.score +
                    ' 分 · 及格线 ' +
                    data.exam.pass_score +
                    ' 分'
              }}
            </p>
          </div>
          <RouterLink to="/exams" class="btn outline">返回考试中心</RouterLink>
        </div>
      </div>
      <p v-if="active && eventWarning" class="notice error">{{ eventWarning }}</p>
      <p v-if="active && interruptions && !covered" class="notice gold">本次作答已记录 {{ interruptions }} 次离屏。{{ rule }}</p>
      <Teleport to="body">
        <div v-if="covered" class="exam-shield" role="alertdialog" aria-modal="true" aria-label="试题已遮挡">
          <section class="panel">
            <Icon name="shield" :size="38" />
            <h2>试题已遮挡</h2>
            <p>计时继续，剩余 {{ clock }}</p>
            <p v-if="away">本次作答记录 {{ interruptions }} 次离屏。{{ demo && interruptions >= screenLimit ? '正在自动交卷…' : rule }}</p>
            <p v-else>请回到考试窗口继续作答。短暂失焦不计次。{{ demo ? '连续失焦满 ' + blurLimitSeconds + ' 秒将计为一次离屏。' : '' }}</p>
            <p v-if="eventWarning">{{ eventWarning }}</p>
            <button v-if="away" class="btn" @click="resume">{{ focusMode ? '恢复全屏并继续' : '返回试卷' }}</button>
            <button v-else class="btn" @click="windowFocus">继续答题</button>
            <button v-if="needFallback" class="text-link" @click="focusMode = false; resume()">无法启用全屏，切换普通答题模式</button>
          </section>
        </div>
      </Teleport>
      <div v-for="(q, i) in data.questions" v-show="!covered" :key="q.id" class="question-block section-spacer">
        <div class="inline-meta">
          <span>第 {{ i + 1 }} 题</span
          ><span>{{
            q.type === 'MULTIPLE'
              ? '多选题'
              : q.type === 'TEXT'
                ? '简答题'
                : q.type === 'TRUE_FALSE'
                  ? '判断题'
                  : '单选题'
          }}</span
          ><span>{{ q.score }} 分</span>
        </div>
        <h3 class="section-spacer">{{ q.stem }}</h3>
        <textarea
          v-if="q.type === 'TEXT'"
          v-model="answers[q.id]"
          :disabled="!active || left === 0"
          maxlength="4000"
          class="full-input"
          placeholder="请填写你的答案"
          @input="save(q)"
        /><label v-else v-for="(text, key) in q.options" :key="key" class="answer-option"
          ><input
            v-if="q.type === 'MULTIPLE'"
            type="checkbox"
            :disabled="!active || left === 0"
            :value="key"
            :checked="(answers[q.id] || []).includes(key)"
            @change="
              (e) => {
                let a = answers[q.id] || []
                answers[q.id] = e.target.checked ? [...a, key] : a.filter((x) => x !== key)
                save(q)
              }
            "
          /><input
            v-else
            type="radio"
            :disabled="!active || left === 0"
            :name="'q' + q.id"
            :value="key"
            v-model="answers[q.id]"
            @change="save(q)"
          /><b>{{ key }}</b
          ><span>{{ text }}</span></label
        >
      </div></template
    ></LoadState
  ><Modal v-if="confirm" title="确认提交试卷" @close="confirm = false"
    ><p class="prose">交卷后将不能继续修改本次答案，是否确认提交？</p>
    <footer class="form-actions">
      <button class="btn white" @click="confirm = false">继续答题</button
      ><button class="btn" :disabled="ui.busy > 0" @click="submit">确认交卷</button>
    </footer></Modal
  >
</template>
<style scoped>
.exam-shield {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: grid;
  place-items: center;
  background: #00274c;
  overflow: auto;
  padding: 16px;
}
.exam-shield section {
  display: grid;
  gap: 16px;
  text-align: center;
  max-width: 440px;
  justify-items: center;
  color: #003f98;
  font-size: 14px;
  line-height: 1.7;
}
:global(body:has(.exam-focus) .sidebar),
:global(body:has(.exam-focus) .topbar) {
  display: none;
}
:global(body:has(.exam-focus) .main-shell) {
  margin-left: 0;
  width: 100%;
}

.full-input {
  width: 100%;
}
.result-hero {
  display: flex;
  align-items: center;
  gap: 20px;
}
.result-hero > span {
  color: #b89a43;
  background: #fff6db;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 65px;
  height: 65px;
  border-radius: 18px;
}
.result-hero > div {
  flex: 1;
}
.result-hero .caption {
  margin-top: 9px;
}
@media (max-width: 650px) {
  .result-hero {
    align-items: flex-start;
    flex-direction: column;
  }
  .question-block {
    padding: 17px;
  }
}
</style>
