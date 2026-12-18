<script setup>
import { computed, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import { demo, session, toast } from '../lib/api.js'
import { pointRules, pointEntries, learnerBoard, myLessons, rateLesson, instructorSummary } from '../lib/academy-points.js'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import Empty from '../components/Empty.vue'

const route = useRoute()
const snapshot = shallowRef(session.mode === 'demo' ? demo.read() : null)
const viewer = computed(() => snapshot.value?.users.find((u) => u.id === session.demoId && u.active))
const admin = computed(() => viewer.value?.roles.includes('ADMIN'))
const manager = computed(() => !admin.value && viewer.value?.roles.includes('MANAGER'))
const teaching = computed(() => admin.value || viewer.value?.roles.includes('INSTRUCTOR'))
const nav = computed(() => [
  ['points', '学习积分榜'],
  ['rate', '评价内训师'],
  ...(teaching.value ? [['teacher', admin.value ? '内训师得分' : '我的教学得分']] : []),
])
const tab = ref(nav.value.some(([key]) => key === route.query.tab) ? route.query.tab : 'points')
const department = ref(null)
const period = ref('全部时间')
const departments = computed(() => snapshot.value.departments.filter((dept) =>
  admin.value || (manager.value && viewer.value.scopes?.includes(dept.id)),
))
const start = computed(() => {
  if (period.value === '全部时间') return null
  const shanghai = new Date(Date.now() + 8 * 3600000)
  const m = shanghai.getUTCMonth()
  const month = period.value === '本月' ? m : period.value === '本季度' ? m - (m % 3) : 0
  return Date.UTC(shanghai.getUTCFullYear(), month, 1) - 8 * 3600000
})
const ledger = computed(() => pointEntries(snapshot.value).filter((entry) =>
  start.value == null || (entry.at != null && entry.at >= start.value),
))
const personal = computed(() => ledger.value.filter((entry) => entry.user === viewer.value.id))
const board = computed(() => learnerBoard(snapshot.value, viewer.value.id, ledger.value, department.value))
const myRank = computed(() => board.value.find((row) => row.mine)?.rank)
const earned = computed(() => personal.value.reduce((total, entry) => total + entry.rule.points, 0))
const heading = computed(() => admin.value ? '公司积分榜' : manager.value ? '授权部门积分榜' : '学员积分榜')
const lessons = computed(() => myLessons(snapshot.value, viewer.value.id))
const results = computed(() => instructorSummary(snapshot.value, viewer.value.id))
const dimensions = ['内容实用性', '讲解清晰度', '互动答疑']
const selected = ref(null)
const stars = ref([0, 0, 0])
const day = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' })
function begin(item) {
  stars.value = [0, 0, 0]
  selected.value = item
}
function send() {
  try {
    const current = demo.read()
    rateLesson(current, viewer.value.id, selected.value.key, stars.value)
    demo.save(current)
    snapshot.value = current
    selected.value = null
    toast('已记录本次讲师评价')
  } catch (error) {
    toast(error.message, 'error')
  }
}
</script>

<template>
  <div class="academy-scores" v-if="viewer">
    <header class="page-heading">
      <div>
        <p class="eyebrow">LEARNING REWARDS</p>
        <h1>学习积分与授课评价</h1>
        <p>查看每一笔学习积分，给教过你的内训师反馈。</p>
      </div>
      <RouterLink to="/results" class="btn white">我的培训成果 <Icon name="arrow" :size="16" /></RouterLink>
    </header>
    <div class="tabs page-tabs">
      <button v-for="[key, label] in nav" :key="key" :class="{active:tab===key}" :aria-pressed="tab===key" @click="tab=key">
        {{ label }}<span v-if="key === 'rate' && lessons.some((l) => !l.evaluation)" class="indicator"></span>
      </button>
    </div>
    <template v-if="tab === 'points'">
      <section class="panel points-head">
        <div class="total">
          <span>{{ period }} · 我的积分</span>
          <div><strong>{{ earned }}</strong> 分</div>
          <span>{{ myRank ? heading + '第 ' + myRank + ' 名' : '当前榜单暂无个人名次' }}</span>
        </div>
        <div class="sources">
          <div v-for="item in pointRules" :key="item.key">
            <Icon :name="item.icon" />
            <b>{{ item.label }}</b>
            <span>每项 +{{ item.points }} 分</span>
            <small>已获 {{ personal.filter((p) => p.rule.key === item.key).length * item.points }} 分</small>
          </div>
        </div>
      </section>
      <div class="bar">
        <div class="tabs">
          <button v-for="p in ['全部时间', '本月', '本季度', '本年']" :key="p" :class="{active:period===p}" @click="period=p">{{ p }}</button>
        </div>
        <span v-if="start" class="subtle">无日期的历史记录仅计入全部时间</span>
      </div>
      <div class="points-grid">
        <section class="panel">
          <div class="bar">
            <h2>{{ heading }}</h2>
            <select v-if="admin || manager" v-model="department" aria-label="筛选榜单部门">
              <option :value="null">{{ admin ? '全部部门' : '全部授权部门' }}</option>
              <option v-for="d in departments" :key="d.id" :value="d.id">{{ d.name }}</option>
            </select>
          </div>
          <p class="subtle">{{ admin || manager ? '部门筛选仅影响榜单。' : '展示前十名和本人名次，同事姓名已隐藏。' }} 同分并列，零分不上榜。</p>
          <ol v-if="board.length" class="ranking">
            <li v-for="(r, i) of board" :key="i" :class="{mine:r.mine}">
              <span class="rank" :class="{first:r.rank === 1}">{{ r.rank }}</span>
              <div class="grow">
                <b>{{ r.name }}</b><span v-if="r.mine" class="tag">我</span>
                <small v-if="r.department">{{ r.department }}</small>
              </div>
              <strong>{{ r.value }} 分</strong>
            </li>
          </ol>
          <Empty v-else title="暂无上榜记录" text="该范围内还没有获得积分的员工。" />
        </section>
        <section class="panel">
          <div class="bar"><h2>我的积分明细</h2><span class="tag">{{ personal.length }} 笔</span></div>
          <p class="subtle">按当前有效结果去重。重复学习不累计，成绩更正后同步重算。</p>
          <ul v-if="personal.length" class="ledger">
            <li v-for="e in personal" :key="e.id">
              <span class="badge"><Icon :name="e.rule.icon" :size="17" /></span>
              <div class="grow">
                <b>{{ e.title }}</b>
                <small>{{ e.rule.label }} · {{ e.at ? day.format(e.at) : '历史记录' }}</small>
              </div>
              <strong>+{{ e.rule.points }}</strong>
            </li>
          </ul>
          <Empty v-else title="暂无积分记录" text="完成课程可获得第一笔学习积分。" />
          <RouterLink to="/courses" class="text-link">去课程中心 <Icon name="arrow" :size="14" /></RouterLink>
        </section>
      </div>
      <p class="subtle bottom">试行规则　考试以最终通过为准，作业默认 60 分合格，线下培训结束且确认出勤后计分。积分按演示数据计算。</p>
    </template>
    <section v-else-if="tab === 'rate'" class="panel">
      <h2>我参加过的课程</h2>
      <p class="subtle">完成课程后可以为实际授课人评分。每次授课仅评价一次，授课评价与课程满意度分开统计。</p>
      <article v-for="l in lessons" :key="l.key" class="lesson">
        <span class="badge"><Icon name="teach" /></span>
        <div class="grow">
          <h3>{{ l.course }}</h3>
          <small>内训师　{{ l.teacher }}　·　{{ l.session || '线上课程' }}</small>
        </div>
        <button v-if="!l.evaluation" class="btn small" @click="begin(l)">评价讲师</button>
        <div v-else>
          <span class="tag">已评价</span>
          <small v-for="(name, i) in dimensions" :key="name">{{ name }}　{{ l.evaluation.scores[i] }} 星</small>
        </div>
      </article>
      <Empty v-if="!lessons.length" title="暂无可评价的授课" text="完成一门由其他讲师教授的课程后即可评价。" />
    </section>
    <section v-else-if="teaching" class="panel">
      <h2>{{ admin ? '公司内训师得分' : '我的教学得分' }}</h2>
      <p class="subtle">三项等权，平均星级 × 20 为百分制得分。独立评价学员少于 5 人时只显示参考分，不参与排名。</p>
      <article class="instructor" v-for="r in results" :key="r.id">
        <div class="bar">
          <div>
            <h3>{{ r.name }}　<span class="tag">{{ r.rank ? '第 ' + r.rank + ' 名' : r.count < 5 ? '样本不足' : '已达样本门槛' }}</span></h3>
            <small>{{ r.count }} 名学员 · 收到 {{ r.responses }} / {{ r.total }} 份评价 · 覆盖率 {{ r.total ? Math.round(100 * r.responses / r.total) + '%' : '—' }}</small>
          </div>
          <b class="score">{{ r.score == null ? '待评价' : r.score + ' 分' }}</b>
        </div>
        <div class="measures">
          <div v-for="(name, i) in dimensions" :key="name">
            <div class="bar">{{ name }}<b>{{ r.means[i] == null ? '—' : r.means[i].toFixed(1) + ' 星' }}</b></div>
            <div class="meter"><i :style="{width:(r.means[i] || 0) * 20 + '%'}"></i></div>
          </div>
        </div>
      </article>
      <Empty v-if="!results.length" title="暂无在用内训师" />
    </section>
    <Modal v-if="selected" title="评价内训师" @close="selected = null">
      <h3>{{ selected.teacher }} · {{ selected.course }}</h3>
      <p class="subtle">请分别选择 1 至 5 星，5 星表示非常满意。提交后无法修改。</p>
      <form @submit.prevent="send">
        <fieldset v-for="(title, i) in dimensions" :key="title" class="stars">
          <legend>{{ title }}</legend>
          <button type="button" v-for="n in 5" :key="n" :class="{chosen:stars[i]>=n}" :aria-label="title+n+'星'" :aria-pressed="stars[i]===n" @click="stars[i]=n">★</button>
          <b>{{ stars[i] ? stars[i] + ' 星' : '待评分' }}</b>
        </fieldset>
        <button class="btn section-spacer" :disabled="stars.includes(0)">提交评价</button>
      </form>
    </Modal>
  </div>
  <Empty v-else title="积分与讲师评价仅在评审演示中开放" />
</template>

<style scoped>
.academy-scores { line-height: 1.55 }
.bar, .lesson, .ledger li, .ranking li {display:flex;align-items:center;gap:14px}
.bar {justify-content:space-between;flex-wrap:wrap}
.bar select {font-size:12px;padding:7px 10px;max-width:100%}
.tabs button {font-size:13px;color:#57708a}
.tabs .active {color:var(--blue)}
.indicator {display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--yellow);margin-left:7px}
.points-head {display:grid;grid-template-columns:1fr 3fr;padding:0;overflow:hidden;margin-bottom:18px}
.total {background:linear-gradient(112deg,#00274c,#003f98);color:white;padding:22px 26px;font-size:13px}
.total strong {font-size:38px;color:var(--yellow);font-variant-numeric:tabular-nums;margin-right:6px}
.sources {display:grid;grid-template-columns:repeat(4,1fr);align-items:center;padding:16px}
.sources div {display:flex;flex-direction:column;align-items:center;gap:5px;font-size:13px;text-align:center;padding:6px}
.sources div+div {border-left:1px solid var(--line)}
.sources svg,.ranking strong,.ledger strong,.score {color:var(--blue)}
.sources span,.subtle, small {color:#63758e;font-size:12px}
small {display:block;margin-top:5px}
.subtle {line-height:1.8;margin:8px 0}
.points-grid {display:grid;grid-template-columns:1fr 1.15fr;gap:18px;margin:15px 0}
.points-grid section,.grow {min-width:0}
.grow {flex:1;overflow-wrap:anywhere}
.tag {font-size:12px;padding:3px 9px;color:#305781}
.grow .tag {margin-left:7px}
.ledger,.ranking {padding:0;margin:16px 0;list-style:none}
.ledger li,.ranking li,.lesson,.instructor {padding:15px 0;border-top:1px solid var(--line)}
.ranking li {padding-inline:10px}
.mine {background:#eef5ff;border-radius:7px}
.rank,.badge {display:grid;place-items:center;border-radius:10px;height:34px;width:34px;color:var(--blue);font-weight:700;background:#edf4fc;flex-shrink:0}
.first {background:#fff2bf;color:#775000}
.instructor {padding-block:23px}
.measures {display:grid;grid-template-columns:repeat(3,1fr);gap:22px;margin-top:18px;font-size:13px}
.score {font-size:21px}
.meter {height:6px;background:#edf3fc;margin-top:8px;border-radius:9px}
.meter i {display:block;background:var(--blue);height:100%;border-radius:inherit}
.stars {padding:0;border:none;margin:16px 0 0;min-width:0}
.stars button {background:none;font-size:26px;color:#c4cfdd;padding:3px 5px}
.stars .chosen {color:#e3a501}
.stars b {font-size:13px;margin-left:8px;color:#355177}
@media(max-width:950px){
 .points-grid {grid-template-columns:1fr}
 .points-head {grid-template-columns:1fr}
 .total {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
 .total strong {font-size:27px}
}
@media(max-width:600px){
 .sources {grid-template-columns:repeat(2,1fr);row-gap:12px}
 .sources div:nth-child(3){border:0}
 .measures {grid-template-columns:1fr;gap:12px}
 .lesson {flex-wrap:wrap}
 .lesson .grow {min-width:55%}
 .tabs button {padding:8px}
 .stars button {padding-inline:3px}
}
</style>
