// 단순 표 칸 범위 선택: 칸에서 끌기 · Shift+클릭 · Shift+화살표, 고른 칸의 지우기 · 복사 · 붙여넣기 · 색 · 화살표 · Enter · Esc,
// 칸 안 캐럿에 여러 칸 붙여넣기, 표 밖으로 끌면 블록 선택
const { open, check, fails } = require('./lib/blocks-env')
;(async () => {
  const { browser, page, errors, blocks, load } = await open()
  const paste = (data) => page.evaluate((d) => { const dt = new DataTransfer(); for (const [k, v] of Object.entries(d)) dt.setData(k, v); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })) }, data)
  const copy = (type = 'copy') => page.evaluate((t) => { const dt = new DataTransfer(); document.activeElement.dispatchEvent(new ClipboardEvent(t, { clipboardData: dt, bubbles: true, cancelable: true })); const o = {}; for (const k of dt.types) o[k] = dt.getData(k); return o }, type)
  const center = async (sel) => { const b = await (await page.$(sel)).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
  const cell = (r, c) => `[data-edit="t:c:${r}:${c}"]`
  const drag = async (from, to) => {
    const a = await center(from), b = await center(to)
    await page.mouse.move(a.x, a.y); await page.mouse.down()
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 })
    return async () => { await page.mouse.up(); await page.waitForTimeout(60) }
  }
  const picked = () => page.$$eval('.tbl .tsel', (els) => els.map((td) => td.dataset.r + td.dataset.c).join(' '))
  const onSink = () => page.evaluate(() => document.activeElement && document.activeElement.classList.contains('sel-sink'))
  const rows = async () => (await blocks()).find((b) => b.id === 't').rows
  const start = [['A', 'B', 'C'], ['D', 'E', 'F'], ['G', 'H', 'I']]
  try {
    await load([{ id: 'p0', type: 'p', html: '위' }, { id: 't', type: 'table', rows: start }, { id: 'a', type: 'p', html: '아래' }])
    // --- 칸에서 끌기
    let up = await drag(cell(0, 0), cell(1, 1))
    check('drag across cells selects the range while dragging', (await picked()) === '00 01 10 11', await picked())
    check('no text selection while dragging cells', await page.evaluate(() => getSelection().toString() === ''))
    check('table cells are not selectable text while dragging', await page.evaluate(() => document.body.classList.contains('tbl-cell-dragging')))
    await up()
    check('range stays after mouseup', (await picked()) === '00 01 10 11', await picked())
    check('keys go to the selection sink', await onSink())
    check('no block selection', !(await page.$('.blk.bsel')))
    check('edges outline the range', await page.$eval('.tbl', (t) => t.rows[0].cells[0].matches('.ct.cl') && t.rows[1].cells[1].matches('.cb.cr') && !t.rows[0].cells[1].matches('.cl')))
    check('selected cells are not filled (like Notion: outline only)', await page.$eval('.tbl', (t) => getComputedStyle(t.rows[0].cells[0]).boxShadow === 'none' && getComputedStyle(t.rows[0].cells[0]).backgroundColor === getComputedStyle(t.rows[2].cells[2]).backgroundColor))
    // --- 복사
    const c1 = await copy()
    check('copy: tab separated text', c1['text/plain'] === 'A\tB\nD\tE', c1['text/plain'])
    check('copy: html table', /^<table>.*<td>A<\/td><td>B<\/td>.*<td>D<\/td><td>E<\/td>.*<\/table>$/.test(c1['text/html'] || ''), c1['text/html'])
    check('copy: offidia table block', /"type":"table"/.test(c1['application/x-offidia+json'] || ''), c1)
    // --- Delete · 실행 취소
    await page.keyboard.press('Delete')
    check('Delete clears the selected cells only', JSON.stringify(await rows()) === JSON.stringify([['', '', 'C'], ['', '', 'F'], ['G', 'H', 'I']]), await rows())
    check('selection survives the redraw', (await picked()) === '00 01 10 11', await picked())
    await page.keyboard.press('Control+z')
    check('one undo restores them', JSON.stringify(await rows()) === JSON.stringify(start), await rows())
    // --- 화살표 · Shift+화살표
    await page.keyboard.press('ArrowRight')
    check('arrow moves to a single cell', (await picked()) === '12', await picked())
    await page.keyboard.press('Shift+ArrowUp')
    check('shift+arrow extends', (await picked()) === '02 12', await picked())
    // --- 값 하나 붙여넣기: 고른 칸 전부
    await paste({ 'text/plain': 'X' })
    let r = await rows()
    check('pasting one value fills every selected cell', r[0][2] === 'X' && r[1][2] === 'X' && r[2][2] === 'I', r)
    // --- 여러 칸 붙여넣기: 왼쪽 위부터, 모자란 행 · 열은 늘린다
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown')
    check('arrow stops at the edge', (await picked()) === '22', await picked())
    await paste({ 'text/plain': 'p\tq\nr\ts\n' })
    r = await rows()
    check('pasting a grid grows the table', r.length === 4 && r[0].length === 4 && r[2][2] === 'p' && r[2][3] === 'q' && r[3][2] === 'r' && r[3][3] === 's' && r[0][3] === '', r)
    check('pasted cells are selected', (await picked()) === '22 23 32 33', await picked())
    await page.keyboard.press('Control+z')
    r = await rows()
    check('grid paste is one undo step', r.length === 3 && r[0].length === 3 && r[2][2] === 'I', r)
    // --- Ctrl+A: 표의 모든 칸
    await page.click(cell(1, 1)); await page.keyboard.press('Home'); await page.keyboard.press('Shift+ArrowRight')
    check('shift+arrow from inside text keeps text selection', !(await picked()) && (await page.evaluate(() => getSelection().toString())) === 'E', await picked())
    await page.keyboard.press('Shift+ArrowRight')
    check('shift+arrow at the end of a cell selects cells', (await picked()) === '11 12' && (await onSink()), await picked())
    await page.keyboard.press('Control+a')
    check('Ctrl+A selects every cell', (await picked()).split(' ').length === 9)
    // --- Enter: 그 칸 편집
    await page.keyboard.press('ArrowLeft')
    const f = await page.evaluate(() => { const t = document.querySelector('.tbl .tsel'); return t && t.dataset.r + t.dataset.c })
    await page.keyboard.press('Enter')
    check('Enter edits the focused cell', (await page.evaluate(() => document.activeElement.dataset.edit)) === `t:c:${f[0]}:${f[1]}` && !(await picked()), [f, await page.evaluate(() => document.activeElement.dataset.edit)])
    // --- Shift+클릭: 캐럿이 있는 칸부터
    await page.click(cell(0, 0))
    await page.click(cell(2, 1), { modifiers: ['Shift'] })
    check('shift+click selects from the caret cell', (await picked()) === '00 01 10 11 20 21', await picked())
    await page.click(cell(2, 2), { modifiers: ['Shift'] })
    check('shift+click again extends from the same anchor', (await picked()).split(' ').length === 9, await picked())
    await page.click(cell(2, 1), { modifiers: ['Shift'] })
    // --- 오른쪽 클릭 메뉴: 고른 칸 전부의 색
    await page.click(cell(0, 1), { button: 'right' })
    await page.waitForSelector('.menu')
    const head = await page.$eval('.menu', (m) => m.textContent)
    check('context menu is for the selected cells', head.includes('고른 칸 6개') && head.includes('칸 내용 지우기'), head)
    check('right-click keeps the selection', (await picked()) === '00 01 10 11 20 21', await picked())
    await page.click('.menu .item:has-text("칸 색")')
    await page.click('.menu .item:has-text("빨강 배경")')
    const bg = (await blocks()).find((b) => b.id === 't').bg
    check('color goes to every selected cell', bg && bg.map((row) => row.map((v) => (v ? 1 : 0)).join('')).join('|') === '110|110|110' && bg[0][0] === 'red_bg', bg)
    check('still selected after the color', (await picked()) === '00 01 10 11 20 21' && (await onSink()), await picked())
    await page.keyboard.press('Control+z')
    // --- Esc: 표 블록 선택
    await page.keyboard.press('Escape')
    check('Esc selects the table block', (await page.$$eval('.blk.bsel', (e) => e.map((x) => x.dataset.id).join())) === 't' && !(await picked()))
    // --- 다른 칸을 누르면 풀리고 그 칸을 편집
    up = await drag(cell(0, 0), cell(0, 2)); await up()
    check('drag along a row', (await picked()) === '00 01 02', await picked())
    await page.click(cell(2, 0))
    check('plain click clears the selection and edits', !(await picked()) && (await page.evaluate(() => document.activeElement.dataset.edit)) === 't:c:2:0')
    // --- 한 칸 안에서 끌면 글자 선택(예전처럼)
    await load([{ id: 't', type: 'table', rows: [['긴 글자 칸입니다', 'B']] }, { id: 'a', type: 'p', html: '아래' }])
    const bb = await (await page.$(cell(0, 0))).boundingBox()
    await page.mouse.move(bb.x + 10, bb.y + bb.height / 2); await page.mouse.down(); await page.mouse.move(bb.x + bb.width - 12, bb.y + bb.height / 2, { steps: 5 }); await page.mouse.up()
    check('drag inside one cell selects text', !(await picked()) && (await page.evaluate(() => getSelection().toString().length)) > 2)
    // --- 칸에서 표 밖 블록까지 끌면 블록 선택(고른 글자 위에서 누르면 글자 끌어 옮기기가 되니 먼저 캐럿만 둔다)
    await page.click(cell(0, 1))
    up = await drag(cell(0, 0), '[data-edit="a"]'); await up()
    check('dragging out of the table selects blocks', (await page.$$eval('.blk.bsel', (e) => e.map((x) => x.dataset.id).join())) === 't,a' && !(await picked()))
    // --- 칸 안 캐럿에 여러 칸 붙여넣기 · 고른 칸 복사본을 페이지에 붙이면 표
    await load([{ id: 't', type: 'table', rows: [['1', '2'], ['3', '4']], bg: [['', 'blue_bg'], ['', '']] }, { id: 'a', type: 'p', html: '' }])
    up = await drag(cell(0, 0), cell(0, 1)); await up()
    const c2 = await copy()
    await page.click(cell(1, 0)); await paste(c2)
    r = await rows()
    check('pasting cells at a caret fills from that cell', JSON.stringify(r) === JSON.stringify([['1', '2'], ['1', '2']]), r)
    check('caret paste selects the pasted cells', (await picked()) === '10 11', await picked())
    await page.click(cell(0, 1)); await paste({ 'text/plain': 'plain text' })
    r = await rows()
    check('a single value at a caret is ordinary text', r[0][1] === '2plain text' || r[0][1] === 'plain text2', r)
    await paste({ 'text/html': '<pre>if (x)\n\treturn</pre>', 'text/plain': 'if (x)\n\treturn' })
    r = await rows()
    check('rich text with tabs (code) stays in one cell', r.length === 2 && r[0].length === 2 && /return/.test(r[0][1]), r)
    await paste({ 'text/plain': 'u\tv' })
    r = await rows()
    check('plain tab separated text at a caret spreads into cells', r[0][1] === 'u' && r[0].length === 3 && r[0][2] === 'v', r)
    await page.click('[data-edit="a"]'); await paste(c2)
    const bl = await blocks(), nt = bl.find((b) => b.type === 'table' && b.id !== 't')
    check('copied cells paste as a table block', nt && JSON.stringify(nt.rows) === '[["1","2"]]' && nt.bg && nt.bg[0][1] === 'blue_bg', nt)
    // --- 잘라내기
    up = await drag(cell(1, 0), cell(1, 1)); await up()
    const c3 = await copy('cut')
    r = await rows()
    check('cut copies and clears', c3['text/plain'] === '1\t2' && r[1][0] === '' && r[1][1] === '', [c3['text/plain'], r])
    // --- 보기 모드에서는 고른 칸이 없다
    await page.evaluate(() => window.offidia.setMode('view')); await page.waitForTimeout(80)
    check('view mode drops the selection', !(await picked()))
    await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForTimeout(80)
  } catch (e) { console.log('EXC', e.stack); check('no exception', false) }
  check('no console errors', errors.length === 0, errors)
  await browser.close()
  process.exit(fails() ? 1 : 0)
})()
