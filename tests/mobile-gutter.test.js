// 터치 화면의 블록 손잡이: 세로로 쌓이고, 글자를 가리지 않으며, ⋮⋮가 첫 줄 가운데에 온다. 폰 · 태블릿 너비, 아랍어(오른쪽에서 왼쪽) 화면.
// 마우스 화면은 예전처럼 가로로 놓인다. 표의 행 손잡이는 터치 화면에서 늘 보인다.
'use strict'
const H = require('./lib/harness'), { ok, eq } = H
const DOC = { format: 'offidia/notes', version: 1, docId: 'test-gutter', title: 'T', home: 'a', pages: [
  { id: 'a', title: 'A', parent: null, blocks: [{ id: 'b0', type: 'p' }, { id: 'b1', type: 'p' }, { id: 'b2', type: 'p', indent: 1 }, { id: 'b3', type: 'h2' }] },
  { id: 'd', title: 'D', parent: null, blocks: [], db: { props: [], views: [{ id: 'v', type: 'table', name: 'V' }] } },
  { id: 'r', title: 'R', parent: 'd', blocks: [], props: {} }] }
;(async () => {
  const file = H.copy('a.html', 'empty'), browser = await H.chromium.launch()
  const run = async (name, { width, locale = 'ko-KR', touch = true }) => {
    const rtl = locale === 'ar', ctx = await browser.newContext({ viewport: { width, height: 800 }, locale, ...(touch ? { hasTouch: true, isMobile: true } : null) })
    await ctx.addInitScript(H.noPicker)
    const page = await ctx.newPage(), errs = H.watchErrors(page)
    await page.goto(H.url(file)); await page.waitForFunction(() => !!window.offidia)
    const doc = JSON.parse(JSON.stringify(DOC))
    for (const b of doc.pages[0].blocks) b.html = rtl ? 'هذا نص' : '문단입니다'
    await page.evaluate((d) => { offidia.loadDoc(JSON.stringify(d)); offidia.setMode('edit') }, doc)
    await page.waitForSelector('.blk[data-id="b0"] .txt')
    eq(name + ': (hover:none)', await page.evaluate(() => matchMedia('(hover:none)').matches), touch)
    for (const { id } of doc.pages[0].blocks) {
      const txt = page.locator(`.blk[data-id="${id}"] .txt`)
      if (touch) await txt.tap(); else await txt.hover()
      await page.waitForSelector('.gutter:not([hidden])')
      const m = await txt.evaluate((t, rtl) => {
        const box = (e) => e.getBoundingClientRect(), range = document.createRange()
        range.selectNodeContents(t)
        const x = range.getBoundingClientRect(), g = box(document.querySelector('.gutter')), a = box(document.querySelector('.g-add')), n = box(document.querySelector('.g-handle'))
        return { gap: Math.round(rtl ? g.left - x.right : x.left - g.right), off: Math.round(n.top + n.height / 2 - x.top - x.height / 2), stacked: a.top >= n.bottom, inside: g.left >= 0 && g.right <= innerWidth }
      }, rtl)
      ok(m.gap >= 0 && m.gap <= 8 && m.inside, `${name}: ${id} handle sits beside the text without covering it`, m)
      ok(Math.abs(m.off) <= 1 && m.stacked === touch, `${name}: ${id} handle centred on the first line, ${touch ? 'stacked' : 'side by side'}`, m)
    }
    await page.evaluate(() => { location.hash = '#p/d' })
    await page.waitForSelector('.db-rh', { state: 'attached' })
    if (touch) ok(await page.locator('.db-rh').first().evaluate((e) => getComputedStyle(e).color !== 'rgba(0, 0, 0, 0)'), name + ': table row handle visible')
    eq(name + ': no console errors', errs, [])
    await ctx.close()
  }
  await Promise.all([run('phone', { width: 390 }), run('tablet', { width: 1000 }), run('phone rtl', { width: 390, locale: 'ar' }), run('tablet rtl', { width: 1000, locale: 'ar' }),
    run('desktop', { width: 1300, touch: false }), run('desktop rtl', { width: 1300, locale: 'ar', touch: false })])
  await H.closeAll()
})()
