// 수식 편집 창(이슈 #15): 속성 메뉴의 [수식 편집…] → 창 · 미리 볼 행 · 오류 밑줄 · 쓰는 동안 목록 좁히기(Tab · Enter · ↑↓ · Esc) ·
// 속성 · 함수 넣기 · 찾기 · 설명과 예시(직접 계산) · 완료 · 취소 · Esc · 바깥 누르기 · 되돌리기 · 수식으로 바꾸면 바로 열기 · 목록 [a, b]
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({ 'test-fx.html': 'empty+hook' })
const path = require('path')
const V = (id, type, extra = {}) => ({ id, name: id, type, sorts: [], filters: [], hidden: [], widths: {}, ...extra })
const DOC = { format: 'offidia/notes', version: 1, docId: 'fx', title: 'X', home: 'home', pages: [
  { id: 'home', title: '홈', parent: null, blocks: [{ id: 'b1', type: 'database', db: 'T' }] },
  { id: 'T', title: '작업', parent: 'home', blocks: [], db: {
    props: [{ id: 'title', name: '이름', type: 'title' }, { id: 'n', name: '가격', type: 'number' }, { id: 'q', name: '수량', type: 'number' },
      { id: 'tags', name: '태그', type: 'multi_select', options: [{ id: 't1', name: 'a', color: 'red' }, { id: 't2', name: 'b', color: 'blue' }] },
      { id: 'f1', name: '합', type: 'formula', expr: 'prop("가격") * prop("수량")', format: 'number' }],
    views: [V('v1', 'table')] } },
  { id: 'r1', title: '하나', parent: 'T', props: { n: 10, q: 5, tags: ['t1', 't2'] }, blocks: [] },
  { id: 'r2', title: '둘', parent: 'T', props: { n: 3, q: 2 }, blocks: [] },
] }
;(async () => {
  const br = await chromium.launch()
  for (const dark of [false, true]) {
    const ctx = await br.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: dark ? 'dark' : 'light' })
    await ctx.addInitScript(H.noPicker)
    const page = await ctx.newPage(); page.setDefaultTimeout(6000)
    const errs = H.watchErrors(page)
    await page.goto(H.url('test-fx.html'))
    const ev = (f, a) => page.evaluate(f, a)
    const E = (s) => page.evaluate((x) => window.__ev(x), s)
    const w = (ms = 60) => page.waitForTimeout(ms)
    const doc = () => ev(() => offidia.doc())
    const prop = async (id) => (await doc()).pages.find((p) => p.id === 'T').db.props.find((p) => p.id === id)
    const val = () => page.$eval('.fxm .fx-ta', (t) => t.value)
    const caret = () => page.$eval('.fxm .fx-ta', (t) => [t.selectionStart, t.selectionEnd])
    const out = () => page.$eval('.fxm .fxm-out', (e) => [e.textContent, e.classList.contains('err')])
    const items = () => page.$$eval('.fxm .fxm-it .nm', (e) => e.map((x) => x.textContent))
    const on = () => page.$eval('.fxm .fxm-it.on .nm', (e) => e.textContent).catch(() => null)
    const sig = () => page.$eval('.fxm .fxm-sig', (e) => e.textContent).catch(() => null)
    const setText = async (s) => { await page.$eval('.fxm .fx-ta', (t, v) => { t.focus(); t.select(); document.execCommand('insertText', false, v) }, s); await w(30) }
    const openMenu = async () => { await page.click('.db-th[data-prop="f1"]'); await page.waitForSelector('.dbpop .fx-sum') }
    const cell = (row) => page.$eval(`.db-tr[data-row="${row}"] .db-td[data-prop="f1"]`, (e) => e.textContent)
    const tag = dark ? ' (dark)' : ''
    try {
      ok(await ev((d) => offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
      await ev(() => offidia.setMode('edit')); await w(200)
      await page.waitForSelector('.db-table')

      // ---- 속성 메뉴: 편집칸 대신 [수식 편집…] · 지금 식 · 첫 행 결과
      await openMenu()
      ok(await page.$('.dbpop textarea') === null, 'menu has no inline formula textarea' + tag)
      H.eq('menu summary' + tag, await page.$eval('.dbpop .fx-sum', (e) => [!!e.querySelector('.fx-open'), e.querySelector('.fx-peek').textContent, e.querySelector('.fx-msg').textContent]),
        [true, 'prop("가격") * prop("수량")', '첫 행: 50'])
      const typeBtn = await page.$eval('.dbpop .property-type-change', (e) => e.getBoundingClientRect().bottom), fxBtn = await page.$eval('.dbpop .fx-open', (e) => e.getBoundingClientRect().top)
      ok(fxBtn >= typeBtn - 1, 'edit button sits under change type' + tag, [typeBtn, fxBtn])
      await page.click('.dbpop .fx-open')
      await page.waitForSelector('.modal.fxm')
      ok(!(await page.$('.dbpop')), 'menu closed when the editor opens' + tag)
      H.eq('editor shows the formula' + tag, [await val(), await page.$eval('.fxm h2', (e) => e.textContent)], ['prop("가격") * prop("수량")', '수식 편집 — 합'])
      H.eq('focus at end' + tag, [await page.evaluate(() => document.activeElement.className), await caret()], ['fx-ta', [23, 23]])
      H.eq('preview first row' + tag, await out(), ['= 50', false])
      H.eq('result kind' + tag, await page.$eval('.fxm .fxm-kind', (e) => e.textContent), '숫자')
      H.eq('highlight' + tag, await page.$$eval('.fxm .fx-hl span', (s) => s.map((x) => x.className + '|' + x.textContent)),
        ['tk-function|prop', 'fx-pn|(', 'tk-property fx-pr|"가격"', 'fx-pn|)', 'fx-op|*', 'tk-function|prop', 'fx-pn|(', 'tk-property fx-pr|"수량"', 'fx-pn|)'])
      ok(!(await page.$('.fxm .fxm-it.on')), 'nothing filtered right after opening' + tag)
      ok((await page.$$('.fxm .fxm-intro p')).length === 3, 'intro text until something is chosen' + tag)
      // 겹친 입력칸과 색칠한 글이 같은 자리에 있다
      const boxes = await page.evaluate(() => { const a = document.querySelector('.fxm .fx-ta').getBoundingClientRect(), b = document.querySelector('.fxm .fx-hl').getBoundingClientRect(); return [a.left - b.left, a.top - b.top, a.width - b.width] })
      H.eq('textarea overlays highlight' + tag, boxes.map(Math.round), [0, 0, 0])
      // 미리 볼 행 바꾸기
      await page.selectOption('.fxm .fxm-row', 'r2'); await w()
      H.eq('preview second row' + tag, await out(), ['= 6', false])
      await page.selectOption('.fxm .fxm-row', 'r1'); await w()

      // ---- 오류: 글과 물결 밑줄
      await setText('prop("가격") * ')
      const o1 = await out()
      ok(o1[1] && /식이 끝나지 않았습니다/.test(o1[0]), 'unfinished formula error' + tag, o1)
      ok(await page.$('.fxm .fx-hl .fx-bad.fx-eof'), 'squiggle at the end' + tag)
      await setText('prop("가겨") + nope(1)')
      H.eq('unknown prop and function underlined' + tag, await page.$$eval('.fxm .fx-hl .fx-bad', (s) => s.map((x) => x.textContent)), ['"가겨"', 'nope'])
      ok((await out())[1], 'unknown prop error' + tag)
      await setText('let(x, prop("가격"), map([x, 2], current * x))')
      H.eq('let/map variables colored' + tag, [await page.$$eval('.fxm .fx-hl .tk-variable', (s) => s.map((x) => x.textContent)), await page.$$eval('.fxm .fx-hl .fx-bad', (s) => s.length), await out()],
        [['x', 'x', 'current', 'x'], 0, ['= [100, 20]', false]])
      await setText('prop("합") + 1')
      ok(/순환 참조/.test((await out())[0]), 'self reference is a cycle' + tag, await out())

      // ---- 쓰는 동안 목록 좁히기: Tab으로 넣고 괄호 안에 커서
      await setText('prop("가격") + ')
      await page.keyboard.type('rou')
      H.eq('typing filters the list' + tag, [await on(), (await items()).includes('replace()'), await sig()], ['round()', false, 'round(수, 자릿수)'])
      ok(!(await page.$('.fxm .fx-hl .fx-bad')), 'word being typed is not underlined' + tag)
      await page.keyboard.press('Tab'); await w()
      H.eq('Tab inserts function' + tag, [await val(), await caret()], ['prop("가격") + round()', [19, 19]])
      H.eq('doc follows the call at caret' + tag, await sig(), 'round(수, 자릿수)')
      H.eq('examples are computed' + tag, await page.$$eval('.fxm .fxm-ex .res', (e) => e.map((x) => x.textContent)), ['= 3', '= 3.14'])
      // 괄호 안에서 속성 이름으로 좁혀 Enter로 넣기
      await page.keyboard.type('수')
      H.eq('property matches by name' + tag, await on(), '수량')
      await page.keyboard.press('Enter'); await w()
      H.eq('Enter inserts prop()' + tag, await val(), 'prop("가격") + round(prop("수량"))')
      H.eq('preview after insert' + tag, await out(), ['= 15', false])
      // ↑↓로 고르기, Esc는 좁히기만 끄고 창은 그대로
      await page.keyboard.press('End')
      await page.keyboard.type(' + da')
      const first = await on()
      await page.keyboard.press('ArrowDown'); await w(20)
      const second = await on()
      ok(first && second && first !== second && /^da/i.test(first + second), 'ArrowDown moves the choice' + tag, [first, second])
      await page.keyboard.press('Escape'); await w()
      ok(await page.$('.modal.fxm') && !(await page.$('.fxm .fxm-it.on')), 'Esc dismisses suggestions only' + tag)
      // and를 다 쓰고 Enter는 줄바꿈
      await setText('true and')
      await page.keyboard.press('Enter'); await w()
      H.eq('Enter after "and" is a newline' + tag, await val(), 'true and\n')
      await page.keyboard.type('false')
      H.eq('multi-line formula' + tag, await out(), ['= false', false])

      // ---- 눌러 넣기: 연산자 · 속성 · 예시
      await setText('')
      await page.click('.fxm .fxm-it[data-key="prop:q"]')
      await page.click('.fxm .fxm-it[data-key="op:*"]')
      await page.keyboard.type('2')
      H.eq('click inserts prop and operator' + tag, await val(), 'prop("수량") * 2')
      await page.hover('.fxm .fxm-it[data-key="prop:tags"]'); await w()
      H.eq('property doc shows the preview row value' + tag, [await sig(), await page.$eval('.fxm .fxm-ex .res', (e) => e.textContent)], ['prop("태그")', '= ["a", "b"]'])
      // 찾기 칸: 설명으로도 찾는다
      await page.fill('.fxm .fxm-q', '반올림'); await w()
      H.eq('search by description' + tag, [await items(), await on()], [['round()'], 'round()'])
      await page.keyboard.press('Enter'); await w()
      H.eq('Enter in search inserts at caret' + tag, [await val(), await page.$eval('.fxm .fxm-q', (e) => e.value), await page.evaluate(() => document.activeElement.className)], ['prop("수량") * 2round()', '', 'fx-ta'])
      await setText('')
      await page.hover('.fxm .fxm-it[data-key="op:[ ]"]'); await w()
      await page.click('.fxm .fxm-ex .fxm-put')
      H.eq('example inserted' + tag, [await val(), await out()], ['[1, 2, 3]', ['= [1, 2, 3]', false]])

      // ---- 취소는 버린다
      await page.click('.fxm .fxm-cancel'); await w()
      ok(!(await page.$('.modal.fxm')), 'cancel closes' + tag)
      H.eq('cancel keeps the old formula' + tag, (await prop('f1')).expr, 'prop("가격") * prop("수량")')
      // ---- Ctrl+Enter는 저장 → 칸 · 실행 취소
      await openMenu(); await page.click('.dbpop .fx-open'); await page.waitForSelector('.modal.fxm')
      await setText('sum([prop("가격"), prop("수량"), 1])')
      await page.keyboard.press('Control+Enter'); await w(150)
      ok(!(await page.$('.modal.fxm')), 'Ctrl+Enter closes' + tag)
      H.eq('saved with list literal' + tag, [(await prop('f1')).expr, await cell('r1'), await cell('r2')], ['sum([prop("가격"), prop("수량"), 1])', '16', '6'])
      await page.keyboard.press('Control+z'); await w(150)
      H.eq('undo restores' + tag, [(await prop('f1')).expr, await cell('r1')], ['prop("가격") * prop("수량")', '50'])
      // ---- Esc · 바깥 누르기도 반영하고 닫는다(예전 속성 메뉴 편집칸처럼)
      await openMenu(); await page.click('.dbpop .fx-open'); await page.waitForSelector('.modal.fxm')
      await setText('prop("가격") + 1')
      await page.keyboard.press('Escape'); await w(150)
      H.eq('Esc saves and closes' + tag, [!!(await page.$('.modal.fxm')), (await prop('f1')).expr], [false, 'prop("가격") + 1'])
      await openMenu(); await page.click('.dbpop .fx-peek'); await page.waitForSelector('.modal.fxm')
      await setText('prop("가격") + 2')
      await page.mouse.click(5, 5); await w(150)
      H.eq('outside click saves' + tag, [!!(await page.$('.modal.fxm')), (await prop('f1')).expr, await cell('r1')], [false, 'prop("가격") + 2', '12'])

      // ---- 수식으로 바꾸면 바로 연다
      await page.click('.db-th.add'); await page.waitForSelector('.dbpop .pname')
      await page.click('.dbpop .property-type-change')
      await page.click('.dbpop .property-type-option[data-type="formula"]')
      await page.waitForSelector('.modal.fxm')
      H.eq('new formula opens editor' + tag, [await val(), await out(), await page.evaluate(() => document.activeElement.className)], ['', ['다른 속성으로 계산하는 식을 쓰세요', false], 'fx-ta'])
      await page.keyboard.type('prop("가격") * 2')
      await page.click('.fxm .fxm-done'); await w(150)
      const nf = (await doc()).pages.find((p) => p.id === 'T').db.props.find((p) => p.type === 'formula' && p.id !== 'f1')
      H.eq('new formula saved' + tag, nf && nf.expr, 'prop("가격") * 2')

      if (!dark) {
        // ---- 설명표의 예시가 모두 계산되고, 모든 함수가 목록에 있다
        const bad = await E(`JSON.stringify(FX_DOCS.flatMap((d) => d.ex.filter((x) => !/^prop\\(/.test(x)).map((x) => { const f = fxCompile(x); if (f.err) return x + ' :: ' + f.err; try { fxEval(f.ast, { row: pageById('r1'), dbp: dbPageOf('T') }); return '' } catch (e) { return x + ' :: ' + e.message } })).filter(Boolean))`)
        H.eq('every example evaluates', JSON.parse(bad), [])
        const missing = await E(`JSON.stringify([...Object.keys(FX), ...FX_SPECIAL].filter((k) => !['substring', 'average', 'start', 'end'].includes(k) && !FX_DOCS.some((d) => d.name.toLowerCase() === k)))`)
        H.eq('every function documented', JSON.parse(missing), [])
        // 엔진이 받아들이는 노션 수식 이름(FX 표 밖에서 fxEval이 직접 다루는 것 포함)은 목록에 있고, 색칠도 함수로 안다
        const NOTION = ['if', 'ifs', 'empty', 'length', 'format', 'equal', 'unequal', 'let', 'lets', 'add', 'subtract', 'multiply', 'mod', 'pow', 'divide', 'min', 'max', 'sum', 'median', 'mean',
          'abs', 'round', 'ceil', 'floor', 'sqrt', 'cbrt', 'exp', 'ln', 'log10', 'log2', 'sign', 'pi', 'e', 'toNumber', 'now', 'today', 'minute', 'hour', 'day', 'date', 'week', 'month', 'year',
          'dateAdd', 'dateSubtract', 'dateBetween', 'dateRange', 'dateStart', 'dateEnd', 'timestamp', 'fromTimestamp', 'formatDate', 'parseDate', 'name', 'email', 'at', 'first', 'last', 'slice',
          'concat', 'sort', 'reverse', 'join', 'split', 'unique', 'includes', 'find', 'findIndex', 'filter', 'some', 'every', 'map', 'flat', 'id', 'substring', 'contains', 'test', 'match',
          'replace', 'replaceAll', 'lower', 'upper', 'repeat', 'padStart', 'padEnd', 'link', 'style', 'unstyle', 'trim', 'and', 'or', 'not']
        const gaps = await E(`JSON.stringify((${JSON.stringify(NOTION)}).filter((c) => !String(formulaCheck(dbPageOf('T'), c + '([1], true)').error || '').includes('함수 “' + c + '”'))
          .map((c) => c.toLowerCase()).filter((c) => (!['substring', 'average', 'start', 'end'].includes(c) && !FX_DOCS.some((d) => d.name.toLowerCase() === c)) || !fxFnKnown(c)))`)
        H.eq('functions the engine accepts are documented and colored', JSON.parse(gaps), [])
        H.eq('list literal', await E(`JSON.stringify([fxEval(fxCompile('[1, "a", [2]]').ast, {}), fxEval(fxCompile('length([])').ast, {}), fxCompile('[1, 2').err])`),
          `[[1,"a",[2]],0,"“]”가 필요합니다 (식의 끝)"]`)
        H.eq('error position', await E(`JSON.stringify([fxCompile('1 + ').at, fxCompile('1 + )').at, fxCompile('[1, 2').at, fxCompile('max(1 2)').at])`), '[4,4,5,6]')
        H.eq('no suggestions inside comments', await E(`JSON.stringify([fxWordAt('1 /* ro', 7).word, fxWordAt('/* a */ ro', 10).word, fxWordAt('"ro', 3).word])`), '["","ro",""]')
        H.eq('scanner marks open string, bad char, comment', await E(`JSON.stringify(fxPaint('"ab', new Set()).concat(fxPaint('1 = 2 /* x */', new Set())).map((n) => [n.className || '', n.textContent]).filter((x) => x[0]))`),
          '[["tk-string fx-bad","\\"ab"],["tk-number","1"],["fx-bad","="],["tk-number","2"],["tk-comment","/* x */"]]')
      }
      await openMenu(); await page.click('.dbpop .fx-open'); await page.waitForSelector('.modal.fxm')
      await page.hover('.fxm .fxm-it[data-key="date:dateAdd"]'); await w()
      await page.screenshot({ path: path.join(H.dir, `shot-fx-${dark ? 'dark' : 'light'}.png`) })
      await page.click('.fxm .fxm-cancel'); await w()
      // 좁은 화면: 목록과 설명을 위아래로
      await page.setViewportSize({ width: 420, height: 800 }); await w(100)
      await E(`openFormulaEditor('T', 'f1')`); await page.waitForSelector('.modal.fxm')
      const r = await page.evaluate(() => { const m = document.querySelector('.modal.fxm').getBoundingClientRect(), s = document.querySelector('.fxm .fxm-side').getBoundingClientRect(), d = document.querySelector('.fxm .fxm-doc').getBoundingClientRect(); return [m.right <= innerWidth, m.bottom <= innerHeight, d.top >= s.bottom - 1] })
      H.eq('narrow layout fits and stacks' + tag, r, [true, true, true])
      await page.click('.fxm .fxm-cancel'); await w()
    } catch (e) { H.bump('EXC ' + e.message.slice(0, 800)) }
    ok(!errs.length, 'no console errors' + tag, errs.slice(0, 5))
    await ctx.close()
  }
  await br.close(); process.exit(H.fails() ? 1 : 0)
})()
