// Local review mode builds cloze questions from source lines. It never sends
// training documents to a model. Each item keeps its original evidence.
function facts(text) {
  const seen = new Set()
  const textRows = []
  for (const raw of text.split(/[。；！？;!?\n]+|\.\s+/u)) {
    const row = raw.trim().replace(/^(?:[●•◆·\-\s]+|\d{1,3}[、)）]+\s*)/, '').replace(/\s+/gu, ' ')
      .replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g, '$1')
    if (seen.has(row) || row.length < 6 || row.length > 280 || !/\p{L}/u.test(row)) continue
    seen.add(row)
    textRows.push(row)
  }
  return textRows
}

let segmenter
function focus(row) {
  // Prefer measurable facts and definitions before falling back to a clause.
  const quantity = row.match(/\d+(?:\.\d+)?(?:%|％)?/u)
  if (quantity && row.length - quantity[0].length >= 5 &&
      row.indexOf(quantity[0]) === row.lastIndexOf(quantity[0])) return quantity[0]
  const clause = row.match(/^.{2,}?(?:是指|包括|指的是|必须|应当|应|需要|需|不得|禁止|为|是|[：:])(.{2,80})$/u)
  if (clause && clause[1].trim().length > 1) return clause[1].trim()
  const parts = row.split(/[，,、]/u).map(s => s.trim()).filter(s => s.length > 1)
  if (parts.length >= 2) return parts.at(-1)
  const words = row.match(/[A-Za-z][a-zA-Z-]{2,}/g)
  if (words?.length >= 2) return words.at(-1)
  if (/^[\u3400-\u9fff]+$/u.test(row)) {
    if (!Intl.Segmenter) return row.slice(-2)
    segmenter ||= new Intl.Segmenter('zh-CN', { granularity:'word' })
    const terms = [...segmenter.segment(row)]
    return terms.map(t => t.segment).reverse().find(t => t.length > 1 && t.length <= row.length / 2)
  }
}

function alternatives(key, candidates, row) {
  if (/^\d+(?:\.\d+)?[%％]?$/.test(key)) {
    const number = parseFloat(key)
    const unit = key.match(/[%％]$/)?.[0] || ''
    const step = Math.max(1, Math.round(number * .2))
    return [number - step, number + step, number + 2 * step, number - 2 * step, 0, 50, 100]
      .filter(v => v >= 0 && (!unit || v <= 100) && v !== number)
      .map(v => String(Number(v.toFixed(6))) + unit)
  }
  return candidates.filter(v => v !== key && !row.includes(v) && !v.includes(key) &&
    !/^\d/.test(v) && Math.abs(v.length - key.length) < 36)
}

export function draftQuestions(text, count, format = 'mixed') {
  const candidates = facts(text).map(row => ({ row, key: focus(row) })).filter(x => !!x.key)
  // Prefer substantive statements over slide headings, and keep the pool of
  // distractors bounded even for a workbook containing thousands of rows.
  const priority = ({row}) => /\d|包括|需要|不得|应当|禁止|必须|[，,:：]/u.test(row) ? 1 : 0
  candidates.sort((a,b) => priority(b) - priority(a))
  const keys = [...new Set(candidates.map(x => x.key))].filter(key => !/^\d/.test(key)).slice(0, 128)
  const items = []
  const used = new Set()
  for (const {row, key} of candidates) {
    if (items.length >= count) break
    const prompt = row.replace(key, '______')
    if (used.has(prompt)) continue
    const choices = [...new Set(alternatives(key, keys, row))].filter(v => v !== key).slice(0,3)
    const single = format !== 'text' && choices.length && (format === 'single' || items.length % 3 !== 2)
    if (!single && format === 'single') continue
    const question = {
      type: single ? 'SINGLE' : 'TEXT',
      stem: (single ? '根据培训资料，哪一项可以补全下面的表述？' : '根据培训资料，补充下列空缺的内容。') + '\n' + prompt,
      options: {}, answer: key, explanation: row, excerpt: row,
    }
    if (single) {
      const index = (items.length + row.length) % (choices.length + 1)
      choices.splice(index, 0, key)
      question.answer = 'ABCD'[index]
      question.options = Object.fromEntries(choices.map((v,i) => ['ABCD'[i], v]))
    }
    items.push(question)
    used.add(prompt)
  }
  return items
}

function field(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new Error('请检查' + label + '，长度应在 1 至 ' + max + ' 字之间')
  return value.trim()
}

export function checkedPaper(body) {
  const title = field(body.title, 200, '试卷名称')
  const source = field(body.source, 300, '附件名称')
  if (!Array.isArray(body.questions) || !body.questions.length || body.questions.length > 20)
    throw new Error('请保留 1 至 20 道题目')
  const seen = new Set()
  const questions = body.questions.map((q, index) => {
    const label = '第 ' + (index+1) + ' 题'
    const stem = field(q.stem, 4000, label + '的题干')
    if (seen.has(stem)) throw new Error(label + '题干重复')
    seen.add(stem)
    const answer = field(q.answer, 2000, label + '的答案')
    const explanation = field(q.explanation, 4000, label + '的解析')
    const source_excerpt = field(q.excerpt, 300, label + '的原文')
    const options = {}
    if (q.type === 'SINGLE') {
      for (const key of 'ABCD') {
        if (Object.hasOwn(q.options || {}, key)) options[key] = field(q.options[key], 500, label + '的选项')
      }
      const values = Object.values(options)
      if (values.length < 2 || new Set(values).size !== values.length || !Object.hasOwn(options, answer))
        throw new Error(label + '需有不同的选项和有效的正确答案')
    } else if (q.type !== 'TEXT') throw new Error('题型不支持')
    return { type: q.type, stem, answer, explanation, options_json: JSON.stringify(options), source_excerpt }
  })
  return { title, source, questions }
}

// Validate all items before modifying the in-memory course or creating a draft.
export function saveMaterialPaper({s, me, manage, next, fail, log, iso}, courseId, body) {
  const course = manage(courseId)
  if (course.status !== 'PUBLISHED') fail('请选择已发布的课程', 409)
  if (body.reviewed !== true) fail('请核对题目和答案后再组卷', 400)
  const { title, source, questions } = checkedPaper(body)
  const firstQuestion = next(s.questions)
  const firstItem = next(s.papers.flatMap(p => p.items))
  const reviewed_at = iso()
  const rows = questions.map((q,i) => ({
    ...q, id: firstQuestion + i, course_id: courseId, owner_id: me.id, source: 'MATERIAL',
    source_file: source, status: 'APPROVED', reviewed_at, reviewer_id: me.id,
  }))
  const items = rows.map((q,i) => ({
    id: firstItem + i, question_id: q.id,
    score: Math.floor(100 / rows.length) + (i < 100 % rows.length ? 1 : 0),
    snapshot: structuredClone(q),
  }))
  const paper = { id: next(s.papers), title, owner_id: me.id, published: false, items }
  s.questions.push(...rows)
  s.papers.push(paper)
  log('MATERIAL_PAPER_REVIEW', paper.id, '课程 #' + courseId + ' · ' + source + ' · ' + items.length + ' 题')
  return paper
}
