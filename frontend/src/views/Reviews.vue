<script setup>
import { useRoute } from 'vue-router'
import { ref } from 'vue'
import { api, demo, perform, resource, session, ui } from '../lib/api.js'
import { blockers, revision } from '../lib/academy-catalog.js'
import CourseChanges from '../components/CourseChanges.vue'
import { useLoad } from '../lib/load.js'
import Modal from '../components/Modal.vue'
import Status from '../components/Status.vue'
import LoadState from '../components/LoadState.vue'
import Empty from '../components/Empty.vue'
import Icon from '../components/Icon.vue'
const route = useRoute()
const local = session.mode === 'demo'
const authors = ref(new Map())
const author = course => authors.value.get(course.owner_id) || course.owner_name || ('ID ' + course.owner_id)
const original = ref(null)
const holds = ref([])
let linked = false
const rows = ref([]),
  selected = ref(null),
  detail = ref(null),
  approve = ref(true),
  supplements = ref([]),
  extra = ref(null),
  note = ref('')
const { loading, error, reload } = useLoad(async () => {
  rows.value = await api('/admin/courses/pending')
  if (local) {
    supplements.value = await api('/admin/supplements')
    authors.value = new Map(demo.read().users.map(u => [u.id, u.display_name]))
  }
  if (linked) return
  linked = true
  const target = rows.value.find(c => c.id === Number(route.query.course))
  const item = supplements.value.find(row => row.id === Number(route.query.supplement))
  if (target) await open(target)
  else if (item) inspectExtra(item)
})
function inspectExtra(item) {
  extra.value = item
  note.value = ''
  approve.value = true
}
async function downloadExtra(file) {
  await perform(async () => {
    const link = document.createElement('a')
    link.href = await resource(file.asset_id)
    link.download = file.name
    link.click()
  })
}
async function reviewExtra() {
  await perform(async () => {
    if (approve.value) {
      for (const file of extra.value.items) await resource(file.asset_id)
    }
    await api('/admin/supplements/' + extra.value.id + '/review', 'POST', {
      approve: approve.value, note: note.value
    })
    extra.value = null
    await reload()
  }, '已保存审核决定，原学习结果保持不变')
}
async function open(c) {
  await perform(async () => {
    detail.value = await api('/courses/' + c.id)
    const course = detail.value.course
    original.value = local && course.revises ? await api('/courses/' + course.revises) : null
    holds.value = original.value && course.owner_edit !== true ? blockers(demo.read(), course.revises) : []
    selected.value = course
    note.value = ''
    approve.value = true
  })
}
async function submit() {
  await perform(async () => {
    if (!note.value.trim()) throw new Error(approve.value ? '请填写审核说明' : '请写明需要作者修改的内容')
    await api('/admin/courses/' + selected.value.id + '/review', 'POST', {
      approve: approve.value,
      note: note.value.trim(),
    })
    selected.value = null
    await reload()
  }, '审核结果已保存并通知课程作者')
}
</script>
<template>
  <div class="page-heading">
    <div>
      <p class="eyebrow">CONTENT QUALITY</p>
      <h1>课程审核</h1>
      <p>核对课程内容和修改说明，审核结果将通知作者。</p>
    </div>
    <span class="tag">{{ rows.length }} 门待审核</span>
  </div>
  <div class="notice">
    请预览视频并核验文档和网页链接。本人提交的课程由其他组织发展部成员审核。
  </div>
  <section v-if="supplements.length" class="panel" style="margin-bottom:20px">
    <h3>课件补充审核 · {{supplements.length}}</h3>
    <div v-for="item in supplements" :key="item.id" class="batch-review">
      <div>
        <strong>{{item.course_title}} · {{item.topic}}</strong>
        <p class="caption">{{item.author}}　{{item.items.length}} 份选看资料</p>
      </div>
      <button class="text-link" @click="inspectExtra(item)">审核补充资料</button>
    </div>
  </section>
  <Modal v-if="extra" :title="'课件补充 · '+extra.course_title" @close="extra = null">
    <h3>{{extra.topic}}</h3>
    <p class="prose">仅对获授权的学员发布选看资料。请下载核对后再批准，原有成绩和进度保持不变。</p>
    <div v-for="file in extra.items" :key="file.asset_id" class="batch-review">
      <div><strong>{{file.title}}</strong><p class="caption">{{file.name}}</p></div>
      <button class="text-link" @click="downloadExtra(file)">下载核验</button>
    </div>
    <form @submit.prevent="reviewExtra" class="section-spacer">
      <label class="field">审核决定
        <select v-model="approve"><option :value="true">审核通过并发布</option><option :value="false">驳回</option></select>
      </label>
      <label class="field section-spacer">审核说明（必填）
        <textarea required maxlength="1000" v-model="note" placeholder="填写核验结果或修改建议"></textarea>
      </label>
      <footer class="form-actions"><button class="btn" :disabled="ui.busy>0">保存审核结果</button></footer>
    </form>
  </Modal>
  <LoadState :loading="loading" :error="error" @retry="reload"
    ><div class="table-wrap review-table" v-if="rows.length">
      <table>
        <thead>
          <tr>
            <th>待审核课程</th>
            <th v-if="local">送审类型</th>
            <th>分类</th>
            <th>课程作者</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in rows" :key="c.id">
            <td class="subject"><strong>{{ c.title }}</strong></td>
            <td v-if="local" class="kind">
              <span :class="{ revision: c.revises }">{{ c.revises ? '课程修订' : '新课程' }} · V{{ revision(c) }}</span>
            </td>
            <td>{{ c.category }}</td>
            <td>{{ author(c) }}</td>
            <td><Status :value="c.status" /></td>
            <td><button class="text-link" @click="open(c)">查看并审核</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <Empty
      v-else
      title="待审核课程已处理完毕"
      text="员工提交的新课和修订稿将在这里显示。" /></LoadState
  ><Modal v-if="selected" :title="selected.title" wide @close="selected = null"
    ><div class="inline-meta review-by">
      <span>课程作者　{{ author(selected) }}</span>
      <span>{{ selected.category }}</span>
      <span>{{ detail.lessons.length }} 个视频章节</span>
      <span>{{ detail.materials.length }} 份资料</span>
    </div>
    <CourseChanges v-if="original" :original="original" :draft="detail"/>
    <p v-else class="prose">{{ selected.description }}</p>
    <div v-if="selected.owner_edit === true" class="notice section-spacer">
      审核期间学员继续学习当前版本。通过后，修订内容将在原课程入口生效。
    </div>
    <div v-else-if="holds.length" class="notice gold section-spacer">
      原版仍关联{{ holds.join('、') }}。请先处理这些关联，再批准切换版本。
    </div>
    <details class="section-spacer" :open="!original">
      <summary>{{ original ? '送审稿完整目录' : '课程目录' }}</summary>
      <p v-if="original" class="prose">{{ selected.description }}</p>
      <div v-if="detail.lessons.length" class="table-wrap section-spacer">
        <table>
          <thead>
            <tr>
              <th>章节</th>
              <th>标准时长</th>
              <th>覆盖 / 时长要求</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="l in detail.lessons" :key="l.id">
              <td>{{ l.title }}</td>
              <td>{{ l.duration_seconds }} 秒</td>
              <td>{{ l.coverage_threshold * 100 }}% / {{ l.time_threshold * 100 }}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="notice section-spacer">本课程没有视频章节，请核验必读资料后再审核。</p>
      <div v-if="detail.materials.length" class="section-spacer">
        <p v-for="m in detail.materials" :key="m.id" class="caption section-spacer">{{ m.title }} · {{ m.material_type || 'TEXT' }} · {{ m.required ? '必读' : '选读' }}</p>
      </div>
    </details>
    <RouterLink
      class="btn outline small section-spacer"
      :to="'/courses/' + selected.id + '?preview=1&from=reviews'"
      @click="selected = null"
      ><Icon name="play" :size="14" />{{ original ? '预览修订稿' : '预览课程内容' }}</RouterLink
    >
    <div v-if="selected.owner_id === session.me.user.id" class="notice gold section-spacer">
      不能审核自己创建的课程，请由另一位组织发展部成员审核。
    </div>
    <form v-else @submit.prevent="submit" class="section-spacer">
      <label class="field">
        <span>审核决定</span>
        <select v-model="approve">
          <option :value="true">审核通过并发布</option>
          <option :value="false">驳回修改</option>
        </select>
      </label>
      <label class="field section-spacer"
        ><span>审核说明（必填）</span
        ><textarea
          v-model="note"
          required
          maxlength="1000"
          placeholder="写明核验结果或需要修改的内容"
        />
      </label>
      <footer class="form-actions">
        <button class="btn white" type="button" @click="selected = null">取消</button
        ><button class="btn" :disabled="ui.busy > 0 || (approve && holds.length > 0)">保存审核结果</button>
      </footer>
    </form></Modal
  >
</template>

<style scoped>
.review-table .subject{white-space:normal;min-width:140px;overflow-wrap:anywhere}
.kind{font-size:12px;color:#50708f}
.revision{color:var(--blue);font-weight:600}
.review-by{display:flex;flex-wrap:wrap;gap:10px 18px;color:#526984}
details{color:#365677;overflow-wrap:anywhere}
summary{cursor:pointer;color:var(--blue);font-weight:600}
@media(max-width:740px) {
  .review-table table,.review-table tbody{display:block;min-width:0}
  .review-table thead{display:none}
  .review-table tr{display:flex;flex-wrap:wrap;align-items:center;gap:9px 14px;padding:17px;border-bottom:1px solid var(--line)}
  .review-table td{display:block;border:0;padding:0}
  .review-table .subject{width:100%}
  .review-table td:last-child{margin-left:auto}
}
.batch-review {display:flex;align-items:center;gap:12px;justify-content:space-between;padding:15px 0;border-bottom:1px solid #e0e8f4;font-size:13px}
.batch-review>div{min-width:0;overflow-wrap:anywhere}
.batch-review button{flex-shrink:0}
</style>
