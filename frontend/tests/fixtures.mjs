// The sample learner has completed the first course, but must still pass its
// exam before the stage-two video and discussion fixtures are available.
export function passFirstStage(db, userId = 7) {
  const post = (path, body = {}, method = 'POST') => db.dispatch(path, { userId, method, body })
  const { attempt } = post('/exams/1/start')
  const url = '/attempts/' + attempt.id
  post(url + '/answers', { questionId: 101, answer: 'B' }, 'PUT')
  post(url + '/answers', { questionId: 102, answer: 'A,B,C' }, 'PUT')
  return post(url + '/submit')
}
