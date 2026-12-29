<script setup>
import { computed, ref, shallowRef } from 'vue'
import { demo, session } from '../lib/api.js'
import { pointRules, pointEntries, learnerBoard } from '../lib/academy-points.js'
import Icon from '../components/Icon.vue'
import Empty from '../components/Empty.vue'

const snapshot = shallowRef(session.mode === 'demo' ? demo.read() : null)
const viewer = computed(() => snapshot.value?.users.find((u) => u.id === session.demoId && u.active))
const admin = computed(() => viewer.value?.roles.includes('ADMIN'))
const manager = computed(() => !admin.value && viewer.value?.roles.includes('MANAGER'))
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
const day = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' })
</script>

<template>
  <div class="academy-scores" v-if="viewer">
    <header class="page-heading">
      <div>
        <p class="eyebrow">LEARNING REWARDS</p>
        <h1>学习积分榜</h1>
        <p>查看个人积分明细和排名。</p>
      </div>
      <RouterLink to="/results" class="btn white">我的培训成果 <Icon name="arrow" :size="16" /></RouterLink>
    </header>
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
  </div>
  <Empty v-else title="学习积分仅在评审演示中开放" />
</template>

<style scoped>
.academy-scores { line-height: 1.55 }
.bar, .ledger li, .ranking li {display:flex;align-items:center;gap:14px}
.bar {justify-content:space-between;flex-wrap:wrap}
.bar select {font-size:12px;padding:7px 10px;max-width:100%}
.tabs button {font-size:13px;color:#57708a}
.tabs .active {color:var(--blue)}
.points-head {display:grid;grid-template-columns:1fr 3fr;padding:0;overflow:hidden;margin-bottom:18px}
.total {background:linear-gradient(112deg,#00274c,#003f98);color:white;padding:22px 26px;font-size:13px}
.total strong {font-size:38px;color:var(--yellow);font-variant-numeric:tabular-nums;margin-right:6px}
.sources {display:grid;grid-template-columns:repeat(4,1fr);align-items:center;padding:16px}
.sources div {display:flex;flex-direction:column;align-items:center;gap:5px;font-size:13px;text-align:center;padding:6px}
.sources div+div {border-left:1px solid var(--line)}
.sources svg,.ranking strong,.ledger strong {color:var(--blue)}
.sources span,.subtle, small {color:#63758e;font-size:12px}
small {display:block;margin-top:5px}
.subtle {line-height:1.8;margin:8px 0}
.points-grid {display:grid;grid-template-columns:1fr 1.15fr;gap:18px;margin:15px 0}
.points-grid section,.grow {min-width:0}
.grow {flex:1;overflow-wrap:anywhere}
.tag {font-size:12px;padding:3px 9px;color:#305781}
.grow .tag {margin-left:7px}
.ledger,.ranking {padding:0;margin:16px 0;list-style:none}
.ledger li,.ranking li {padding:15px 0;border-top:1px solid var(--line)}
.ranking li {padding-inline:10px}
.mine {background:#eef5ff;border-radius:7px}
.rank,.badge {display:grid;place-items:center;border-radius:10px;height:34px;width:34px;color:var(--blue);font-weight:700;background:#edf4fc;flex-shrink:0}
.first {background:#fff2bf;color:#775000}
@media(max-width:950px){
 .points-grid {grid-template-columns:1fr}
 .points-head {grid-template-columns:1fr}
 .total {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
 .total strong {font-size:27px}
}
@media(max-width:600px){
 .sources {grid-template-columns:repeat(2,1fr);row-gap:12px}
 .sources div:nth-child(3){border:0}
 .tabs button {padding:8px}
}
</style>
