// 날짜·시간 칸에 키보드로 칠 때(ui-datetime.js dtTyped): 브라우저는 연·월·일·시·분 한 칸을 칠 때마다 change 를 낸다.
// 그때 팝오버를 다시 그리면 칸이 새로 생겨 한 글자만 들어가고 포커스를 잃었다 — @ 날짜 칩, DB 날짜 칸, 일괄 편집.
// 칸 안의 자리는 누른 좌표가 아니라 Tab 으로 옮긴다. 자리 차례는 브라우저마다 다르다(전체 Chromium 은 한국어 "오전 04:01" ·
// "2026. 12. 17.", 헤드리스 셸은 영어 "04:01 AM" · "12/17/2026") — 처음에 시험 칸으로 알아낸다.
const { ok, mkDoc, boot } = require('./lib/db-env')
;(async () => {
  const T = await boot(), { page, ev } = T
  const w = (ms) => page.waitForTimeout(ms)
  const kb = page.keyboard
  // 자리 차례 알아내기(앱 목록이 뜨지 않게 native): 포커스는 첫 자리에 선다
  const probe = async (type, value, keys) => {
    await ev(([t, v]) => { const i = document.createElement('input'); i.type = t; i.value = v; i.id = 'probe'; i.className = 'native'; document.body.append(i); i.focus() }, [type, value])
    await kb.type(keys)
    return ev(() => { const i = document.getElementById('probe'), v = i.value; i.remove(); return v })
  }
  const pt = await probe('time', '04:01', '11'), pd = await probe('date', '2026-12-17', '2')
  // 시간: 첫 자리가 시면 [시, 분, 오전/오후], 오전/오후면(숫자를 받지 않는다) [오전/오후, 시, 분]
  const TT = pt === '11:01' ? { hour: 0, min: 1 } : pt === '04:01' ? { hour: 1, min: 2 } : null
  // 날짜: 첫 자리가 연도면 연·월·일, 월이면 월·일·연, 일이면 일·월·연
  const DO = { '0002-12-17': 'ymd', '2026-02-17': 'mdy', '2026-12-02': 'dmy' }[pd]
  if (!TT || !DO) { ok(true, `(skipped: cannot type into date/time fields here: ${pt} ${pd})`); return T.done() }
  const DT = { y: DO.indexOf('y'), m: DO.indexOf('m'), d: DO.indexOf('d') }

  const doc = mkDoc()
  doc.pages[0].blocks[0].html = 'x <time data-date="2026-12-17T04:01">a</time> y'
  doc.pages.find((p) => p.id === 'r1').props.dt = '2026-12-17T04:01/2026-12-18T05:00'
  await T.load(doc, '#p/pH')
  const chip = () => ev(() => { const t = document.querySelector('.blk[data-id=b1] time'); return t.getAttribute('data-date') + (t.hasAttribute('data-remind') ? ' ' + t.getAttribute('data-remind') : '') })
  const dt = (id = 'r1') => ev((i) => pageById(i).props.dt, id)
  const act = () => ev(() => document.activeElement ? document.activeElement.className : '')
  const undos = () => ev(() => S.undo.length)
  // 칸의 n번째 자리로: 떼었다 붙이면 첫 자리에 서고 앞서 치던 자리가 끝난다
  const field = async (sel, i, n) => {
    await ev(([s, k]) => { const el = document.querySelectorAll(s)[k]; el.blur(); el.focus() }, [sel, i])
    for (let k = 0; k < n; k++) await kb.press('Tab')
  }
  const type = (s) => kb.type(s, { delay: 40 }).then(() => w(120))

  // ---- @ 날짜 칩: 분 자리에서 시간 목록을 연 채(Alt+↓ — Tab 은 목록을 닫는다) 두 자리
  await page.click('.blk[data-id=b1] time'); await page.waitForSelector('.datepop .dc-time')
  const n0 = await undos()
  await field('.datepop .dc-time', 0, TT.min)
  await kb.press('Alt+ArrowDown'); await page.waitForSelector('.menu.menu-time')
  await type('35')
  ok(await chip() === '2026-12-17T04:35', '칩: 분 두 자리를 이어 친다', [await chip(), await act()])
  ok(await act() === 'dc-time' && !(await ev(() => !!document.querySelector('.menu-time'))), '칩: 포커스는 시간 칸에, 시간 목록은 닫힌다', await act())
  ok(await ev(() => document.querySelector('.datepop .cur-date').textContent.includes('오전 4:35')), '칩: 위 표시도 바뀐다', await ev(() => document.querySelector('.datepop .cur-date').textContent))
  // 시 자리: 두 자리를 채우면 분 자리로 넘어가며(그 순간의 change 에서는 activeElement 가 비어 있다) 이어서 분
  await field('.datepop .dc-time', 0, TT.hour); await type('1150')
  ok(await chip() === '2026-12-17T11:50' && await act() === 'dc-time', '칩: 시 → 분을 한 번에(자리가 넘어가도)', [await chip(), await act()])
  ok(await undos() === n0 + 1, '칩: 한 칸에서 이어 친 것은 실행 취소 한 번', [n0, await undos()])
  // 친 뒤의 다른 손잡이는 새 시간을 쓴다
  await page.click('.datepop .dc-day:not(.out):text-is("20")'); await w(120)
  ok(await chip() === '2026-12-20T11:50', '칩: 친 뒤 날을 누르면 새 시간과 함께', await chip())
  await page.selectOption('.datepop select', '1h'); await w(120)
  ok(await chip() === '2026-12-20T11:50 1h', '칩: 알림', await chip())
  await field('.datepop .dc-time', 0, TT.min); await type('05')
  ok(await chip() === '2026-12-20T11:05 1h', '칩: 다시 그린 뒤에도 친다(알림 유지)', await chip())
  await kb.press('Escape'); await w(150)
  ok(!(await ev(() => !!document.querySelector('.datepop'))), '칩: Esc 닫기')
  const back = []
  for (let i = 0; i < 4; i++) { await ev(() => undo()); await w(80); back.push(await chip()) }
  ok(back.join(' | ') === '2026-12-20T11:50 1h | 2026-12-20T11:50 | 2026-12-17T11:50 | 2026-12-17T04:01', '칩: 실행 취소 차례(친 것은 칸마다 한 번)', back)

  // ---- DB 날짜 칸(기간 + 시간)
  await page.click('.db-tr[data-row="r1"] .db-td[data-prop="dt"]'); await page.waitForSelector('.dbpop .dq-t')
  await field('.dbpop .dq-t', 0, TT.min); await type('35')
  ok(await dt() === '2026-12-17T04:35/2026-12-18T05:00' && await act() === 'dq-t', 'DB: 시작 분 두 자리', [await dt(), await act()])
  await field('.dbpop .dq-t', 1, TT.min); await type('45')
  ok(await dt() === '2026-12-17T04:35/2026-12-18T05:45', 'DB: 끝 분 두 자리', await dt())
  await field('.dbpop .dq', 0, DT.y); await type('2025')
  ok(await dt() === '2025-12-17T04:35/2026-12-18T05:45' && await act() === 'dq', 'DB: 시작 연도 네 자리', [await dt(), await act()])
  ok(await ev(() => document.querySelector('.dbpop .cur-date').textContent.startsWith('2025년 12월 17일')), 'DB: 위 표시도 바뀐다', await ev(() => document.querySelector('.dbpop .cur-date').textContent))
  // 시작이 끝을 넘으면 끝이 따라온다 — 다시 그리지 않아도 끝 칸에 보인다
  await field('.dbpop .dq', 0, DT.y); await type('2027')
  const shown = () => ev(() => [...document.querySelectorAll('.dbpop .dq, .dbpop .dq-t')].map((i) => i.value + (i.min ? '≥' + i.min : '')).join(' '))
  ok(await dt() === '2027-12-17T04:35/2027-12-17T04:35' && await shown() === '2027-12-17 04:35 2027-12-17≥2027-12-17 04:35', 'DB: 시작이 끝을 넘으면 끝 칸도 따라온다', [await dt(), await shown()])
  // 끝 연도를 칠 때는 "0002"처럼 시작보다 앞선 값이 지나간다(문서는 그때 시작·끝을 맞바꾼다) — 마지막 값만 맞으면 된다
  await field('.dbpop .dq', 1, DT.y); await type('2028')
  ok(await dt() === '2027-12-17T04:35/2028-12-17T04:35', 'DB: 끝 연도 네 자리(지나가는 값에 흔들리지 않는다)', await dt())
  await kb.press('Backspace'); await w(120)
  ok(await dt() === '2027-12-17T04:35/2028-12-17T04:35' && await ev(() => document.querySelectorAll('.dbpop .dq').length === 2), 'DB: 자리를 지우는 중에는 값을 둔다', await dt())
  await type('2029')
  ok(await dt() === '2027-12-17T04:35/2029-12-17T04:35', 'DB: 다시 치면 반영', await dt())
  await type('12') // 연도 자리는 여섯 자리(202912)까지 받는다: 날짜가 아니므로 반영하지 않는다
  ok(await dt() === '2027-12-17T04:35/2029-12-17T04:35' && await ev(() => document.querySelectorAll('.dbpop .dq').length === 2), 'DB: 다섯 자리 넘는 연도는 반영하지 않는다(값이 지워지지 않는다)', await dt())
  await kb.press('Escape'); await w(150)
  ok(!(await ev(() => !!document.querySelector('.dbpop'))), 'DB: Esc 닫기')
  const backDb = []
  for (let i = 0; i < 4; i++) { await ev(() => undo()); await w(80); backDb.push(await dt()) }
  ok(backDb.join(' | ') === '2027-12-17T04:35/2027-12-17T04:35 | 2026-12-17T04:35/2026-12-18T05:45 | 2026-12-17T04:35/2026-12-18T05:00 | 2026-12-17T04:01/2026-12-18T05:00', 'DB: 실행 취소는 칸마다 한 번', backDb)

  // ---- 일괄 편집: 글자로 칠 때는 Enter 에서 적용(전에는 처음 날짜가 된 값 — 일 "15"를 칠 때의 "01" 따위 — 이 모든 행에 들어가고 닫혔다)
  await ev(() => openBulkValue('dt', document.querySelector('.db-tr[data-row="r2"]').getBoundingClientRect(), { db: 'pD', rows: () => ['r2', 'r3'].map(pageById) }))
  await page.waitForSelector('.dbpop .dq')
  const u0 = await undos()
  await field('.dbpop .dq:not(.dq-end)', 0, 0)
  for (const [k, f] of [...DO].entries()) { // 월 "3"·일 "15"는 다 차면 다음 자리로 넘어가고, 연도는 여섯 자리까지 받으므로 Tab
    await type(f === 'y' ? '2027' : f === 'm' ? '3' : '15')
    if (f === 'y' && k < 2) await kb.press('Tab')
  }
  ok(await dt('r2') === '2026-12-04/2026-12-05' && await dt('r3') === '2026-12-07' && await ev(() => document.querySelector('.dbpop .dq').value === '2027-03-15'), '일괄: 치는 동안에는 적용하지 않는다', [await dt('r2'), await dt('r3'), await ev(() => document.querySelector('.dbpop .dq') && document.querySelector('.dbpop .dq').value)])
  await kb.press('Enter'); await w(150)
  ok(await dt('r2') === '2027-03-15' && await dt('r3') === '2027-03-15' && await undos() === u0 + 1, '일괄: Enter 로 적용(실행 취소 한 번)', [await dt('r2'), await dt('r3'), await undos() - u0])

  T.done()
})().catch((e) => { console.error(e); process.exit(1) })
