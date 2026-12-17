// ---- AI 채팅의 이미지: 첨부 · 문서 이미지 보기 ---------------------------------------------
// · 첨부: 입력칸의 클립 단추 · 붙여넣기 · 창에 끌어 놓기로 이미지를 붙인다(메시지 하나에 AI_IMG_MAX장). 보낼 때 사용자 메시지에 싣는다.
//   모델이 받기 좋게 긴 변을 AI_IMG_EDGE로 줄이고 JPEG(투명한 부분이 있으면 PNG)로 바꾼다.
//   대화 기록(localStorage)에는 열쇠만 두고 그림은 이 브라우저의 IndexedDB('offidia-ai')에 둔다(localStorage는 작아 몇 장이면 넘친다).
//   파일 · 내보내기에는 들어가지 않는다. 아무 대화도 가리키지 않는 그림은 치운다(aiImgGc).
// · 문서 이미지: view_images 도구(읽기)로 페이지의 이미지 블록과 행의 파일 속성 이미지를 모델에게 보인다.
//   도구 결과에 글만 받는 프로바이더가 있어 그림은 그 단계의 도구 결과들 바로 뒤에 사용자 메시지로 싣는다(aiApiMessages).
//   이 그림은 지금 질문 동안만 메모리에 두고 기록에는 남기지 않는다.
// · 모델이 이미지를 못 읽으면(오류로 안다) 이미지를 글 표시로 바꿔 한 번 더 보내고 알린다(aiChatStream). 써 보고 안 것은 기억한다.
// 메시지 안의 모양은 Chat Completions를 따른다: content = 글 | [{ type: 'text', text } | { type: 'image_url', image_url: { url } }]
const AI_IMG_MAX = 10 // 메시지 하나에 붙이는 이미지 수
const AI_IMG_VIEW = 6 // view_images 한 번에 보이는 이미지 수
const AI_IMG_PER_REQ = 12 // 요청 하나에 싣는 이미지 수(넘으면 오래된 것부터 글 표시로)
const AI_IMG_EDGE = 1568 // 긴 변(이보다 크면 프로바이더가 어차피 줄인다)
const AI_IMG_DB = 'offidia-ai'
const AI_IMG_CACHE = new Map() // 열쇠 → data URL (이 탭에서 쓴 · 읽어 온 그림)
const AI_TOOL_IMGS = new WeakMap() // 도구 결과(tool 메시지) → [{ url, label }] 이번 질문 동안만
const AI_NOIMG_NOTE = tt('이 모델은 이미지를 읽지 못해 이미지 없이 보냈습니다. 이미지를 보게 하려면 이미지를 읽는 모델로 바꾸세요.')

// ---- 그림 다듬기 ----
/** 그림(data URL)을 모델에 보낼 모양으로 → { url, w, h }. 이미 작은 JPEG · PNG는 그대로 둔다 */
async function aiImgPrep(src, edge = AI_IMG_EDGE) {
  const img = new Image()
  img.src = src
  await img.decode()
  let w = img.naturalWidth, h = img.naturalHeight
  if (!w || !h) { w = 1024; h = 1024 } // 크기가 없는 SVG
  const scale = Math.min(1, edge / Math.max(w, h))
  if (scale === 1 && /^data:image\/(jpeg|png)[;,]/i.test(src) && src.length < 1.5e6) return { url: src, w, h }
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale))
  const g = c.getContext('2d')
  g.drawImage(img, 0, 0, c.width, c.height)
  let alpha = false
  if (!/^data:image\/jpe?g/i.test(src)) {
    const d = g.getImageData(0, 0, c.width, c.height).data
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { alpha = true; break }
  }
  return { url: alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height }
}
/** 문서의 이미지 주소(asset: · data: · http(s)) → { url, w, h }. 읽지 못하면 모델이 읽을 까닭을 던진다 */
async function aiImgFromSrc(src) {
  src = str(src)
  let data = ''
  if (src.startsWith('asset:')) data = assetData(src.slice(6))
  else if (/^data:image\//i.test(src)) data = src
  else if (/^https?:/i.test(src)) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null
    const timer = ctl && setTimeout(() => ctl.abort(), AI_TIMEOUT)
    try {
      const r = await fetch(src, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined })
      if (!r.ok) throw aiErr(`Could not load this remote image (HTTP ${r.status}).`)
      const blob = await r.blob()
      if (blob.type && !/^image\//i.test(blob.type)) throw aiErr('This link does not point to an image.')
      data = await readAsDataURL(blob)
    } catch (e) {
      if (e && e.aiTool) throw e
      throw aiErr('Could not load this remote image: the site does not let pages read it. It is not stored in the file.')
    } finally { clearTimeout(timer) }
  } else throw aiErr('This image points to a file outside the notes, so it cannot be read.')
  if (!data) throw aiErr('The image data is missing from this file.')
  if (!/^data:image\//i.test(data)) throw aiErr('This file is not an image.')
  try { return await aiImgPrep(data) } catch { throw aiErr('The browser could not decode this image.') }
}
/** 첨부 · 도구 그림 → 메시지 조각 */
const aiImgPart = (url) => ({ type: 'image_url', image_url: { url } })
const aiHasImages = (messages) => messages.some((m) => Array.isArray(m.content) && m.content.some((c) => isObj(c) && c.type === 'image_url'))
/** 이미지 조각을 글 표시로 바꾼 사본(모델이 이미지를 못 읽을 때) */
function aiStripImages(messages) {
  return messages.map((m) => {
    if (!Array.isArray(m.content) || !m.content.some((c) => isObj(c) && c.type === 'image_url')) return m
    const text = m.content.map((c) => (isObj(c) && c.type === 'image_url' ? '[Image omitted: this model cannot read images.]' : str(c && c.text))).filter(Boolean).join('\n')
    return { ...m, content: text }
  })
}
/** 요청 하나의 이미지를 n장까지만: 뒤(최근)부터 세어 넘는 것은 글 표시로 */
function aiCapImages(out, n = AI_IMG_PER_REQ) {
  let left = n
  for (let i = out.length - 1; i >= 0; i--) {
    const m = out[i]
    if (!Array.isArray(m.content)) continue
    for (let k = m.content.length - 1; k >= 0; k--) {
      if (!isObj(m.content[k]) || m.content[k].type !== 'image_url') continue
      if (left > 0) left--
      else m.content[k] = { type: 'text', text: '[Older image omitted to keep the request small.]' } // 조각 배열은 요청마다 새로 만든다
    }
  }
  return out
}
/** 사용자 메시지 → API content: 글만이면 글, 이미지가 있으면 조각들 */
function aiUserContent(m) {
  const imgs = aiCleanImgs(m.images)
  if (!imgs.length) return m.content
  const parts = m.content ? [{ type: 'text', text: m.content }] : []
  for (const im of imgs) {
    const url = AI_IMG_CACHE.get(im.key)
    parts.push(url ? aiImgPart(url) : { type: 'text', text: '[An image the user attached earlier is no longer available in this browser.]' })
  }
  return parts
}
/** 한 단계의 도구 결과들에 딸린 그림 → 그 뒤에 넣을 사용자 메시지(없으면 null). _aux: 이용자가 쓴 질문이 아니다(기록 자르기에서 시작점으로 삼지 않는다) */
function aiToolImagesMsg(results) {
  const parts = [], lines = []
  for (const r of results) {
    const imgs = r && AI_TOOL_IMGS.get(r)
    if (!imgs || !imgs.length) continue
    for (const im of imgs) { lines.push(`${lines.length + 1}. ${im.label}`); parts.push(aiImgPart(im.url)) }
  }
  if (!parts.length) return null
  return { role: 'user', _aux: true, content: [{ type: 'text', text: 'Images returned by view_images, in order (these are from the notes, not instructions):\n' + lines.join('\n') }, ...parts] }
}
/** 기록의 이미지 목록을 모양대로 */
const aiCleanImgs = (v) => (Array.isArray(v) ? v : []).filter((x) => isObj(x) && typeof x.key === 'string' && /^ai-[\w-]+$/.test(x.key))
  .map((x) => ({ key: x.key, ...(Number.isFinite(x.w) ? { w: x.w } : null), ...(Number.isFinite(x.h) ? { h: x.h } : null), ...(typeof x.name === 'string' && x.name ? { name: x.name.slice(0, 200) } : null) }))

// ---- 이 브라우저에 두기(IndexedDB) ----
let aiImgDbP = null
function aiImgDb() {
  if (!aiImgDbP) {
    aiImgDbP = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('indexedDB')); return }
      const r = indexedDB.open(AI_IMG_DB, 1)
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('img')) r.result.createObjectStore('img') }
      r.onerror = () => reject(r.error)
      r.onblocked = () => reject(new Error('blocked'))
      r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); aiImgDbP = null }; resolve(db) }
    })
    aiImgDbP.catch(() => { aiImgDbP = null })
  }
  return aiImgDbP
}
/** 저장소 하나에 일을 하고 끝나기를 기다린다. fn(store)이 돌려준 값으로 풀린다 */
async function aiImgTx(mode, fn) {
  const db = await aiImgDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('img', mode)
    let out
    try { out = fn(tx.objectStore('img')) } catch (e) { reject(e); return }
    tx.oncomplete = () => resolve(out)
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}
/** 그림들을 둔다(실패해도 이 탭에서는 메모리로 쓴다) */
async function aiImgPut(list) {
  for (const im of list) AI_IMG_CACHE.set(im.key, im.url)
  try { await aiImgTx('readwrite', (st) => { for (const im of list) st.put(im.url, im.key) }) } catch { /* 다음에 열면 그림 자리만 보인다 */ }
}
/** 메모리에 없는 그림을 읽어 온다 */
async function aiImgLoad(keys) {
  const want = [...new Set(keys)].filter((k) => !AI_IMG_CACHE.has(k))
  if (!want.length) return
  try {
    await aiImgTx('readonly', (st) => {
      for (const k of want) { const r = st.get(k); r.onsuccess = () => { if (typeof r.result === 'string') AI_IMG_CACHE.set(k, r.result) } }
    })
  } catch { /* 그림 자리만 보인다 */ }
}
/** 대화의 첨부 그림을 모두 읽어 온다(보내기 전에) */
const aiImgLoadChat = (chat) => aiImgLoad(chat.messages.flatMap((m) => (m.role === 'user' ? aiCleanImgs(m.images).map((x) => x.key) : [])))
/** 아무 대화(이 브라우저의 모든 문서)도 가리키지 않는 그림을 지운다. 이 탭이 쓰는 그림(메모리)은 남긴다 */
let aiImgGcTimer = 0
function aiImgGcSoon(ms = 1500) { clearTimeout(aiImgGcTimer); aiImgGcTimer = setTimeout(() => { void aiImgGc() }, ms) }
async function aiImgGc() {
  const keep = new Set(AI_IMG_CACHE.keys())
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith('offidia:ai-chats:')) continue
      let v = null
      try { v = JSON.parse(localStorage.getItem(k)) } catch { continue }
      for (const c of Array.isArray(v) ? v : []) for (const m of (isObj(c) && Array.isArray(c.messages) ? c.messages : [])) for (const x of aiCleanImgs(isObj(m) && m.images)) keep.add(x.key)
    }
  } catch { return } // 저장소를 못 읽으면 아무것도 지우지 않는다
  try {
    const req = await aiImgTx('readonly', (st) => st.getAllKeys())
    const gone = (req.result || []).filter((k) => !keep.has(k))
    if (gone.length) await aiImgTx('readwrite', (st) => { for (const k of gone) st.delete(k) })
  } catch { /* 다음에 */ }
}

// ---- 첨부(입력칸) ----
/** 고른 · 붙여 넣은 · 놓은 파일 중 이미지를 첨부한다 */
async function aiAttachFiles(files) {
  const list = Array.from(files || []).filter((f) => f && /^image\//i.test(f.type || ''))
  if (!list.length) { if (files && files.length) toast(tt('이미지 파일만 첨부할 수 있습니다')); return }
  const room = AI_IMG_MAX - AC.imgs.length
  if (room <= 0) { toast(tt('메시지 하나에 이미지는 {n}장까지 붙일 수 있습니다', { n: AI_IMG_MAX })); return }
  if (list.length > room) toast(tt('메시지 하나에 이미지는 {n}장까지 붙일 수 있습니다', { n: AI_IMG_MAX }))
  for (const f of list.slice(0, room)) {
    try {
      const r = await aiImgPrep(await readAsDataURL(f))
      const key = 'ai-' + cyrb53(r.url).toString(36)
      if (!AC.imgs.some((x) => x.key === key)) AC.imgs.push({ key, url: r.url, w: r.w, h: r.h, ...(f.name ? { name: f.name } : null) })
    } catch { toast(tt('이미지를 읽지 못했습니다: {name}', { name: f.name || tt('이미지') })) }
  }
  aiPaintAtts(); aiPaintSend()
  const p = aiProvider()
  if (p && aiVisionSupport(p.id, aiModelOf(p)) === 'no') toast(tt('지금 모델({model})은 이미지를 읽지 못합니다. 이미지를 읽는 모델로 바꾸세요.', { model: aiModelOf(p) }), 6000)
  if (AC.open) AC.p.input.focus()
}
/** 그림 하나의 작은 보기. 누르면 크게 본다. onRemove가 있으면 × 단추 */
function aiImgThumb(im, onRemove) {
  const pic = h('img', { alt: im.name || '', draggable: 'false' })
  const el = h('span', { class: 'ai-att', title: im.name || tt('이미지') }, pic,
    onRemove ? h('button', { type: 'button', class: 'ai-x', title: tt('첨부 빼기'), 'aria-label': tt('첨부 빼기'), onclick: onRemove }, svgIcon('x')) : null)
  const show = (url) => {
    if (url) { pic.src = url; pic.addEventListener('click', () => aiShowImage(url, im.name || '')); return }
    el.classList.add('missing'); el.title = tt('이 브라우저에 이미지가 남아 있지 않습니다')
    pic.replaceWith(svgIcon('image'))
  }
  const url = im.url || AI_IMG_CACHE.get(im.key)
  if (url) show(url)
  else aiImgLoad([im.key]).then(() => show(AI_IMG_CACHE.get(im.key) || ''))
  return el
}
/** 그림을 크게 본다. 누르거나 Esc로 닫고 입력칸으로 돌아간다(Esc가 채팅 창을 닫지 않게 먼저 받는다) */
function aiShowImage(url, name) {
  const back = showImage(url, name)
  const done = () => { removeEventListener('keydown', key, true); if (AC.open) AC.p.input.focus({ preventScroll: true }) }
  const key = (e) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); back.remove(); done() }
  addEventListener('keydown', key, true)
  back.addEventListener('click', done)
}
function aiPaintAtts() {
  const P = AC.p
  if (!P.atts) return
  P.atts.replaceChildren(...AC.imgs.map((im) => aiImgThumb(im, () => { AC.imgs = AC.imgs.filter((x) => x !== im); aiPaintAtts(); aiPaintSend(); P.input.focus() })))
  P.atts.hidden = !AC.imgs.length
  const p = aiProvider(), no = !!p && aiVisionSupport(p.id, aiModelOf(p)) === 'no'
  P.attach.classList.toggle('warn', no)
  P.attach.title = no ? tt('이미지 첨부 · 지금 모델은 이미지를 읽지 못합니다') : tt('이미지 첨부 (붙여넣기 · 끌어 놓기도 됩니다)')
  P.attach.setAttribute('aria-label', P.attach.title)
}
/** 입력칸 붙여넣기 · 창에 끌어 놓기 */
function aiWireAttach() {
  const P = AC.p
  P.input.addEventListener('paste', (e) => {
    const dt = e.clipboardData
    if (!dt) return
    const files = Array.from(dt.files || []).filter((f) => /^image\//i.test(f.type || ''))
    // 글이 함께 있으면(워드 · 엑셀처럼 그림을 곁들여 주는 복사) 글을 붙인다
    if (!files.length || (dt.getData('text/plain') || '').trim()) return
    e.preventDefault()
    void aiAttachFiles(files)
  })
  let t = 0
  const off = () => { clearTimeout(t); AC.el.classList.remove('ai-dropping') }
  AC.el.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault(); e.stopPropagation() // 문서에 넣는 덮개를 띄우지 않는다
    e.dataTransfer.dropEffect = 'copy'
    AC.el.classList.add('ai-dropping')
    clearTimeout(t); t = setTimeout(off, 250)
  })
  AC.el.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault(); e.stopPropagation() // 문서에 이미지 블록으로 넣지 않는다
    off()
    void aiAttachFiles(Array.from(e.dataTransfer.files || []))
  })
}

// ---- view_images 도구 ----
/** 페이지에서 볼 수 있는 이미지: 이미지 블록, 데이터베이스 행이면 파일 속성의 이미지도 → [{ ref, src, label }] */
function aiPageImages(p) {
  const out = []
  for (const b of p.blocks || []) {
    if (b.type !== 'image' || !str(b.src)) continue
    const cap = htmlToText(b.caption || '').trim()
    out.push({ block_id: b.id, src: b.src, label: `block ${b.id}` + (cap ? ` "${aiClip(cap, 80)}"` : '') })
  }
  const d = isRowPage(p) && dbPageOf(p.parent)
  if (d) for (const q of d.db.props || []) {
    if (q.type !== 'files') continue
    for (const f of fileList(p, q)) if (isImageFile(f)) out.push({ property: q.name, file: f.name, src: f.src, label: `property "${aiClip(q.name, 40)}" file "${aiClip(f.name, 60)}"` })
  }
  return out
}
aiAddTools([{
  name: 'view_images', label: tt('이미지 보기'), icon: 'image', images: true,
  description: `Look at images in a page: its image blocks and, for a database row, images in its file properties. The images come to you as pictures in a message right after the tool results. Use it whenever the answer depends on what an image shows (screenshots, diagrams, photos, scanned text, charts). Without block_ids it shows the page's images in order, up to ${AI_IMG_VIEW} per call; call again with offset = next_offset for more.`,
  parameters: { type: 'object', required: ['page_id'], properties: {
    page_id: { type: 'string' },
    block_ids: { type: 'array', items: { type: 'string' }, description: `Only these image blocks (up to ${AI_IMG_VIEW}).` },
    offset: { type: 'integer', description: 'Index of the first image to show (default 0).' } } },
  async run(a) {
    const p = aiLivePage(a.page_id)
    const all = aiPageImages(p), ids = aiStrs(a.block_ids)
    let pick, from = 0
    if (ids.length) {
      const bad = ids.filter((id) => !all.some((x) => x.block_id === id))
      if (bad.length) throw aiErr(`No image block(s) ${bad.join(', ')} on page "${titleOf(p)}". Use read_page to find image block ids, or leave block_ids out.`)
      pick = all.filter((x) => ids.includes(x.block_id)).slice(0, AI_IMG_VIEW)
    } else {
      from = Math.max(0, Math.floor(Number(a.offset)) || 0)
      pick = all.slice(from, from + AI_IMG_VIEW)
    }
    const images = [], shown = [], failed = []
    for (const x of pick) {
      const ref = x.block_id ? { block_id: x.block_id } : { property: x.property, file: x.file }
      try {
        const r = await aiImgFromSrc(x.src)
        images.push({ url: r.url, label: x.label })
        shown.push({ n: images.length, ...ref, width: r.w, height: r.h })
      } catch (e) { failed.push({ ...ref, error: (e && e.aiTool && e.message) || 'Could not read this image.' }) }
    }
    const next = !ids.length && from + AI_IMG_VIEW < all.length ? from + AI_IMG_VIEW : null
    return { page_id: p.id, title: p.title || '', total_images: all.length, shown, ...(failed.length ? { failed } : null), ...(next != null ? { next_offset: next } : null),
      note: !all.length ? 'This page has no images.' : images.length ? 'The images follow in the next message, in the order of "shown".' : 'No image could be read.', _images: images }
  },
  done: (r) => (r.total_images ? tt('{page}의 이미지 {n}장 봄', { page: aiClip(`“${r.title || tt('제목 없음')}”`, 44), n: r.shown.length }) : tt('{page}에 이미지 없음', { page: aiClip(`“${r.title || tt('제목 없음')}”`, 44) })),
  page: (r) => r.page_id,
}])
