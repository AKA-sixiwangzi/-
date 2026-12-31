<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import AuthorCourse from '../components/AuthorCourse.vue'
import EditCourse from '../components/EditCourse.vue'
import { revision, revisionFor } from '../lib/academy-catalog.js'
import CourseLearners from '../components/CourseLearners.vue'
import { api, session } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import Icon from '../components/Icon.vue'
import Status from '../components/Status.vue'
import Empty from '../components/Empty.vue'
import LoadState from '../components/LoadState.vue'
const route = useRoute()
const courseId = Number(route.query.course)
const demo = session.mode === 'demo'
const detailId = demo && route.query.detail
const courses = ref([])
const rows = computed(() => courses.value
  .filter(c => !demo || !c.revises || !courses.value.some(base => base.id === c.revises && base.status === 'PUBLISHED'))
  .map(c => ({...c, draft: revisionFor(courses.value, c)})))
const { loading, error, reload } = useLoad(
  async () => { if (!courseId && !detailId) courses.value = await api('/dashboards/teaching') },
)
</script>
<template>
  <AuthorCourse v-if="detailId"/>
  <CourseLearners v-else-if="courseId" :course-id="courseId" />
  <template v-else>
  <div class="page-heading">
    <div>
      <p class="eyebrow">INSTRUCTOR WORKSPACE</p>
      <h1>{{session.mode==='demo'?'我的课程 · 授课工作台':'授课工作台'}}</h1>
      <p>关注每一位学员的进展，让好内容带来真实成长。</p>
    </div>
    <div class="btn-row">
      <RouterLink to="/teaching/plans" class="btn white"
        ><Icon name="calendar" :size="16" />计划跟进看板</RouterLink
      ><RouterLink to="/creation" class="btn"><Icon name="plus" :size="16" />创作课程</RouterLink>
    </div>
  </div>
  <div class="notice">
    {{demo ? '点击课程名称查看详情。修改已发布的课程会生成独立草稿，组织发展部审核通过后更新，学员可继续学习。' : '此工作区只展示归属于你的课程及相关学习记录。'}}
  </div>
  <LoadState :loading="loading" :error="error" @retry="reload"
    ><div class="kpi-grid">
      <article class="kpi">
        <div class="kpi-top">
          我的课程<i class="blue"><Icon name="book" /></i>
        </div>
        <div class="kpi-value">{{ rows.length }}<small>门</small></div>
      </article>
      <article class="kpi">
        <div class="kpi-top">
          已发布课程<i class="green"><Icon name="checks" /></i>
        </div>
        <div class="kpi-value">
          {{ rows.filter((c) => c.status === 'PUBLISHED').length }}<small>门</small>
        </div>
      </article>
      <article class="kpi">
        <div class="kpi-top">
          参训人课任务<i class="gold"><Icon name="users" /></i>
        </div>
        <div class="kpi-value">
          {{ rows.reduce((s, c) => s + Number(c.learner_count || 0), 0) }}<small>项</small>
        </div>
      </article>
      <article class="kpi">
        <div class="kpi-top">
          完成任务<i class="violet"><Icon name="award" /></i>
        </div>
        <div class="kpi-value">
          {{ rows.reduce((s, c) => s + Number(c.completed_count || 0), 0) }}<small>项</small>
        </div>
      </article>
    </div>
    <div v-if="rows.length" class="table-wrap teaching-courses">
      <table>
        <thead>
          <tr>
            <th>课程</th>
            <th>发布状态</th>
            <th>参训人数</th>
            <th>完成人数</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in rows" :key="c.id">
            <td>
              <RouterLink v-if="demo && c.status !== 'ARCHIVED'" class="name" :to="{path:'/teaching',query:{detail:c.id}}">{{ c.title }}</RouterLink>
              <strong v-else>{{ c.title }}</strong>
              <small v-if="demo">{{ c.category }} · V{{ revision(c) }}</small>
              <small v-if="c.draft" class="revision">V{{revision(c.draft)}} 修改稿 · {{ c.draft.title }} <Status :value="c.draft.status"/></small>
              <small v-if="(c.draft || c).status==='REJECTED'" class="revision">退回意见　{{ (c.draft || c).review_note }}</small>
            </td>
            <td><Status :value="c.status" /></td>
            <td>{{ c.learner_count }}</td>
            <td>{{ c.completed_count }}</td>
            <td><div class="actions">
              <template v-if="demo && c.status !== 'ARCHIVED'">
                <RouterLink class="text-link" :to="{path:'/teaching',query:{detail:c.id}}">课程详情</RouterLink>
                <EditCourse :course="c" :courses="courses"/>
              </template>
              <RouterLink class="text-link" :to="{path:'/teaching',query:{course:c.id}}">学习情况与作业</RouterLink>
            </div></td>
          </tr>
        </tbody>
      </table>
    </div>
    <Empty
      v-else
      title="你的授课故事，即将开始"
      text="点击创作课程，保存后即可在这里查看草稿。" /></LoadState>
  </template>
</template>

<style scoped>
.name{font-weight:600;color:var(--navy)}
.name:hover{color:var(--blue);text-decoration:underline}
.teaching-courses small{display:block;color:#607591;line-height:1.6;margin-top:5px}
.teaching-courses .revision{color:var(--blue)}
.teaching-courses td:first-child{max-width:380px;white-space:normal;overflow-wrap:anywhere}
.teaching-courses .actions{display:flex;gap:10px 18px;flex-wrap:wrap}
@media(max-width:950px){
  .teaching-courses{background:transparent;box-shadow:none;border:0}
  table,tbody{display:block;width:100%;min-width:0}
  thead{display:none}
  tr{display:flex;gap:9px 16px;align-items:center;flex-wrap:wrap;background:white;padding:18px;margin:12px 0;border:1px solid var(--line);border-radius:12px}
  .teaching-courses td{padding:0;border:none}
  .teaching-courses td:first-child,.teaching-courses td:last-child{flex:0 0 100%;max-width:100%}
  .teaching-courses td:nth-child(3)::before{content:'参训 '}
  .teaching-courses td:nth-child(4)::before{content:'完成 '}
  .teaching-courses .actions{padding-top:12px;border-top:1px solid var(--line)}
}
</style>
