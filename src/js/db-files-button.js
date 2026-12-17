// ---- 파일과 미디어 -----------------------------------------------------------------------
const FILE_MAX = 15 * 1024 * 1024 // 파일에 담는 한도. 더 큰 파일은 링크로.
const FILE_IMG_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)(?:[?#].*)?$/i
const SAFE_OPEN = /^(image\/(png|jpeg|gif|webp|avif|bmp)|application\/pdf|text\/plain|audio\/|video\/)/i // 새 탭에서 바로 열어도 되는 형식. 나머지는 내려받는다.
function safeFileSrc(v) {
  v = str(v).trim()
  if (!v) return ''
  if (/^asset:[\w.-]+$/.test(v) || /^(https?|file):/i.test(v)) return v
  if (/^[a-z]:[\\/]/i.test(v)) return 'file:///' + v.replace(/\\/g, '/') // C:\…
  if (/^[a-z][\w+.-]*:/i.test(v)) return '' // javascript:, data: … 차단
  return v // 상대 경로 (HTML 파일 옆의 파일)
}
function fileNameOf(src) {
  if (src.startsWith('asset:')) return tt('파일')
  try { return decodeURIComponent(src.split(/[?#]/)[0].split(/[\\/]/).filter(Boolean).pop() || src) } catch { return src }
}
function normFiles(v) {
  return (Array.isArray(v) ? v : []).filter(isObj).map((f) => {
    const src = safeFileSrc(f.src)
    if (!src) return null
    const o = { name: str(f.name).trim() || fileNameOf(src), src }
    if (str(f.type)) o.type = f.type.slice(0, 100)
    if (Number.isFinite(f.size) && f.size >= 0) o.size = f.size
    return o
  }).filter(Boolean)
}
const fileList = (row, p) => normFiles(row.props && row.props[p.id])
const fileHref = (f) => resolveSrc(f.src)
const isImageFile = (f) => /^image\//i.test(f.type || '') || FILE_IMG_EXT.test(f.src) || FILE_IMG_EXT.test(f.name) || /^data:image\//i.test(f.src.startsWith('asset:') ? fileHref(f) : '')
const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : n >= 1024 ? Math.round(n / 1024) + 'KB' : n + 'B')
/** 갤러리 카드 미리보기로 쓸 첫 이미지 주소 */
const firstFileImage = (row, p) => { const f = fileList(row, p).find(isImageFile); return f ? fileHref(f) : '' }
/** 칸에 그리는 파일 하나: 이미지는 썸네일, 나머지는 이름표. 보기 모드에서 누르면 연다(편집 모드에서는 칸의 편집 팝오버가 열린다). */
function fileChip(f) {
  const href = fileHref(f), img = isImageFile(f) && href
  const el = h('span', { class: 'db-file' + (img ? ' img' : ''), role: 'button', title: f.name, onclick: (e) => { if (S.mode !== 'edit') { e.stopPropagation(); openFile(f) } } },
    img ? h('img', { src: href, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : [svgIcon('paperclip'), ' ', f.name])
  // 불러올 수 없는 이미지(끊긴 링크)는 이름표로
  if (img) el.firstChild.addEventListener('error', () => { el.classList.remove('img'); el.replaceChildren(svgIcon('image'), ' ', f.name) })
  return el
}
function showImage(src, name) {
  const back = h('div', { class: 'db-lightbox', 'data-transient': '', title: tt('눌러서 닫기'), onclick: () => back.remove() }, h('img', { src, alt: name, referrerpolicy: 'no-referrer' }))
  document.body.append(back)
  return back
}
async function openFile(f) {
  const href = fileHref(f)
  if (!href) { toast(tt('파일을 찾을 수 없습니다')); return }
  if (isImageFile(f)) return showImage(href, f.name)
  if (!f.src.startsWith('asset:')) { window.open(href, '_blank', 'noopener'); return }
  const m = /^data:([^;,]*)/.exec(href)
  if (!m || !SAFE_OPEN.test(m[1])) return downloadFile(f)
  try {
    const url = URL.createObjectURL(await (await fetch(href)).blob())
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch { downloadFile(f) }
}
function downloadFile(f) {
  const href = fileHref(f)
  if (!href) { toast(tt('파일을 찾을 수 없습니다')); return }
  const a = h('a', { href, download: f.name || tt('파일'), target: '_blank', rel: 'noopener' })
  document.body.append(a)
  a.click()
  a.remove()
}
function pickAnyFiles(cb) {
  const inp = h('input', { type: 'file', multiple: true })
  inp.addEventListener('change', () => cb(Array.from(inp.files || [])))
  inp.click()
}
/** 고른 파일을 이 HTML 파일에 담아(자산) 행의 파일 속성에 붙인다. 사진은 이미지 블록처럼 줄여서 담는다. */
/** 고른 파일들을 자산으로 담아 파일 값 항목들로 돌려준다(너무 큰 파일은 건너뛴다). */
async function readFileEntries(files) {
  const add = []
  for (const f of files) {
    if (f.size > FILE_MAX) { toast(tt('“{name}”({size})은 너무 커서 담지 않았습니다. {max}까지 담을 수 있고, 더 큰 파일은 링크로 추가하세요.', { name: f.name, size: fmtSize(f.size), max: fmtSize(FILE_MAX) }), 7000); continue }
    try {
      let src
      if (/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(f.type)) src = await fileToAsset(f)
      else { const data = await readAsDataURL(f), key = 'file-' + cyrb53(data).toString(36); if (S.doc.assets[key] || docRoom(data.length)) { S.doc.assets[key] = data; src = 'asset:' + key } }
      if (!src) break // 문서 하나에 담을 수 있는 크기를 넘는다(doc-split.js가 나누기를 묻는다)
      add.push({ name: f.name, src, type: f.type || '', size: f.size })
    } catch { toast(tt('“{name}”을 읽지 못했습니다', { name: f.name })) }
  }
  return add
}
async function addFiles(dbId, rowId, propId, files) {
  const add = await readFileEntries(files)
  const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId)
  if (!add.length || !row || !p || p.type !== 'files') return
  commit(() => setPropVal(row, p, [...fileList(row, p), ...add]))
  rebuildPop()
}

// ---- 버튼: db-button-steps.js ----------------------------------------------------------------
