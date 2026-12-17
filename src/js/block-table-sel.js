// ---- 단순 표 칸 범위 선택 -------------------------------------------------------------
// 노션처럼: 칸에서 다른 칸까지 끌거나(watchTextDrag), Shift+클릭, 칸 글의 처음·끝에서 Shift+화살표로 칸 범위를 고른다.
// 고른 칸은 Delete·Backspace 내용 지우기 · Ctrl+C/X/V 복사·잘라내기·붙여넣기 · 화살표로 옮기기(Shift: 넓히기) ·
// Enter 그 칸 편집 · Esc 표 블록 선택 · 오른쪽 클릭 메뉴(칸 색 · 내용 지우기).
// 데이터베이스 칸 선택(CSEL)처럼 화면 상태라 문서에 넣지 않는다. 블록 선택·DB 칸·행 선택과는 하나만 켜진다.
// 키와 클립보드는 블록 선택과 같은 sink가 받는다.
const TSEL = { id: '', anchor: null, focus: null } // anchor·focus: [행, 열]
const tselOn = () => !!(TSEL.id && TSEL.anchor && TSEL.focus)
const TBL_CELL_KEY = /^(.+):c:(\d+):(\d+)$/
/** 표 칸(td·th)이면 그 칸 */
function tblCellOf(node) {
  const el = node && (node.nodeType === 1 ? node : node.parentElement)
  const td = el && el.closest ? el.closest('.tbl td, .tbl th') : null
  return td && td.dataset.r != null ? td : null
}
const tblCellPos = (td) => [+td.dataset.r, +td.dataset.c]
/** 고른 표가 그려진 자리 */
function tselTable() {
  if (!TSEL.id || !ui.page) return null
  for (const blk of ui.page.querySelectorAll(`.blk[data-id="${CSS.escape(TSEL.id)}"]`)) {
    const t = blk.querySelector('table.tbl')
    if (t) return t
  }
  return null
}
/** 고른 범위 { b, table, nR, nC, r0, r1, c0, c1 }. 표가 없거나 편집할 수 없으면 null. 행·열이 줄었으면 끝점을 표 안으로 당긴다. */
function tselRange() {
  if (!tselOn() || S.mode !== 'edit' || pageLocked() || !curPage()) return null
  const b = blockById(TSEL.id)
  const table = b && b.type === 'table' && Array.isArray(b.rows) && b.rows.length ? tselTable() : null
  if (!table) return null
  const nR = b.rows.length, nC = b.rows[0].length
  const fit = ([y, x]) => [Math.max(0, Math.min(nR - 1, y)), Math.max(0, Math.min(nC - 1, x))]
  const a = (TSEL.anchor = fit(TSEL.anchor)), f = (TSEL.focus = fit(TSEL.focus))
  return { b, table, nR, nC, r0: Math.min(a[0], f[0]), r1: Math.max(a[0], f[0]), c0: Math.min(a[1], f[1]), c1: Math.max(a[1], f[1]) }
}
const tselCount = (r) => (r.r1 - r.r0 + 1) * (r.c1 - r.c0 + 1)
function* tselCells(r) { for (let y = r.r0; y <= r.r1; y++) for (let x = r.c0; x <= r.c1; x++) yield [y, x] }

function tselSet(id, anchor, focus, { sinkFocus = true } = {}) {
  endRun()
  if (BS.ids.length) clearBlockSel()
  cselClear()
  // 고른 DB 행: 끄는 중에는 두고(작업 막대가 사라지면 아래 블록이 밀린다) 끝날 때 푼다
  if (sinkFocus && DBSEL.ids.size) clearRowSel()
  hideFmt()
  Object.assign(TSEL, { id, anchor, focus })
  paintTblSel()
  if (sinkFocus && tselOn()) focusSink()
}
function tselClear() {
  if (!tselOn()) return false
  TSEL.id = ''
  TSEL.anchor = TSEL.focus = null
  paintTblSel()
  return true
}
/** 칠하기: 고른 칸에 tsel, 범위 가장자리에 ct·cb·cl·cr(테두리). 블록을 다시 그릴 때마다(paintBlockSel) 부른다. */
function paintTblSel() {
  for (const el of document.querySelectorAll('.tbl .tsel')) el.classList.remove('tsel', 'ct', 'cb', 'cl', 'cr')
  for (const el of document.querySelectorAll('.tbl.has-tsel')) el.classList.remove('has-tsel')
  if (!tselOn()) return
  const r = tselRange()
  if (!r) { TSEL.id = ''; TSEL.anchor = TSEL.focus = null; return } // 페이지를 옮겼거나 표가 사라졌다
  r.table.classList.add('has-tsel')
  for (const [y, x] of tselCells(r)) {
    const td = r.table.rows[y] && r.table.rows[y].cells[x]
    if (!td) continue
    td.classList.add('tsel')
    if (y === r.r0) td.classList.add('ct')
    if (y === r.r1) td.classList.add('cb')
    if (x === r.c0) td.classList.add('cl')
    if (x === r.c1) td.classList.add('cr')
  }
}

// ---- 마우스 ----
function bindTblSel() {
  document.addEventListener('mousedown', tselMouseDown, true)
  document.addEventListener('copy', (e) => tselClip(e, false))
  document.addEventListener('cut', (e) => tselClip(e, true))
  document.addEventListener('paste', tselPasteEvent)
}
/** 다른 곳을 누르면 푼다. 고른 칸을 오른쪽 클릭하면 그대로 두고(메뉴), 같은 표의 Shift+클릭은 onScrollerMouseDown이 넓힌다. */
function tselMouseDown(e) {
  if (!tselOn() || !e.target.closest) return
  const t = e.target
  if (t.closest('.menu, .modal-back')) return
  const td = tblCellOf(t)
  if (e.button === 2) {
    if (td && td.classList.contains('tsel')) e.preventDefault() // 칸에 캐럿이 잡혀 sink를 잃지 않게
    else tselClear()
    return
  }
  if (e.button !== 0) return
  if (e.shiftKey && td && td.closest('.blk')?.dataset.id === TSEL.id) return
  tselClear()
}
/** Shift+클릭: 같은 표에 고른 칸이 있으면 그 시작 칸부터, 없으면 캐럿이 있는 칸부터 누른 칸까지. 처리했으면 true. */
function tselShiftClick(e, id, td) {
  const to = tblCellPos(td)
  let from = null
  if (tselOn() && TSEL.id === id) from = TSEL.anchor
  else {
    const c = captureCaret(), m = c && c.key.match(TBL_CELL_KEY)
    if (m && m[1] === id) from = [+m[2], +m[3]]
  }
  if (!from || (!tselOn() && from[0] === to[0] && from[1] === to[1])) return false // 같은 칸 안: 글자 선택
  e.preventDefault()
  tselSet(id, from, to)
  return true
}
/** (x, y)에 있는 table의 칸 */
function tblCellAt(x, y, table) {
  const el = document.elementFromPoint(x, y), td = tblCellOf(el)
  return td && td.closest('table') === table ? td : null
}
/** 고른 칸에서 오른쪽 클릭: 고른 칸 전부에 대한 메뉴. 칸이 하나뿐이면 보통 칸 메뉴(false). */
function tselContextMenu(e, id, td) {
  const r = tselOn() && TSEL.id === id && td.classList.contains('tsel') ? tselRange() : null
  if (!r || tselCount(r) < 2) return false
  e.preventDefault()
  const rect = { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }
  const cells = [...tselCells(r)]
  const keep = () => { if (tselOn()) focusSink() }
  openMenu(rect, [
    { section: tt('고른 칸 {n}개', { n: cells.length }) },
    { label: tt('칸 색'), icon: '🎨', hint: tt('글자 색 · 배경 색'), action: () => openMenu(rect, colorItems((col) => { tblEdit(id, (t) => { const bg = tblBg(t); for (const [y, x] of cells) bg[y][x] = col || '' }); keep() }), { keyboard: true }) },
    { label: tt('칸 내용 지우기'), icon: '⌫', action: () => { const q = tselRange(); if (q) tselClearCells(q); keep() } },
    { section: tt('표 옵션') }, ...tblOptionItems(id),
  ], { keyboard: true })
  return true
}

// ---- 키 ----
/** 칸 안 Shift+화살표: 선택 끝이 글의 처음(↑←)·끝(↓→)에 있으면 칸 범위 선택으로 넘어간다. 처리했으면 true. */
function tselArrowFromCell(e, el, b, r, c) {
  const k = e.key, back = k === 'ArrowUp' || k === 'ArrowLeft'
  if (focusOffset(el) !== (back ? 0 : el.textContent.length)) return false
  const nR = b.rows.length, nC = b.rows[0].length
  const y = Math.max(0, Math.min(nR - 1, r + (k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0)))
  const x = Math.max(0, Math.min(nC - 1, c + (k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0)))
  e.preventDefault()
  tselSet(b.id, [r, c], [y, x])
  return true
}
/** sink가 받은 키(고른 칸이 있을 때). 처리했으면 true. */
function tselKeydown(e) {
  if (!tselOn() || S.mode !== 'edit' || e.isComposing || e.keyCode === 229) return false
  const r = tselRange()
  if (!r) { tselClear(); return false }
  const k = e.key, id = TSEL.id
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    const low = k.length === 1 ? k.toLowerCase() : k
    if (low === 'c' || low === 'x' || low === 'v') return true // 기본 동작 → copy·cut·paste 이벤트
    if (low === 'a') { e.preventDefault(); tselSet(id, [0, 0], [r.nR - 1, r.nC - 1]); return true }
    return false
  }
  if (e.altKey) return false
  switch (k) {
    case 'Escape': e.preventDefault(); selectBlocks([id]); return true
    case 'Delete': case 'Backspace': e.preventDefault(); tselClearCells(r); return true
    case 'Enter': {
      e.preventDefault()
      const [y, x] = TSEL.focus
      tselClear()
      const el = editableEl(tblKey(id, y, x))
      if (el && el.isContentEditable) setCaret(el, 'end')
      return true
    }
    case 'ArrowUp': case 'ArrowDown': case 'ArrowLeft': case 'ArrowRight': case 'Tab': {
      e.preventDefault()
      const back = k === 'ArrowLeft' || (k === 'Tab' && e.shiftKey)
      let y = TSEL.focus[0] + (k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0)
      let x = TSEL.focus[1] + (back ? -1 : k === 'ArrowRight' || k === 'Tab' ? 1 : 0)
      if (k === 'Tab') { // 줄 끝에서 다음 줄로
        if (x >= r.nC && y < r.nR - 1) { x = 0; y++ } else if (x < 0 && y > 0) { x = r.nC - 1; y-- }
      }
      const to = [Math.max(0, Math.min(r.nR - 1, y)), Math.max(0, Math.min(r.nC - 1, x))]
      tselSet(id, e.shiftKey && k !== 'Tab' ? TSEL.anchor : to, to)
      const td = r.table.rows[to[0]] && r.table.rows[to[0]].cells[to[1]]
      if (td) td.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return true
    }
  }
  if (k.length === 1) { e.preventDefault(); return true } // 글자 입력은 무시
  return false
}

// ---- 내용 지우기 · 복사 · 붙여넣기 ----
function tselClearCells(r) {
  const cells = [...tselCells(r)].filter(([y, x]) => !tblEmpty(r.b.rows[y][x]))
  if (!cells.length) return
  tblEdit(r.b.id, (t) => { for (const [y, x] of cells) t.rows[y][x] = '' })
}
/** 고른 범위만 담은 표 블록(색 · 너비 · 머리글 포함) */
function tselBlock(r) {
  const b = r.b, cut = (rows) => rows.slice(r.r0, r.r1 + 1).map((row) => row.slice(r.c0, r.c1 + 1))
  const nb = newBlock('table', { rows: cut(b.rows) })
  if (b.bg) { const bg = cut(b.bg); if (bg.some((row) => row.some(Boolean))) nb.bg = bg }
  if (b.colW) { const cw = b.colW.slice(r.c0, r.c1 + 1); if (cw.some(Boolean)) nb.colW = cw }
  if (b.hrow && r.r0 === 0) nb.hrow = true
  if (b.hcol && r.c0 === 0) nb.hcol = true
  return nb
}
/** 복사: offidia에는 표 블록(붙이면 표가 된다), 다른 앱에는 HTML 표와 탭으로 나눈 글(스프레드시트) */
function tselClip(e, cut) {
  if (!tselOn() || BS.ids.length || cselTyping(e.target) || !e.clipboardData) return
  const r = tselRange()
  if (!r) return
  e.preventDefault()
  const nb = tselBlock(r)
  writeClipboard(e.clipboardData, [nb])
  e.clipboardData.setData('text/plain', nb.rows.map((row) => row.map((c) => htmlToText(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n'))
  if (cut && S.mode === 'edit' && !pageLocked()) tselClearCells(r)
}
/** 클립보드를 칸 HTML의 2차원 배열로. offidia 표 블록 · HTML 표(스프레드시트 · 웹)는 그대로,
 *  글은 줄과 탭으로 나눈다. loose가 아니면(칸 안 캐럿에 붙여넣기) 표이거나, 서식 없는 글에 탭이 들었을 때만
 *  (코드 편집기 · 웹에서 복사한 서식 있는 글은 탭이 들어도 한 칸에 글로). */
function tblClipGrid(dt, loose) {
  const own = dt.getData(CLIP_TYPE), html = dt.getData('text/html'), text = dt.getData('text/plain')
  if (own || /<table[\s>]/i.test(html)) {
    const r = readClipboard(dt), list = r && r.blocks
    if (list && list.length === 1 && list[0].type === 'table') return list[0].rows
    const tables = list ? list.filter((b) => b.type === 'table') : []
    if (tables.length === 1 && list.every((b) => b.type === 'table' || !htmlToText(b.html || '').trim())) return tables[0].rows // 표 앞뒤의 빈 줄
    if (!loose) return null
    if (own && list && list.length) return list.map((b) => [typeof b.html === 'string' ? b.html : escapeHtml(blockPlain(b))])
  } else if (!loose && html) return null
  if (!text) return null
  const t = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  if (!loose && !t.includes('\t')) return null
  return t.split('\n').map((l) => l.split('\t').map(escapeHtml))
}
/** grid를 [r0, c0]부터 채운다(모자란 행 · 열은 늘린다, 실행 취소 한 번). fill이 있고 값이 하나뿐이면 그 범위 전부에. 채운 칸을 고른다. */
function tblPutGrid(id, r0, c0, grid, fill = null) {
  if (!grid || !grid.length || !grid.some((l) => l.length)) return
  let area = null
  tblEdit(id, (t) => {
    if (fill && grid.length === 1 && grid[0].length === 1) {
      const v = sanitizeInline(String(grid[0][0]))
      for (const [y, x] of tselCells(fill)) t.rows[y][x] = v
      area = fill
      return
    }
    const nr = Math.min(grid.length, TBL_MAX_ROWS - r0), nc = Math.min(Math.max(...grid.map((l) => l.length)), TBL_MAX_COLS - c0)
    if (nr < 1 || nc < 1) return
    while (t.rows.length < r0 + nr) tblInsertRow(t, t.rows.length)
    while (t.rows[0].length < c0 + nc) tblInsertCol(t, t.rows[0].length)
    for (let y = 0; y < nr; y++) for (let x = 0; x < nc; x++) { const v = grid[y][x]; if (v != null) t.rows[r0 + y][c0 + x] = sanitizeInline(String(v)) }
    area = { r0, c0, r1: r0 + nr - 1, c1: c0 + nc - 1 }
  })
  if (area) tselSet(id, [area.r0, area.c0], [area.r1, area.c1])
}
function tselPasteEvent(e) {
  if (!tselOn() || S.mode !== 'edit' || pageLocked() || BS.ids.length || cselTyping(e.target) || !e.clipboardData) return
  const r = tselRange()
  if (!r) return
  e.preventDefault()
  tblPutGrid(r.b.id, r.r0, r.c0, tblClipGrid(e.clipboardData, true), r)
}
/** 칸 안 캐럿에 여러 칸짜리(표 · 탭으로 나눈 글)를 붙여 넣으면 그 칸부터 채운다. 처리했으면 true. */
function tblPasteIntoCell(dt, b, key) {
  const m = key.match(TBL_CELL_KEY)
  if (!m || !b || b.type !== 'table') return false
  const grid = tblClipGrid(dt, false)
  if (!grid || (grid.length === 1 && grid[0].length < 2)) return false
  tblPutGrid(b.id, +m[2], +m[3], grid)
  return true
}
