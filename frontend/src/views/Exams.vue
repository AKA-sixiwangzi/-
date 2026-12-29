<script setup>
import { ref, computed, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { api, perform, ui, toast, session } from '../lib/api.js'
import { blurLimitSeconds, screenLimit, submitLabels } from '../lib/exam-report.js'
import { useLoad } from '../lib/load.js'
import { dateText } from '../lib/rules.js'
import Icon from '../components/Icon.vue'
import Status from '../components/Status.vue'
import LoadState from '../components/LoadState.vue'
import Empty from '../components/Empty.vue'
const route = useRoute(),
  router = useRouter(),
  review = session.mode === 'demo',
  selected = computed(() => String(route.query.exam || '')),
  fullScreenAvailable = !!document.fullscreenEnabled && !!document.documentElement.requestFullscreen,
  rows = ref([]),
  filter = ref('all'),
  tabs = [
    ['all', '全部考试'],
    ['READY', '可参加'],
    ['LEARNING_REQUIRED', '待完成学习'],
    ...(review ? [['PENDING_GRADE', '待阅卷']] : []),
    ['COMPLETED', '已通过'],
  ]
let refreshTimer
const { loading, error, reload } = useLoad(async () => {
  const exams = await api('/exams')
  if (!review) {
    rows.value = exams
    return
  }
  const now = Date.now()
  const transitions = []
  rows.value = exams.map(row => {
    const start = Date.parse(row.exam.start_at)
    const end = Date.parse(row.exam.end_at)
    transitions.push(start, end)
    const history = row.attempts
      .filter(attempt => attempt.status !== 'IN_PROGRESS')
      .sort((a, b) => b.attempt_no - a.attempt_no)
    const active = row.attempts.find(attempt => attempt.status === 'IN_PROGRESS')
    if (active) transitions.push(active.deadline_ms)
    let zone = row.zone
    if (['READY', 'RETAKE', 'LEARNING_REQUIRED', 'IN_PROGRESS'].includes(zone)) {
      if (now < start) zone = '未到开放时间'
      else if (now >= end) zone = '已结束'
    }
    return { ...row, zone, history }
  })
  clearTimeout(refreshTimer)
  const next = Math.min(...transitions.filter(time => time > now))
  if (Number.isFinite(next)) refreshTimer = setTimeout(reload, Math.min(next - now + 50, 2147483647))
})
onUnmounted(() => clearTimeout(refreshTimer))
function scoreLabel(attempt) {
  const reason = attempt.submit_reason === 'SCREEN_LIMIT' ? submitLabels.SCREEN_LIMIT + ' · ' : ''
  return reason + (attempt.score == null ? '待阅卷' : attempt.score + ' 分 · ' + (attempt.passed ? '已通过' : '未通过'))
}
function submittedAt(attempt) {
  return attempt.submitted_at_ms ? dateText(new Date(attempt.submitted_at_ms).toISOString()) : ''
}
const filtered = computed(() =>
  rows.value.filter(
    (e) => (!selected.value || selected.value === String(e.exam.id)) && (
      filter.value === 'all' ||
      (filter.value === 'READY'
        ? ['READY', 'RETAKE', 'IN_PROGRESS'].includes(e.zone)
        : e.zone === filter.value)),
  ),
)
async function start(e, focus = false) {
  await perform(async () => {
    if (focus) {
      try {
        await document.documentElement.requestFullscreen()
      } catch {
        toast('未开启全屏。请检查浏览器权限或使用普通答题模式。', 'error')
        return
      }
    }
    try {
      const r = await api('/exams/' + e.exam.id + '/start', 'POST')
      await router.push('/attempt/' + r.attempt.id + (focus ? '?focus=1' : ''))
    } catch (e) {
      if (focus && document.fullscreenElement) await document.exitFullscreen()
      throw e
    }
  })
}
</script>
<template>
  <div class="page-heading">
    <div>
      <p class="eyebrow">ASSESSMENT CENTER</p>
      <h1>考试中心</h1>
      <p>先学后考，让每一次考核都有明确的学习依据。</p>
    </div>
    <RouterLink to="/results" class="btn white"
      ><Icon name="award" :size="17" />查看培训成果</RouterLink
    >
  </div>
  <div class="notice exam-info">
    <div>答题时离开页面会遮住试题，计时继续。{{ review ? '切换标签页、最小化或连续失焦满 ' + blurLimitSeconds + ' 秒计一次离屏。第 ' + screenLimit + ' 次有效离屏将自动交卷并通知管理员。' : '第 3 次有效离屏将提醒管理员核实。' }}短暂失焦不计次。</div>
    <div v-if="fullScreenAvailable">选择全屏答题后，退出全屏也会记录。浏览器无法锁定其他设备或应用。</div>
    <RouterLink v-if="selected" class="text-link" to="/exams">取消指定考试，查看全部</RouterLink>
  </div>
  <div class="panel filter-bar">
    <div class="tabs">
      <button
        v-for="[key, title] in tabs"
        :key="key"
        :class="{ active: filter === key }"
        @click="filter = key"
      >
        {{ title }}
      </button>
    </div>
    <span v-if="review" class="caption">开放期内未通过可不限次数补考，待阅卷时请先等候成绩。</span>
    <span v-else class="caption">前置课程、阶段和开放时间由后端核验</span>
  </div>
  <LoadState :loading="loading" :error="error" @retry="reload"
    ><div class="exam-grid section-spacer" v-if="filtered.length">
      <article v-for="e in filtered" :key="e.exam.id" class="panel exam-card">
        <header>
          <span class="exam-icon"><Icon name="exam" :size="25" /></span><Status :value="e.zone" />
        </header>
        <h2>{{ e.exam.title }}</h2>
        <div class="inline-meta">
          <span><Icon name="clock" :size="14" />{{ e.exam.duration_minutes }} 分钟</span
          ><span><Icon name="target" :size="14" />{{ e.exam.pass_score }} 分及格</span>
        </div>
        <p class="caption">
          开放时间：{{ dateText(e.exam.start_at) }} — {{ dateText(e.exam.end_at) }}
        </p>
        <div class="exam-prerequisites">
          <h3>关联学习课程</h3>
          <div v-if="review && e.stage_lock" class="locked">
            <Icon name="lock" :size="15"/><span>{{ e.stage_lock }}</span>
            <RouterLink :to="e.path_id ? '/paths?path=' + e.path_id : '/paths'">查看成长路线</RouterLink>
          </div>
          <div v-else-if="!e.prerequisites.length">无需先修课程</div>
          <div v-for="c in e.prerequisites" :key="c.id">
            <Icon :name="c.completed ? 'success' : 'lock'" :size="15" /><span>{{ c.title }}</span
            > <RouterLink v-if="c.restricted" to="/needs?apply=1">申请加课</RouterLink>
            <RouterLink v-else-if="!c.completed" :to="'/courses/' + c.id"
              >去学习<Icon name="right" :size="12" /></RouterLink
            ><small v-else>已完成</small>
          </div>
        </div>
        <section v-if="review && e.history.length" class="history">
          <div class="latest">
            <span>第 {{ e.history[0].attempt_no }} 次</span>
            <b>{{ scoreLabel(e.history[0]) }}</b>
            <RouterLink :to="'/attempt/' + e.history[0].id">查看作答详情 <Icon name="right" :size="14" /></RouterLink>
          </div>
          <details v-if="e.history.length > 1">
            <summary>更早的作答（{{ e.history.length - 1 }}）</summary>
            <div class="previous">
              <RouterLink v-for="attempt in e.history.slice(1)" :key="attempt.id" :to="'/attempt/' + attempt.id">
                <span>第 {{ attempt.attempt_no }} 次</span>
                <time>{{ submittedAt(attempt) }}</time>
                <b>{{ scoreLabel(attempt) }}</b>
                <span>查看详情</span>
              </RouterLink>
            </div>
          </details>
        </section>
        <footer v-if="!review || ['READY', 'RETAKE', 'IN_PROGRESS'].includes(e.zone)">
          <button
            v-if="fullScreenAvailable && ['READY', 'RETAKE', 'IN_PROGRESS'].includes(e.zone)"
            class="btn small outline"
            :disabled="ui.busy > 0"
            @click="start(e, true)"
          ><Icon name="shield" :size="15" />全屏答题</button>
          <span v-if="review">{{ e.zone === 'IN_PROGRESS' ? '作答计时中' : '未通过可重考' }}</span>
          <span v-else>剩余 {{ Math.max(0, e.exam.max_attempts - e.attempts.length) }} 次机会</span
          ><button
            class="btn small"
            :disabled="ui.busy > 0 || !['READY', 'RETAKE', 'IN_PROGRESS'].includes(e.zone)"
            @click="start(e)"
          >
            {{
              e.zone === 'IN_PROGRESS'
                ? '继续考试'
                : e.zone === 'RETAKE'
                  ? '参加补考'
                  : e.zone === 'COMPLETED'
                    ? '已通过'
                    : e.zone === 'LEARNING_REQUIRED'
                      ? '请先完成学习'
                      : '开始考试'
            }}<Icon name="arrow" :size="14" />
          </button>
        </footer>
      </article>
    </div>
    <Empty v-else title="暂无符合条件的考试" text="考试发布后，将按学习条件分区展示。"
  /></LoadState>
</template>
<style scoped>
.exam-info {
  margin-bottom: 14px;
  display: grid;
  gap: 5px;
}
.exam-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
  align-items: start;
}
.exam-card { min-width: 0; overflow-wrap: anywhere; }
.exam-card header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 20px;
}
.exam-icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: #eaf1fc;
  color: #5983bb;
  display: flex;
  align-items: center;
  justify-content: center;
}
.exam-card h2 {
  font-size: 17px;
  margin-bottom: 15px;
}
.exam-card > .caption {
  color: var(--muted);
  font-size: 12px;
  margin: 15px 0;
}
.exam-prerequisites {
  background: #f7f9fd;
  border-radius: 7px;
  padding: 17px;
  margin-top: 18px;
}
.exam-prerequisites h3 {
  font-size: 12px;
  font-weight: 500;
  color: #58708b;
  margin-bottom: 13px;
}
.exam-prerequisites > div {
  display: flex;
  gap: 8px;
  align-items: center;
  color: #58708b;
  font-size: 12px;
  margin-top: 13px;
}
.exam-prerequisites > div > span {
  flex: 1;
  color: #58708b;
}
.exam-prerequisites a {
  display: flex;
  align-items: center;
  font-size: 12px;
  gap: 3px;
  color: var(--blue);
}
.exam-prerequisites small {
  font-size: 12px;
}
.exam-card footer {
  flex-wrap: wrap;
  gap: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid #e8edf4;
  padding-top: 19px;
  margin-top: 20px;
  font-size: 12px;
  color: #58708b;
}
.exam-prerequisites .locked > span { color: #885800; }
.history { margin-top: 18px; font-size: 13px; }
.latest, .history a { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.history a { color: var(--blue); font-weight: 550; }
.latest a { gap: 3px; margin-left: auto; }
.latest > span, .history summary, .history time { color: var(--muted); }
.history summary { cursor: pointer; margin-top: 10px; font-size: 12px; }
.history b { color: var(--navy); }
.previous { max-height: 174px; overflow: auto; }
.previous a { border-top: 1px solid var(--line); padding: 10px 2px; font-size: 12px; }
.previous a span:last-child { margin-left: auto; }
.history a:hover, .exam-prerequisites a:hover { text-decoration: underline; }
@media (max-width: 950px) {
  .exam-grid {
    grid-template-columns: 1fr;
  }
}
</style>
