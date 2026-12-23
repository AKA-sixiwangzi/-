import test from 'node:test'
import assert from 'node:assert/strict'
import { draftQuestions, checkedPaper } from '../src/lib/material-paper.js'
import { extractMaterial } from '../src/lib/material-text.js'
import { createDemo } from '../src/lib/demo.js'

const facts = '参加实训需提前 15 分钟到场。培训合格线为 90 分。每组应安排 3 人。'
const makePaper = () => ({
  title: '岗位实训', source: '教学讲义.docx', questions: draftQuestions(facts, 5), reviewed: true,
})
const makeDemo = () => {
  const storage = new Map()
  return createDemo({getItem:k => storage.get(k), setItem:(k,v) => storage.set(k,v)})
}

test('提取附件正文生成题干、选项及出处，原文变化同步到参考答案', async () => {
  const text = await extractMaterial(new File([facts], '培训说明.TXT'))
  const questions = draftQuestions(text, 5)
  assert.deepEqual(questions.map(q => q.type), ['SINGLE','SINGLE','TEXT'])
  assert.equal(questions[0].options[questions[0].answer], '15')
  assert.equal(questions[2].answer, '3')
  assert.ok(questions.every(q => text.includes(q.excerpt)))
  assert.equal(draftQuestions(text.replace('15', '45'), 1, 'text')[0].answer, '45')
  assert.equal(draftQuestions(facts + facts, 20, 'single').length, 3)
  assert.equal(draftQuestions('。；  。', 2).length, 0)
})

test('拒绝空文件、未支持格式和损坏的 Office 压缩包', async () => {
  await assert.rejects(extractMaterial(new File([], '空.txt')), /非空/)
  await assert.rejects(extractMaterial(new File(['abc'], '课件.doc')), /Office/)
  await assert.rejects(extractMaterial(new File(['abc'], '课件.docx')), /Office/)
})

test('人工核对后入库并生成课程试卷草稿，快照包含编辑后的解析、出处及整数分值', () => {
  const db = makeDemo()
  const body = makePaper()
  body.questions[0].explanation = '以签到时间为准。'
  const draft = db.dispatch('/courses/1/paper-from-material', {userId:8, method:'POST', body})
  assert.equal(draft.published, false)
  assert.equal(draft.items.reduce((sum, q) => sum + q.score, 0), 100)
  assert.equal(draft.items[0].snapshot.course_id, 1)
  assert.equal(draft.items[0].snapshot.explanation, body.questions[0].explanation)
  assert.equal(draft.items[0].snapshot.source_file, body.source)
  assert.ok(draft.items.every(q => q.snapshot.status === 'APPROVED'))
  assert.equal(db.read().audit.at(-1).action, 'MATERIAL_PAPER_REVIEW')
  assert.equal(db.dispatch('/papers', {userId:7}).length, 0)
})

test('越权、未核对与不完整草稿均不能写入题库或试卷', () => {
  const db = makeDemo()
  const before = db.read()
  const attempt = (userId, body) => db.dispatch('/courses/1/paper-from-material', {userId, method:'POST', body})
  assert.throws(() => attempt(7, makePaper()), {status:403})
  assert.throws(() => attempt(8, {...makePaper(), reviewed:false}), /核对/)
  const invalid = makePaper()
  invalid.questions[2].answer = '  '
  assert.throws(() => attempt(8, invalid), /答案/)
  const duplicate = makePaper()
  duplicate.questions[0].options.A = duplicate.questions[0].options.B
  assert.throws(() => checkedPaper(duplicate), /不同的选项/)
  assert.equal(db.read().questions.length, before.questions.length)
  assert.equal(db.read().papers.length, before.papers.length)
})
