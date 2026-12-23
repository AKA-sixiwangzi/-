<script setup>
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import CourseLearners from '../components/CourseLearners.vue'
import { api, session } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import Icon from '../components/Icon.vue'
import Status from '../components/Status.vue'
import Empty from '../components/Empty.vue'
import LoadState from '../components/LoadState.vue'
const route = useRoute()
const courseId = Number(route.query.course)
const rows = ref([])
const { loading, error, reload } = useLoad(
  async () => { if (!courseId) rows.value = await api('/dashboards/teaching') },
)
</script>
<template>
  <CourseLearners v-if="courseId" :course-id="courseId" />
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
    此工作区只展示归属于你的课程及相关学习记录。你的个人学习情况仍在“学习工作台”。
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
    <div v-if="rows.length" class="table-wrap">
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
              <strong>{{ c.title }}</strong>
            </td>
            <td><Status :value="c.status" /></td>
            <td>{{ c.learner_count }}</td>
            <td>{{ c.completed_count }}</td>
            <td><RouterLink class="text-link" :to="{path:'/teaching',query:{course:c.id}}">学习情况与作业</RouterLink></td>
          </tr>
        </tbody>
      </table>
    </div>
    <Empty
      v-else
      title="你的授课故事，即将开始"
      text="课程审核发布后，就能在这里查看学员进展。" /></LoadState>
  </template>
</template>
