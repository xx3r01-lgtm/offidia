// ---- 할 일 모음 ------------------------------------------------------------------------------
// 문서의 모든 페이지에 흩어진 할 일 블록(todo)을 한곳에 모아 본다. 사이드바의 "할 일" 단추(라이브러리 아래)로 연다.
// 탭: 열린 할 일 · 완료된 할 일. 페이지별로 묶어 문서 차례대로 보이고, 제목 · 내용으로 찾는다.
// 편집 모드에서는 여기서 바로 체크하고, 글을 고치고(Enter나 다른 곳을 누르면 반영, Esc는 되돌림), 지우고, 페이지에 새 할 일을 더한다.
// 바꾼 것은 commit 한 번 = 실행 취소 한 번이고, 수정 시각은 그 할 일이 든 페이지가 움직인다. 잠긴 페이지의 할 일은 읽기만 한다.
// 창이 열린 동안에도 문서가 통째로 바뀔 수 있으므로(파일 · 클라우드에서 바뀐 내용 불러오기) 고칠 때마다 페이지와 블록을 id로 다시 찾는다.
// 동기화 블록의 사본 쪽 자식(id에 '@')은 원본과 같은 것이라 한 번만 센다.
const TASKS = { last: 'open' }
const TASKS_MAX = 1000 // 한 번에 그리는 할 일 수(넘으면 검색으로 좁히게 알린다)
/** 할 일을 모을 페이지들: 트리 차례(사이드바와 같은 순서) 뒤에 데이터베이스 행 같은 나머지 페이지. 템플릿 편집용 페이지는 뺀다. */
function taskPages() {
  const tplEd = tplEditIds(), seen = new Set(), out = []
  const add = (p) => { if (!p || seen.has(p.id) || p.tpl || tplEd.has(p.id) || !Array.isArray(p.blocks)) return; seen.add(p.id); out.push(p) }
  for (const p of treePages()) add(p)
  for (const p of S.doc.pages) add(p)
  return out
}
const isTaskBlock = (b) => b.type === 'todo' && !String(b.id).includes('@')
/** 모든 할 일: [{ page, b }] (문서 차례) */
function collectTasks() {
  const out = []
  for (const page of taskPages()) for (const b of page.blocks) if (isTaskBlock(b)) out.push({ page, b })
  return out
}
const taskText = (b) => htmlToText(b.html || '').replace(/\s+/g, ' ').trim()
/** 지금 문서에서 그 할 일을 찾는다: { page, b } | null */
function taskLive(pid, bid) {
  const page = pageById(pid), b = page && Array.isArray(page.blocks) ? page.blocks.find((x) => x.id === bid) : null
  return b ? { page, b } : null
}
/** 할 일이 든 페이지를 고친다(수정 시각은 지금 연 페이지가 아니라 그 페이지가 움직인다) */
const taskCommit = (page, fn) => commit(fn, { page })
/** 할 일 하나를 지운다. 그 아래(더 들여쓴) 블록은 지우지 않고 한 단계 올려 그 자리에 둔다: 창에는 할 일 줄만 보이므로 보이지 않는 내용을 함께 없애지 않는다. */
function taskRemove(blocks, b) {
  const i = blocks.indexOf(b)
  if (i < 0) return
  const end = subtreeEnd(blocks, i)
  for (let j = i + 1; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - 1)
  blocks.splice(i, 1)
  if (!blocks.length) blocks.push(newBlock('p'))
}
/** 새 할 일을 넣을 자리: 그 페이지의 마지막 할 일(과 자식) 바로 아래, 같은 들여쓰기. 할 일이 없으면 페이지 끝. */
function taskAddAt(blocks) {
  for (let i = blocks.length - 1; i >= 0; i--) if (isTaskBlock(blocks[i])) return { at: subtreeEnd(blocks, i), ind: indentOf(blocks[i]) }
  return { at: blocks.length, ind: 0 }
}
function openTasks(tab) {
  // keep: 이 탭에서 방금 체크를 바꾼 할 일(다시 고를 수 있게 그대로 둔다). draft: ＋로 연, 아직 페이지에 넣지 않은 새 할 일 { pid, b }
  const st = { tab: tab === 'done' || tab === 'open' ? tab : TASKS.last, keep: new Set(), draft: null }
  const P = openPanel(tt('할 일', null, '할 일 모음'), 'tasks')
  const head = P.body.parentElement.querySelector('.xp-head h2')
  if (head) head.prepend(iconSlot('list-checks'))
  const tabs = h('div', { class: 'lib-tabs', role: 'tablist' })
  const input = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('할 일 찾기', null, '할 일 모음'), spellcheck: 'false', 'aria-label': tt('할 일 찾기', null, '할 일 모음') })
  const note = h('div', { class: 'lib-note', hidden: true })
  const ro = h('div', { class: 'lib-note tasks-ro', hidden: true }, tt('보기 모드입니다. 할 일을 체크하거나 고치려면 편집을 누르세요.'))
  const list = h('div', { class: 'xp-list tasks-list', 'aria-label': tt('할 일', null, '할 일 모음') })
  const canEdit = (page) => S.mode === 'edit' && !pageLocked(page)
  const isDraft = (bid) => !!(st.draft && st.draft.b.id === bid)
  let editing = null // 글을 고치는 중인 { el, pid, bid, base }. base: 고치기 시작할 때의 글(정화한 모양) — 그대로면 바꾸지 않는다
  /** 새 할 일: 글이 있으면 페이지에 넣고, 비었으면 줄을 거둔다(없던 일) */
  const placeDraft = (el) => {
    const d = st.draft
    st.draft = null
    const html = el.isConnected ? sanitizeInline(el.innerHTML) : ''
    const page = pageById(d.pid)
    if (!page || !canEdit(page) || !htmlToText(html).trim()) { el.closest('.task-row')?.remove(); return }
    taskCommit(page, () => {
      const { at, ind } = taskAddAt(page.blocks)
      d.b.html = html
      setIndent(d.b, ind)
      page.blocks.splice(at, 0, d.b)
    })
  }
  const flush = () => { // 고치던 글을 모델에 넣는다
    const e = editing
    editing = null
    if (!e) return
    if (isDraft(e.bid)) { placeDraft(e.el); return }
    if (!e.el.isConnected) return
    const html = sanitizeInline(e.el.innerHTML)
    if (html === e.base) return // 눌렀다 떼기만 했다
    const t = taskLive(e.pid, e.bid)
    if (t && canEdit(t.page) && html !== (t.b.html || '')) taskCommit(t.page, () => { t.b.html = html })
  }
  // Esc: 글을 고치는 중이면 고친 것만 버리고(패널은 그대로, 새 할 일은 줄째 거둔다), 아니면 패널을 닫는다. 패널의 Esc(document 캡처)보다 먼저 받는다
  const onEsc = (e) => {
    if (e.key !== 'Escape' || !editing || e.isComposing) return
    e.preventDefault(); e.stopPropagation()
    const { el, pid, bid } = editing
    editing = null
    if (isDraft(bid)) { st.draft = null; el.closest('.task-row')?.remove(); input.focus(); return }
    const t = taskLive(pid, bid)
    el.innerHTML = t ? t.b.html || '' : ''
    el.blur()
  }
  window.addEventListener('keydown', onEsc, true)
  const close = P.close
  P.close = () => { flush(); window.removeEventListener('keydown', onEsc, true); close() }
  const openAt = (pid, bid) => {
    P.close()
    if (!pageById(pid)) return
    if (sideNarrow()) setSideHidden(true)
    if (pid !== S.pageId) go(pid)
    if (bid && taskLive(pid, bid)) setTimeout(() => jumpToBlock(bid), 0)
  }
  const row = (t, terms) => {
    const { page, b } = t, pid = page.id, bid = b.id, edit = canEdit(page)
    const cb = h('input', { type: 'checkbox', disabled: !edit, 'aria-label': tt('완료') })
    cb.checked = !!b.checked
    cb.addEventListener('change', () => {
      const on = cb.checked
      flush()
      const x = taskLive(pid, bid)
      if (x && canEdit(x.page)) {
        st.keep.add(bid)
        taskCommit(x.page, () => { if (on) x.b.checked = true; else delete x.b.checked })
      }
      paint()
    })
    const txt = h('span', { class: 'task-txt', spellcheck: 'false' })
    if (edit) { // 찾는 중에도 고칠 수 있다(표시는 원래 글 그대로)
      txt.innerHTML = b.html || ''
      txt.contentEditable = 'true'
      txt.dataset.ph = tt('할 일')
      txt.addEventListener('focus', () => { editing = { el: txt, pid, bid, base: sanitizeInline(txt.innerHTML) } })
      txt.addEventListener('blur', () => { if (editing && editing.el === txt) flush() })
      txt.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return
        if (e.key === 'Enter') { e.preventDefault(); txt.blur() }
      })
    } else {
      const s = taskText(b)
      if (terms.length) txt.append(...markTerms(s, terms)); else txt.innerHTML = b.html || ''
      if (!s) txt.dataset.ph = tt('할 일')
    }
    return h('div', { class: 'xp-row task-row' + (b.checked ? ' done' : ''), dataset: { id: bid, page: pid } },
      h('span', { class: 'task-cb' }, cb), txt,
      h('span', { class: 'task-acts' },
        h('button', { type: 'button', class: 'task-btn', title: tt('페이지에서 보기'), onclick: () => openAt(pid, bid) }, svgIcon('arrow-up-right')),
        edit && h('button', { type: 'button', class: 'task-btn task-del', title: tt('삭제'), onclick: () => {
          flush()
          const x = taskLive(pid, bid)
          if (x && canEdit(x.page)) taskCommit(x.page, () => taskRemove(x.page.blocks, x.b))
          paint()
        } }, svgIcon('trash-2'))))
  }
  /** ＋: 그 페이지 묶음 끝에 빈 줄을 열고 커서를 둔다. 글을 넣고 Enter(또는 다른 곳을 누르면) 페이지에 들어간다. */
  const addTo = (pid) => {
    flush()
    const page = pageById(pid)
    if (!page || !canEdit(page)) { paint(); return }
    st.draft = { pid, b: newBlock('todo') }
    st.tab = 'open'
    input.value = ''
    paint()
    const el = list.querySelector(`.task-row[data-id="${CSS.escape(st.draft.b.id)}"] .task-txt`)
    if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }) }
  }
  const paint = () => {
    TASKS.last = st.tab
    const all = collectTasks()
    const nOpen = all.filter((t) => !t.b.checked).length
    tabs.replaceChildren(...[['open', tt('열린 할 일'), nOpen], ['done', tt('완료됨'), all.length - nOpen]].map(([key, label, n]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(key === st.tab), dataset: { tab: key },
        onclick: () => { flush(); st.tab = key; st.keep.clear(); paint() } }, label, h('small', null, String(n)))))
    const anyEdit = S.mode === 'edit'
    ro.hidden = anyEdit
    const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const want = (t) => st.keep.has(t.b.id) || (st.tab === 'done' ? !!t.b.checked : !t.b.checked)
    const match = (t) => { if (!terms.length) return true; const s = (taskText(t.b) + ' ' + titleOf(t.page)).toLowerCase(); return terms.every((w) => s.includes(w)) }
    const shown = all.filter((t) => want(t) && match(t))
    const cut = shown.slice(0, TASKS_MAX)
    note.hidden = cut.length === shown.length
    note.textContent = note.hidden ? '' : tt('{n}개 중 {shown}개만 보입니다. 검색으로 좁혀 보세요.', { n: shown.length, shown: cut.length })
    const groups = new Map()
    for (const t of cut) { if (!groups.has(t.page)) groups.set(t.page, []); groups.get(t.page).push(t) }
    const dp = st.draft && pageById(st.draft.pid)
    if (dp && st.tab === 'open') { if (!groups.has(dp)) groups.set(dp, []); groups.get(dp).push({ page: dp, b: st.draft.b }) } // 새 할 일 줄은 그 페이지 묶음의 끝
    else st.draft = null
    const out = []
    for (const [page, ts] of groups) {
      const path = ancestors(page).map(titleOf).join(' / ')
      out.push(h('div', { class: 'tasks-group', dataset: { page: page.id } },
        h('div', { class: 'tasks-ghead' },
          h('button', { type: 'button', class: 'tasks-page', title: tt('페이지 열기'), onclick: () => openAt(page.id) },
            h('span', { class: 'ic' }, pageIcon(page)), h('b', null, ...markTerms(titleOf(page), terms)), path && h('small', null, path)),
          st.tab === 'open' && canEdit(page) && h('button', { type: 'button', class: 'task-btn task-add', title: tt('할 일 추가'), onclick: () => addTo(page.id) }, svgIcon('plus'))),
        ...ts.map((t) => row(t, terms))))
    }
    list.replaceChildren(...(out.length ? out : [h('div', { class: 'xp-empty' }, terms.length ? tt('결과 없음')
      : st.tab === 'done' ? tt('완료된 할 일이 없습니다') : tt('열린 할 일이 없습니다. 페이지에서 [] 나 /todo 로 할 일을 만들어 보세요.'))]))
  }
  input.addEventListener('input', () => { flush(); paint() })
  P.body.append(tabs, h('div', { class: 'xp-bar' }, input), ro, note, list)
  paint()
  input.focus()
  return P
}
