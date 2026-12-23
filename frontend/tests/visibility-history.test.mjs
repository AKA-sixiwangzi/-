import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/lib/demo.js'
import { blockers } from '../src/lib/academy-catalog.js'
import { learnerPoints, pointEntries, myLessons, rateLesson, instructorSummary } from '../src/lib/academy-points.js'

function fixture() {
  let data
  const db = createDemo({ getItem: () => data, setItem: (_, v) => data = v }, Date.now, true)
  const call = (path, userId, body, method = body ? 'POST' : 'GET') =>
    db.dispatch(path, { userId, method, body })
  const restrict = userIds => call('/admin/courses/9/visibility', 1,
    { public: false, userIds, reason: '限定参训范围' }, 'PUT')
  for (const userId of [7, 9]) call('/courses/9/join', userId, {})
  return { db, call, restrict }
}

test('公共课收回后，补充资料只通知仍有授权的学员', () => {
  const { db, call, restrict } = fixture()
  restrict([7])
  const s = db.read()
  s.files.push({ id: 901, owner_id: 8, name: '示例.txt', content_type: 'text/plain', size_bytes: 120 })
  db.save(s)
  const batch = call('/courses/9/material-batches', 8, {
    supplement: true, topic: '课后复习', items: [{ title: '复习材料', assetId: 901 }],
  })
  call('/admin/supplements/' + batch.id + '/review', 1, { approve: true, note: '同意发布' })
  const recipients = db.read().notifications.filter(n => n.title === '课程新增选看资料').map(n => n.user_id)
  assert.deepEqual(recipients, [7])
})

test('已收回学习权限的公共课学员不阻塞换版，重新授权后恢复在读状态', () => {
  const { db, restrict } = fixture()
  assert.ok(blockers(db.read(), 9).includes('在读学员'))
  restrict([])
  assert.ok(!blockers(db.read(), 9).includes('在读学员'))
  restrict([9])
  assert.ok(blockers(db.read(), 9).includes('在读学员'))
})

test('公共课转指定后保留积分与授课统计，隐藏课名和评价入口，再授权恢复记录', () => {
  const { db, call, restrict } = fixture()
  const { course, materials } = call('/courses/9', 7)
  for (const item of materials) call('/materials/' + item.id + '/acknowledge', 7, {})
  const s = db.read()
  const key = myLessons(s, 7).find(l => l.course === course.title).key
  rateLesson(s, 7, key, [4, 5, 5])
  db.save(s)
  const points = learnerPoints(s, 7)
  const archived = structuredClone(s)
  archived.courses.find(c => c.id === 9).status = 'ARCHIVED'
  assert.ok(pointEntries(archived, 7).some(e => e.title === course.title))
  assert.ok(myLessons(archived, 7).some(l => l.key === key))
  restrict([])
  const privateState = db.read()
  assert.equal(learnerPoints(privateState, 7), points)
  assert.ok(!pointEntries(privateState, 7).some(e => e.title === course.title))
  assert.ok(!myLessons(privateState, 7).some(l => l.key === key))
  assert.deepEqual(instructorSummary(privateState, 1), instructorSummary(s, 1))
  restrict([7])
  assert.deepEqual(pointEntries(db.read(), 7), pointEntries(s, 7))
  assert.deepEqual(myLessons(db.read(), 7), myLessons(s, 7))
})
