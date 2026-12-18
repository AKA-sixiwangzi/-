import lesson10 from '../assets/lessons/10.mp4?url'
import lesson11 from '../assets/lessons/11.mp4?url'
import lesson12 from '../assets/lessons/12.mp4?url'
import lesson20 from '../assets/lessons/20.mp4?url'
import lesson21 from '../assets/lessons/21.mp4?url'
import lesson22 from '../assets/lessons/22.mp4?url'
import lesson30 from '../assets/lessons/30.mp4?url'
import lesson31 from '../assets/lessons/31.mp4?url'
import lesson32 from '../assets/lessons/32.mp4?url'
import lesson40 from '../assets/lessons/40.mp4?url'
import lesson41 from '../assets/lessons/41.mp4?url'
import lesson42 from '../assets/lessons/42.mp4?url'

const samples = new Map([
  [10, lesson10], [11, lesson11], [12, lesson12],
  [20, lesson20], [21, lesson21], [22, lesson22],
  [30, lesson30], [31, lesson31], [32, lesson32],
  [40, lesson40], [41, lesson41], [42, lesson42],
])

export function sampleLesson(id) {
  return samples.get(Number(id))
}
