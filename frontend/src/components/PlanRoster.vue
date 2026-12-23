<script setup>
import { computed,ref } from 'vue'
import { session,demo } from '../lib/api.js'
import { dateText } from '../lib/rules.js'
const props=defineProps({detail:Object})
const state=ref('全部'), search=ref(''), department=ref(''), expanded=ref(null)
const data=computed(()=>session.mode==='demo'&&props.detail?demo.read():null)
const members=computed(()=>props.detail.members.map(member=>{
  const tasks=[]
  for(const item of props.detail.courses){
    const person=item.learners.find(l=>l.id===member.id)
    if(!person) continue
    if(props.detail.plan.mode!=='线下')tasks.push({name:item.course.title,kind:'课程',text:person.completed?'已完成':'待学习',done:!!person.completed})
    for(const a of person.assignment_results||[])tasks.push({name:a.title,kind:'作业',course:item.course.id,owner:item.course.owner_id,text:a.status==='SUBMITTED'?'待评阅':a.score!=null?a.score+' 分':'未提交',optional:true})
  }
  for(const exam of props.detail.plan_exams||[]){
    const result=exam.results.find(t=>t.user_id===member.id)
    if(result)tasks.push({name:exam.title,kind:'考试',text:result.status==='PENDING_GRADE'?'待评阅':result.passed?'通过 · '+result.score+' 分':result.score!=null?'未通过 · '+result.score+' 分':result.status==='IN_PROGRESS'?'作答中':'待考试',done:result.passed})
  }
  for(const event of props.detail.offline_sessions||[]){
    const record=data.value?.offlineAttendance.find(a=>a.session_id===event.id&&a.user_id===member.id)
    if(record)tasks.push({name:event.title,kind:'线下',text:{PRESENT:'已出勤',REGISTERED:'待签到',ABSENT:'缺席',EXCUSED:'请假'}[record.status],done:record.status==='PRESENT',optional:props.detail.plan.requiredSessionId!==event.id})
  }
  const required=tasks.filter(t=>!t.optional)
  const total=required.length, count=required.filter(t=>t.done).length
  return {...member,tasks,total,count,passed:total>0&&total===count,grading:tasks.some(t=>t.text==='待评阅'),makeup:required.some(t=>['缺席','请假'].includes(t.text))}
}))
const area=computed(()=>members.value.filter(m=>(!department.value||m.department_id===department.value)&&m.display_name.includes(search.value.trim())))
const groups=computed(()=>({
  全部:area.value,已达成:area.value.filter(m=>m.passed),未达成:area.value.filter(m=>!m.passed),
  待评阅:area.value.filter(m=>m.grading),待补训:area.value.filter(m=>m.makeup),
}))
const rate=(n,d)=>d?Number((100*n/d).toFixed(2))+'%':'—'
</script>
<template>
<section class="panel roster">
  <div class="summary"><div><h2>达成情况与任务明细</h2>
  <p>人员达成率 <strong>{{rate(groups.已达成.length,area.length)}}</strong>　必修任务完成率 <strong>{{rate(area.reduce((s,m)=>s+m.count,0),area.reduce((s,m)=>s+m.total,0))}}</strong></p></div>
  <div class="btn-row"><input aria-label="按学员姓名筛选" v-model="search" placeholder="搜索参训人"/>
  <select v-if="data" aria-label="筛选部门" v-model="department"><option value="">全部参训部门</option><option v-for="d in data.departments.filter(d=>members.some(m=>m.department_id===d.id))" :key="d.id" :value="d.id">{{d.name}}</option></select></div></div>
  <div class="tabs"><button v-for="(rows,key) in groups" :key="key" :class="{active:state===key}" @click="state=key">{{key}} {{rows.length}}</button></div>
  <article v-for="m in groups[state]" :key="m.id">
    <button class="person" @click="expanded=expanded===m.id?null:m.id">
      <strong>{{m.display_name}}</strong><span>{{m.count}} / {{m.total}} 项</span>
      <span>{{m.passed?'已达成':m.makeup?'待补训':m.grading?'待评阅':'未达成'}}</span>
      <b>{{expanded===m.id?'收起':'任务明细'}} {{expanded===m.id?'−':'+'}}</b>
    </button>
    <div v-if="expanded===m.id" class="task-list">
      <p v-for="(t,i) in m.tasks" :key="i"><span>{{t.kind}} · {{t.name}} {{t.optional?'（不计入达成）':''}}</span><strong>{{t.text}}</strong>
        <RouterLink v-if="t.kind==='作业' && (session.me.roles.includes('ADMIN') || t.owner===session.me.user.id)"
          :to="{path:'/teaching',query:{course:t.course,learner:m.id,plan:detail.plan.id}}" class="text-link">查看学员与作业</RouterLink>
      </p>
      <div class="btn-row" v-if="session.me.roles.some(r=>['INSTRUCTOR','ADMIN'].includes(r))">
        <RouterLink v-if="m.tasks.some(t=>t.kind==='考试'&&t.text==='待评阅')" class="text-link" to="/assessment">考试阅卷</RouterLink>
        <RouterLink v-if="m.tasks.some(t=>t.kind==='线下')" class="text-link" to="/offline-training">线下登记</RouterLink>
      </div>
    </div>
  </article>
  <p v-if="!groups[state].length">暂无匹配的参训人</p>
  <p class="caption">仅计算当前可见范围，按人员或部门筛选后重算。待评阅、待补训为跟进标签。{{detail.plan.requiredSessionId?'本期须现场出勤。':'本期线下记录单列。'}}作业单独跟进。</p>
</section>
</template>
<style scoped>
.roster{padding:20px 22px;margin-bottom:20px}
.summary,.task-list p{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.roster h2{font-size:17px}
.roster p{font-size:13px;color:#496581;margin:10px 0;line-height:1.6}
.roster .caption{font-size:12px;margin-bottom:0}
.roster select,.roster input{width:145px;height:38px;border:1px solid #d7e2f2;border-radius:8px;padding:8px;font-size:13px;background:white;color:#2e4967}
.roster .tabs{margin:12px 0;flex-wrap:wrap}
.person{display:grid;grid-template-columns:1.2fr 1fr 1fr 1fr;align-items:center;gap:8px;padding:16px 0;text-align:left;border:0;border-top:1px solid #e8edf5;background:transparent;cursor:pointer;color:#345374;width:100%;font-size:13px;overflow-wrap:anywhere}
.person b{text-align:right;color:#003f98}
.task-list{background:#f4f8ff;padding:5px 16px 10px;border-radius:10px;overflow-wrap:anywhere}
@media(max-width:600px){.roster{padding:14px}.roster input,.roster select{max-width:100%;width:128px}.person{font-size:12px;grid-template-columns:1fr 1fr 1fr 1.15fr}}
</style>
