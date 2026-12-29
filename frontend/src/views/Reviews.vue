<script setup>
import { useRoute } from 'vue-router'
import { ref } from 'vue'
import { api, perform, resource, session, ui } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import Modal from '../components/Modal.vue'
import Status from '../components/Status.vue'
import LoadState from '../components/LoadState.vue'
import Empty from '../components/Empty.vue'
import Icon from '../components/Icon.vue'
const route = useRoute()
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
  if (session.mode === 'demo') supplements.value = await api('/admin/supplements')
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
    selected.value = c
    note.value = ''
    approve.value = true
  })
}
async function submit() {
  await perform(async () => {
    await api('/admin/courses/' + selected.value.id + '/review', 'POST', {
      approve: approve.value,
      note: note.value,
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
      <p>让来自每位员工的经验，以可靠的课程形式被传递。</p>
    </div>
    <span class="tag">{{ rows.length }} 门待审核</span>
  </div>
  <div class="notice">
    核验视频、文档和网页资料的内容与可用性。纯资料课程也可审核发布；课程作者发布后兼任内训师，不能审核本人课程。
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
    ><div class="table-wrap" v-if="rows.length">
      <table>
        <thead>
          <tr>
            <th>待审核课程</th>
            <th>分类</th>
            <th>作者 ID</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in rows" :key="c.id">
            <td>
              <strong>{{ c.title }}</strong>
            </td>
            <td>{{ c.category }}</td>
            <td>{{ c.owner_id }}</td>
            <td><Status :value="c.status" /></td>
            <td><button class="text-link" @click="open(c)">查看并审核</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <Empty
      v-else
      title="待审核课程已处理完毕"
      text="员工提交新课程后，会进入这个审核队列。" /></LoadState
  ><Modal v-if="selected" :title="selected.title" wide @close="selected = null"
    ><p class="prose">{{ selected.description }}</p>
    <div class="inline-meta section-spacer">
      <span>课程作者 ID {{ selected.owner_id }}</span
      ><span>{{ detail.lessons.length }} 个章节</span
      ><span>{{ detail.materials.length }} 份课程资料</span>
    </div>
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
    <RouterLink
      class="btn outline small section-spacer"
      :to="'/courses/' + selected.id + '?preview=1'"
      @click="selected = null"
      ><Icon name="play" :size="14" />预览课程内容</RouterLink
    >
    <form @submit.prevent="submit" class="section-spacer">
      <div class="field">
        <span>审核决定</span
        ><select v-model="approve">
          <option :value="true">审核通过并发布</option>
          <option :value="false">驳回修改</option>
        </select>
      </div>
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
        ><button class="btn" :disabled="ui.busy > 0">保存审核结果</button>
      </footer>
    </form></Modal
  >
</template>

<style scoped>
.batch-review {display:flex;align-items:center;gap:12px;justify-content:space-between;padding:15px 0;border-bottom:1px solid #e0e8f4;font-size:13px}
.batch-review>div{min-width:0;overflow-wrap:anywhere}
.batch-review button{flex-shrink:0}
</style>
