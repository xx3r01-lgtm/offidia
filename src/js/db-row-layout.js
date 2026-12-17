// ---- 데이터베이스 페이지 레이아웃(노션의 "레이아웃 사용자 지정") ---------------------------------------
// 행 페이지(전체 페이지 · 옆 창 · 가운데 창)에서 속성을 어떻게 보일지 데이터베이스마다 정한다. db.layout:
//  pin: [속성 id…]         제목 아래 가로로 고정(15개까지). 고정한 속성은 속성 그룹에서 빠진다
//  pinLabels: false        고정 속성의 이름을 숨긴다(기본은 보인다)
//  hide: { 속성 id: 'empty' | 'always' }   속성 그룹에서 비어 있으면 숨기기 · 항상 숨기기 → "속성 N개 더 보기"로 펼친다
//  main: [속성 id…]        기본 섹션의 순서(없는 것은 뒤에 속성 순서대로)
//  sections: [{ id, name, props: [속성 id…] }]   기본 섹션 아래의 이름 있는 섹션(접을 수 있다)
//  panel: true             속성 그룹을 오른쪽 세부 정보 패널로(좁은 화면 · 창에서는 제목 아래에 그대로)
//  icons: false            속성 아이콘 숨기기
//  fullWidth: true         이 데이터베이스의 모든 페이지를 전체 너비로
const LAYOUT_PIN_MAX = 15
const ROW_SEC_FOLD = new Set() // 접은 섹션(이 세션에서만)
let ROW_MORE_OPEN = false // "속성 N개 더 보기"를 펼쳤다(이 세션에서만)
const ROW_PANEL_KEY = 'offidia.rowPanelHidden'
const ROW_VIS = [['', tt('항상 표시')], ['empty', tt('비어 있으면 숨기기')], ['always', tt('항상 숨기기')]]

/** normalizeDb에서(함수 선언만 쓴다) */
function rowLayoutNorm(db) {
  const L = db.layout
  if (!isObj(L)) { delete db.layout; return db }
  const ids = new Set(db.props.filter((p) => p.type !== 'title').map((p) => p.id))
  const out = {}, used = new Set()
  const take = (list, max = 500) => { const r = []; for (const x of Array.isArray(list) ? list : []) if (ids.has(x) && !used.has(x) && r.length < max) { used.add(x); r.push(x) } return r }
  const pin = take(L.pin, LAYOUT_PIN_MAX)
  if (pin.length) out.pin = pin
  if (L.pinLabels === false) out.pinLabels = false
  const hide = {}
  if (isObj(L.hide)) for (const [k, v] of Object.entries(L.hide)) if (ids.has(k) && (v === 'empty' || v === 'always')) hide[k] = v
  if (Object.keys(hide).length) out.hide = hide
  const sseen = new Set()
  const sections = (Array.isArray(L.sections) ? L.sections : []).filter(isObj).slice(0, 30).map((s, i) => {
    let id = str(s.id).slice(0, 40) || 'g' + (i + 1)
    while (sseen.has(id)) id += '~'
    sseen.add(id)
    return { id, name: str(s.name).slice(0, 100), props: take(s.props) }
  })
  const main = take(L.main)
  if (main.length) out.main = main
  if (sections.length) out.sections = sections
  if (L.panel === true) out.panel = true
  if (L.icons === false) out.icons = false
  if (L.fullWidth === true) out.fullWidth = true
  if (Object.keys(out).length) db.layout = out; else delete db.layout
  return db
}
const rowLayout = (dbp) => (dbp && isObj(dbp.db.layout) ? dbp.db.layout : {})
/** applyPageLook에서: 행 페이지가 DB 레이아웃으로 전체 너비인가 */
function rowFullWidth(p) { return !!(p && isRowPage(p) && rowLayout(dbPageOf(p.parent)).fullWidth) }
/** 고쳐 쓸 레이아웃(commit 안에서) */
function rowLayoutEdit(dbp) { if (!isObj(dbp.db.layout)) dbp.db.layout = {}; return dbp.db.layout }
/** 다 고친 뒤(commit 안에서): 빈 것을 걷는다 */
function rowLayoutTidy(dbp) { rowLayoutNorm(dbp.db) }
/** deleteProp에서 */
function rowLayoutDrop(dbp, propId) { if (isObj(dbp.db.layout)) rowLayoutNorm(dbp.db) }
/** 속성 그룹의 구성 */
function rowLayoutPlan(row, dbp) {
  const L = rowLayout(dbp), pin = new Set(L.pin || []), hide = L.hide || {}
  const inSec = new Set((L.sections || []).flatMap((s) => s.props))
  const hidden = []
  const show = (p) => { const hd = hide[p.id] === 'always' || (hide[p.id] === 'empty' && isEmptyVal(row, p)); if (hd) hidden.push(p); return !hd }
  const order = new Map((L.main || []).map((id, i) => [id, i]))
  const rest = dbp.db.props.filter((p) => p.type !== 'title' && !pin.has(p.id) && !inSec.has(p.id))
  const main = rest.map((p, i) => [p, order.has(p.id) ? order.get(p.id) : 1e4 + i]).sort((a, b) => a[1] - b[1]).map(([p]) => p).filter(show)
  const secs = (L.sections || []).map((s) => ({ s, props: s.props.map((id) => propById(dbp, id)).filter((p) => p && show(p)) }))
  return { main, secs, hidden, pins: (L.pin || []).map((id) => propById(dbp, id)).filter(Boolean) }
}
/** 레이아웃 설정 창 · 속성 메뉴에서 쓰는 순서(고정 · 기본 · 섹션) */
function rowLayoutOrder(dbp) {
  const L = rowLayout(dbp), pin = new Set(L.pin || []), inSec = new Set((L.sections || []).flatMap((s) => s.props))
  const order = new Map((L.main || []).map((id, i) => [id, i]))
  return dbp.db.props.filter((p) => p.type !== 'title' && !pin.has(p.id) && !inSec.has(p.id))
    .map((p, i) => [p, order.has(p.id) ? order.get(p.id) : 1e4 + i]).sort((a, b) => a[1] - b[1]).map(([p]) => p)
}

// ---- 그리기 ------------------------------------------------------------------------------------
function rowPropValue(row, dbp, p, edit) {
  const v = h('div', { class: 'v' + (edit && editableProp(p) ? ' ed' : '') + ' t-' + p.type }, renderValue(row, p))
  if (isEmptyVal(row, p) && effType(p) !== 'checkbox') v.append(h('span', { class: 'faint' }, tt('비어 있음')))
  bindValueCell(v, dbp.id, row.id, p.id)
  return v
}
function rowPropKey(dbp, p, edit) {
  return h('div', { class: 'k', title: edit ? tt('눌러서 속성 편집') : p.name, onclick: edit ? (e) => openPropMenu(dbp.id, p.id, e.currentTarget, null) : null },
    h('span', { class: 'pi' }, typeIcon(p.type)), h('span', { class: 'pn' }, p.name))
}
const rowPropLine = (row, dbp, p, edit) => h('div', { class: 'db-prop', dataset: { pid: p.id } }, rowPropKey(dbp, p, edit), rowPropValue(row, dbp, p, edit))
/** 행 페이지의 속성 그룹(기본 섹션 · 이름 있는 섹션 · 숨긴 속성 · 하위 항목). 세부 정보 패널을 숨겼으면 null */
function renderRowProps(row, dbp, edit) {
  const L = rowLayout(dbp), plan = rowLayoutPlan(row, dbp), panel = rowPanelOn(dbp)
  if (L.panel && !panel) return null // 사용자가 세부 정보 패널을 숨겼다(제목 아래 "세부 정보 보기")
  const box = h('div', { class: 'db-props' + (L.icons === false ? ' no-icons' : '') + (panel ? ' row-panel' : '') })
  if (dbLocked(dbp.id)) box.classList.add('locked')
  if (panel) box.append(h('div', { class: 'row-panel-hd' }, h('span', null, tt('세부 정보')),
    h('button', { type: 'button', class: 'row-panel-x', title: tt('세부 정보 숨기기'), 'aria-label': tt('세부 정보 숨기기'), onclick: () => rowPanelHide(true) }, svgIcon('panel-right'))))
  for (const p of plan.main) box.append(rowPropLine(row, dbp, p, edit))
  for (const x of plan.secs) {
    const fold = ROW_SEC_FOLD.has(dbp.id + ':' + x.s.id)
    box.append(h('div', { class: 'db-sec' + (fold ? ' fold' : ''), dataset: { sec: x.s.id } },
      h('button', { type: 'button', class: 'db-sec-hd', 'aria-expanded': String(!fold), onclick: () => { const k = dbp.id + ':' + x.s.id; if (fold) ROW_SEC_FOLD.delete(k); else ROW_SEC_FOLD.add(k); renderPage() } },
        svgIcon(fold ? 'chevron-right' : 'chevron-down'), h('span', null, x.s.name || tt('새 섹션')), fold && x.props.length ? h('span', { class: 'faint' }, String(x.props.length)) : null),
      fold ? null : x.props.map((p) => rowPropLine(row, dbp, p, edit))))
  }
  if (plan.hidden.length) {
    box.append(h('button', { type: 'button', class: 'db-more-props', onclick: () => { ROW_MORE_OPEN = !ROW_MORE_OPEN; renderPage() } },
      svgIcon(ROW_MORE_OPEN ? 'chevron-down' : 'chevron-right'), ROW_MORE_OPEN ? tt('속성 {n}개 숨기기', { n: plan.hidden.length }) : tt('속성 {n}개 더 보기', { n: plan.hidden.length })))
    if (ROW_MORE_OPEN) for (const p of plan.hidden) box.append(rowPropLine(row, dbp, p, edit))
  }
  hierRowPanel(box, row, dbp, edit)
  if (edit) box.append(h('div', { class: 'db-prop-acts' },
    h('div', { class: 'db-prop-add', onclick: (e) => addProp(dbp.id, e.currentTarget, null) }, ico(tt('+ 속성 추가'))),
    h('button', { type: 'button', class: 'db-layout-btn', title: tt('레이아웃 사용자 지정'), onclick: () => openRowLayout(dbp.id) }, svgIcon('layout-template'), h('span', null, tt('레이아웃')))))
  return box
}
/** 제목 아래 고정 속성(머리 안). 값 칸은 속성 그룹과 같은 방식으로 편집한다. */
function renderRowPins(row, dbp, edit) {
  const L = rowLayout(dbp), pins = rowLayoutPlan(row, dbp).pins
  if (!pins.length) return null
  const box = h('div', { class: 'db-props db-pins' + (L.pinLabels === false ? ' no-labels' : '') + (L.icons === false ? ' no-icons' : ''), dataset: { mo: 'pins' } })
  if (dbLocked(dbp.id)) box.classList.add('locked')
  for (const p of pins) box.append(h('div', { class: 'db-prop db-pin', dataset: { pid: p.id } }, rowPropKey(dbp, p, edit), rowPropValue(row, dbp, p, edit)))
  return box
}
/** 세부 정보 패널을 쓰는가(사용자가 숨겼으면 아니다) */
const rowPanelOn = (dbp) => !!rowLayout(dbp).panel && !lsGet(ROW_PANEL_KEY, false)
function rowPanelHide(hide) { lsSet(ROW_PANEL_KEY, !!hide); renderAll() }
/** 패널을 옆에 둘 너비가 되는지: 모자라면(창 · 좁은 화면) 제목 아래에 그대로 둔다 */
function rowPanelFit(page) {
  const wide = (page.parentElement ? page.parentElement.clientWidth : innerWidth) >= 1000
  page.classList.toggle('panel-narrow', !wide)
  if (!rowPanelFit.bound) { rowPanelFit.bound = true; addEventListener('resize', () => { for (const el of document.querySelectorAll('.page.with-panel')) rowPanelFit(el) }) }
}
/** renderPageBody에서: 행 페이지 머리(고정 속성 · 세부 정보 보기)와 패널 표시 */
function rowPageHead(head, row, dbp, edit) {
  const pins = renderRowPins(row, dbp, edit)
  if (pins) head.append(pins)
  if (rowLayout(dbp).panel && !rowPanelOn(dbp)) head.append(h('button', { type: 'button', class: 'row-panel-show', onclick: () => rowPanelHide(false) }, svgIcon('panel-right'), h('span', null, tt('세부 정보 보기'))))
}

// ---- 레이아웃 바꾸기 ----------------------------------------------------------------------------
/** 속성 하나의 페이지 표시: '' 항상 표시 · 'empty' · 'always' · 'pin' 제목 아래 고정 */
function rowPropVis(dbp, propId) {
  const L = rowLayout(dbp)
  return (L.pin || []).includes(propId) ? 'pin' : (L.hide || {})[propId] || ''
}
function rowLayoutSetVis(dbp, propId, mode) {
  const L = rowLayoutEdit(dbp)
  const pins = (L.pin || []).filter((id) => id !== propId)
  if (mode === 'pin') {
    if (pins.length >= LAYOUT_PIN_MAX) { toast(tt('제목 아래에는 속성을 {n}개까지 고정할 수 있습니다', { n: LAYOUT_PIN_MAX })); return }
    pins.push(propId)
    for (const s of L.sections || []) s.props = s.props.filter((id) => id !== propId)
  }
  L.pin = pins
  L.hide = { ...(L.hide || {}) }
  if (mode === 'empty' || mode === 'always') L.hide[propId] = mode; else delete L.hide[propId]
  rowLayoutTidy(dbp)
}
/** 속성을 섹션으로 옮긴다('' = 기본 섹션) */
function rowLayoutMoveTo(dbp, propId, secId) {
  const L = rowLayoutEdit(dbp)
  L.pin = (L.pin || []).filter((id) => id !== propId)
  for (const s of L.sections || []) s.props = s.props.filter((id) => id !== propId)
  const s = (L.sections || []).find((x) => x.id === secId)
  if (s) s.props.push(propId)
  rowLayoutTidy(dbp)
}
/** 같은 묶음(고정 · 기본 · 섹션) 안에서 한 칸 옮기기 */
function rowLayoutShift(dbp, propId, d) {
  const L = rowLayoutEdit(dbp)
  const swap = (list) => { const i = list.indexOf(propId), j = i + d; if (i < 0 || j < 0 || j >= list.length) return list; const r = list.slice(); [r[i], r[j]] = [r[j], r[i]]; return r }
  if ((L.pin || []).includes(propId)) L.pin = swap(L.pin)
  else {
    const s = (L.sections || []).find((x) => x.props.includes(propId))
    if (s) s.props = swap(s.props)
    else L.main = swap(rowLayoutOrder(dbp).map((p) => p.id))
  }
  rowLayoutTidy(dbp)
}

// ---- 레이아웃 설정 창 ----------------------------------------------------------------------------
/** "레이아웃 사용자 지정": 행 페이지가 아니면 이 DB의 첫 행을 가운데 창으로 열어 바뀌는 모습을 바로 보인다.
 *  팝오버는 연 단추와 상관없이 화면 오른쪽 위에 둔다. */
function openRowLayout(dbId) {
  const dbp = dbPageOf(dbId)
  if (!dbp || S.mode !== 'edit' || dbLockGuard(dbId)) return
  const cur = curPage()
  if (!(cur && cur.parent === dbId && isRowPage(cur))) {
    const first = dbRows(dbp)[0]
    if (first) { closePop(); openRow(first.id, { dbId, viewId: '', mode: 'center' }) }
  }
  // 화면 오른쪽 위(오른쪽 세부 정보 패널이 있으면 그 왼쪽)에 둔다: 바뀌는 페이지가 가려지지 않게
  const at = { getBoundingClientRect: () => {
    const w = 400, pr = (document.querySelector('.page.with-panel:not(.panel-narrow) > .row-panel') || { getBoundingClientRect: () => null }).getBoundingClientRect()
    const x = pr && pr.left - w - 12 >= 8 ? pr.left - w - 12 : Math.max(8, innerWidth - w - 16)
    return { left: x, right: x + w, top: 56, bottom: 56, width: w, height: 0 }
  } }
  const pc = (fn) => popCommit(() => { const d = dbPageOf(dbId); if (d) fn(d) })
  openPop(at, () => {
    const d = dbPageOf(dbId)
    if (!d) return null
    const L = rowLayout(d), box = h('div', { class: 'rlay' })
    const btn = (icon, title, on, dis = false) => h('button', { type: 'button', class: 'pb rl-ic', title, 'aria-label': title, disabled: dis, onmousedown: (e) => e.preventDefault(), onclick: on }, svgIcon(icon))
    const chk = (label, on, set) => { const c = h('input', { type: 'checkbox' }); c.checked = on; c.addEventListener('change', () => pc((x) => set(x, c.checked))); return h('label', { class: 'row ptog' }, c, h('span', null, label)) }
    box.append(h('div', { class: 'rl-head' }, h('b', null, tt('레이아웃 사용자 지정')), h('span', { class: 'faint' }, titleOf(d)), h('span', { style: 'flex:1' }),
      isObj(d.db.layout) ? popBtn(tt('초기화'), () => pc((x) => { delete x.db.layout }), 'rl-reset') : null))
    const secs = L.sections || []
    const propRow = (p, list, i) => {
      const vis = rowPropVis(d, p.id), secId = (secs.find((s) => s.props.includes(p.id)) || {}).id || ''
      return h('div', { class: 'rl-prop', dataset: { pid: p.id } },
        h('span', { class: 'pi' }, typeIcon(p.type)), h('span', { class: 'pn', title: p.name }, p.name),
        vis === 'pin' ? null : popSel([['', tt('기본 섹션')], ...secs.map((s) => [s.id, s.name || tt('새 섹션')])], secId, (v) => pc((x) => rowLayoutMoveTo(x, p.id, v))),
        popSel([...ROW_VIS, ['pin', tt('제목 아래 고정')]], vis, (v) => pc((x) => rowLayoutSetVis(x, p.id, v))),
        btn('arrow-up', tt('위로'), () => pc((x) => rowLayoutShift(x, p.id, -1)), i === 0),
        btn('arrow-down', tt('아래로'), () => pc((x) => rowLayoutShift(x, p.id, 1)), i === list.length - 1))
    }
    // 고정 속성
    const pins = (L.pin || []).map((id) => propById(d, id)).filter(Boolean)
    box.append(h('div', { class: 'sec' }, tt('제목 아래 고정 ({n}/{max})', { n: pins.length, max: LAYOUT_PIN_MAX })))
    if (!pins.length) box.append(h('div', { class: 'faint pad' }, tt('속성을 고정하면 제목 바로 아래에 가로로 보입니다')))
    pins.forEach((p, i) => box.append(propRow(p, pins, i)))
    if (pins.length) box.append(chk(tt('속성 이름 보이기'), L.pinLabels !== false, (x, on) => { const l = rowLayoutEdit(x); if (on) delete l.pinLabels; else l.pinLabels = false; rowLayoutTidy(x) }))
    // 속성 그룹
    box.append(h('div', { class: 'sec' }, tt('속성 그룹')))
    box.append(chk(tt('오른쪽 세부 정보 패널에 두기'), !!L.panel, (x, on) => { const l = rowLayoutEdit(x); if (on) l.panel = true; else delete l.panel; rowLayoutTidy(x); if (on) lsSet(ROW_PANEL_KEY, false) }),
      chk(tt('속성 아이콘 보이기'), L.icons !== false, (x, on) => { const l = rowLayoutEdit(x); if (on) delete l.icons; else l.icons = false; rowLayoutTidy(x) }),
      chk(tt('모든 페이지를 전체 너비로'), !!L.fullWidth, (x, on) => { const l = rowLayoutEdit(x); if (on) l.fullWidth = true; else delete l.fullWidth; rowLayoutTidy(x) }))
    const main = rowLayoutOrder(d)
    box.append(h('div', { class: 'rl-sec-name faint' }, tt('기본 섹션')))
    main.forEach((p, i) => box.append(propRow(p, main, i)))
    secs.forEach((s, k) => {
      const name = h('input', { type: 'text', value: s.name, placeholder: tt('새 섹션'), 'aria-label': tt('섹션 이름') })
      bindTextCommit(name, () => ((rowLayout(dbPageOf(dbId)).sections || [])[k] || {}).name || '', (v) => { const x = dbPageOf(dbId), t = x && (rowLayout(x).sections || [])[k]; if (t) t.name = v.trim() })
      box.append(h('div', { class: 'rl-sec' }, svgIcon('folder'), name,
        btn('arrow-up', tt('위로'), () => pc((x) => { const l = rowLayoutEdit(x); [l.sections[k - 1], l.sections[k]] = [l.sections[k], l.sections[k - 1]] }), k === 0),
        btn('arrow-down', tt('아래로'), () => pc((x) => { const l = rowLayoutEdit(x); [l.sections[k + 1], l.sections[k]] = [l.sections[k], l.sections[k + 1]] }), k === secs.length - 1),
        btn('x', tt('섹션 삭제(속성은 기본 섹션으로)'), () => pc((x) => { rowLayoutEdit(x).sections.splice(k, 1); rowLayoutTidy(x) }))))
      const ps = s.props.map((id) => propById(d, id)).filter(Boolean)
      if (!ps.length) box.append(h('div', { class: 'faint pad' }, tt('속성의 섹션 칸에서 이 섹션을 고르세요')))
      ps.forEach((p, i) => box.append(propRow(p, ps, i)))
    })
    box.append(popBtn(tt('+ 섹션 추가'), () => pc((x) => { const l = rowLayoutEdit(x); l.sections = [...(l.sections || []), { id: uid('g'), name: tt('새 섹션'), props: [] }] }), 'wide'))
    return box
  }, { cls: 'row-layout-pop' })
}
