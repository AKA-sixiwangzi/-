<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api, session } from '../lib/api.js'
import { revision, revisionFor } from '../lib/academy-catalog.js'
import { useLoad } from '../lib/load.js'
import { dateText } from '../lib/rules.js'
import EditCourse from './EditCourse.vue'
import Icon from './Icon.vue'
import Status from './Status.vue'
import LoadState from './LoadState.vue'

const route = useRoute()
const id = Number(route.query.detail)
const teaching = route.path === '/teaching'
const from = teaching ? 'teaching' : 'creation'
const courses = ref([]), detail = ref(null), history = ref([])
const course = computed(() => detail.value?.course)
const draft = computed(() => revisionFor(courses.value,course.value))
const original = computed(() => courses.value.find(c => c.status === 'PUBLISHED' && c.id === course.value.revises))
const {loading,error,reload} = useLoad(async () => {
  courses.value = await api('/teaching/courses')
  const own = courses.value.find(c => c.id === id && c.owner_id === session.demoId)
  if (!own || own.status === 'ARCHIVED') throw new Error('只能查看自己创建的可用课程。')
  detail.value = await api('/courses/' + id)
  history.value = (await api('/courses/' + id + '/reviews')).reverse()
})
</script>

<template>
  <RouterLink class="back-link" :to="route.path"><Icon name="right" :size="15"/>{{ teaching ? '返回我的课程' : '返回课程创作' }}</RouterLink>
  <LoadState :loading="loading" :error="error" @retry="reload">
    <template v-if="course">
      <div class="page-heading">
        <div>
          <p class="eyebrow">课程详情　/　{{ course.category }}</p>
          <h1>{{ course.title }}</h1>
        </div>
        <div class="btn-row">
          <RouterLink class="btn outline" :to="{path:'/courses/'+id,query:{preview:1,from}}"><Icon name="play" :size="16"/>预览课程</RouterLink>
          <EditCourse :course="course" :courses="courses" :from="from" primary/>
        </div>
      </div>
      <div v-if="draft" class="notice revision">
        <div>修改稿 V{{ revision(draft) }}　<Status :value="draft.status"/>　{{ draft.title }}
          <p>{{ draft.status==='REJECTED' ? '退回意见　'+draft.review_note : draft.change_note || '可继续上传或调整课程内容' }}</p>
        </div>
        <RouterLink class="text-link" :to="{path:route.path, query:{detail:draft.id}}">查看修改稿详情</RouterLink>
      </div>
      <div v-if="original" class="notice revision">
        <div>{{ course.change_note ? '修改说明　' + course.change_note : '修改稿 · 可继续上传或调整课程内容' }}<p>组织发展部审核通过前，学员仍看到 V{{ revision(original) }}。</p></div>
        <RouterLink class="text-link" :to="{path:route.path, query:{detail:original.id}}">查看已发布版本</RouterLink>
      </div>
      <div class="info-grid">
        <article class="panel overview">
          <header><h2>课程介绍</h2><Status :value="course.status"/></header>
          <div class="caption">创建人　{{session.me.user.display_name}}　 ·　版本 V{{ revision(course) }}</div>
          <p class="description">{{ course.description || '尚未填写介绍' }}</p>
          <RouterLink v-if="teaching && course.status==='PUBLISHED'" class="text-link"
            :to="{path:'/teaching',query:{course:id}}">学习情况与作业 <Icon name="right" :size="15"/></RouterLink>
          <div v-if="history.length || course.review_note" class="history">
            <h3>审核记录</h3>
            <p v-for="entry in history" :key="entry.id">
              <small>{{ dateText(entry.created_at) }} · {{ entry.action==='APPROVE' ? '审核通过' : '退回修改' }}</small>
              {{ entry.note }}
            </p>
            <p v-if="!history.length">{{ course.review_note }}</p>
          </div>
        </article>
        <article class="panel syllabus">
          <h2>视频章节 · {{ detail.lessons.length }}</h2>
          <p class="caption" v-if="!detail.lessons.length">未添加视频章节</p>
          <div class="item" v-for="l in detail.lessons" :key="l.id">
            <Icon name="video"/><span>{{ l.title }}<small>{{ l.duration_seconds }} 秒 · 最低观看覆盖率 {{ Math.round(l.coverage_threshold * 100) }}%</small></span>
          </div>
          <h2 class="section-spacer">课程资料 · {{ detail.materials.length }}</h2>
          <p class="caption" v-if="!detail.materials.length">未添加课程资料</p>
          <div class="item" v-for="m in detail.materials" :key="m.id">
            <Icon name="file"/>
            <span>{{ m.title }}<small>{{ m.material_type==='TEXT' ? '文字' : m.material_type==='LINK' ? '网页链接' : m.material_type }}{{ m.file_name ? ' · '+m.file_name : '' }}</small></span>
            <span class="tag">{{ m.required ? '必读' : '选读' }}</span>
          </div>
          <p class="caption">点击“预览课程”可播放视频、阅读或下载资料。预览不计学习进度。</p>
        </article>
      </div>
    </template>
  </LoadState>
</template>

<style scoped>
.info-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:20px;align-items:start}
.info-grid,.revision,.page-heading{overflow-wrap:anywhere}
header,.revision,.item{display:flex;align-items:center;gap:12px;justify-content:space-between}
.revision{margin-bottom:18px;flex-wrap:wrap}
.revision p{margin:6px 0 0}
h2{margin:0;font-size:17px}
.description,.history p{white-space:pre-wrap;line-height:1.8;color:#355173}
.history{margin-top:22px;padding-top:18px;border-top:1px solid var(--line)}
.item{padding:15px 0;border-bottom:1px solid var(--line)}
.item svg{color:var(--blue);flex-shrink:0}
.item>span:first-of-type{flex:1}
small{display:block;color:#62758d;font-size:12px;margin-top:6px}
.caption{margin-top:12px;line-height:1.6}
@media(max-width:800px){.info-grid{grid-template-columns:minmax(0,1fr)}}
</style>
