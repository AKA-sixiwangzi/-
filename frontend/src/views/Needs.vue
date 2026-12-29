<script setup>
import { useRoute, useRouter } from 'vue-router'
import { categories as categoryNames } from '../lib/categories.js'
import { canStudy } from '../lib/course-access.js'
import { computed, ref } from 'vue'
import { demo, session, perform, toast } from '../lib/api.js'
import { addNeed, processNeed } from '../lib/academy-catalog.js'
import { dateText } from '../lib/rules.js'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import Empty from '../components/Empty.vue'

const route = useRoute(), router = useRouter()
const data = ref(demo.read()), uid = session.demoId
const admin = session.me.roles.includes('ADMIN')
const canGrant = admin || session.me.roles.includes('MANAGER')
const rows = computed(() => data.value.newCourseNeeds || [])
const people = computed(() => data.value.users.filter((u) => u.active))
const actor = (id) => data.value.users.find((u) => u.id === id)?.display_name || '—'
const form = ref(null), chosen = ref(null), decision = ref({}), filter = ref('全部'), keyword = ref('')
const grantSearch=ref('')
const published = computed(()=>admin ? data.value.courses.filter(c=>c.status==='PUBLISHED' &&
  [c.title,c.category,'XN-'+String(c.id).padStart(3,'0')].join(' ').toLowerCase().includes(grantSearch.value.toLowerCase().trim())) : [])
const categories = computed(() => categoryNames(data.value))
const targets = computed(() => rows.value.filter((r) => r.kind!=='ACCESS' && r.id !== chosen.value?.id && ['OPEN','ASSIGN'].includes(r.status)))
const primary = (row) => rows.value.find((r)=>r.id===row.target) || row
function item(n) {
  const request = primary(n)
  const course = data.value.courses.find((c) => c.id === request.course)
  const stage = request.status === 'GRANT' ? '已授权' : request.status === 'REJECT' ? '已驳回' : !course ? '待受理' :
    ({DRAFT:'开发中',PENDING:'内容待审',REJECTED:'修改中',PUBLISHED:'已发布',ARCHIVED:'已归档'})[course.status]
  const planCount = course ? data.value.plans.filter((p)=>p.status!=='DRAFT' && p.courseIds?.includes(course.id)).length : 0
  return { ...n, course: (course && (admin || course.owner_id===uid || canStudy(data.value,uid,course))) ? course : null, stage, planCount, isMerged: !!n.target }
}
const requests = computed(() => rows.value
  .filter((n)=>admin || n.requester === uid || data.value.courses.some((c) => c.id === n.course && c.owner_id === uid))
  .map(item).reverse())
const visible = computed(()=>requests.value.filter((n)=>{
  if (filter.value === '我提出的' && n.requester !== uid) return false
  if (filter.value === '待我处理' && !(admin && n.status === 'OPEN' && n.requester!==uid)) return false
  if (filter.value === '我负责开发' && n.course?.owner_id !== uid) return false
  return (n.title+' '+n.category).toLowerCase().includes(keyword.value.trim().toLowerCase())
}))
const filters = ['全部','我提出的','我负责开发',...(admin?['待我处理']:[])]
const hasChildren = computed(()=>rows.value.some((r)=>r.target===chosen.value?.id))
const apply = ()=>{form.value={kind:'ACCESS',title:'',category:'个人加课',goal:'',audience:'本人',delivery:'不限',due:''}}
const create = ()=>{form.value={kind:'NEW',title:'', category:'', goal:'', audience:'', delivery:'不限',due:''}}
function review(n) {
  chosen.value=n
  grantSearch.value=''
  decision.value={courseId:null,action:n.kind==='ACCESS'?'GRANT':'ASSIGN',assignee:8,target:targets.value[0]?.id || '',note:''}
}
const target = requests.value.find(r => r.id === Number(route.query.request || route.query.handle))
if (target) keyword.value = target.title
if (route.query.apply) apply()
if (admin && route.query.handle) {
  const row=requests.value.find(r=>r.id===Number(route.query.handle))
  if (row?.status==='OPEN' && row.requester!==uid) review(row)
}
async function save() {
  await perform(()=>{
    const s = demo.read()
    const isNew = !!form.value
    if(isNew) addNeed(s, uid, form.value)
    else processNeed(s,uid,chosen.value.id,decision.value)
    demo.save(s)
    data.value=s
    chosen.value=null
    form.value=null
    filter.value='全部'
    keyword.value=''
    toast(isNew?'申请已提交组织发展部':'需求已处理，申请人可在此查看进度')
    if (route.query.handle) router.replace('/learning-requests')
    else if (route.query.apply) router.replace('/needs')
  })
}
</script>
<template>
  <div class="page-heading">
    <div>
      <p class="eyebrow">COURSE REQUESTS</p>
      <h1>加课申请与新课需求</h1>
      <p>提出想学的主题，跟踪从受理、开发到开课的每一步。</p>
    </div>
    <div class="btn-row">
      <RouterLink v-if="canGrant" to="/learning-requests" class="btn white">{{admin?'全部申请与授权':'部门加课申请'}}</RouterLink>
      <button class="btn outline" @click="apply">申请加课</button>
      <button class="btn yellow" @click="create"><Icon name="plus" :size="17"/>提出新课需求</button>
    </div>
  </div>
  <div class="flow panel">
    <div v-for="(step, i) in ['提交学习需求', '组织发展部受理', '已有课直接授权', '新课开发与审核', '查看处理结果']" :key="step">
      <b>0{{ i+1 }}</b>{{ step }}
    </div>
  </div>
  <section class="panel filter-bar">
    <div class="tabs">
      <button v-for="t of filters" :key="t" :class="{active:filter===t}" @click="filter=t">{{ t }}</button>
    </div>
    <label class="search-input"><Icon name="search" :size="16"/><input v-model="keyword" placeholder="搜索主题或类别" aria-label="搜索需求"/></label>
  </section>
  <div class="list-summary">共 <b>{{visible.length}}</b> 条需求</div>
  <Empty v-if="!visible.length" :title="requests.length?'未找到相符的需求':'想学的课程还没上线？'"
    :text="requests.length?'试试其他关键词或筛选条件。':'告诉我们想解决的问题，暂时不需要课程编号或参训名单。'">
    <button v-if="!requests.length" class="btn outline" @click="create">填写课程建议</button>
    <button v-else class="btn white" @click="keyword='';filter='全部'">清除筛选</button>
  </Empty>
  <article v-for="n in visible" :key="n.id" class="panel need">
    <div class="bar">
      <div class="btn-row">
        <span class="kind">{{ n.category }}</span>
        <h2>#{{n.id}}　{{ n.title }}</h2>
      </div>
      <span class="status" :class="['已发布','已授权'].includes(n.stage)?'published':n.stage==='已驳回'?'rejected':'pending'">{{n.isMerged?'已合并 · ':''}}{{n.stage}}</span>
    </div>
    <p class="goal">{{ n.goal }}</p>
    <div class="bar">
      <p class="meta">{{ actor(n.requester) }} 提交　·　{{ dateText(n.created) }}　·　{{ n.audience }}　·　{{ n.delivery }}{{n.due?'　·　期望 '+n.due:''}}</p>
      <button v-if="admin && n.status==='OPEN' && n.requester!==uid" class="btn small" @click="review(n)">受理需求</button>
      <small v-if="admin && n.status==='OPEN' && n.requester===uid" class="meta">待另一位管理员处理</small>
    </div>
    <div v-if="n.note" class="tracking">
      <p>{{dateText(n.reviewed)}}　{{actor(n.reviewer)}} · {{ n.isMerged?'已合并至 #'+n.target+'　':'' }}{{n.note}}</p>
      <div v-if="n.course" class="bar">
        <p>{{n.course.title}}　·　{{actor(n.course.owner_id)}} 负责　·　{{n.planCount}} 期已发布计划</p>
        <div class="btn-row">
          <RouterLink v-if="uid===n.course.owner_id" class="text-link" to="/creation">我的课程创作</RouterLink>
          <RouterLink v-if="admin && n.stage==='内容待审'" class="text-link" to="/reviews">查看待审内容</RouterLink>
          <RouterLink v-if="admin && n.stage==='已发布'" class="text-link" to="/manage/plans">安排培训计划</RouterLink>
          <RouterLink v-if="['已发布','已授权'].includes(n.stage) && data.enrollments.some(e=>e.user_id===uid && e.course_id===n.course.id)" :to="'/courses/'+n.course.id" class="text-link">进入课程</RouterLink>
        </div>
      </div>
    </div>
  </article>
  <Modal v-if="form" :title="form.kind==='ACCESS'?'申请加课':'提出新课需求'" @close="form=null">
    <form @submit.prevent="save">
      <div class="form-grid">
        <label class="field span-2"><span>{{form.kind==='ACCESS'?'希望开通的课程或学习主题':'想学的主题'}}</span><input v-model.trim="form.title" maxlength="100" required placeholder="例如，如何分析产线异常数据"/></label>
        <template v-if="form.kind!=='ACCESS'">
        <label class="field"><span>课程类别</span><input v-model.trim="form.category" list="need-categories" required maxlength="50" placeholder="可输入新类别"/>
          <datalist id="need-categories"><option v-for="cat of categories" :key="cat" :value="cat"/></datalist>
        </label>
        <label class="field"><span>目标人群</span><input v-model.trim="form.audience" maxlength="100" required placeholder="例如，运营管理部专业岗"/></label>
        <label class="field"><span>培训形式</span><select v-model="form.delivery"><option v-for="t of ['不限','线上','线下','混合']" :key="t">{{ t }}</option></select></label>
        </template>
        <label class="field"><span>期望日期（选填）</span><input type="date" v-model="form.due"/></label>
        <label class="field span-2"><span>学习目标与应用场景</span><textarea v-model.trim="form.goal" maxlength="1000" required placeholder="描述工作中遇到的问题，以及学完后希望掌握的技能。"/></label>
      </div>
      <footer class="form-actions"><button class="btn white" type="button" @click="form=null">取消</button><button class="btn">提交需求</button></footer>
    </form>
  </Modal>
  <Modal v-if="chosen" title="受理需求" @close="chosen=null">
    <p class="notice">{{chosen.title}}　·　{{chosen.goal}}</p>
    <form @submit.prevent="save">
      <div class="form-grid">
        <label class="field span-2"><span>处理方式</span><select v-model="decision.action">
          <option v-if="!hasChildren" value="GRANT">匹配已有课程并授权给申请人</option>
          <option value="ASSIGN">立项并指派开发</option>
          <option v-if="chosen.kind!=='ACCESS' && targets.length && !hasChildren" value="MERGE">合并至同类需求</option>
          <option value="REJECT">驳回并说明原因</option>
        </select></label>
        <div class="field span-2" v-if="decision.action==='GRANT'">
          <span>为 {{actor(chosen.requester)}} 开通一门课程</span>
          <input v-model="grantSearch" type="search" aria-label="搜索授权课程" placeholder="按课程名称、编号或分类搜索" @input="decision.courseId=null"/>
          <select v-model="decision.courseId" aria-label="选择授权课程" required>
            <option :value="null" disabled>{{published.length?'请选择匹配的课程':'未找到匹配课程'}}</option>
            <option v-for="c in published" :value="c.id" :key="c.id">{{c.title}}</option>
          </select>
        </div>
        <label v-else-if="decision.action==='ASSIGN'" class="field span-2"><span>课程开发人</span>
          <select v-model="decision.assignee" required><option v-for="person of people" :key="person.id" :value="person.id">{{person.display_name}} · {{person.username}}</option></select>
          <small>将在开发人的“我的课程创作”中生成草稿。内容审核通过后，再由内训师拟定参训人员。</small>
        </label>
        <label v-else-if="decision.action==='MERGE'" class="field span-2"><span>合并至</span>
          <select v-model="decision.target" required><option v-for="t in targets" :key="t.id" :value="t.id">#{{t.id}}　{{t.title}}</option></select>
        </label>
        <label class="field span-2"><span>处理说明</span><textarea v-model.trim="decision.note" required maxlength="500"/></label>
      </div>
      <footer class="form-actions"><button class="btn white" type="button" @click="chosen=null">取消</button><button class="btn">确认处理</button></footer>
    </form>
  </Modal>
</template>
<style scoped>
.flow,.bar{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.flow{margin-bottom:16px;padding:20px;background:#00274c;color:white}
.flow div{display:flex;align-items:center;gap:10px;font-size:13px}
.flow b{font-size:13px;color:#ffcb0b;letter-spacing:1px}
.need{margin:12px 0;overflow-wrap:anywhere}
.kind{color:var(--blue);background:#edf4ff;border-radius:5px;padding:5px 10px;font-size:12px;max-width:100%}
.goal{line-height:1.75;margin:12px 0;color:#44586f}
.meta{color:#64758c;line-height:1.75;font-size:12px}
.tracking{margin-top:14px;background:#f3f7fc;border-left:3px solid var(--blue);padding:12px 15px;font-size:13px;line-height:1.8}
.tracking .bar{margin-top:8px}
.notice,.need h2,.btn-row{max-width:100%;overflow-wrap:anywhere}
@media(max-width:600px){.flow{display:grid;grid-template-columns:1fr 1fr;padding:16px}.flow div{font-size:11px;gap:5px}.form-grid{grid-template-columns:1fr}}
</style>
