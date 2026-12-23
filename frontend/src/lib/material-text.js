import { unzipSync } from 'fflate'
import { getDocument } from 'unpdf/pdfjs'

export const acceptedSources = '.txt,.md,.docx,.pptx,.xlsx,.pdf'
const MB = 1024 * 1024
const limit = 200000
function checkText(text) {
  if (!text.trim()) throw Error('没有识别出可用于命题的文字。扫描件或图片请先转成文字。')
  if (text.length > limit) throw Error('文字超过 20 万字，请拆分资料后重试。')
  return text.trim()
}

function textFromBytes(data) {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  try {
    return new TextDecoder('utf-8', {fatal: true}).decode(data)
  } catch {
    return new TextDecoder('gb18030', {fatal: true}).decode(data)
  }
}

// PDF.js can request external character maps for Chinese PDFs without embedded
// Unicode mappings. Resolve common Simplified Chinese encodings without a network request.
class LocalPdfData {
  async fetch({kind, filename}) {
    const maps = import.meta.glob('../assets/gb-cmaps/*.bcmap', {
      query: '?url&inline', import: 'default', eager: true,
    })
    const uri = maps['../assets/gb-cmaps/' + filename]
    if (kind !== 'cMapUrl' || !uri?.startsWith('data:')) throw Error('未提供该 PDF 所需的字体映射。')
    return Uint8Array.from(atob(uri.split(',')[1]), c => c.charCodeAt(0))
  }
}

async function pdfText(data) {
  const task = getDocument({
    data, BinaryDataFactory: LocalPdfData, useWasm: false, useWorkerFetch: false, useSystemFonts: true, disableFontFace: true,
    isEvalSupported: false, verbosity: 0,
  })
  try {
    const pdf = await task.promise
    if (pdf.numPages > 150) throw Error('PDF 超过 150 页，请分段上传。')
    let text = ''
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const {items} = await page.getTextContent()
      text += items.map(x => (x.str || '') + (x.hasEOL ? '\n' : '')).join('') + '\n'
      page.cleanup()
      if (text.length > limit) break
    }
    return text
  } catch (error) {
    if (error.name === 'PasswordException') throw Error('请上传未加密的 PDF。')
    if (error.message === 'PDF 超过 150 页，请分段上传。') throw error
    throw Error('PDF 无法读取，请检查文件，或另存为文字版 PDF 后重试。')
  } finally {
    await task.destroy()
  }
}

const officeParts = {
  docx: /^word\/document\.xml$/,
  pptx: /^ppt\/slides\/slide\d+\.xml$/,
  xlsx: /^xl\/(worksheets\/sheet\d+|sharedStrings)\.xml$/,
}
function officeText(data, ext) {
  const badFile = () => Error('文件格式有误或文件已加密，请另存为标准 .' + ext + ' 再试。')
  let size = 0, parts = 0
  const files = unzipSync(data, {
    filter({ name, originalSize }) {
      if (!officeParts[ext].test(name)) return false
      size += originalSize
      if (++parts > 500 || size > 16 * MB) throw Error('课件文字数据过大，请分段上传。')
      return true
    },
  })
  const nodes = (root, tag) => [...root.getElementsByTagNameNS('*', tag)]
  const read = (file, tag) => {
    const xml = textFromBytes(files[file])
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw badFile()
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    if (doc.querySelector('parsererror')) throw badFile()
    return nodes(doc, tag)
  }
  const run = node => nodes(node,'t').map(part => part.textContent).join('')
  const shared = 'xl/sharedStrings.xml'
  const strings = files[shared] ? read(shared, 'si').map(run) : []
  const names = Object.keys(files).filter(name => name !== shared)
    .sort((a,b) => a.localeCompare(b, 'en', { numeric:true }))
  if (!names.length) throw badFile()
  let text = ''
  for (const name of names) {
    if (ext !== 'xlsx') {
      for (const p of read(name, 'p')) text += run(p) + '\n'
    } else {
      for (const row of read(name,'row')) {
        const values = nodes(row,'c').map(cell => {
          const value = nodes(cell,'v')[0]?.textContent
          switch (cell.getAttribute('t')) {
            case 's': return strings[Number(value)]
            case 'inlineStr': return run(cell)
            default: return value
          }
        }).filter(Boolean)
        text += values.join('，') + '\n'
        if (text.length > limit) break
      }
    }
    if (text.length > limit) break
  }
  return text
}

export async function extractMaterial(file) {
  const ext = file.name.split('.').pop().toLowerCase()
  if (!acceptedSources.split(',').includes('.' + ext))
    throw Error('请上传 TXT、MD、DOCX、PPTX、XLSX 或文字型 PDF。旧版 Office 文件请先另存为新版。')
  if (!file.size || file.size > 20 * MB) throw Error('请选择非空附件，大小不超过 20 MB。')
  const data = new Uint8Array(await file.arrayBuffer())
  if (ext === 'pdf') return checkText(await pdfText(data))
  if (officeParts[ext]) {
    try {
      return checkText(officeText(data, ext))
    } catch (error) {
      if (/[\u3400-\u9fff]/.test(error.message)) throw error
      throw Error('无法解读此 Office 文件。请检查加密或损坏情况。')
    }
  }
  try {
    const text = textFromBytes(data)
    if (text.includes('\0')) throw Error()
    return checkText(text)
  } catch (error) {
    if (/[\u3400-\u9fff]/.test(error.message)) throw error
    throw Error('文本编码无法识别，请另存为 UTF-8 格式再试。')
  }
}
