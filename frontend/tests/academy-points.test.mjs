import test from 'node:test'
import assert from 'node:assert/strict'
import { seed } from '../src/lib/seed.js'
import {
  learnerPoints, pointEntries, learnerBoard,
  myLessons, rateLesson, instructorSummary,
} from '../src/lib/academy-points.js'

test('each learning result earns credit once, and invalidated results stop contributing', () => {
  const s = seed()
  const user_id = 7
  assert.equal(learnerPoints(s, user_id), 10)
  s.enrollments.push({ user_id, course_id: 2, completed: true })
  s.courses.push({ id: 20, family_id: 2, title: '修订' })
  s.enrollments.push({ user_id, course_id: 20, completed: true })
  s.attempts.push({ user_id, status: 'PENDING_GRADE', passed: true, exam_id: 1 })
  s.assignments.push({ id: 3, title: '示例', pass_score: 80 })
  s.submissions.push({ user_id, assignment_id: 3, score: 79 })
  assert.equal(learnerPoints(s, user_id), 10)
  s.submissions[0].score = 80
  s.attempts.push(...[1, 2].map(() => ({ user_id, status: 'GRADED', passed: true, exam_id: 1 })))
  s.offlineAttendance[0].status = 'PRESENT'
  assert.equal(learnerPoints(s, user_id), 23)
  assert.equal(pointEntries(s, user_id).length, 4)
  s.offlineAttendance[0].status = 'EXCUSED'
  assert.equal(learnerPoints(s, user_id), 18)
  s.offlineAttendance[0].status = 'PRESENT'
  s.offlineSessions[0].end_at = '2099-01-01T00:00:00Z'
  assert.equal(learnerPoints(s, user_id), 18)
})

test('leaderboards mask other learners, retain ties, and respect manager scopes', () => {
  const s = seed()
  const scores = pointEntries(s)
  const personal = learnerBoard(s, 7, scores)
  assert.deepEqual(personal.map((r) => r.rank), [1, 1, 1])
  assert.equal(personal[0].name, '张楠')
  assert.ok(personal.slice(1).every((u) => u.name.startsWith('学员 ') && !u.department))
  assert.deepEqual(learnerBoard(s, 11, scores).map((r) => r.name), ['李昂'])
  assert.equal(learnerBoard(s, 11, scores, 1).length, 0)
  assert.equal(learnerBoard(s, 1, scores, 1).length, 2)
  assert.deepEqual(learnerBoard(s, 404, scores), [])
})

test('only the attending learner rates the instructor, independently of course ratings', () => {
  const s = seed()
  const key = myLessons(s, 7).find(l => l.courseId === 2).key
  assert.throws(() => rateLesson(s, 9, key, [5, 4, 3]))
  assert.throws(() => rateLesson(s, 7, key, [5, 4, 0]))
  assert.throws(() => rateLesson(s, 7, '7/7/8/course', [5, 4, 5]))
  rateLesson(s, 7, key, [5, 4, 3])
  assert.throws(() => rateLesson(s, 7, key, [5, 5, 5]))
  assert.equal(s.feedback.length, 0)
  assert.equal(instructorSummary(s, 1)[0].score, 80)
  assert.equal(instructorSummary(s, 8)[0].rank, null)
  assert.deepEqual(instructorSummary(s, 11), [])
  const realTeacher = s.users.find((u) => u.id === 9)
  realTeacher.roles.push('INSTRUCTOR')
  s.offlineSessions[0].instructor_id = 9
  s.offlineSessions[0].course_id = 2
  s.offlineAttendance[0].status = 'PRESENT'
  assert.equal(myLessons(s, 7).filter(l => l.courseId === 2).length, 2)
  const other = myLessons(s, 7).find((l) => l.instructor === 9)
  rateLesson(s, 7, other.key, [5, 5, 5])
  assert.equal(instructorSummary(s, 9)[0].score, 100)
  assert.equal(instructorSummary(s, 8)[0].score, 80)
  assert.equal(instructorSummary(s, 8).length, 1)
})

test('ranking requires five independent learners and excludes self-rating', () => {
  const s = seed()
  for (const user_id of [1, 2, 8]) s.enrollments.push({ user_id, course_id: 2, completed: true })
  assert.equal(myLessons(s, 8).length, 0)
  for (const id of [7, 9, 10, 1, 2]) {
    assert.equal(instructorSummary(s, 1)[0].rank, null)
    rateLesson(s, id, myLessons(s, id)[0].key, [5, 5, 5])
  }
  assert.equal(instructorSummary(s, 1)[0].rank, 1)
  assert.equal(instructorSummary(s, 1)[0].count, 5)
})
