<script setup>
import { ref, computed } from 'vue'
import { api, perform } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import { dateText } from '../lib/rules.js'
import { matchesSearch } from '../lib/paper-management.js'
import { submitLabels } from '../lib/exam-report.js'
import LoadState from './LoadState.vue'
import Icon from './Icon.vue'
import Empty from './Empty.vue'
import Modal from './Modal.vue'

const props = defineProps({ examId: Number })
const report = ref(null), detail = ref(null), search = ref(''), filter = ref('ALL'), tab = ref('people')
const { loading, error, reload } = useLoad(async () => {
  report.value = await api('/teaching/exams/' + props.examId + '/report')
})
const labels = {
  ALL: '全部状态', ABSENT: '未参加', IN_PROGRESS: '作答中', PENDING_GRADE: '待阅卷',
  PASSED: '已通过', FAILED: '未通过', SCREEN_LIMIT: '曾切屏自动交卷',
}
const summary = computed(() => report.value.summary)
const people = computed(() => report.value.rows.filter(row =>
  matchesSearch(search.value, row.name, row.department, row.code, row.username) && (
    filter.value === 'ALL' || filter.value === row.status ||
    (filter.value === 'SCREEN_LIMIT' && row.history.some(a => a.reason === 'SCREEN_LIMIT'))
  )))
const rate = (count, total) => total ? Math.round(count * 1000 / total) / 10 + '%' : '—'
const time = ts => ts ? dateText(new Date(ts).toISOString()) : '—'
const scoreText = attempt => attempt?.score == null ? '—' : attempt.score + ' 分'
async function view(row, attempt) {
  await perform(async () => {
    const answer = await api('/teaching/attempts/' + attempt.id)
    detail.value = { name: row.name, attempt, questions: answer.questions }
  })
}
</script>
<template>
  <RouterLink to="/assessment?tab=exams" class="back"><Icon name="right" :size="16"/> 返回考试安排</RouterLink>
  <LoadState :loading="loading" :error="error" @retry="reload">
    <section v-if="report" class="report">
      <header class="page-heading">
        <div>
          <p class="eyebrow">EXAM REPORT</p>
          <h1>{{ report.title }} · 作答情况</h1>
          <p>{{ report.paperTitle }}　·　{{ report.total }} 分 / {{ report.passScore }} 分及格　·　{{ dateText(report.start) }} — {{ dateText(report.end) }}</p>
        </div>
        <button class="btn white" @click="reload"><Icon name="refresh" :size="15"/>刷新</button>
      </header>
      <div class="panel cards">
        <div><span>已交卷 / 应考</span><b>{{ summary.submitted }} / {{ summary.assigned }}</b>
          <small>作答中 {{ summary.active }} 人　未参加 {{ summary.absent }} 人</small></div>
        <div><span>待阅卷</span><b>{{ summary.pending }} 人</b><small>已出分 {{ summary.graded }} 人</small></div>
        <div><span>平均分</span><b>{{ summary.average ?? '—' }}</b><small>取每人最近一次交卷</small></div>
        <div><span>通过率</span><b>{{ rate(summary.passed,summary.graded) }}</b><small>已通过 {{ summary.passed }} / 已出分 {{ summary.graded }} 人</small></div>
        <div><span>切屏自动交卷</span><b>{{ summary.autoSubmitted }} 人</b><small>按历次交卷去重</small></div>
      </div>

      <div class="panel filter-bar">
        <div class="tabs">
          <button :class="{active:tab==='people'}" @click="tab='people'">考生明细</button>
          <button :class="{active:tab==='items'}" @click="tab='items'">逐题分析</button>
        </div>
        <div class="filters" v-if="tab==='people'">
          <label class="search-input"><Icon name="search" :size="16"/>
            <input type="search" v-model="search" placeholder="姓名、工号、账号或部门" aria-label="搜索考生"/>
          </label>
          <select v-model="filter" aria-label="筛选答卷状态">
            <option v-for="(label,key) in labels" :key="key" :value="key">{{ label }}</option>
          </select>
        </div>
      </div>

      <template v-if="tab==='people'">
        <p class="caption">共 {{ people.length }} 人。状态按当前作答显示，分数取最近一次交卷。补考期间保留上次成绩。</p>
        <div v-if="people.length" class="panel participants">
          <div class="grid head"><span>员工 / 工号或账号</span><span>部门</span><span>当前状态</span>
            <span>最近交卷</span><span>成绩</span><span>作答记录</span></div>
          <article v-for="row in people" :key="row.id">
            <div class="grid">
              <div><b>{{ row.name }}</b><small>{{ row.code }}</small></div>
              <span>{{ row.department }}</span>
              <span :class="row.status">{{ labels[row.status] }}</span>
              <span><i>最近交卷</i>{{ time(row.lastSubmitted?.submitted) }}</span>
              <span><i>成绩</i>{{ scoreText(row.lastSubmitted) }}</span>
              <button v-if="row.lastSubmitted && row.canView" class="text-link" @click="view(row,row.lastSubmitted)">查看答卷 <Icon name="right" :size="14"/></button>
              <span v-else>{{ row.canView ? '尚无交卷' : '本人请到考试中心查看' }}</span>
            </div>
            <details v-if="row.history.length && row.canView">
              <summary>历次作答（{{ row.history.length }}）<span v-if="row.history.some(a=>a.reason==='SCREEN_LIMIT')" class="FAILED">　含切屏自动交卷</span></summary>
              <div v-for="a in row.history" :key="a.id" class="attempt">
                <span>第 {{ a.number }} 次</span>
                <span>{{ a.submitted ? time(a.submitted) + ' · ' + (submitLabels[a.reason] || '已交卷') : '作答中' }}</span>
                <span>离屏 {{ a.switches }} 次</span>
                <span>{{ a.status==='PENDING_GRADE' ? '待阅卷' : scoreText(a) }}</span>
                <button v-if="a.status!=='IN_PROGRESS'" class="text-link" @click="view(row,a)">答卷详情</button>
              </div>
            </details>
          </article>
        </div>
        <Empty v-else title="暂无匹配的考生" text="请检查考试名单或筛选条件。"/>
      </template>
      <template v-else>
        <p class="caption">按每人最近一次已交答卷统计。平均得分和满分率仅计算该题已评分的答卷，选项人数按实际勾选统计。</p>
        <article v-for="q in report.questions" :key="q.id" class="panel item">
          <header><b>第 {{ q.number }} 题　·　{{ q.label }}　·　{{ q.score }} 分</b>
            <span>满分率 {{ rate(q.full,q.graded) }}</span></header>
          <h3>{{ q.stem }}</h3>
          <p>已作答 {{ q.answered }} 人　未作答 {{ summary.submitted-q.answered }} 人　待评分 {{ summary.submitted-q.graded }} 人　平均得分 {{ q.average ?? '—' }}</p>
          <div v-for="opt of q.options" :key="opt.key" class="option">
            <span>{{ opt.key }}　{{ opt.text }}</span>
            <progress :value="opt.count" :max="summary.submitted || 1"/>
            <span>{{ opt.count }} 人</span>
          </div>
        </article>
      </template>
    </section>
  </LoadState>
  <Modal v-if="detail" :title="detail.name+' · 第 '+detail.attempt.number+' 次答卷'" wide @close="detail=null">
    <div class="notice attempt">
      <span>{{ time(detail.attempt.submitted) }}　{{ submitLabels[detail.attempt.reason] || '已交卷' }}　离屏 {{ detail.attempt.switches }} 次</span>
      <RouterLink v-if="detail.attempt.status==='PENDING_GRADE'" class="btn small"
        :to="{path:'/assessment',query:{grade:detail.attempt.id,fromExam:examId}}">进入阅卷</RouterLink>
      <b v-else>{{ scoreText(detail.attempt) }} · {{ detail.attempt.passed ? '已通过' : '未通过' }}</b>
    </div>
    <article v-for="(q,index) in detail.questions" :key="q.id" class="question">
      <header><b>第 {{ index+1 }} 题</b><span>{{ q.earned_score==null ? '待评分' : q.earned_score+' / '+q.max_score+' 分' }}</span></header>
      <h3>{{ q.stem }}</h3>
      <p v-for="(text,key) of q.options" :key="key">{{ key }}　{{ text }}</p>
      <p><b>学员作答　</b>{{ q.student_answer || '未作答' }}</p>
      <p><b>参考答案　</b>{{ q.reference_answer }}</p>
      <p v-if="q.grading_feedback"><b>评语　</b>{{ q.grading_feedback }}</p>
    </article>
  </Modal>
</template>
<style scoped>
.report,.question {overflow-wrap:anywhere;line-height:1.65}
.back,.filters,.attempt,article header {display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.back {color:var(--blue);margin-bottom:15px;font-size:13px;gap:4px}
.back svg {transform:rotate(180deg)}
.cards {display:grid;grid-template-columns:repeat(5,1fr);margin-bottom:20px;overflow:hidden}
.cards>div {padding:19px 17px;border-left:1px solid var(--line);font-size:13px}
.cards>div:first-child {color:white;background:var(--blue);border:none}
.cards>div:first-child b {color:var(--yellow)}
.cards>div:first-child small {color:white}
.cards b {display:block;font-size:24px;color:var(--blue)}
small {display:block;font-size:12px;color:#607590}
.filters {max-width:100%;font-size:13px}
.filters label,.filters input,.filters select {max-width:100%;min-width:0}
.caption {margin:12px 0}
.participants {padding:0 18px}
.grid {display:grid;gap:12px;grid-template-columns:1.1fr 1fr .8fr 1.1fr .75fr 1fr;align-items:center;padding:14px 5px;font-size:13px}
.grid>* {min-width:0}
.grid i {display:none}
.head,.attempt {font-size:12px;color:#536d88}
.participants article,.question {border-top:1px solid var(--line)}
details {font-size:12px;padding:0 4px 12px}
summary {cursor:pointer;color:var(--blue)}
.attempt {margin-top:6px;padding:9px 12px;background:#f5f8fc;justify-content:space-between}
.PASSED {color:#147451}
.FAILED {color:#af4210}
.PENDING_GRADE,.IN_PROGRESS {color:var(--blue);font-weight:600}
.item,.question {padding:18px;margin:10px 0;font-size:13px}
article header {justify-content:space-between;color:var(--blue)}
h3,.question p {margin:9px 0;white-space:pre-wrap}
h3 {font-size:15px}
.option {display:grid;grid-template-columns:minmax(0,1fr) 25% 45px;align-items:center;gap:10px;margin:8px 0}
progress {width:100%;accent-color:var(--blue)}
@media(max-width:940px){
  .cards {grid-template-columns:repeat(2,1fr);padding:0}
  .cards>div {padding:12px}
  .filters {display:grid;width:100%;grid-template-columns:minmax(0,1fr) minmax(105px,40%);gap:6px}
  .filters .search-input {width:100%}
  .filters select {padding-inline:6px}
  .cards>div:first-child {grid-column:1/-1}
  .grid {grid-template-columns:repeat(3,minmax(0,1fr))}
  .head {display:none}
  .grid i {display:block;font-style:normal;color:#607590;font-size:11px}
  .question {padding:10px 0}
}
</style>
