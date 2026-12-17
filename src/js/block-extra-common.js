// ===================================================================
// E4. 추가 블록 (defineBlock으로 등록): 토글 제목, 단순 표, 다단, 목차, 이동 경로, 수식
// ===================================================================
// 새 블록 종류를 더할 때는 이 구역에 defineBlock('종류', { … }) 하나를 추가하면 된다(등록부 설명은 A의 "블록 종류 등록부").
// ---- 공통 도우미 ----------------------------------------------------------------
/** 블록의 첫 편집 영역(표라면 첫 칸)에 캐럿을 둔다. 편집 영역이 없으면 false. */
function focusBlock(id, offset = 'end') {
  const el = editableEl(id) || $$('[data-edit]', ui.page).find((x) => x.dataset.edit.startsWith(id + ':'))
  if (!el || !el.isContentEditable) return false
  setCaret(el, offset)
  return true
}
/** 슬래시 메뉴에서 고른 등록 항목 실행. make: 빈 줄이면 그 자리를 바꾸고 글이 있으면 아래에 넣는다. convert: 그 블록을 바꾼다. */
function runSlashItem(it, b, el, empty) {
  if (it.run) { it.run(b, el); return }
  if (it.convert) {
    let id = b.id
    commit(() => {
      syncEditable(el)
      if (empty) it.convert(b)
      else { const nb = insertAfter(b.id, newBlock('p')); it.convert(nb); id = nb.id }
    })
    focusBlock(id)
    return
  }
  const made = [].concat(it.make(b))
  commit(() => {
    syncEditable(el)
    const blocks = curPage().blocks, i = blockIndex(b.id), ind = indentOf(b)
    for (const m of made) setIndent(m, indentOf(m) + ind)
    if (empty) blocks.splice(i, 1, ...made); else blocks.splice(subtreeEnd(blocks, i), 0, ...made)
  })
  if (it.after) it.after(made)
  else for (const m of made) if (focusBlock(m.id)) break
}
/** 블록 메뉴(⋮⋮)에 덧붙는 항목: 제목의 토글 전환, 등록된 블록의 menu(b). */
function blockMenuExtras(b) {
  const out = []
  if (isHeading(b.type)) {
    out.push({ label: b.toggle ? tt('토글 해제') : tt('토글 제목으로'), icon: '▶', hint: tt('접고 펼 수 있는 제목'), action: () => {
      const cur = blockById(b.id)
      if (cur) commit(() => { if (cur.toggle) { delete cur.toggle; delete cur.open } else { cur.toggle = true; cur.open = true } })
      focusSink()
    } })
  }
  const def = BLOCK_DEFS[b.type]
  if (def && def.menu) out.push(...def.menu(b))
  return out
}
/** live 블록(목차·이동 경로)은 문서가 바뀔 때 그 줄만 다시 그린다. sig(b)가 그대로면 건드리지 않는다. */
let liveFrame = 0
function refreshLive() {
  cancelAnimationFrame(liveFrame)
  liveFrame = requestAnimationFrame(() => {
    const p = curPage()
    if (!ui.blocks || !p || p.db) return
    for (const row of blockRows()) {
      const def = BLOCK_DEFS[row.dataset.type]
      if (!def || !def.live) continue
      const b = blockById(row.dataset.id)
      if (b && row.dataset.sig !== def.sig(b)) refreshRow(b)
    }
  })
}
/** 블록이 보이게 스크롤하고 잠깐 강조한다. 닫힌 토글 안에 있으면 펼친다. */
function scrollToBlock(id) {
  const blocks = curPage().blocks, i = blockIndex(id)
  if (i < 0) return
  const closed = []
  for (let j = i - 1, ind = indentOf(blocks[i]); j >= 0 && ind > 0; j--) {
    const x = blocks[j]
    if (indentOf(x) >= ind) continue
    ind = indentOf(x)
    if (isToggle(x) && !x.open) closed.push(x)
  }
  if (closed.length) {
    const open = () => { for (const x of closed) x.open = true }
    if (S.mode === 'edit' && !pageLocked()) commit(open); else { open(); renderBlocks() } // 보기 모드·잠긴 페이지: 화면 상태만
  }
  const row = rowEl(id)
  if (!row) return
  row.scrollIntoView({ block: 'start', behavior: moOn() ? 'smooth' : 'instant' })
  row.classList.add('flash')
  setTimeout(() => row.classList.remove('flash'), 1400)
}
function bindBlockEvents() {
  changeHooks.push(refreshLive)
  bindTblSel() // 단순 표 칸 범위 선택
  // 인라인 수식을 누르면 편집
  ui.page.addEventListener('click', (e) => {
    const m = S.mode === 'edit' && !pageLocked() && e.target.closest ? e.target.closest('.imath') : null
    if (m && editableOf(m)) { e.preventDefault(); editInlineMath(m) }
  })
  // 수식 편집 팝오버: 바깥을 누르면 적용하고 닫는다(누른 자리의 캐럿이 잡힌 뒤에)
  document.addEventListener('mousedown', (e) => { if (texPop && !texPop.el.contains(e.target)) setTimeout(() => closeTexPop(true), 0) }, true)
  window.addEventListener('hashchange', () => closeTexPop(false))
}

// ---- 다단의 구조 바로잡기 ----------------------------------------------------------
// 다단은 평평한 블록 목록 위에 들여쓰기로 표현한다:
//   columns(들여쓰기 d) → column(d+1, 너비 비율 w) → 그 열의 블록들(d+2 이상) → column(d+1) → …
// 블록을 지우거나 옮긴 뒤에는 이 모양이 깨질 수 있어, 구조를 바꾸는 모든 변경(commit) 뒤와 문서를 읽을 때 바로잡는다:
// 빈 열은 지우고, 열이 하나만 남으면 다단을 풀고, 다단 밖에 홀로 남은 열 표시는 걷어낸다.
function tidyColumns(blocks) {
  if (!blocks.some((b) => b.type === 'columns' || b.type === 'column')) return
  for (let guard = 0; guard < 200 && tidyColumnsPass(blocks); guard++) { /* 고칠 것이 없을 때까지 */ }
}
function tidyColumnsPass(blocks) {
  const parentOf = (i) => { const ind = indentOf(blocks[i]); for (let j = i - 1; j >= 0; j--) if (indentOf(blocks[j]) < ind) return blocks[j]; return null }
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i], d = indentOf(b)
    if (b.type === 'column') {
      const up = parentOf(i)
      if (up && up.type === 'columns' && indentOf(up) === d - 1) continue
      // 다단 밖에 홀로 남은 열: 표시를 지우고 내용을 다단이 있던 깊이로 올린다
      const end = subtreeEnd(blocks, i), cut = d >= 1 ? 2 : 1
      for (let j = i + 1; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - cut)
      blocks.splice(i, 1)
      return true
    }
    if (b.type !== 'columns') continue
    if (d > 6) { const end = subtreeEnd(blocks, i); for (let j = i; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - (d - 6)); return true } // 들여쓰기 한도(8) 안에 들어오게
    const end = subtreeEnd(blocks, i), cols = []
    let cur = null
    for (let j = i + 1; j < end; j++) {
      const x = blocks[j], ix = indentOf(x)
      if (x.type === 'column' && ix === d + 1) { cur = { j, n: 0 }; cols.push(cur); continue }
      if (!cur) { const c = newBlock('column'); setIndent(c, d + 1); blocks.splice(j, 0, c); return true } // 열 밖의 블록은 새 열로 감싼다
      if (ix < d + 2) setIndent(x, d + 2)
      cur.n++
    }
    const empty = cols.filter((c) => !c.n)
    if (empty.length) { for (const c of empty.reverse()) blocks.splice(c.j, 1); return true }
    if (cols.length < 2) { // 열이 하나 이하: 다단을 풀고 내용을 제자리에 둔다
      for (let j = i + 1; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - 2)
      if (cols.length) blocks.splice(cols[0].j, 1)
      blocks.splice(i, 1)
      return true
    }
  }
  return false
}
/** 내보내기용: 다단 껍데기를 걷어내고 그 안의 블록을 위에서 아래로 편다(원본은 건드리지 않는다). */
function flattenBoxes(list) {
  if (!list.some((b) => b.type === 'columns' || b.type === 'column')) return list
  const out = [], open = [] // open: 지금 블록을 감싸고 있는 껍데기들의 들여쓰기
  for (const b of list) {
    const ind = indentOf(b)
    while (open.length && ind <= open[open.length - 1]) open.pop()
    if (b.type === 'columns' || b.type === 'column') { open.push(ind); continue }
    out.push(open.length ? { ...b, indent: Math.max(0, ind - open.length) } : b)
  }
  return out
}

// ---- 토글 제목 -------------------------------------------------------------------
// 제목 블록(h1~h3)에 toggle:true가 붙은 것. 접고 펴기·자식 다루기는 토글 목록과 같은 코드를 쓴다(isToggle).
for (const n of [1, 2, 3]) {
  MORE_SLASH.push({ t: 'th' + n, label: tt('토글 제목 {n}', { n }), hint: tt('접고 펼 수 있는 제목'), icon: '▸H' + n, kw: `toggle heading h${n} 토글 제목 접기 헤딩`,
    convert: (b) => { convertBlock(b, 'h' + n); b.toggle = true; b.open = true } })
}

