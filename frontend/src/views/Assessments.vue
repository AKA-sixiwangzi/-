<script setup>
import { useRoute, useRouter } from 'vue-router'
import ExamReport from '../components/ExamReport.vue'
import { ref, computed, watch } from 'vue'
import { api, download, session, perform, ui } from '../lib/api.js'
import { useLoad } from '../lib/load.js'
import { dateText } from '../lib/rules.js'
import { matchesSearch, readPaper } from '../lib/paper-management.js'
import MaterialGenerator from '../components/MaterialGenerator.vue'
import ExamScheduler from '../components/ExamScheduler.vue'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import Status from '../components/Status.vue'
import Empty from '../components/Empty.vue'
import LoadState from '../components/LoadState.vue'
const route = useRoute(), router = useRouter()
const review = session.mode === 'demo'
const reportId = review ? Number(route.query.exam) : null
const initialTab = ['questions','papers','exams','grading'].includes(route.query.tab) ? route.query.tab : 'questions'
let pendingGrade = review ? route.query.grade : null
const courses = ref([]),
  courseId = ref(null),
  questions = ref([]),
  papers = ref([]),
  exams = ref([]),
  grading = ref([]),
  paperQuery = ref(''),
  activePaper = ref(null),
  scheduling = ref(false),
  tab = ref(pendingGrade ? 'grading' : initialTab),
  selectedIds = ref([]),
  dialog = ref(''),
  form = ref({}),
  draftCount = ref(3),
  generating = ref(false),
  gradingDetail = ref(null),
  gradingScores = ref({}),
  gradingFeedback = ref({})
const { loading, error, reload } = useLoad(async () => {
  if (reportId) return
  courses.value = await api(session.me?.roles.includes('ADMIN') ? '/courses' : '/teaching/courses')
  courses.value = courses.value.filter((c) => c.status === 'PUBLISHED')
  if (!courseId.value && courses.value.length) courseId.value = courses.value[0].id
  ;[papers.value, exams.value, grading.value] = await Promise.all([
    api('/papers'),
    api('/teaching/exams'),
    api('/teaching/grading'),
  ])
  if (courseId.value) await loadCourse()
  if (pendingGrade) {
    const row = grading.value.find(a => a.id === pendingGrade)
    pendingGrade = null
    if (row) await openGrading(row)
  }
})
function closeGrading() {
  gradingDetail.value = null
  if (route.query.fromExam) router.replace({path:'/assessment',query:{exam:route.query.fromExam}})
}
async function loadCourse() {
  questions.value = await api('/courses/' + courseId.value + '/questions')
  selectedIds.value = []
}
watch(courseId, (n, o) => {
  if (o && n !== o) void perform(loadCourse)
})
const courseName = (id) => courses.value.find((c) => c.id === id)?.title || '课程 #' + id
const paperList = computed(() =>
  papers.value.map((p) => {
    const paper = p.items ? readPaper(p) : p
    return {
      ...paper,
      sources: paper.courseIds?.map(courseName).join('、'),
      examCount: exams.value.filter((e) => e.paper_id === p.id).length,
    }
  }),
)
const matchingPapers = computed(() =>
  paperList.value.filter((p) => matchesSearch(paperQuery.value, p.title, '#' + p.id, p.sources)),
)
async function viewPaper(id, schedule = false) {
  await perform(async () => {
    const paper = paperList.value.find((p) => p.id === id)
    if (session.mode === 'api') {
      const detail = await api('/papers/' + id)
      activePaper.value = readPaper(detail.paper, detail.questions)
    } else {
      if (!paper) throw Error('暂无此试卷的查看权限')
      activePaper.value = paper
    }
    scheduling.value = schedule
  })
}
async function publishPaper(p) {
  await perform(async () => {
    await api('/papers/' + p.id + '/publish', 'POST')
    activePaper.value = null
    await reload()
  }, '试卷已发布')
}
async function generated(paper, id) {
  generating.value = false
  courseId.value = id
  paperQuery.value = ''
  tab.value = 'papers'
  await reload()
  await viewPaper(paper.id)
}
async function scheduled() {
  activePaper.value = null
  tab.value = 'exams'
  await reload()
}
function open(type) {
  dialog.value = type
  if (type === 'question')
    form.value = {
      type: 'SINGLE',
      stem: '',
      a: '',
      b: '',
      c: '',
      d: '',
      answer: 'A',
      explanation: '',
    }
  if (type === 'paper') form.value = { title: '' }
}
async function submit() {
  await perform(async () => {
    if (dialog.value === 'question') {
      const f = form.value
      await api('/questions', 'POST', {
        courseId: courseId.value,
        type: f.type,
        stem: f.stem,
        options:
          f.type === 'TEXT'
            ? {}
            : Object.fromEntries(
                [
                  ['A', f.a],
                  ['B', f.b],
                  ['C', f.c],
                  ['D', f.d],
                ].filter(([, v]) => v.trim()),
              ),
        answer: f.answer,
        explanation: f.explanation,
      })
    }
    if (dialog.value === 'paper') {
      const n = selectedIds.value.length,
        scores = selectedIds.value.map((_, i) => Math.floor(100 / n) + (i === 0 ? 100 % n : 0))
      await api('/papers', 'POST', {
        title: form.value.title,
        questionIds: [...selectedIds.value],
        scores,
      })
    }
    dialog.value = ''
    await reload()
  }, '已保存')
}
async function drafts() {
  await perform(async () => {
    await api('/courses/' + courseId.value + '/ai/question-drafts', 'POST', {
      count: draftCount.value,
    })
    await loadCourse()
  }, '题目草稿已生成，请核验题干、答案和解析后审核')
}
async function importPaper(e) {
  const file = e.target.files?.[0]
  if (!file) return
  await perform(async () => {
    if (!file.name.endsWith('.xlsx')) throw new Error('请选择标准xlsx模板')
    const form = new FormData()
    form.append('file', file)
    form.append('title', file.name.replace(/\.xlsx$/, ''))
    await api('/papers/import', 'POST', form)
    await reload()
  }, '试卷已导入，请发布后安排考试')
  e.target.value = ''
}
async function openGrading(a) {
  await perform(async () => {
    gradingDetail.value = await api('/teaching/attempts/' + a.id)
    gradingScores.value = {}
    gradingFeedback.value = {}
  })
}
async function grade(q) {
  await perform(async () => {
    await api('/teaching/attempts/' + gradingDetail.value.attempt.id + '/grade', 'PUT', {
      questionId: q.id,
      score: Number(gradingScores.value[q.id]),
      feedback: gradingFeedback.value[q.id] || '',
    })
    await reload()
    gradingDetail.value = await api('/teaching/attempts/' + gradingDetail.value.attempt.id)
  }, '评分已保存，全部主观题完成后发布最终成绩')
}
const parsedQuestions = computed(() =>
  (gradingDetail.value?.questions || []).map((q) => ({
    ...q,
    score: q.max_score ?? q.score,
    earned_score:
      q.earned_score ??
      gradingDetail.value.answers?.find((a) => a.paper_question_id === q.id)?.score ??
      null,
    snapshot:
      typeof q.snapshot_json === 'string'
        ? JSON.parse(q.snapshot_json)
        : q.snapshot || { type: q.type, stem: q.stem, answer: q.reference_answer },
  })),
)
</script>
<template>
  <ExamReport v-if="reportId" :exam-id="reportId" />
  <template v-else>
  <div class="page-heading">
    <div>
      <p class="eyebrow">TEACH · ASSESS · IMPROVE</p>
      <h1>题库与考试</h1>
      <p>课程、题目、试卷与考试安排相互关联，让考核更有依据。</p>
    </div>
    <RouterLink to="/creation" class="btn white"
      ><Icon name="plus" :size="16" />课程创作</RouterLink
    >
  </div>
  <div class="panel filter-bar">
    <div class="tabs">
      <button
        v-for="[key, label] in [
          ['questions', '课程题库'],
          ['papers', '试卷管理'],
          ['exams', '考试安排'],
          ['grading', '人工阅卷'],
        ]"
        :key="key"
        :class="{ active: tab === key }"
        @click="tab = key"
      >
        {{ label }}
      </button>
    </div>
    <label v-if="tab === 'papers'" class="search-input paper-search">
      <Icon name="search" :size="16" />
      <input v-model="paperQuery" type="search" aria-label="搜索试卷"
        :placeholder="session.mode === 'demo' ? '搜索试卷名称、编号或课程' : '搜索试卷名称或编号'" />
    </label>
    <select v-if="tab === 'questions'" v-model="courseId" aria-label="关联课程">
      <option :value="null">选择关联课程</option>
      <option v-for="c in courses" :key="c.id" :value="c.id">{{ c.title }}</option>
    </select>
  </div>
  <LoadState :loading="loading" :error="error" @retry="reload"
    ><template v-if="tab === 'questions'"
      ><div class="workspace-banner section-spacer">
        <Icon name="ai" :size="27" />
        <div>
          <h3>{{ session.mode === 'demo' ? '根据附件内容出题' : '从课程资料生成题目草稿' }}</h3>
          <p>
            {{
              session.mode === 'demo'
                ? '上传附件或选择已有课件，本地提取原文出题。AI 示例为固定演示。'
                : '使用课程文字资料生成题目，需配置后端模型服务。'
            }}所有草稿经人工审核后才能组卷。
          </p>
        </div>
        <div class="btn-row ai-draft-controls">
          <button v-if="session.mode === 'demo'" class="btn" :disabled="!courses.length" @click="generating=true">
            <Icon name="upload" :size="15"/>从附件生成试卷
          </button>
          <select v-model.number="draftCount" aria-label="生成题目数量">
            <option v-for="n in [1, 3, 5, 10]" :key="n" :value="n">{{ n }} 道题</option></select
          ><button class="btn" :class="{white:session.mode==='demo'}" :disabled="!courseId || ui.busy > 0" @click="drafts">
            <Icon name="ai" :size="15" />{{ session.mode === 'demo' ? 'AI 示例' : '生成草稿' }}
          </button>
        </div>
      </div>
      <header class="section-title">
        <span class="caption"
          >当前课程 {{ questions.length }} 道题 · 选中 {{ selectedIds.length }} 道</span
        >
        <div class="btn-row">
          <button class="btn white small" :disabled="!courseId" @click="open('question')">
            <Icon name="plus" :size="14" />手动录题</button
          ><button
            class="btn small"
            :disabled="!selectedIds.length || selectedIds.length > 100"
            @click="open('paper')"
          >
            用选中题目组卷
          </button>
        </div>
      </header>
      <div class="table-wrap" v-if="questions.length">
        <table>
          <thead>
            <tr>
              <th>选择</th>
              <th>题目与答案</th>
              <th>题型</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="q in questions" :key="q.id">
              <td>
                <input
                  type="checkbox"
                  v-model="selectedIds"
                  :value="q.id"
                  :disabled="q.status !== 'APPROVED'"
                  :aria-label="'选择题目' + q.id"
                />
              </td>
              <td class="wrap-text">
                <strong>{{ q.stem }}</strong>
                <p class="caption">答案：{{ q.answer }} · {{ q.explanation }}</p>
              </td>
              <td>{{ q.type }}</td>
              <td><Status :value="q.status" /></td>
              <td>
                <button
                  v-if="q.status === 'DRAFT'"
                  class="text-link"
                  @click="
                    perform(async () => {
                      await api('/questions/' + q.id + '/approve', 'POST')
                      await loadCourse()
                    }, '题目已人工审核')
                  "
                >
                  确认审核通过
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <Empty
        v-else
        title="为这门课程准备第一道题"
        text="可以手动录题，或根据培训资料生成题目草稿。" /></template
    ><template v-if="tab === 'papers'"
      ><header class="section-title section-spacer paper-tools">
        <p class="caption">修改已发布的试卷时，请另建一份试卷。</p>
        <div class="btn-row">
          <button v-if="session.mode === 'demo'" class="btn" :disabled="!courses.length" @click="generating=true">
            <Icon name="upload" :size="16"/>从附件生成试卷
          </button>
          <button
            class="btn white small"
            :disabled="session.mode === 'demo'"
            @click="perform(() => download('/papers/import-template', '试卷导入模板.xlsx'))"
          >
            <Icon name="download" :size="14" />标准模板</button
          ><label class="btn small" :class="{ disabled: session.mode === 'demo' }"
            ><Icon name="upload" :size="14" />导入试卷<input
              class="sr-only"
              type="file"
              accept=".xlsx"
              :disabled="session.mode === 'demo'"
              @change="importPaper"
          /></label>
        </div>
      </header>
      <p v-if="session.mode === 'demo'" class="notice gold">
        本地可从附件生成试卷，题目经核对后入库。标准模板导入需要连接后端。
      </p>
      <div class="table-wrap paper-list" v-if="matchingPapers.length">
        <table>
          <thead><tr>
            <th>试卷名称与关联课程</th>
            <th v-if="session.mode === 'demo'">题量 / 总分</th>
            <th>考试安排</th>
            <th>状态</th>
            <th>操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="p in matchingPapers" :key="p.id">
              <td>
                <button class="paper-name" @click="viewPaper(p.id)">
                  <Icon name="file" :size="17" />{{ p.title }}
                </button>
                <p class="paper-meta">#{{ p.id }}<template v-if="p.sources"> · {{ p.sources }}</template></p>
              </td>
              <td v-if="session.mode === 'demo'">{{ p.items.length }} 题 / {{ p.total }} 分</td>
              <td>{{ p.examCount }} 场</td>
              <td><Status :value="p.published ? 'PUBLISHED' : 'DRAFT'" /></td>
              <td>
                <div class="actions">
                  <button class="btn white small" @click="viewPaper(p.id)">查看详情</button>
                  <button v-if="!p.published" class="btn small" :disabled="ui.busy > 0"
                    @click="publishPaper(p)">发布试卷</button>
                  <button v-else class="btn small" @click="viewPaper(p.id, true)">安排关联考试</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <Empty v-else-if="papers.length" title="没有匹配的试卷" text="试试其他关键词，或清空搜索框。" />
      <Empty v-else title="暂无试卷" text="在课程题库选择审核后的题目，即可创建试卷。" /></template
    ><template v-if="tab === 'exams'"
      ><div class="notice section-spacer">
        考试分配不会自动完成课程学习。请由管理员通过培训计划或成长路线分配前置课程。
      </div>
      <div class="table-wrap" v-if="exams.length">
        <table>
          <thead>
            <tr>
              <th>考试 ID / 名称</th>
              <th>关联试卷</th>
              <th>时长 / 及格线</th>
              <th>开放时间</th>
              <th>重考规则</th>
              <th v-if="review">考试统计</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="e in exams" :key="e.id">
              <td>
                <strong>#{{ e.id }} {{ e.title }}</strong>
              </td>
              <td>
                <button class="paper-name" @click="viewPaper(e.paper_id)">
                  {{ papers.find((p) => p.id === e.paper_id)?.title || '试卷 #' + e.paper_id }}
                </button>
              </td>
              <td>{{ e.duration_minutes }} 分钟 / {{ e.pass_score }} 分</td>
              <td>{{ dateText(e.start_at) }} — {{ dateText(e.end_at) }}</td>
              <td>{{ session.mode === 'demo' ? '开放期内可重考至通过' : '最多 ' + e.max_attempts + ' 次' }}</td>
              <td v-if="review"><RouterLink class="btn small outline" :to="'/assessment?exam='+e.id">作答情况</RouterLink></td>
            </tr>
          </tbody>
        </table>
      </div>
      <Empty v-else title="暂无考试安排" text="发布试卷后，从试卷管理中安排考试。" /></template
    ><template v-if="tab === 'grading'"
      ><div class="table-wrap section-spacer" v-if="grading.length">
        <table>
          <thead>
            <tr>
              <th>考试 / 尝试 ID</th>
              <th>员工 ID</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in grading" :key="a.id">
              <td>{{ a.title || a.exam_id }} · {{ a.id }}</td>
              <td>{{ a.user_id }}</td>
              <td><Status :value="a.status" /></td>
              <td><button class="text-link" @click="openGrading(a)">进入阅卷</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <Empty
        v-else
        title="暂无待人工阅卷的试卷"
        text="含主观题的提交进入此队列，全部评分后才发布最终成绩。" /></template></LoadState
  >
  <MaterialGenerator
    v-if="generating && session.mode === 'demo'" :courses="courses" :initial-id="courseId"
    @close="generating=false" @saved="generated"
  />
  <Modal
    v-if="activePaper"
    :key="scheduling"
    :title="scheduling ? '安排课程关联考试' : '试卷详情'"
    wide
    @close="activePaper = null"
  >
    <ExamScheduler v-if="scheduling" :paper="activePaper" :courses="courses"
      @cancel="activePaper = null" @saved="scheduled" />
    <div v-else class="paper-preview">
      <header>
        <div>
          <h2>{{ activePaper.title }}</h2>
          <p>#{{ activePaper.id }} · {{ activePaper.items.length }} 道题 · 共 {{ activePaper.total }} 分</p>
        </div>
        <Status :value="activePaper.published ? 'PUBLISHED' : 'DRAFT'" />
      </header>
      <article v-for="(q, index) in activePaper.items" :key="q.id">
        <div class="question-meta">
          <b>{{ index + 1 }} / {{ activePaper.items.length }}　{{ q.label }}</b>
          <span>{{ q.score }} 分</span>
          <span>{{ courseName(q.course_id) }}</span>
        </div>
        <h3>{{ q.stem }}</h3>
        <p v-for="(option, key) in q.options" :key="key">{{ key }}. {{ option }}</p>
        <div class="key">
          <p><b>{{ q.type === 'TEXT' ? '参考答案' : '正确答案' }}</b>　{{ q.answer }}</p>
          <p v-if="q.explanation"><b>解析</b>　{{ q.explanation }}</p>
          <p v-if="q.source_file"><b>出处</b>　{{ q.source_file }} · {{ q.source_excerpt }}</p>
        </div>
      </article>
      <footer class="form-actions">
        <button class="btn white" @click="activePaper = null">返回列表</button>
        <button v-if="activePaper.published" class="btn" @click="scheduling = true">安排关联考试</button>
        <button v-else class="btn" :disabled="ui.busy > 0" @click="publishPaper(activePaper)">发布试卷</button>
      </footer>
    </div>
  </Modal>
  <Modal
    v-if="dialog"
    :title="dialog === 'question' ? '手动录入题目' : '创建固定试卷'"
    wide
    @close="dialog = ''"
    ><form @submit.prevent="submit">
      <div class="form-grid">
        <template v-if="dialog === 'question'"
          ><label class="field span-2"
            ><span>题型</span
            ><select v-model="form.type">
              <option value="SINGLE">单选题</option>
              <option value="MULTIPLE">多选题</option>
              <option value="TRUE_FALSE">判断题（填写A、B两个选项）</option>
              <option value="TEXT">主观简答题</option>
            </select></label
          ><label class="field span-2"
            ><span>题干</span><textarea v-model="form.stem" required maxlength="4000" /></label
          ><template v-if="form.type !== 'TEXT'"
            ><label
              v-for="key in ['a', 'b', ...(form.type === 'TRUE_FALSE' ? [] : ['c', 'd'])]"
              :key="key"
              class="field"
              ><span>选项 {{ key.toUpperCase() }}</span
              ><input v-model="form[key]" :required="['a', 'b'].includes(key)" /></label></template
          ><label class="field span-2"
            ><span>{{ form.type === 'TEXT' ? '参考答案' : '正确选项（多选用 A,C 格式）' }}</span
            ><input v-model="form.answer" required maxlength="2000" /></label
          ><label class="field span-2"
            ><span>解析</span
            ><textarea v-model="form.explanation" maxlength="4000" /></label></template
        ><template v-if="dialog === 'paper'"
          ><p class="notice span-2">
            选中
            {{ selectedIds.length }}
            道已审核题目，试卷总分100，分值均分，余数计入首题。试卷创建时冻结题目快照。
          </p>
          <label class="field span-2"
            ><span>试卷名称</span
            ><input v-model="form.title" required maxlength="200" /></label></template
        >
      </div>
      <footer class="form-actions">
        <button class="btn white" type="button" @click="dialog = ''">取消</button
        ><button class="btn" :disabled="ui.busy > 0">
          保存{{ dialog === 'paper' ? '试卷草稿' : '' }}
        </button>
      </footer>
    </form></Modal
  ><Modal v-if="gradingDetail" title="人工阅卷" wide @close="closeGrading"
    ><p class="notice">
      {{
        gradingDetail.attempt.status === 'GRADED'
          ? '阅卷已完成，最终成绩已发布。'
          : '简答题由有权限的阅卷人逐题评分；所有简答题完成评分后才发布总分与通过结果。未作答的题目也需要确认评分。'
      }}
    </p>
    <p v-if="gradingDetail.attempt.status === 'GRADED'" class="section-spacer">
      <strong
        >总分：{{ gradingDetail.attempt.score }} 分 ·
        {{ gradingDetail.attempt.passed ? '已通过' : '未通过' }}</strong
      >
    </p>
    <article
      v-for="q in parsedQuestions.filter((q) => q.snapshot.type === 'TEXT')"
      :key="q.id"
      class="question-block"
    >
      <h3>{{ q.snapshot.stem }}（满分 {{ q.score }} 分）</h3>
      <p class="prose">
        作答：{{
          gradingDetail.answers.find((a) => a.paper_question_id === q.id)?.answer || '未作答'
        }}<br />参考：{{ q.snapshot.answer }}
      </p>
      <p v-if="q.earned_score != null" class="notice section-spacer">
        已评分：{{ q.earned_score }} / {{ q.score }} 分<span v-if="q.grading_feedback">
          · {{ q.grading_feedback }}</span
        >
      </p>
      <template v-else>
        <label class="field section-spacer"
          ><span>本题得分</span
          ><input
            type="number"
            v-model.number="gradingScores[q.id]"
            min="0"
            :max="q.score" /></label
        ><label class="field section-spacer"
          ><span>评分评语</span
          ><textarea
            v-model="gradingFeedback[q.id]"
            maxlength="1000"
            placeholder="记录评分依据或改进建议（可选）"
          /></label
        ><button
          class="btn small section-spacer"
          :disabled="
            ui.busy > 0 ||
            !Number.isInteger(gradingScores[q.id]) ||
            gradingScores[q.id] < 0 ||
            gradingScores[q.id] > q.score
          "
          @click="grade(q)"
        >
          保存本题评分
        </button>
      </template>
    </article></Modal
  >
  </template>
</template>
<style scoped>
.paper-tools, .workspace-banner { flex-wrap:wrap }
.workspace-banner > div:first-of-type { flex:1; min-width:min(230px,100%) }
.workspace-banner p,.paper-tools p { color:#516c8b; font-size:12px; line-height:1.7 }
.ai-draft-controls { max-width:100% }
.paper-search input { width: 228px; font-size: 13px; }
.paper-search:focus-within { outline: 2px solid #b6d0ff; }
.paper-name {
  color: var(--blue);
  font-weight: 600;
  font-size: 14px;
  background: none;
  display: inline-flex;
  gap: 8px;
  text-align: left;
  align-items: center;
  padding: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}
.paper-name:hover { text-decoration: underline; }
.paper-list td, .paper-preview p { font-size: 13px; }
.paper-list td:first-child { white-space: normal; max-width: 360px; }
.paper-list td:last-child { width: 1%; }
.paper-list th, .paper-list .btn { font-size: 12px; }
.paper-list tr:hover { background: #f8fbff; }
.paper-meta { color: #607996; font-size: 12px; margin-top: 6px; overflow-wrap: anywhere; }
.paper-preview { overflow-wrap: anywhere; }
.paper-preview header {
  background: #eef5ff;
  border-left: 4px solid var(--yellow);
  padding: 14px 16px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: space-between;
}
.paper-preview header span { flex-shrink: 0; }
.paper-preview article { padding: 20px 0; }
.paper-preview article + article { border-top: 1px solid var(--line); }
.paper-preview h3 { margin-top: 10px; white-space: pre-wrap; }
.paper-preview p { margin-top: 5px; line-height: 1.7; color: #405b75; white-space: pre-wrap; }
.paper-preview .question-meta { display: flex; gap: 8px 14px; flex-wrap: wrap; font-size: 12px; color: #5b718e; }
.paper-preview .question-meta b, .key b { color: var(--blue); }
.key { margin-top: 12px; padding: 6px 12px 10px; background: #f5f8fc; border-radius: 8px; }
.paper-preview .form-actions { margin-top: 0; }
@media (max-width: 780px) {
  .paper-search, .paper-search input { width: 100%; }
  .paper-list table, .paper-list tbody { display: block; }
  .paper-list thead { display: none; }
  .paper-list tr { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; padding: 16px; }
  .paper-list tr + tr { border-top: 1px solid var(--line); }
  .paper-list td { border: 0; padding: 0; }
  .paper-list td:first-child, .paper-list td:last-child { width: 100%; max-width: none; }
}
.ai-draft-controls {
  margin-left: auto;
  flex-shrink: 0;
}
.ai-draft-controls select {
  font-size: 11px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}
.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
@media (max-width: 650px) {
  .workspace-banner {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .ai-draft-controls {
    margin-left: 0;
  }
}
</style>
