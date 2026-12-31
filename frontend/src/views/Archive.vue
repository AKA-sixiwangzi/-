<script setup>
import { useRoute } from 'vue-router'
import { categories as categoryNames } from '../lib/categories.js'
import EditCourse from '../components/EditCourse.vue'
import AccessRoster from '../components/AccessRoster.vue'
import { courseAccessCounts } from '../lib/access-roster.js'
import CourseVisibility from '../components/CourseVisibility.vue'
import { computed, ref } from 'vue'
import { demo, session, perform, toast } from '../lib/api.js'
import { blockers, family, newRevision, revision, sampleEdition } from '../lib/academy-catalog.js'
import { dateText } from '../lib/rules.js'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import Empty from '../components/Empty.vue'
import Status from '../components/Status.vue'

const admin = session.mode==='demo' && session.me?.roles.includes('ADMIN')
const data = ref(admin ? demo.read() : null)
const accessCourse=ref(null), rosterCourse=ref(null)
const counts = computed(() => courseAccessCounts(data.value))
function changeAccess() {
  accessCourse.value = rosterCourse.value
  rosterCourse.value = null
}
const search=ref(''), tab=ref('全部'), category=ref(String(useRoute().query.category || '')), inspect=ref(null), edit=ref(null), reason=ref('')
const name=(id)=>data.value.users.find((u)=>u.id===id)?.display_name||'—'
const code=(id)=>'XN-'+String(id).padStart(3,'0')
const tags = {全部:[],当前版:['PUBLISHED'],草稿:['DRAFT','REJECTED'],待审版:['PENDING'],历史版:['ARCHIVED']}
const families = computed(()=>{
  const groups = new Map()
  for(const c of data.value.courses) {
    const id = family(c)
    if (!groups.has(id)) groups.set(id,{id,versions: id===1?[sampleEdition]:[]})
    groups.get(id).versions.push(c)
  }
  return [...groups.values()].map((g)=>{
    g.versions.sort((a,b)=>revision(b)-revision(a))
    g.current=g.versions.find((c)=>c.status==='PUBLISHED')
    g.revising=g.versions.find((c)=>c.revises && ['DRAFT','PENDING','REJECTED'].includes(c.status))
    g.display=g.current||g.versions[0]
    return g
  })
})
const categories = computed(()=>[...new Set([...categoryNames(data.value), ...data.value.courses.map(c=>c.category)])])
const filtered=computed(()=>families.value.map((group)=>{
  const q=search.value.trim().toLowerCase()
  const versions=group.versions.filter((c)=>
    (!category.value || c.category===category.value) &&
    (tab.value==='全部'||tags[tab.value].includes(c.status)) &&
    [code(group.id),c.title,name(c.owner_id)].some((t)=>t.toLowerCase().includes(q)))
  return {...group, versions}
}).filter((g)=>g.versions.length))
const related=(list,c)=>c.example?c[list]:data.value[list].filter((r)=>r.course_id===c.id)
const learners=(c)=>c.example?c.students:c.student_snapshot || related('enrollments',c)
const needs = computed(()=>edit.value ? blockers(data.value,edit.value.id) : [])
function start(c) {edit.value=c;reason.value=''}
async function create(){
  await perform(()=>{
    const state=demo.read()
    const draft=newRevision(state,session.demoId,edit.value.id,reason.value)
    demo.save(state)
    data.value=state
    edit.value=null
    tab.value='全部'
    toast('修订稿已加入'+name(draft.owner_id)+'的课程创作列表')
  })
}
</script>
<template>
  <template v-if="admin">
    <div class="page-heading">
      <div><p class="eyebrow">COURSE ARCHIVE</p><h1>全部课程</h1>
        <p>按课程编号保留每次发布的课件、审核记录和学习情况。</p></div>
      <div class="btn-row"><RouterLink class="btn outline" to="/manage/categories">课程分类管理</RouterLink><RouterLink class="btn" to="/reviews"><Icon name="shield" :size="16"/>前往课程审核</RouterLink></div>
    </div>
    <section class="panel filter-bar">
      <div class="tabs">
        <button v-for="(_,t) in tags" :key="t" :class="{active:t===tab}" @click="tab=t">{{t}}</button>
      </div>
      <div class="filter-controls">
        <select v-model="category" aria-label="课程分类"><option value="">全部分类</option><option v-for="c of categories" :key="c">{{c}}</option></select>
        <div class="search-input"><Icon name="search" :size="17"/><input v-model="search" aria-label="搜索课程档案" placeholder="课程名、编号或作者"/></div>
      </div>
    </section>
    <div class="list-summary">共 <b>{{filtered.length}}</b> 门课程<span>历史版本只读，不能派课或开考。</span></div>
    <Empty v-if="!filtered.length" title="未找到相符的课程" text="试试历史标题、作者姓名或课程编号。">
      <button class="btn white" @click="tab='全部';search='';category=''">清除筛选</button>
    </Empty>
    <article v-for="g in filtered" :key="g.id" class="panel group">
      <header class="bar">
        <div class="btn-row">
          <span class="code">{{code(g.id)}}</span>
          <h2>{{g.display.title}}</h2>
          <span class="muted">{{g.display.category}} · {{name(g.display.owner_id)}}</span>
        </div>
        <EditCourse v-if="g.current?.owner_id === session.demoId" :course="g.current" :courses="data.courses" from="creation" primary/>
        <button v-else-if="g.current && !g.revising" class="btn outline small" @click="start(g.current)"><Icon name="plus" :size="15"/>发起修订</button>
        <small v-else-if="g.revising" class="muted">V{{revision(g.revising)}} 修订中</small>
      </header>
      <div class="timeline">
        <section v-for="c in g.versions" :key="revision(c)" class="bar edition" :class="{current:c.status==='PUBLISHED'}">
          <div class="version">
            <b>V{{revision(c)}}</b>
            <span class="status published" v-if="c.status==='PUBLISHED'">当前版</span>
            <span v-else-if="c.status==='ARCHIVED'" class="status closed">历史版</span>
            <Status v-else :value="c.status"/>
          </div>
          <div class="info">
            <strong v-if="c.title!==g.display.title">{{c.title}}　</strong>{{related('lessons',c).length}} 节视频　·　{{related('materials',c).length}} 份资料<span v-if="c.status!=='PUBLISHED'">　·　{{learners(c).length}} 名学员</span>
            <p v-if="c.change_note || c.reason" class="note">{{c.change_note || c.reason}}</p>
          </div>
          <div class="btn-row">
            <template v-if="c.status==='PUBLISHED'">
              <span class="tag">{{c.elective?'公共课程':'仅授权可见'}}</span>
              <button class="btn white small" @click="rosterCourse=c">
                <Icon name="users" :size="15"/>权限名单（{{ counts.get(c.id) }}）
              </button>
              <button class="btn outline small" @click="accessCourse=c">课程权限</button>
            </template>
            <RouterLink v-if="c.status==='PUBLISHED'" :to="'/courses/'+c.id+'?preview=1'" class="text-link">预览</RouterLink>
            <button class="text-link" @click="inspect=c">查看档案 <Icon name="right" :size="14"/></button>
          </div>
        </section>
      </div>
    </article>
    <AccessRoster v-if="rosterCourse" kind="courses" :id="rosterCourse.id"
      @close="rosterCourse=null" @manage="changeAccess"/>
    <CourseVisibility v-if="accessCourse" :course="accessCourse" :state="data" @close="accessCourse=null" @saved="data=demo.read();accessCourse=null"/>
    <Modal v-if="inspect" title="课程版本档案" @close="inspect=null">
      <div class="file">
        <h2>V{{revision(inspect)}}　{{inspect.title}}</h2>
        <p>{{inspect.description}}</p>
        <p v-if="inspect.example" class="notice gold">示例历史档案，仅供查阅，不影响当前学员的进度。</p>
        <p v-if="inspect.change_note">修订说明　{{inspect.change_note}}</p>
        <p v-if="inspect.archived_at">归档时间　{{dateText(inspect.archived_at)}}</p>
        <h3>章节与资料</h3>
        <p v-for="(l,i) of related('lessons',inspect)" :key="i">{{i+1}}.　{{l.title}} · {{l.duration_seconds}} 秒</p>
        <details v-for="(m,i) of related('materials',inspect)" :key="i">
          <summary>{{m.title}}　·　{{m.material_type||'TEXT'}}</summary>
          <p>{{m.content || data.files.find((f)=>f.id===m.asset_id)?.name || m.external_url || '仅存档资料信息'}}</p>
        </details>
        <h3>历史学习记录</h3>
        <div v-for="e in learners(inspect)" :key="e.user_id" class="bar person">
          <span>{{name(e.user_id)}}</span><span>{{e.completed?'已完成':'未完成'}}{{e.completed_at?' · '+dateText(e.completed_at):''}}</span>
        </div>
        <p v-if="!learners(inspect).length">暂无分配记录</p>
        <template v-if="!inspect.example">
          <h3>内容审核</h3>
          <p v-for="r of related('reviews',inspect)" :key="r.id">{{name(r.actor_id)}} · {{dateText(r.created_at)}} · {{r.action==='APPROVE'?'通过':'退回'}}　{{r.note}}</p>
          <p v-if="!related('reviews',inspect).length">暂无审核记录</p>
        </template>
      </div>
    </Modal>
    <Modal v-if="edit" title="发起课程修订" @close="edit=null">
      <form @submit.prevent="create">
        <div class="notice">{{edit.title}}　V{{revision(edit)}} → V{{revision(edit)+1}}<br/>
          复制现有课程内容到{{name(edit.owner_id)}}的创作草稿，学习进度、试卷与成绩保留在原版。作者编辑送审后，由组织发展部审核切换。
        </div>
        <p class="notice gold" v-if="needs.length">原版仍关联{{needs.join('、')}}。可以先准备草稿，处理完上述依赖前暂不允许切换。</p>
        <label class="field"><span>修订原因与要求</span><textarea v-model.trim="reason" maxlength="500" required placeholder="说明哪些内容要修改，以及修改原因"/></label>
        <footer class="form-actions"><button class="btn white" type="button" @click="edit=null">取消</button><button class="btn">创建修订草稿</button></footer>
      </form>
    </Modal>
  </template>
  <Empty v-else title="无权查看课程档案" text="此页仅面向组织发展部的演示身份。"/>
</template>
<style scoped>
.group{margin-bottom:16px;padding:18px 22px;overflow-wrap:anywhere}
.bar,.version{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.bar{justify-content:space-between}
.code,.version b{color:var(--blue);font-weight:650;font-size:13px}
.code{background:#edf4ff;padding:6px 9px;border-radius:5px}
.group h2{font-size:15px;max-width:100%}
.group .btn-row{max-width:100%}
.timeline{margin:15px 0 0 7px;border-left:1px solid #c9daef}
.edition{padding:10px 0 10px 21px;position:relative}
.edition:before{content:'';position:absolute;left:-6px;top:17px;width:9px;height:9px;border:1px solid #b4c2d4;background:#fff;border-radius:50%}
.edition.current:before{background:var(--yellow);border-color:#ecb800}
.version{min-width:110px}
.info{flex:1;min-width:180px;color:#53677f;font-size:13px;line-height:1.65}
.note{color:#6f839a;font-size:12px}
.file{overflow-wrap:anywhere}
.file h3{font-size:14px;margin:22px 0 10px;color:var(--blue)}
.file p,.file details,.person{line-height:1.8;font-size:13px;color:#485c74;margin:7px 0}
.file details,.person{background:#f4f8fc;padding:8px 12px;border-radius:6px}
.file summary{cursor:pointer;font-weight:600}
@media(max-width:630px){.filter-controls{flex-wrap:wrap;max-width:100%}.filter-controls>*{max-width:100%}.edition .info{min-width:100%}.group{padding:16px}.timeline{margin-top:9px}}
</style>
