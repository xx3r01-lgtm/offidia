// 데이터베이스 버튼 속성의 여러 단계(이슈 #6): 예전 모양 바꾸기 · 속성 편집(이 페이지 · 만든 페이지 · 관계형 · DB 조건) ·
// 페이지 추가 · 열기(옆/가운데/전체) · 확인 창 · 아이콘 · 값 출처(오늘 · 이 페이지 · 복사 · 수식 · 추가/제거/토글) ·
// 속성 이름 바꾸기/지우기 따라가기 · 설정 창 · AI 입출력
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({ 'test-ev.html': 'empty+hook' })
const path = require('path')
const V = (id, type, extra = {}) => ({ id, name: id, type, sorts: [], filters: [], hidden: [], widths: {}, ...extra })
const DOC = { format: 'offidia/notes', version: 1, docId: 'bs', title: 'X', home: 'home', pages: [
  { id: 'home', title: '홈', parent: null, blocks: [{ id: 'b1', type: 'database', db: 'T' }] },
  { id: 'T', title: '작업', parent: 'home', blocks: [], db: {
    props: [{ id: 'title', name: '이름', type: 'title' },
      { id: 'st', name: '상태', type: 'status', options: [{ id: 'o1', name: '대기', color: 'default', group: 'todo' }, { id: 'o2', name: '진행', color: 'blue', group: 'doing' }, { id: 'o3', name: '끝', color: 'green', group: 'done' }] },
      { id: 'ck', name: '체크', type: 'checkbox' }, { id: 'n', name: '수', type: 'number' }, { id: 'dt', name: '날짜', type: 'date' },
      { id: 'tags', name: '태그', type: 'multi_select', options: [{ id: 't1', name: '가', color: 'red' }, { id: 't2', name: '나', color: 'blue' }] },
      { id: 'prj', name: '프로젝트', type: 'relation', db: 'P', pair: 'tk' },
      { id: 'b1', name: '끝내기', type: 'button', action: { kind: 'set', sets: [{ prop: 'st', value: 'o3' }, { prop: 'tags', value: 't1' }] } },
      { id: 'b2', name: '기록', type: 'button', label: '기록 남기기', action: { steps: [
        { id: 'a', type: 'add', db: 'L', sets: [{ prop: 'title', value: '{{이름}} 기록' }, { prop: 'task', src: 'this' }, { prop: 'when', src: 'now' }] },
        { id: 'o', type: 'open', target: 'made', from: 'a', how: 'center' }] } },
      { id: 'b3', name: '세기', type: 'button', action: { steps: [
        { id: 'c', type: 'confirm', text: '{{이름}}의 프로젝트를 셀까요?', ok: '세기', cancel: '그만' },
        { id: 'e', type: 'edit', target: 'rel', rel: 'prj', sets: [{ prop: 'cnt', value: '+1' }, { prop: 'done', value: 'toggle' }] }] } },
      { id: 'b4', name: '모두', type: 'button', action: { steps: [
        { id: 'e', type: 'edit', target: 'db', db: 'P', where: [{ prop: 'cnt', op: 'ge', value: '1' }], sets: [{ prop: 'pst', src: 'today' }] },
        { id: 'i', type: 'icon', target: 'this', icon: '🔥' }] } },
      { id: 'b5', name: '섞기', type: 'button', action: { steps: [
        { id: 'e', type: 'edit', target: 'this', sets: [{ prop: 'tags', mode: 'toggle', value: ['t1', 't2'] }, { prop: 'n', src: 'fx', fx: 'prop("수") + 5' }, { prop: 'dt', src: 'copy', copy: 'title' }, { prop: 'ck', src: 'fx', fx: 'prop("수") > 3' }] }] } },
      { id: 'b6', name: '링크', type: 'button', action: { kind: 'url', url: 'https://example.com/?q={{이름}}' } },
      { id: 'b7', name: '열기', type: 'button', action: { kind: 'open' } },
    ], views: [V('v1', 'table')] } },
  { id: 'P', title: '프로젝트', parent: 'home', blocks: [], db: {
    props: [{ id: 'title', name: '이름', type: 'title' }, { id: 'tk', name: '작업', type: 'relation', db: 'T', pair: 'prj' },
      { id: 'cnt', name: '횟수', type: 'number' }, { id: 'done', name: '완료', type: 'checkbox' }, { id: 'pst', name: '확인일', type: 'date' }],
    views: [V('pv', 'table')] } },
  { id: 'L', title: '기록', parent: 'home', blocks: [], db: {
    props: [{ id: 'title', name: '이름', type: 'title' }, { id: 'task', name: '작업', type: 'relation', db: 'T' }, { id: 'when', name: '때', type: 'date' }],
    views: [V('lv', 'table')] } },
  { id: 't1', title: '작업1', parent: 'T', props: { prj: ['p1'], n: 1 }, blocks: [] },
  { id: 't2', title: '2026-03-04', parent: 'T', props: { n: 4 }, blocks: [] },
  { id: 'p1', title: '알파', parent: 'P', props: { tk: ['t1'] }, blocks: [] },
  { id: 'p2', title: '베타', parent: 'P', props: {}, blocks: [] },
] }
;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1500, height: 1000 } })
  await ctx.addInitScript(() => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} })
  const page = await ctx.newPage(); page.setDefaultTimeout(6000)
  const errs = []
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 4).join(' | ')))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|CORS/i.test(m.text())) errs.push('console: ' + m.text()) })
  await page.goto('file:///' + path.join(H.dir, 'test-ev.html').replace(/\\/g, '/'))
  const ev = (f, a) => page.evaluate(f, a)
  const E = (s) => page.evaluate((x) => window.__ev(x), s)
  const J = async (s) => JSON.parse(await E(`JSON.stringify(${s})`))
  const w = (ms = 200) => page.waitForTimeout(ms)
  const doc = () => ev(() => offidia.doc())
  const pg = async (id) => (await doc()).pages.find((p) => p.id === id)
  const goTo = async (id) => { await ev((i) => { location.hash = '#p/' + i }, id); await w(300) }
  const press = async (row, prop) => { await page.click(`.db[data-db="T"] .db-tr[data-row="${row}"] .db-td[data-prop="${prop}"] button`); await w(300) }
  try {
    ok(await ev((d) => offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => offidia.setMode('edit')); await w()
    await goTo('T')
    // ---- 정규화: 예전 모양 → 단계
    const T0 = await pg('T'), bp = (id) => T0.db.props.find((p) => p.id === id)
    ok(bp('b1').action.steps.length === 1 && bp('b1').action.steps[0].type === 'edit' && bp('b1').action.steps[0].target === 'this' && bp('b1').action.steps[0].sets[1].value === 't1', 'legacy set → one edit step', bp('b1').action)
    ok(bp('b6').action.steps[0].type === 'open' && bp('b6').action.steps[0].target === 'url' && bp('b7').action.steps[0].target === 'this', 'legacy url/open → open steps', [bp('b6').action, bp('b7').action])
    ok(!('kind' in bp('b1').action) && !('sets' in bp('b1').action), 'normalized action keeps only steps')
    // ---- 1. 예전 값 바꾸기(다중 선택 옵션 하나는 추가)
    await press('t1', 'b1')
    let t1 = await pg('t1')
    ok(t1.props.st === 'o3' && JSON.stringify(t1.props.tags) === '["t1"]', 'legacy set: status + multi-select add', t1.props)
    // ---- 2. 다른 DB에 페이지 추가(관계 = 이 페이지, 날짜 = 지금, 제목 {{이름}}) → 만든 페이지를 가운데 창으로
    await press('t1', 'b2')
    const L = (await doc()).pages.filter((p) => p.parent === 'L')
    ok(L.length === 1 && L[0].title === '작업1 기록' && JSON.stringify(L[0].props.task) === '["t1"]' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(L[0].props.when), 'add step: new page in another DB with title, relation=this, date=now', L[0])
    ok(await E('!!PEEK && PEEK.mode') === 'center' && await E('PEEK.rowId') === L[0].id && await E('PEEK.hostId') === 'T', 'open step: created page opens in center peek', await J('PEEK && { mode: PEEK.mode, row: PEEK.rowId }'))
    await E('closePeek()'); await w(300)
    await E('undo()'); await w(200)
    ok((await doc()).pages.filter((p) => p.parent === 'L').length === 0, 'one undo removes the added page')
    // ---- 3. 확인 창: 취소하면 멈추고, 계속하면 관계형으로 이어진 페이지를 바꾼다
    await press('t1', 'b3')
    let md = await ev(() => { const m = document.querySelector('.modal-back .modal'); return m && { text: m.querySelector('p').textContent, btns: [...m.querySelectorAll('.acts button')].map((b) => b.textContent) } })
    ok(md && md.text === '작업1의 프로젝트를 셀까요?' && md.btns.join('|') === '그만|세기', 'confirm step shows message ({{이름}}) and custom buttons', md)
    await page.click('.modal-back .acts button:not(.primary)'); await w(200)
    ok(!(await pg('p1')).props.cnt, 'confirm cancel stops the rest')
    await press('t1', 'b3')
    await page.click('.modal-back .acts button.primary'); await w(300)
    let p1 = await pg('p1')
    ok(p1.props.cnt === 1 && p1.props.done === true && !(await pg('p2')).props.cnt, 'edit related pages: number +1, checkbox toggle', p1.props)
    // ---- 4. DB 조건으로 고른 페이지 바꾸기 + 아이콘
    await press('t2', 'b4')
    p1 = await pg('p1')
    const p2 = await pg('p2'), t2 = await pg('t2')
    ok(/^\d{4}-\d\d-\d\d$/.test(p1.props.pst || '') && !p2.props.pst, 'edit DB pages matching a filter (date = today)', [p1.props, p2.props])
    ok(t2.icon === '🔥', 'icon step sets this page icon', t2.icon)
    // ---- 5. 토글 · 수식 · 복사(제목 → 날짜)
    await press('t2', 'b5')
    let t2b = await pg('t2')
    ok(JSON.stringify(t2b.props.tags) === '["t1","t2"]' && t2b.props.n === 9 && t2b.props.dt === '2026-03-04' && t2b.props.ck === true, 'toggle multi-select, formula number/checkbox, copy title → date', t2b.props)
    await press('t2', 'b5')
    t2b = await pg('t2')
    ok(!(t2b.props.tags || []).length && t2b.props.n === 14, 'toggle again removes, formula uses the new value', t2b.props)
    // ---- 6. 보기 모드: 바꾸는 버튼은 막고 열기 버튼은 된다
    await ev(() => offidia.setMode('view')); await w(200)
    await press('t1', 'b1')
    ok((await pg('t1')).props.st === 'o3' && await ev(() => /편집 모드|edit mode/i.test((document.querySelector('.toast') || {}).textContent || '')), 'view mode: changing button blocked with a toast')
    await press('t1', 'b7')
    ok(await E('!!PEEK') && await E('PEEK.rowId') === 't1', 'view mode: open button opens peek')
    await E('closePeek()'); await w(200)
    await ev(() => offidia.setMode('edit')); await w(200)
    // ---- 7. 풍선 도움말
    const hint = await E(`buttonHint(propById(dbPageOf('T'), 'b2'), dbPageOf('T'))`)
    ok(/^1\. .*기록.*\n2\. /.test(hint), 'button hint lists steps', hint)
    // ---- 8. 속성 이름 바꾸기 · 지우기를 따라간다
    await E(`commit(() => renameProp(dbPageOf('T'), propById(dbPageOf('T'), 'title'), '제목'))`)
    await E(`commit(() => renameProp(dbPageOf('T'), propById(dbPageOf('T'), 'n'), '개수'))`)
    let T1 = await pg('T')
    const b2a = T1.db.props.find((p) => p.id === 'b2').action, b3a = T1.db.props.find((p) => p.id === 'b3').action, b5a = T1.db.props.find((p) => p.id === 'b5').action
    ok(b2a.steps[0].sets[0].value === '{{제목}} 기록' && b3a.steps[0].text === '{{제목}}의 프로젝트를 셀까요?' && b5a.steps[0].sets[1].fx === 'prop("개수") + 5', 'rename follows {{}} in values/confirm and prop() in formulas', [b2a.steps[0].sets[0], b3a.steps[0].text, b5a.steps[0].sets[1]])
    await E(`commit(() => deleteProp('P', 'cnt'))`)
    await E(`commit(() => deleteProp('T', 'tags'))`)
    T1 = await pg('T')
    const b3b = T1.db.props.find((p) => p.id === 'b3').action, b4b = T1.db.props.find((p) => p.id === 'b4').action, b5b = T1.db.props.find((p) => p.id === 'b5').action
    ok(b3b.steps[1].sets.length === 1 && b3b.steps[1].sets[0].prop === 'done' && !b4b.steps[0].where.length && !b5b.steps[0].sets.some((s) => s.prop === 'tags'), 'delete prop drops sets / conditions that used it (other DB too)', [b3b.steps[1].sets, b4b.steps[0].where])
    // ---- 9. 설정 창: 속성 메뉴 → 동작 편집… → 단계 추가 · 저장
    await E(`openPropMenu('T', 'b7', document.querySelector('.db[data-db="T"] .db-th[data-prop="b7"]'), 'v1')`); await w(250)
    const sum = await ev(() => [...document.querySelectorAll('.dbpop .bsets .bstep .tx')].map((x) => x.textContent))
    ok(sum.length === 1 && /이 페이지/.test(sum[0]), 'property menu shows step summary', sum)
    await page.click('.dbpop .bsets button.wide'); await w(250)
    ok(await ev(() => !!document.querySelector('.modal.dbb') && document.querySelectorAll('.modal.dbb .dbb-step').length === 1), 'editor opens with the step')
    await ev(() => [...document.querySelectorAll('.modal.dbb > .bcfg-row button')].find((b) => /페이지 추가/.test(b.textContent)).click()); await w(150)
    await ev(() => { const s = document.querySelectorAll('.modal.dbb .dbb-step')[1].querySelector('.dbb-line select'); s.value = 'L'; s.dispatchEvent(new Event('change')) }); await w(150)
    await ev(() => document.querySelectorAll('.modal.dbb .dbb-step')[1].querySelector('.dbb-sets > button').click()); await w(150)
    // 첫 단계 위로 옮기기: 2단계(추가)를 1단계로
    await ev(() => document.querySelectorAll('.modal.dbb .dbb-step')[1].querySelector('.hd button[title="위로"]').click()); await w(150)
    // 열기 단계 대상을 "1단계에서 만든 페이지"로
    await ev(() => { const s = document.querySelectorAll('.modal.dbb .dbb-step')[1].querySelector('.dbb-line select'); s.value = [...s.options].find((o) => o.value.startsWith('made:')).value; s.dispatchEvent(new Event('change')) }); await w(150)
    await page.click('.modal.dbb .acts button.primary'); await w(250)
    const b7 = (await pg('T')).db.props.find((p) => p.id === 'b7').action
    ok(b7.steps.length === 2 && b7.steps[0].type === 'add' && b7.steps[0].db === 'L' && b7.steps[0].sets.length === 1 && b7.steps[1].type === 'open' && b7.steps[1].target === 'made' && b7.steps[1].from === b7.steps[0].id, 'editor: add step, pick DB, add value, reorder, target created page, save', b7)
    await E('closePop()'); await w(100)
    // ---- 10. AI: 이름으로 쓴 단계 → 앱 모양 → 다시 이름으로
    const act = await J(`aiButtonAction({ steps: [
      { type: 'confirm', message: '정말?' },
      { type: 'add', database_id: 'L', sets: [{ property: '이름', value: '새 기록' }, { property: '작업', source: 'this_page' }, { property: '때', value: 'today' }] },
      { type: 'edit', target: 'created', step: 2, sets: [{ property: '때', value: '2026-05-01' }] },
      { type: 'edit', target: 'database', database_id: 'P', where: [{ property: '완료', op: 'checked' }], match: 'any', sets: [{ property: '완료', value: false }] },
      { type: 'edit', sets: [{ property: '상태', value: '진행' }, { property: '프로젝트', mode: 'add', value: ['베타'] }] },
      { type: 'open', target: 'created', step: 2, open_as: 'full' } ] }, dbPageOf('T').db.props, 'T')`)
    ok(act.steps.length === 6 && act.steps[1].sets[1].src === 'this' && act.steps[1].sets[2].src === 'today' && act.steps[2].target === 'made' && act.steps[2].from === act.steps[1].id && act.steps[3].where[0].op === 'checked' && act.steps[3].whereOp === 'or' && act.steps[4].sets[0].value === 'o2' && act.steps[4].sets[1].mode === 'add' && act.steps[4].sets[1].value[0] === 'p2' && act.steps[5].how === 'full', 'AI steps → ids', act)
    let bad = await E(`(() => { try { aiButtonAction({ steps: [{ type: 'edit', target: 'created', step: 1, sets: [] }] }, dbPageOf('T').db.props, 'T'); return '' } catch (e) { return e.message } })()`)
    ok(/earlier "add" step/.test(bad), 'AI: created target must point to an earlier add step', bad)
    bad = await E(`(() => { try { aiButtonAction({ kind: 'set', sets: [{ property: '상태', value: '없음' }] }, dbPageOf('T').db.props, 'T'); return '' } catch (e) { return e.message } })()`)
    ok(/not an option/.test(bad), 'AI legacy: unknown option rejected', bad)
    await E(`commit(() => { propById(dbPageOf('T'), 'b6').action = ${JSON.stringify(act)} })`)
    const info = await J(`aiButtonInfo(dbPageOf('T'), propById(dbPageOf('T'), 'b6'))`)
    ok(info.steps && info.steps[1].type === 'add' && info.steps[1].sets[1].source === 'this_page' && info.steps[2].target === 'created' && info.steps[2].step === 2 && info.steps[3].where[0].property === '완료' && info.steps[4].sets[0].value === '진행' && info.steps[4].sets[1].value[0] === '베타', 'AI info shows steps by name', info)
    const info1 = await J(`aiButtonInfo(dbPageOf('T'), propById(dbPageOf('T'), 'b1'))`)
    ok(info1.kind === 'set' && info1.sets[0].property === '상태' && info1.sets[0].value === '끝', 'AI info: simple button keeps legacy shape', info1)
    // AI press_button: 확인 창은 건너뛰고 열기는 알린다
    const r = await J(`(() => { const plan = AI_TOOLS.find((t) => t.name === 'press_button').prep({ database_id: 'T', row_id: 't1', property: 'b6' }, {}); return plan.apply() })()`)
    const Lrows = (await doc()).pages.filter((p) => p.parent === 'L')
    ok(r.ok && r.created_page_ids && r.created_page_ids.length === 1 && r.not_run && /open page/.test(r.not_run[0]) && Lrows.some((x) => x.title === '새 기록' && x.props.when === '2026-05-01'), 'AI press_button runs steps, skips confirm, reports open', r)
    ok((await pg('t1')).props.st === 'o2' && JSON.stringify((await pg('t1')).props.prj) === '["p1","p2"]', 'AI press_button: edit this (status, relation add)', (await pg('t1')).props)
    // ---- 11. 복제: 함께 복제된 DB · 행을 사본이 가리키고, 복제하지 않은 DB는 그대로
    await E(`commit(() => { propById(dbPageOf('T'), 'b7').action = btnNormAction({ steps: [{ id: 'a', type: 'add', db: 'T', sets: [{ prop: 'prj', value: ['p1'] }] }, { id: 'b', type: 'add', db: 'L', sets: [] }, { id: 'o', type: 'open', target: 'page', page: 't2' }] }) })`)
    const before = new Set((await doc()).pages.map((p) => p.id))
    await E(`duplicatePage('T')`); await w(300)
    const after = (await doc()).pages.filter((p) => !before.has(p.id))
    const cT = after.find((p) => p.db), ct2 = after.find((p) => p.title === '2026-03-04')
    const cb7 = cT && cT.db.props.find((p) => p.id === 'b7').action
    ok(cT && ct2 && cb7.steps[0].db === cT.id && cb7.steps[1].db === 'L' && cb7.steps[2].page === ct2.id && cb7.steps[0].sets[0].value[0] === 'p1', 'duplicate: button steps follow the copied DB and rows, others stay', cb7)
    const ob7 = (await pg('T')).db.props.find((p) => p.id === 'b7').action
    ok(ob7.steps[0].db === 'T' && ob7.steps[2].page === 't2', 'original button unchanged', ob7)
  } catch (e) { H.bump(); console.log('EXC ' + (e.stack || e.message).slice(0, 900)) }
  ok(errs.length === 0, 'no console errors', errs.slice(0, 6))
  console.log(H.fails() ? `FAILS ${H.fails()}` : 'ALL OK')
  await br.close(); process.exit(0)
})()
