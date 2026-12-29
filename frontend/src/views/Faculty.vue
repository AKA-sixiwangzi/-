<script setup>
import { computed, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import { demo, session, toast } from '../lib/api.js'
import { myLessons, rateLesson, instructorSummary } from '../lib/academy-points.js'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import Empty from '../components/Empty.vue'

const route = useRoute()
const snapshot = shallowRef(demo.read())
const viewer = computed(() => snapshot.value.users.find(u => u.id === session.demoId && u.active))
const admin = computed(() => viewer.value?.roles.includes('ADMIN'))
const teaching = computed(() => admin.value || viewer.value?.roles.includes('INSTRUCTOR'))
const tab = ref(teaching.value && route.query.tab === 'teacher' ? 'teacher' : 'directory')
const query = ref(''), expanded = ref(null)
const teachers = computed(() => snapshot.value.users.filter(u => u.active && u.roles.includes('INSTRUCTOR'))
  .map(u => ({
    id: u.id, name: u.display_name,
    department: snapshot.value.departments.find(d => d.id === u.department_id)?.name || '未设置部门',
    lessons: lessons.value.filter(l => l.instructor === u.id),
  })).filter(t => (t.name + ' ' + t.department).includes(query.value.trim())))
const lessons = computed(() => myLessons(snapshot.value, viewer.value.id))
const results = computed(() => instructorSummary(snapshot.value, viewer.value.id))
const dimensions = ['内容实用性', '讲解清晰度', '互动答疑']
const selected = ref(null)
const stars = ref([0, 0, 0])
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

const initial = lessons.value.find(l => l.courseId === Number(route.query.course))
if (initial) {
  expanded.value = initial.instructor
  if (route.query.tab === 'rate' && !initial.evaluation) begin(initial)
}
</script>
<template>
  <div v-if="viewer" class="faculty">
    <header class="page-heading">
      <div>
        <p class="eyebrow">FACULTY</p>
        <h1>师资中心</h1>
        <p>查找内训师，在对应讲师名下评价自己参加的课程。</p>
      </div>
      <RouterLink class="btn outline" to="/study">我的学习 <Icon name="right" :size="16"/></RouterLink>
    </header>
    <div v-if="teaching" class="tabs page-tabs">
      <button :class="{active:tab==='directory'}" @click="tab='directory'">内训师名单</button>
      <button :class="{active:tab==='teacher'}" @click="tab='teacher'">{{ admin?'内训师得分':'我的教学得分' }}</button>
    </div>
    <section v-if="tab==='directory'" class="panel">
      <header class="bar">
        <h2>内训师名单 · {{ teachers.length }}</h2>
        <label class="search-input"><Icon name="search" :size="16"/><input type="search" v-model="query" aria-label="搜索内训师" placeholder="内训师姓名或部门"/></label>
      </header>
      <article v-for="teacher of teachers" :key="teacher.id" class="instructor">
        <div class="bar">
          <div class="identity">
            <span class="avatar">{{ teacher.name.slice(0,1) }}</span>
            <div><h3>{{teacher.name}}</h3><small>{{teacher.department}}</small></div>
          </div>
          <button v-if="teacher.lessons.length" class="btn outline small" :aria-expanded="expanded===teacher.id"
            @click="expanded=expanded===teacher.id ? null : teacher.id">
            {{expanded===teacher.id ? '收起' : '授课评价'}}<Icon :name="expanded===teacher.id?'down':'right'" :size="14"/>
          </button>
        </div>
        <div class="sessions" v-if="expanded===teacher.id && teacher.lessons.length">
          <p class="subtle">每次授课可评价一次。只有你能查看自己提交的星级。</p>
      <article v-for="l in teacher.lessons" :key="l.key" class="lesson">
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

        </div>
      </article>
      <Empty v-if="!teachers.length" title="没有匹配的内训师" text="请尝试其他姓名或部门。"/>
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
</template>
<style scoped>
.faculty{line-height:1.6}
.bar,.identity,.lesson{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.bar{justify-content:space-between}
.bar input{min-width:0}
.search-input{max-width:100%}
.identity .avatar{width:45px;height:45px;background:#e7f1ff;color:var(--blue)}
.instructor{margin-top:12px;border-top:1px solid var(--line)}
.sessions{padding:10px 20px 0;background:#f6f9fd;border-radius:8px;margin-top:16px}
.lesson{padding:15px 0;border-top:1px solid var(--line)}
.grow{flex:1;min-width:100px;overflow-wrap:anywhere}
.subtle,small{font-size:12px;color:#62758d;display:block;margin:5px 0}
.score,.badge{color:var(--blue)}
.instructor {padding-block:23px}
.measures {display:grid;grid-template-columns:repeat(3,1fr);gap:22px;margin-top:18px;font-size:13px}
.score {font-size:21px}
.meter {height:6px;background:#edf3fc;margin-top:8px;border-radius:9px}
.meter i {display:block;background:var(--blue);height:100%;border-radius:inherit}
.stars {padding:0;border:none;margin:16px 0 0;min-width:0}
.stars button {background:none;font-size:26px;color:#c4cfdd;padding:3px 5px}
.stars .chosen {color:#e3a501}
.stars b {font-size:13px;margin-left:8px;color:#355177}

@media(max-width:650px){
 .measures{grid-template-columns:1fr}
 .stars button{padding-inline:3px}
}
</style>
