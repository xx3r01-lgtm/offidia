// 표가 아닌 보기에서 끌어 고르기(노션과 같다): 편집 모드에서 캘린더 날짜 칸·보드 열 머리·목록 항목·피드 카드·타임라인 빈 줄 등
// 단추·입력·링크가 아닌 곳에서 끌면 사각형 선택이 되고, 닿은 카드·일정·줄이 골라진다. 글자는 파랗게 선택되지 않는다.
// 고른 뒤에는 작업 막대의 "속성 편집"으로 한꺼번에 고친다. 빈 곳을 그냥 누르면 선택이 풀린다.
// 끌어서 옮기는 항목(보드 카드·일정)은 그대로 옮기기이고, 누르기만 하면 그대로 열린다. 읽기 모드에서는 사각형이 없다.
const H = require('./lib/harness'), { ok, eq } = H

;(async () => {
  // 화면을 높게: 월말 일정은 달력 맨 아랫줄에 놓여, 낮은 화면에서는 누를 때 스크롤되어 메뉴가 닫히거나 잰 좌표가 어긋난다
  const T = await H.open({ kind: 'full', hash: '#p/p-dm-tasks', edit: true, viewport: { width: 1300, height: 1600 } })
  const { page } = T
  const tab = async (viewId, sel) => { await page.click(`.db-tab[data-view="${viewId}"]`); await page.waitForSelector(sel); await page.mouse.move(2, 2) }
  const selRows = () => page.evaluate(() => [...new Set([...document.querySelectorAll('.db .sel[data-row]')].map((el) => el.dataset.row))])
  const selText = () => page.evaluate(() => getSelection().toString().trim())
  const reset = async () => { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.evaluate(() => getSelection().removeAllRanges()) }
  // 사각형이 나타났는지 지켜보며 끈다
  const drag = async (from, to) => {
    await page.evaluate(() => { window.__rub = false; window.__mo = new MutationObserver(() => { if (document.querySelector('.rubber')) window.__rub = true }); window.__mo.observe(document.body, { childList: true }) })
    await page.mouse.move(from[0], from[1]); await page.mouse.down()
    await page.mouse.move(from[0] + 8, from[1] + 8, { steps: 3 }); await page.mouse.move(to[0], to[1], { steps: 10 }); await page.mouse.up()
    await page.waitForTimeout(80)
    return page.evaluate(() => { window.__mo.disconnect(); return window.__rub })
  }
  const at = (sel, fx = 0.5, fy = 0.5) => page.$eval(sel, (el, [fx, fy]) => { const r = el.getBoundingClientRect(); return [r.left + r.width * fx, r.top + r.height * fy] }, [fx, fy])
  const hit = (p) => page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return el ? el.className && typeof el.className === 'string' ? el.className : el.tagName : '' }, p)

  // ---- 캘린더: 날짜 칸에서 끌기 ----
  await tab('v-dm-cal', '.db-cal')
  // 이번 달에 일정 둘을 놓는다(오늘과 이틀 뒤가 다음 달이면 오늘 앞으로)
  const ids = await page.evaluate(() => {
    const d = window.offidia.doc(), rows = d.pages.filter((p) => p.parent === 'p-dm-tasks').slice(0, 2), t = new Date()
    const day = (n) => { const x = new Date(t.getFullYear(), t.getMonth(), n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
    const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate(), a = Math.min(t.getDate(), last - 2)
    rows[0].props['c-dm-date'] = day(a); rows[1].props['c-dm-date'] = day(a + 1)
    window.offidia.loadDoc(d)
    return rows.map((r) => r.id)
  })
  await page.waitForSelector(`.db-cal .ev[data-row="${ids[1]}"]`)
  const evA = await at(`.db-cal .ev[data-row="${ids[0]}"]`), evB = await at(`.db-cal .ev[data-row="${ids[1]}"]`)
  // 첫 일정이 든 날의 날짜 숫자에서 시작해 둘째 일정 아래까지
  const dn = await page.$eval(`.db-cal .ev[data-row="${ids[0]}"]`, (el) => { const r = el.closest('.day').querySelector('.dn').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })
  eq('calendar: the drag starts on a day number', await hit(dn), 'dn')
  ok(await drag(dn, [evB[0] + 10, evB[1] + 14]), 'calendar: dragging from a day draws the selection box')
  const calSel = await selRows()
  ok(ids.every((id) => calSel.includes(id)), 'calendar: events touched by the box are selected', { calSel, ids })
  eq('calendar: no text is highlighted', await selText(), '')
  ok(await page.isVisible('.db-selbar'), 'calendar: the selection bar shows')

  // 고른 뒤 한꺼번에 편집: 작업 막대 → 속성 편집 → 우선순위 → 낮음
  await page.click('.db-selbar button:has-text("속성 편집")')
  await page.click('.menu .item:has-text("우선순위")')
  await page.click('.dbpop .bpop .oi:has-text("낮음")')
  const pri = await page.evaluate((xs) => xs.map((id) => window.offidia.doc().pages.find((p) => p.id === id).props['c-dm-pri']), calSel)
  ok(pri.length >= 2 && pri.every((v) => v === 'o-dm-lo'), 'calendar: bulk edit sets the value on every selected row', pri)

  // 빈 날짜 칸을 그냥 누르면 풀린다
  const emptyDay = await page.$$eval('.db-cal .day', (ds) => { const d = ds.find((x) => !x.querySelector('.ev') && !x.classList.contains('out')) || ds.find((x) => !x.querySelector('.ev')); const r = d.getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - 8] })
  await page.mouse.click(emptyDay[0], emptyDay[1])
  eq('calendar: a plain click on an empty day clears the selection', (await selRows()).length, 0)
  // 일정 끌기는 그대로 날짜 옮기기
  const before = await page.evaluate((id) => window.offidia.doc().pages.find((p) => p.id === id).props['c-dm-date'], ids[0])
  const nextDay = await page.$eval(`.db-cal .ev[data-row="${ids[0]}"]`, (el) => { const d = el.closest('.day'), n = d.nextElementSibling || d.previousElementSibling, r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - 10] })
  ok(!(await drag(evA, nextDay)), 'calendar: dragging an event moves it (no selection box)')
  const after = await page.evaluate((id) => window.offidia.doc().pages.find((p) => p.id === id).props['c-dm-date'], ids[0])
  ok(after && after !== before, 'calendar: the dragged event got a new date', { before, after })
  await reset()

  // ---- 보드: 열 머리에서 끌기 ----
  await tab('v-dm-board', '.db-board .db-card[data-row]')
  const head = await at('.db-board .db-col:nth-child(2) .db-col-h', 0.85, 0.5)
  const far = await page.$eval('.db-board .db-col:nth-child(3) .db-card', (el) => { const r = el.getBoundingClientRect(); return [r.left + 30, r.bottom - 6] })
  ok(await drag(head, far), 'board: dragging from a column header draws the selection box')
  ok((await selRows()).length >= 2, 'board: cards under the box are selected', await selRows())
  eq('board: no header text is highlighted', await selText(), '')
  await reset()

  // ---- 목록: 항목 위에서 끌기(그룹 없는 목록의 항목은 옮기지 않으므로 고르기) ----
  await tab('v-dm-list', '.db-li[data-row]')
  const li = await page.$$eval('.db-list > .db-li[data-row]', (els) => els.slice(0, 3).map((el) => { const r = el.querySelector('.lt').getBoundingClientRect(); return { id: el.dataset.row, p: [r.left + 20, r.top + r.height / 2] } }))
  ok(await drag(li[0].p, li[2].p), 'list: dragging across items draws the selection box')
  const listSel = await selRows()
  ok(li.every((x) => listSel.includes(x.id)), 'list: the items under the box are selected', { listSel, want: li.map((x) => x.id) })
  eq('list: no item text is highlighted', await selText(), '')
  await reset()
  await page.click(`.db-li[data-row="${li[1].id}"] .lt`)
  await page.waitForFunction((id) => location.hash.includes(id), li[1].id) // 이 목록 보기는 전체 페이지로 연다
  ok(true, 'list: a plain click on an item still opens it')
  await page.goBack()
  await page.waitForSelector('.db-tab')
  if (!(await page.$('.db-list'))) await tab('v-dm-list', '.db-li[data-row]')
  const n0 = await page.evaluate(() => window.offidia.doc().pages.filter((p) => p.parent === 'p-dm-tasks').length)
  await page.click('.db-list > .db-add-row')
  await page.waitForFunction((n) => window.offidia.doc().pages.filter((p) => p.parent === 'p-dm-tasks').length === n + 1, n0)
  ok(true, 'list: "+ New" still adds a row')
  await page.goto(H.url(T.file) + '#p/p-dm-tasks') // 새 행 페이지가 열렸으면 DB로 돌아온다
  await page.waitForSelector('.db-tab')
  await reset()

  // ---- 피드: 카드 위에서 끌기 ----
  await tab('v-dm-feed', '.db-fcard[data-row]')
  const fc = await page.$$eval('.db-feed .db-fcard[data-row]', (els) => els.slice(0, 2).map((el) => { const r = el.querySelector('.fd-t').getBoundingClientRect(); return { id: el.dataset.row, p: [r.left + 10, r.top + r.height / 2] } }))
  ok(await drag(fc[0].p, [fc[0].p[0] + 40, fc[0].p[1] + 30]), 'feed: dragging on a card draws the selection box')
  ok((await selRows()).includes(fc[0].id), 'feed: the card is selected', await selRows())
  eq('feed: no text is highlighted', await selText(), '')
  await reset()

  // ---- 타임라인: 빈 줄에서 끌기 ----
  await tab('v-dm-tl', '.tl-row[data-row] .tl-track')
  // 막대가 없는 쪽(보이는 영역 오른쪽 끝)에서 시작한다
  const tl = await page.evaluate(() => {
    const sc = document.querySelector('.tl-scroll'), sr = sc.getBoundingClientRect(), rows = [...document.querySelectorAll('.tl-row[data-row]')]
    for (let i = 0; i + 2 < rows.length; i++) {
      const r = rows[i].getBoundingClientRect(), x = sr.right - 24, y = r.top + r.height / 2, el = document.elementFromPoint(x, y)
      if (el && !el.closest('.tl-barx, .tl-side, .tl-dep') && el.closest('.db-tl')) return { from: [x, y], to: [x - 60, rows[i + 2].getBoundingClientRect().top + 8], want: [rows[i].dataset.row, rows[i + 1].dataset.row, rows[i + 2].dataset.row] }
    }
    return null
  })
  ok(tl, 'timeline: found an empty spot on a row')
  if (tl) {
    ok(await drag(tl.from, tl.to), 'timeline: dragging from an empty spot draws the selection box')
    const tlSel = await selRows()
    ok(tl.want.every((id) => tlSel.includes(id)), 'timeline: the rows under the box are selected', { tlSel, want: tl.want })
    eq('timeline: no text is highlighted', await selText(), '')
  }
  await reset()

  // ---- 읽기 모드: 사각형이 없다 ----
  await page.evaluate(() => window.offidia.setMode('view'))
  await page.waitForSelector('body:not(.editing)')
  await tab('v-dm-cal', '.db-cal')
  const vd = await at('.db-cal .day:nth-child(10)', 0.5, 0.8), ve = await at('.db-cal .day:nth-child(20)', 0.5, 0.8)
  ok(!(await drag(vd, ve)), 'view mode: dragging in the calendar draws no selection box')
  eq('view mode: nothing is selected', (await selRows()).length, 0)

  ok(!T.errs.length, 'no console errors', T.errs.slice(0, 6))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
