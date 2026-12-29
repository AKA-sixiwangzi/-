import { reactive, ref } from 'vue'
import { createDemo, DEMO_KEY } from './demo.js'
import sampleVideo from '../assets/demo-training.mp4?url'
const memory = new Map()
export const demoRevision = ref(0)
let version = 0
window.addEventListener('storage', e => {
  if (e.key === DEMO_KEY || !e.key) demoRevision.value = ++version
})
export const safeStorage = {
  getItem(k) {
    try {
      return localStorage.getItem(k)
    } catch {
      return memory.get(k) || null
    }
  },
  setItem(k, v) {
    if (k === DEMO_KEY && this.getItem(k) !== v) demoRevision.value = ++version
    try {
      localStorage.setItem(k, v)
    } catch {
      memory.set(k, v)
    }
  },
}
export const demo = createDemo(safeStorage, () => Date.now(), true)
const tokenStorage = {
  getItem(k) {
    try {
      return sessionStorage.getItem(k)
    } catch {
      return memory.get(k) || null
    }
  },
  setItem(k, v) {
    try {
      sessionStorage.setItem(k, v)
    } catch {
      memory.set(k, v)
    }
  },
  removeItem(k) {
    try {
      sessionStorage.removeItem(k)
    } catch {
      memory.delete(k)
    }
  },
}
export const session = reactive({
  mode: location.protocol === 'file:' ? 'demo' : safeStorage.getItem('xuri-review-mode') || 'demo',
  demoId: Number(safeStorage.getItem('xuri-review-user')) || 7,
  me: null,
  token: tokenStorage.getItem('xuri-review-token') || '',
  apiBase: safeStorage.getItem('xuri-review-api-base') || '/api',
})
export const ui = reactive({ toasts: [], busy: 0, activeAttemptId: null })
export function toast(message, type = 'success') {
  if (ui.toasts.some(t => t.message === message && t.type === type)) return
  const id = Date.now() + Math.random()
  ui.toasts.push({ id, message, type })
  setTimeout(() => (ui.toasts = ui.toasts.filter((t) => t.id !== id)), 4500)
}
export async function perform(fn, success) {
  ui.busy++
  try {
    const r = await fn()
    if (success) toast(success)
    return r
  } catch (e) {
    toast(e.message || '操作失败，请重试', 'error')
    return null
  } finally {
    ui.busy--
  }
}
export async function api(path, method = 'GET', body) {
  if (session.mode === 'demo') {
    // Mirror a JSON request, including nested arrays from reactive form controls.
    const payload = body == null ? {} : JSON.parse(JSON.stringify(body))
    return demo.dispatch(path, { method, body: payload, userId: session.demoId })
  }
  const headers = {}
  if (session.token) headers.Authorization = 'Bearer ' + session.token
  if (body !== undefined && !(body instanceof FormData))
    headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch(session.apiBase.replace(/\/$/, '') + path, {
      method,
      headers,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(70000),
    })
  } catch (e) {
    throw new Error(
      e.name === 'TimeoutError'
        ? '请求超时，请检查后端是否启动'
        : '无法连接后端，请检查服务地址和代理配置',
    )
  }
  const text = await response.text()
  let data
  try {
    data = text ? JSON.parse(text) : undefined
  } catch {
    throw new Error('后端返回了非JSON内容，请检查API地址及代理')
  }
  if (!response.ok) {
    if (response.status === 401) {
      session.me = null
      session.token = ''
      tokenStorage.removeItem('xuri-review-token')
    }
    const e = new Error(data?.message || `请求失败 (${response.status})`)
    e.status = response.status
    throw e
  }
  return data
}
export async function loadMe() {
  if (session.mode === 'api' && !session.token) {
    session.me = null
    return null
  }
  session.me = await api('/me')
  return session.me
}
export async function login(username, password) {
  const r = await api('/auth/login', 'POST', { username, password })
  session.token = r.token
  tokenStorage.setItem('xuri-review-token', r.token)
  await loadMe()
}
export async function logout() {
  try {
    if (session.mode === 'api' && session.token) await api('/auth/logout', 'POST')
  } catch {
  } finally {
    session.token = ''
    session.me = null
    tokenStorage.removeItem('xuri-review-token')
  }
}
export async function changeMode(mode) {
  if (location.protocol === 'file:' && mode === 'api')
    throw new Error('离线文件仅支持演示；请使用HTTP服务运行后端模式')
  await logout()
  session.mode = mode
  safeStorage.setItem('xuri-review-mode', mode)
  await loadMe()
}
export async function switchDemo(id) {
  // Load the selected account before the keyed view mounts. The homepage
  // reads the profile and the learner id together during setup.
  const userId = Number(id)
  const me = demo.dispatch('/me', { userId })
  session.me = me
  session.demoId = userId
  safeStorage.setItem('xuri-review-user', id)
}
const temporaryFiles = new Map()
function fileType(file) {
  const extension = file.name.split('.').at(-1).toLowerCase()
  return (
    {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      pdf: 'application/pdf',
      ppt: 'application/vnd.ms-powerpoint',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      txt: 'text/plain',
      mp4: 'video/mp4',
      webm: 'video/webm',
    }[extension] ||
    file.type ||
    'application/octet-stream'
  )
}
export async function upload(file) {
  if (session.mode === 'demo') {
    const id =
      'demo-file-' + (globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random())
    const metadata = { id, name: file.name, content_type: fileType(file), size_bytes: file.size }
    const registered = await api('/files', 'POST', metadata)
    temporaryFiles.set(id, { url: URL.createObjectURL(file), type: metadata.content_type })
    return registered
  }
  const form = new FormData()
  form.append('file', file)
  return api('/files', 'POST', form)
}
export async function media(asset) {
  if (session.mode === 'demo') {
    const file = temporaryFiles.get(asset)
    if (file?.type.startsWith('video/')) return file.url
    if (asset === 'demo-video') return sampleVideo
    throw new Error('演示视频文件已失效，请由创作者重新上传；刷新页面会清除临时上传文件。')
  }
  return resource(asset)
}
export async function resource(asset) {
  if (session.mode === 'demo') {
    const file = temporaryFiles.get(asset)
    if (file) return file.url
    throw new Error('演示附件已失效，请由创作者重新上传；刷新页面会清除临时上传文件。')
  }
  const ticket = await api('/files/' + asset + '/ticket', 'POST')
  return session.apiBase.replace(/\/$/, '') + ticket.url.replace(/^\/api/, '')
}
export async function download(path, name) {
  if (session.mode === 'demo') throw new Error('该下载需要连接后端；演示数据无需导入。')
  const response = await fetch(session.apiBase + path, {
    headers: { Authorization: 'Bearer ' + session.token },
  })
  if (!response.ok) throw new Error('下载失败，请检查权限和后端连接')
  const blob = await response.blob(),
    url = URL.createObjectURL(blob),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
