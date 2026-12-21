<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../lib/api.js'
import { dateText } from '../lib/rules.js'
import Icon from './Icon.vue'

const props = defineProps({ data: { type: Object, required: true } })
const route = useRoute()
const fromResults = computed(() => route.query.from === 'results')
const pending = computed(() => props.data.attempt.status === 'PENDING_GRADE')
const submittedAt = computed(() => {
  const submitted = Number(props.data.attempt.submitted_at_ms)
  return submitted && Number.isFinite(submitted) ? dateText(new Date(submitted).toISOString()) : ''
})
const questionTypes = { SINGLE: '单选题', MULTIPLE: '多选题', TRUE_FALSE: '判断题', TEXT: '简答题' }
const questions = computed(() => {
  const answers = new Map(props.data.answers.map(a => [a.paper_question_id, a]))
  return props.data.questions.map((q, index) => {
    const answer = answers.get(q.id)
    const text = String(answer?.answer || '').trim()
    const choices = text.split(',').filter(Boolean)
    const waiting = pending.value && q.type === 'TEXT'
    const earned = waiting ? null : answer?.score
    return {
      ...q, number: index + 1, text, choices, earned,
      feedback: waiting ? null : answer?.grading_feedback,
      outcome: earned == null ? 'pending' : earned === q.score ? 'full' : earned > 0 ? 'partial' : 'miss',
    }
  })
})
const total = computed(() => questions.value.reduce((sum, q) => sum + q.score, 0))
const automatic = computed(() => questions.value.filter(q => q.type !== 'TEXT'))
const autoMax = computed(() => automatic.value.reduce((sum, q) => sum + q.score, 0))
const autoScore = computed(() => automatic.value.reduce((sum, q) => sum + (q.earned ?? 0), 0))
const canRetry = ref(false)
const lostOnly = ref(false)
const lost = computed(() => questions.value.filter(q => ['miss', 'partial'].includes(q.outcome)))
const visible = computed(() => lostOnly.value ? lost.value : questions.value)
let retryTimer
onMounted(async () => {
  if (pending.value || props.data.attempt.passed) return
  // An older failing record can belong to an exam the learner has since passed.
  const current = (await api('/exams')).find(row => row.exam.id === props.data.exam.id)
  if (current?.zone !== 'RETAKE' || current.stage_lock) return
  function checkWindow() {
    const now = Date.now()
    const start = Date.parse(current.exam.start_at)
    const end = Date.parse(current.exam.end_at)
    canRetry.value = start <= now && now < end
    const next = now < start ? start : end
    if (next > now) retryTimer = setTimeout(checkWindow, Math.min(next - now + 50, 2147483647))
  }
  checkWindow()
})
onUnmounted(() => clearTimeout(retryTimer))
</script>

<template>
  <div class="review">
    <header class="page-heading">
      <div>
        <h1>{{ data.exam.title }}</h1>
        <p>第 {{ data.attempt.attempt_no }} 次作答<span v-if="submittedAt">　·　{{ submittedAt }} 交卷</span></p>
      </div>
      <RouterLink v-if="fromResults" to="/results?tab=exams" class="btn white">返回培训成果</RouterLink>
      <RouterLink v-else to="/exams" class="btn white">返回考试中心</RouterLink>
    </header>

    <section class="result-hero" role="status">
      <div class="points">
        <span>{{ pending ? (autoMax ? '客观题得分' : '本次成绩') : '本次得分' }}</span>
        <div v-if="!pending || autoMax">
          <strong>{{ pending ? autoScore : data.attempt.score }}</strong> / {{ pending ? autoMax : total }} 分
        </div>
        <div v-else class="pending-text">待阅卷</div>
      </div>
      <div class="summary">
        <h2>
          <Icon :name="pending ? 'clock' : data.attempt.passed ? 'success' : 'exam'" :size="21" />
          {{ pending ? '已交卷，等待人工阅卷' : data.attempt.passed ? '本次考核已通过' : '本次考核未通过' }}
        </h2>
        <p>试卷满分 {{ total }} 分　·　{{ data.exam.pass_score }} 分及格</p>
        <p v-if="pending">全部简答题评完后公布总分，请在“培训成果”查看。</p>
        <p v-else-if="canRetry">开放期内可重复补考，直到通过。</p>
      </div>
      <RouterLink v-if="canRetry" class="btn yellow" :to="'/exams?exam=' + data.exam.id">
        前往补考 <Icon name="arrow" :size="16"/>
      </RouterLink>
      <div v-else class="review-links">
        <RouterLink v-if="data.attempt.passed && data.path_id" class="btn yellow" :to="'/paths?path=' + data.path_id">
          查看成长路线 <Icon name="arrow" :size="16"/>
        </RouterLink>
        <RouterLink v-if="!fromResults" class="btn white" to="/results?tab=exams">查看历次成绩</RouterLink>
      </div>
    </section>

    <div class="details-head">
      <h2>作答详情 <small>共 {{ questions.length }} 题</small></h2>
      <label v-if="lost.length"><input v-model="lostOnly" type="checkbox" />只看失分题（{{ lost.length }}）</label>
    </div>
    <article v-for="q in visible" :key="q.id" class="panel answer-summary">
      <header>
        <span>第 {{ q.number }} 题　·　{{ questionTypes[q.type] }}</span>
        <b :class="q.outcome">
          {{ q.earned == null ? '待阅卷' : q.earned + ' / ' + q.score + ' 分' }}
        </b>
      </header>
      <h3>{{ q.stem }}</h3>
      <div v-if="q.type !== 'TEXT'" class="choices">
        <div v-for="(value, key) in q.options" :key="key" :class="{ picked: q.choices.includes(key) }">
          <b>{{ key }}</b> {{ value }}
        </div>
      </div>
      <p class="response"><b>我的答案</b><span>{{ !q.text ? '未作答' : q.type === 'TEXT' ? q.text : q.choices.join('、') }}</span></p>
      <p v-if="q.feedback" class="response feedback"><b>讲师评语</b><span>{{ q.feedback }}</span></p>
      <small v-if="q.earned == null" class="pending">本题满分 {{ q.score }} 分，等待讲师评阅。</small>
    </article>
  </div>
</template>

<style scoped>
.review { max-width: 1000px; margin: 0 auto; overflow-wrap: anywhere; }
.review .page-heading p { color: var(--muted); font-size: 13px; }
.result-hero, .summary h2, .details-head, .details-head label, .answer-summary header, .choices > div, .response {
  display: flex; align-items: center; gap: 10px;
}
.result-hero {
  padding: 26px; border-radius: 12px; gap: 28px; color: #fff;
  background: linear-gradient(110deg, var(--navy), var(--blue));
}
.points { min-width: 128px; border-right: 1px solid #ffffff3b; padding-right: 24px; color: #dce9ff; }
.points strong { color: var(--yellow); font-size: 38px; }
.points .pending-text { color: var(--yellow); font-weight: 700; margin-top: 6px; font-size: 24px; }
.review-links { display:flex; gap:8px; flex-wrap:wrap; }
.summary { flex: 1; }
.summary h2 { font-size: 18px; }
.summary p { font-size: 13px; margin-top: 6px; line-height: 1.5; color: #dce9ff; }
.details-head, .answer-summary header { justify-content: space-between; flex-wrap: wrap; }
.details-head { margin: 26px 0 14px; }
.details-head label, .details-head small, .answer-summary header { font-weight: 400; font-size: 13px; color: var(--muted); }
.details-head label { gap: 4px; cursor: pointer; }
.details-head small { margin-left: 6px; }
.answer-summary { margin-bottom: 14px; }
.answer-summary header b { border-radius: 6px; padding: 5px 10px; }
.full { color: #087453; background: #e6f7ed; }
.miss { color: #ac3a2c; background: #fff0ed; }
.pending, .partial { color: #885800; }
.answer-summary header .pending, .partial { background: #fff4d4; }
.answer-summary h3 { margin: 10px 0 14px; }
.choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
.choices > div { border-radius: 6px; color: #506681; background: #f6f8fb; padding: 9px 12px; font-size: 13px; }
.choices .picked { color: var(--blue); background: #edf4ff; box-shadow: inset 0 0 0 1px #aac8f3; }
.response { align-items: baseline; font-size: 14px; line-height: 1.75; }
.response b { white-space: nowrap; color: var(--blue); }
.response span { white-space: pre-wrap; }
.feedback { background: #f6f8fb; padding: 10px; border-radius: 6px; }
.feedback, small.pending { display: flex; margin-top: 10px; font-size: 13px; }
@media (max-width: 680px) {
  .result-hero { flex-direction: column; align-items: start; gap: 14px; padding: 20px; }
  .points { border: 0; }
  .choices { grid-template-columns: 1fr; }
  .answer-summary { padding: 16px; }
}
</style>
