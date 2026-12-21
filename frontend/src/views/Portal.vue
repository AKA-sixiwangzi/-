<script setup>
import { computed, ref, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api,demo,session,perform,toast } from '../lib/api.js'
import { academicCatalog,searchCatalog } from '../lib/campus.js'
import { learnerPoints } from '../lib/academy-points.js'
import { dateText } from '../lib/rules.js'
import { revision } from '../lib/academy-catalog.js'
import Cover from '../components/Cover.vue'
import PowerScene from '../components/PowerScene.vue'
import Icon from '../components/Icon.vue'
import Empty from '../components/Empty.vue'
const route=useRoute(),router=useRouter()
const home=route.path==='/', study=route.path==='/study', intro=!!route.params.id
const state=shallowRef(demo.read()), uid=session.demoId
const query=ref(String(route.query.q||'')), category=ref(''), condition=ref(''), slide=ref(0)
const tab=ref(['work','notes','saved'].includes(route.query.tab)?route.query.tab:'mine')
const library=computed(()=>academicCatalog(state.value,uid))
const mine=computed(()=>library.value.filter(c=>c.joined).sort((a,b)=>
  Number(!!a.stage_lock)-Number(!!b.stage_lock)||Number(a.complete)-Number(b.complete)||b.updated-a.updated))
const available=computed(()=>library.value.filter(c=>!c.stage_lock))
const openMine=computed(()=>mine.value.filter(c=>!c.stage_lock))
const nextLock=computed(()=>mine.value.find(c=>c.stage_lock))
const saved=computed(()=>library.value.filter(c=>c.saved))
const current=computed(()=>available.value.find(c=>c.id===Number(route.params.id)))
const featured=computed(()=>['solar','safety','ai'].map(t=>available.value.find(c=>c.tone===t)).filter(Boolean))
const focus=computed(()=>featured.value[slide.value]||available.value[0])
const categories=computed(()=>[...new Set((home?available.value:library.value).map(c=>c.category))])
const selected=computed(()=>study?(tab.value==='saved'?saved.value:mine.value):home?available.value:library.value)
const items=computed(()=>searchCatalog(selected.value,query.value,category.value,condition.value))
const completed=computed(()=>mine.value.filter(c=>c.complete).length)
const resume=computed(()=>openMine.value.find(c=>!c.complete&&c.percent>0)||openMine.value.find(c=>!c.complete))
const points=computed(()=>learnerPoints(state.value,uid))
const activeExam=computed(()=>state.value.attempts.some(a=>a.user_id===uid&&a.status==='IN_PROGRESS'&&a.deadline_ms>Date.now()))
const work=computed(()=>mine.value.flatMap(c=>c.assignments.map(a=>({...a,c,submission:state.value.submissions.find(sub=>sub.assignment_id===a.id&&sub.user_id===uid)}))))
const notes=computed(()=>(state.value.studyNotes||[]).filter(n=>n.user_id===uid).map(n=>({...n,c:openMine.value.find(c=>c.id===n.course_id)})).filter(n=>n.c))
const exams=computed(()=>state.value.exams.filter(e=>e.userIds.includes(uid)&&
 !e.courseIds.some(id=>mine.value.some(c=>c.id===id&&c.stage_lock))&&Date.parse(e.end_at)>Date.now()&&!state.value.attempts.some(a=>a.user_id===uid&&a.exam_id===e.id&&(a.passed||a.status==='PENDING_GRADE'))))
const myPlan=computed(()=>state.value.plans.filter(p=>p.status==='PUBLISHED'&&p.userIds.includes(uid)).sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at))[0])
const nickname=session.me.user.display_name
const sectors=computed(()=>[
 ['route','成长路线','阶段通关','/paths'],
 ['calendar','培训计划', myPlan.value ? '查看安排':'个人日程','/plans'],
 ['file','课后作业',work.value.filter(a=>!a.submission).length+' 项待交','/study?tab=work'],
 ['exam','考试中心',exams.value.length+' 场待考','/exams'],
 ['award','培训成果','成绩与证书','/results'],
 ['trend','积分榜',points.value+' 学习积分','/scores'],
])
function save(c){
 const s=demo.read(),rows=s.savedCourses||=[]
 const index=rows.findIndex(r=>r.user===uid&&r.course===c.id)
 if(index===-1)rows.push({user:uid,course:c.id});else rows.splice(index,1)
 demo.save(s);state.value=s
 toast(index===-1?'已加入我的收藏':'已移出收藏')
}
function start(c){
 perform(async()=>{
   if(!c.joined){await api('/courses/'+c.id+'/join','POST');toast('已加入我的学习')}
   await router.push('/courses/'+c.id)
 })
}
function label(c){return c.joined?(c.complete?'复习课程':c.percent?'继续学习':'开始学习'):'加入学习'}
function clear(){query.value='';category.value='';condition.value=''}
function studyTab(key){tab.value=key;clear();router.replace({path:'/study',query:key==='mine'?{}:{tab:key}})}
</script>
<template>
<div class="campus">
  <div v-if="activeExam" class="notice gold">你有正在进行的考试，计时不会暂停。<RouterLink to="/exams" class="text-link">返回考试中心</RouterLink></div>
  <template v-if="intro">
    <RouterLink class="back-link" to="/courses"><Icon name="right" :size="15"/> 返回课程中心</RouterLink>
    <template v-if="current">
      <section class="intro-box panel">
       <Cover :course="current"/>
       <div>
        <div class="course-meta">{{current.category}}　 /　 {{current.format}}　 /　 V{{ revision(current) }}</div>
        <h1>{{current.title}}</h1><p>{{current.description}}</p>
        <div class="course-meta">内训师　{{current.teacher}}　 ·　 {{current.brief}}　 ·　 {{current.elective?'全员可选':'已分配'}}</div>
        <div class="btn-row"><button class="btn yellow" @click="start(current)"><Icon name="play" :size="16"/>{{label(current)}}</button>
        <button class="btn white" @click="save(current)"><Icon name="bookmark" :size="16"/>{{current.saved?'取消收藏':'收藏课程'}}</button></div>
       </div>
      </section>
      <div class="curriculum">
        <section class="panel"><h2>课程目录</h2>
        <div v-for="(l,i) in current.lessons" :key="'l'+l.id" class="entry"><span>第 {{i+1}} 节　{{l.title}}</span><small>视频 · {{l.duration_seconds}} 秒</small></div>
        <div v-for="m in current.materials" :key="'m'+m.id" class="entry"><span>{{m.title}}</span><small>{{m.required?'必读':'选看'}} · {{m.material_type==='TEXT'?'图文':m.material_type}}</small></div>
        </section>
        <section class="panel"><h2>学习要求</h2>
          <p v-if="current.lessons.length">逐节完成规定的有效播放时长和观看覆盖率，跳过的片段不计入进度。</p>
          <p v-if="current.materials.some(m=>m.required)">阅读每份必读资料后，进入课堂逐项确认。</p>
          <p v-if="current.joined">学习进度　<b>{{current.percent}}%</b></p>
          <RouterLink v-for="[key,text] in [['homework','课后作业'],['discussion','课程讨论'],['notes','学习笔记'],['exams','关联考试']]" v-show="current.joined" :key="key" :to="'/courses/'+current.id+'?tab='+key" class="entry">{{text}}<Icon name="right" :size="14"/></RouterLink>
        </section>
      </div>
    </template>
    <Empty v-else title="课程未开放或已归档" text="请从课程中心选择已获授权的当前版本。"/>
  </template>
  <template v-else>
    <template v-if="home">
     <div class="campus-lead">
      <section class="campus-hero" v-if="focus">
        <PowerScene v-if="focus.tone==='solar'"/>
        <Cover v-else :course="focus"/>
        <div class="feature-copy">
         <span><i/>精选好课　 /　{{focus.category}}</span>
         <h1>{{focus.title}}</h1><p>{{focus.description}}</p>
         <RouterLink class="btn yellow" :to="'/intro/'+focus.id">查看课程<Icon name="arrow" :size="17"/></RouterLink>
        </div>
        <div class="feature-dots"><button v-for="(c,i) in featured" :aria-label="'精选课程 '+(i+1)" :key="c.id" :class="{selected:i===slide}" @click="slide=i"/></div>
      </section>
      <aside class="learning-card">
        <header><span class="avatar">{{nickname[0]}}</span><div><h3>{{nickname}}，你好</h3><RouterLink to="/dashboard">学习工作台　→</RouterLink></div></header>
        <div class="my-numbers">
          <RouterLink to="/study"><b>{{mine.length}}</b>我的课程</RouterLink>
          <RouterLink to="/results"><b>{{completed}}</b>已完成</RouterLink>
          <RouterLink to="/scores"><b>{{points}}</b>学习积分</RouterLink>
        </div>
        <template v-if="resume">
          <h3>{{resume.title}}</h3>
          <div class="resume-progress"><div class="progress"><i :style="{width:resume.percent+'%'}"/></div><b>{{resume.percent}}%</b></div>
          <RouterLink class="btn full" :to="'/courses/'+resume.id"><Icon name="play" :size="16"/>{{label(resume)}}</RouterLink>
        </template>
        <template v-else-if="nextLock">
          <h3>下一步 · 阶段通关</h3>
          <small class="stage-hint">{{nextLock.stage_lock}}</small>
          <RouterLink class="btn full" :to="'/paths?path='+nextLock.locked_path_id"><Icon name="route" :size="16"/>查看通关任务</RouterLink>
        </template>
        <template v-else><p class="course-meta">暂时没有待完成课程，可以自主选修。</p><RouterLink class="btn full" to="/courses">去课程中心</RouterLink></template>
      </aside>
     </div>
     <nav class="quick-sectors" aria-label="学习服务">
       <RouterLink v-for="[icon,title,caption,to] in sectors" :key="to" :to="to">
        <i><Icon :name="icon" :size="23"/></i><span><b>{{title}}</b><small>{{caption}}</small></span>
       </RouterLink>
     </nav>
    </template>
    <div v-if="study" class="study-heading">
      <div><h1>我的学习</h1><p>已完成 {{completed}} / {{mine.length}} 门　·　{{points}} 学习积分</p></div>
      <nav class="study-tools" aria-label="我的学习服务">
        <RouterLink class="btn white" to="/dashboard"><Icon name="home" :size="16"/>学习工作台</RouterLink>
        <RouterLink class="btn white" to="/offline-training"><Icon name="teach" :size="17"/>线下培训与出勤</RouterLink>
        <RouterLink class="btn white" to="/scores"><Icon name="trend" :size="16"/>学习积分榜</RouterLink>
        <RouterLink class="btn" to="/results"><Icon name="award" :size="16"/>培训成果</RouterLink>
      </nav>
    </div>
    <div v-if="study" class="tabs page-tabs">
      <button v-for="[v,t] in [['mine','我的课程'],['work','课后作业'],['notes','学习笔记'],['saved','收藏课程']]" :key="v" :class="{active:v===tab}" @click="studyTab(v)">{{t}}</button>
    </div>
    <template v-if="study && tab==='work'">
      <div class="panel"><h2>全部作业 · {{work.length}}</h2>
      <RouterLink v-for="a in work" :key="a.id" :to="'/courses/'+a.course_id+'?tab=homework'" class="entry">
        <div><h3>{{a.title}}</h3><p>{{a.c.title}}</p></div><small>{{!a.submission?'去提交':a.submission.score==null?'待评阅':a.submission.score+' 分'}}　→</small>
      </RouterLink>
      <Empty v-if="!work.length" title="暂无课后作业" text="加入课程后，讲师布置的作业会汇总到这里。"/></div>
    </template>
    <template v-else-if="study && tab==='notes'">
      <section class="panel"><h2>学习笔记</h2>
        <p v-if="activeExam">考试期间暂不开放笔记。</p>
        <template v-else>
         <RouterLink v-for="n in notes" :key="n.id" :to="'/courses/'+n.course_id+'?tab=notes'" class="entry">
           <div><h3>{{n.c.title}}</h3><p>{{n.text}}</p></div><small>{{dateText(n.created_at)}} →</small>
         </RouterLink>
         <Empty v-if="!notes.length" title="还没有笔记" text="进入任意一门课程，打开“学习笔记”即可记录重点。"/>
         <RouterLink class="text-link" to="/study">返回我的课程 →</RouterLink>
        </template>
      </section>
    </template>
    <template v-else>
     <div class="catalog-title" v-if="!study">
       <h1>{{home?'课程推荐':'课程中心'}}</h1>
       <RouterLink v-if="home" to="/courses" class="text-link">全部课程<Icon name="right" :size="16"/></RouterLink>
       <RouterLink v-else class="btn white" to="/needs"><Icon name="plus" :size="16"/>提出新课需求</RouterLink>
     </div>
     <section class="academy-filter" :class="{simple:home}">
      <div class="category-list"><button :class="{chosen:!category}" @click="category=''">全部分类</button>
      <button v-for="v in categories" :key="v" :class="{chosen:category===v}" @click="category=v">{{v}}</button></div>
      <div class="class-query" v-if="!home">
       <input v-model="query" aria-label="搜索课程" placeholder="搜索课程名称、讲师或简介"/>
       <select aria-label="课程筛选" v-model="condition">
        <option value="">全部课程</option><option v-if="!study" value="open">可选修</option><option value="joined">已加入</option>
        <option value="todo">待完成</option><option value="done">已完成</option>
        <option value="video">视频课</option><option value="text">图文课</option>
       </select><span>共 {{items.length}} 门</span>
      </div>
     </section>
     <div class="class-grid">
      <article v-for="c in items" :key="c.id" class="class-tile">
        <template v-if="c.stage_lock">
          <div class="covered-tile"><Cover :course="c"/><span><Icon name="lock" :size="17"/>阶段未解锁</span></div>
          <div class="class-info">
            <h3>{{c.title}}</h3>
            <p>{{c.stage_lock}}</p>
            <footer><span>{{c.format}}</span><RouterLink :to="'/paths?path='+c.locked_path_id">查看解锁条件 →</RouterLink></footer>
          </div>
        </template>
        <template v-else>
        <RouterLink :to="'/intro/'+c.id" :aria-label="'介绍：'+c.title"><Cover :course="c"/></RouterLink>
        <button class="collect" :class="{saved:c.saved}" :aria-label="(c.saved?'取消收藏':'收藏')+c.title" :aria-pressed="c.saved" @click="save(c)"><Icon name="bookmark" :size="16"/></button>
        <div class="class-info">
          <RouterLink :to="'/intro/'+c.id"><h3>{{c.title}}</h3></RouterLink>
          <p>讲师　{{c.teacher}}　 ·　 {{c.brief}}</p>
          <footer><span :class="{free:!c.joined}">{{c.complete?'已完成':c.joined?'学习进度 '+c.percent+'%':'自主选修'}}</span>
          <RouterLink :to="c.joined?'/courses/'+c.id:'/intro/'+c.id">{{c.joined?label(c):'查看课程'}} →</RouterLink></footer>
        </div>
        </template>
      </article>
     </div>
     <div v-if="!items.length" class="panel">
       <Empty title="没有匹配的课程" :text="tab==='saved'?'点击课程卡片的收藏图标保存感兴趣的课程。':'可调整筛选条件，或向组织发展部提出新课需求。'"/>
       <div class="btn-row"><button class="btn white" @click="clear">清除筛选</button><RouterLink class="btn" :to="study?'/courses':'/needs'">{{study?'浏览课程':'提出需求'}}</RouterLink></div>
     </div>
    </template>
    <section class="share-course">
      <div><h2>人人都能成为内训师</h2><p>分享你的工作经验，课程审核发布后即可拥有授课工作台。</p></div>
      <div class="btn-row"><RouterLink to="/needs" class="btn white">提出新课需求</RouterLink><RouterLink to="/creation" class="btn">创建我的课程</RouterLink></div>
    </section>
  </template>
</div>
</template>
<style scoped>
.stage-hint { font-size:13px; color:#54708f; }
.covered-tile { position:relative; }
.covered-tile span {
  position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
  gap:7px; background:#09234199; color:#fff; font-size:14px; font-weight:600;
}
@media(max-width:600px) { .covered-tile span{font-size:12px} }
.study-tools {
  display: flex;
  gap: 10px;
}
.study-tools .btn {
  font-size: 13px;
  gap: 7px;
}
.study-tools .white svg {
  color: var(--blue);
}
.study-tools .white:hover {
  border-color: var(--blue);
  color: var(--blue);
}
@media (max-width: 880px) {
  .study-heading { flex-wrap: wrap; }
  .study-tools { width: 100%; display: grid; grid-template-columns: repeat(4, 1fr); }
  .study-tools .btn { padding: 10px 4px; }
}
@media (max-width: 610px) {
  .study-tools { grid-template-columns: repeat(2, 1fr); gap: 8px; }
}
</style>
