// The preview stores only metadata. File bytes stay in api.js's object URL registry.
const formats = {
  doc: ['WORD', 'application/msword'],
  docx: ['WORD', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xls: ['EXCEL', 'application/vnd.ms-excel'],
  xlsx: ['EXCEL', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ppt: ['PPT', 'application/vnd.ms-powerpoint'],
  pptx: ['PPT', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  pdf: ['PDF', 'application/pdf'],
  txt: ['TEXT', 'text/plain'],
  mp4: ['VIDEO', 'video/mp4'],
  webm: ['VIDEO', 'video/webm'],
}
export function fileFormat(name) {
  const extension = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
  return Object.hasOwn(formats, extension) ? formats[extension] : []
}
export function validAssetType(asset, type) {
  if (!asset) return false
  const [kind, mime] = fileFormat(asset.name)
  return kind === type && mime === asset.content_type
}
export const allowedFiles = Object.keys(formats).map(ext => '.' + ext).join(',')
export function batchRequest(ctx, path, method, body) {
  const { s, me, course, next, fail, notice, log, iso, admin } = ctx
  const requests = s.supplements ?? []
  const checkFile = (id, author) => {
    const asset = s.files.find(f => f.id === id)
    if (!asset || asset.owner_id !== author) fail('附件不存在或不属于提交人', 403)
    const [type] = fileFormat(asset.name)
    if (!type || !validAssetType(asset, type) || !asset.size_bytes) fail('请选择有效的课件文件', 400)
    return { type, asset }
  }
  const addMaterial = (courseId, topic, item, required) => {
    s.materials.push({
      id: next(s.materials), course_id: courseId, title: topic ? topic + ' · ' + item.title : item.title,
      topic, content: '', asset_id: item.asset_id, material_type: item.type, required,
    })
  }
  if (path === '/admin/supplements' && method === 'GET') {
    admin()
    return requests.filter(x => x.status === 'PENDING')
  }
  if (path === '/teaching/supplements' && method === 'GET')
    return requests.filter(x => x.author_id === me.id).slice().reverse()

  const match = path.match(/^\/courses\/(\d+)\/material-batches$/)
  if (match && method === 'POST') {
    const c = course(Number(match[1]))
    if (c.owner_id !== me.id) fail('只能给自己的课程添加课件', 403)
    const supplement = c.status === 'PUBLISHED'
    if (supplement !== body.supplement || !['DRAFT', 'REJECTED', 'PUBLISHED'].includes(c.status))
      fail('课程状态已变更，请刷新后重试', 409)
    const topic = typeof body.topic === 'string' ? body.topic.trim() : ''
    if ((!topic && !c.owner_edit) || topic.length > 60) fail('请填写主题，最多 60 字', 400)
    if (!Array.isArray(body.items) || !body.items.length) fail('请至少选择一个文件', 400)
    const seen = new Set()
    const items = body.items.map(input => {
      const { type, asset } = checkFile(input.assetId, me.id)
      if (seen.has(asset.id)) fail('同一批次不能重复添加附件', 400)
      seen.add(asset.id)
      const title = typeof input.title === 'string' && input.title.trim()
      if (!title || title.length > 130) fail('请填写标题，最多 130 字', 400)
      if (supplement && input.required) fail('补充课件只能作为选看资料', 400)
      const required = !supplement && input.required === true
      if (type === 'VIDEO' && required &&
          (!Number.isInteger(input.seconds) || input.seconds < 1 || input.seconds > 86400))
        fail('请核对每个视频的标准时长', 400)
      return { title, type, asset_id: asset.id, name: asset.name, required, seconds: input.seconds }
    })
    if (supplement) {
      const record = {
        id: next(requests), course_id: c.id, course_title: c.title, author_id: me.id,
        author: me.display_name, topic, items, status: 'PENDING', submitted_at: iso(),
      }
      requests.push(record)
      s.supplements = requests
      for (const u of s.users.filter(u => u.active && u.roles.includes('ADMIN') && u.id !== me.id))
        notice(u.id, '课件补充待审核', c.title + ' · ' + topic, '/reviews?supplement=' + record.id)
      log('SUPPLEMENT_SUBMIT', record.id, topic)
      return record
    }
    let order = Math.max(0, ...s.lessons.filter(l => l.course_id === c.id).map(l => l.sort_order))
    for (const item of items) {
      if (item.type === 'VIDEO' && item.required) {
        s.lessons.push({
          id: next(s.lessons), course_id: c.id, topic, title: topic ? topic + ' · ' + item.title : item.title,
          sort_order: ++order, duration_seconds: item.seconds, video_asset_id: item.asset_id,
          coverage_threshold: 0.95, time_threshold: 0.95,
        })
      } else addMaterial(c.id, topic, item, item.required)
    }
    delete c.discardable
    log('COURSE_BATCH', c.id, topic)
    return { count: items.length }
  }
  const review = path.match(/^\/admin\/supplements\/(\d+)\/review$/)
  if (review && method === 'POST') {
    admin()
    const record = requests.find(x => x.id === Number(review[1]))
    if (record?.status !== 'PENDING') fail('补充申请不存在或已处理', 409)
    const c = course(record.course_id)
    if (record.author_id === me.id || c.owner_id === me.id) fail('不能审核自己的课程', 403)
    const note = typeof body.note === 'string' && body.note.trim()
    if (!note || note.length > 1000 || typeof body.approve !== 'boolean') fail('请填写审核意见', 400)
    if (body.approve) {
      const author = s.users.find(u => u.id === record.author_id)
      if (c.status !== 'PUBLISHED' || !author?.active || c.owner_id !== author.id)
        fail('课程已下架或作者已变更，不能通过', 409)
      for (const item of record.items) {
        const {type} = checkFile(item.asset_id, author.id)
        if (type !== item.type) fail('文件已变更', 409)
        addMaterial(c.id, record.topic, item, false)
      }
      for (const entry of s.enrollments.filter(e => e.course_id === c.id && ctx.enrolled(e.user_id, c.id)))
        notice(entry.user_id, '课程新增选看资料', c.title + ' · ' + record.topic, '/courses/' + c.id + '?tab=materials')
    }
    Object.assign(record, { status: body.approve ? 'APPROVED' : 'REJECTED',
      reviewer_id: me.id, reviewed_at: iso(), note })
    notice(record.author_id, body.approve ? '补充资料已发布' : '补充资料已驳回', c.title + ' · ' + note, '/creation')
    log('SUPPLEMENT_REVIEW', record.id, record.status + ' · ' + note)
    return record
  }
  fail('不支持的课件操作', 400)
}
