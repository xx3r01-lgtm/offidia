// 내보내기(Markdown · HTML · CSV · zip · PDF 화면)와 가져오기(노션 zip · md · csv · offidia 문서 합치기)
const H = require('./lib/harness'), { chromium, ok } = H
const fs = require('fs'), path = require('path'), { readZip } = require('./lib/zip')
const SRC = H.TARGET, DIR = H.tmp('test'), FIX = H.fixture('export-import')
fs.mkdirSync(DIR, { recursive: true })
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const DOC = {
  format: 'offidia/notes', version: 1, title: '시험 공간', home: 'p1', assets: { 'img-t1': PNG },
  pages: [
    { id: 'p1', title: '루트: 페이지/1', icon: '🏠', parent: null, blocks: [
      { id: 'b1', type: 'p', html: '<b>굵게</b> 그리고 <a href="#p/p2" data-page="p2">옛 제목</a> 멘션, <span data-color="red">빨강</span>' },
      { id: 'b2', type: 'h2', html: '제목 둘' },
      { id: 'b3', type: 'bullet', html: '하나' },
      { id: 'b4', type: 'bullet', html: '둘', indent: 1 },
      { id: 'b5', type: 'todo', html: '할 일', checked: true },
      { id: 'b6', type: 'number', html: '첫째' },
      { id: 'b7', type: 'toggle', html: '토글' },
      { id: 'b8', type: 'p', html: '토글 안', indent: 1 },
      { id: 'b9', type: 'quote', html: '인용<br>둘째 줄' },
      { id: 'b10', type: 'callout', html: '콜아웃', icon: '🔥', color: 'blue_bg' },
      { id: 'b11', type: 'code', text: 'const a = 1 < 2\n', lang: 'javascript' },
      { id: 'b12', type: 'divider' },
      { id: 'b13', type: 'image', src: 'asset:img-t1', caption: '그림 설명' },
      { id: 'b14', type: 'page', page: 'p2' },
      { id: 'b15', type: 'database', db: 'db1' },
    ] },
    { id: 'p2', title: '하위 (둘)', icon: '', parent: 'p1', blocks: [{ id: 'c1', type: 'p', html: '부모는 <a href="#p/p1" data-page="p1">x</a>' }, { id: 'c2', type: 'page', page: 'p3' }] },
    { id: 'p3', title: '손자', icon: '', parent: 'p2', blocks: [{ id: 'd1', type: 'p', html: '끝' }] },
    { id: 'db1', title: '책', icon: '', parent: 'p1', blocks: [], db: { props: [
      { id: 'title', name: '이름', type: 'title' },
      { id: 'c-s', name: '상태', type: 'select', options: [{ id: 'o1', name: '읽는 중', color: 'blue' }, { id: 'o2', name: '완료', color: 'green' }] },
      { id: 'c-n', name: '점수', type: 'number' }, { id: 'c-d', name: '날짜', type: 'date' }, { id: 'c-c', name: '확인', type: 'checkbox' }],
    views: [{ id: 'v1', name: '표', type: 'table' }] } },
    { id: 'r1', title: '책 하나', icon: '', parent: 'db1', props: { 'c-s': 'o1', 'c-n': 4, 'c-d': '2026-12-11', 'c-c': true }, blocks: [{ id: 'e1', type: 'p', html: '행 본문, "따옴표"' }] },
    { id: 'r2', title: '책, 둘', icon: '', parent: 'db1', props: { 'c-s': 'o2', 'c-n': 5 }, blocks: [] },
    { id: 'r3', title: '책 셋', icon: '', parent: 'db1', props: { 'c-s': 'o2' }, blocks: [] },
    { id: 'q1', title: '다른 최상위', icon: '', parent: null, blocks: [{ id: 'f1', type: 'p', html: '혼자' }] },
  ],
}
;(async () => {
  fs.copyFileSync(SRC, path.join(DIR, 'offidia.html'))
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|CORS|Access to fetch/i.test(m.text())) errors.push('console: ' + m.text()) })
  await page.addInitScript(() => { delete window.showOpenFilePicker })
  await page.goto('file:///' + path.join(DIR, 'offidia.html').replace(/\\/g, '/'))
  await page.waitForSelector('.blk')
  const load = async (doc = DOC, at = doc.home) => { await page.evaluate(([d, at]) => { window.offidia.loadDoc(d); location.hash = '#p/' + at }, [doc, at]); await page.waitForTimeout(80) }
  const doc = () => page.evaluate(() => window.offidia.doc())
  const exportFiles = (o) => page.evaluate((o) => window.offidia.exportFiles(o).map((f) => ({ name: f.name, text: typeof f.data === 'string' ? f.data : null, size: f.data.length })), o)
  const zipB64 = (o) => page.evaluate(async (o) => {
    const blob = await window.offidia.zip(window.offidia.exportFiles(o))
    const u = new Uint8Array(await blob.arrayBuffer()); let s = ''
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192))
    return btoa(s)
  }, o)
  const importPaths = (paths, opt) => page.evaluate(async ([list, opt]) => {
    const files = list.map(([name, b64]) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name))
    const p = window.offidia.importFiles(files, opt)
    // 결과 대화상자가 뜨면 닫는다
    const t = setInterval(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === '확인'); if (b) b.click() }, 50)
    try { return await p } finally { clearInterval(t) }
  }, [paths.map((p) => [path.basename(p), fs.readFileSync(p).toString('base64')]), opt || {}])
  const closeModal = async () => { await page.evaluate(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === '확인'); if (b) b.click() }) }

  await page.evaluate(() => window.offidia.setMode('edit'))
  ok(await page.evaluate(() => window.offidia.status().mode) === 'edit', '편집 모드')
  await load()

  // ---------- Markdown 내보내기 ----------
  let files = await exportFiles({ format: 'md', scope: 'page', images: false, csv: false })
  ok(files.length === 1 && files[0].name === '루트 페이지 1.md', 'md: 한 페이지(이미지·CSV 없음) = 파일 하나', files.map((f) => f.name))
  const md1 = files[0].text
  ok(md1.startsWith('# 루트: 페이지/1\n') && md1.includes('**굵게** 그리고 하위 (둘) 멘션') && !md1.includes('#p/'), 'md: 범위 밖 멘션은 제목 글자', md1.slice(0, 200))
  ok(md1.includes('| 이름 |') && !md1.includes('![') , 'md: CSV 끔 → 표는 본문에, 이미지 끔 → 이미지 없음')
  files = await exportFiles({ format: 'md', scope: 'page' })
  ok(files.map((f) => f.name).sort().join('|') === ['루트 페이지 1.md', '루트 페이지 1/img-t1.png', '루트 페이지 1/책.csv'].sort().join('|'), 'md: 한 페이지 + 이미지 + CSV', files.map((f) => f.name))
  files = await exportFiles({ format: 'md', scope: 'subtree' })
  const names = files.map((f) => f.name)
  ok(['루트 페이지 1.md', '루트 페이지 1/하위 (둘).md', '루트 페이지 1/하위 (둘)/손자.md', '루트 페이지 1/책.csv', '루트 페이지 1/책/책 하나.md', '루트 페이지 1/책/책, 둘.md', '루트 페이지 1/img-t1.png'].every((n) => names.includes(n)) && names.length === 8, 'md: 하위 포함 폴더 구조', names)
  const mdRoot = files.find((f) => f.name === '루트 페이지 1.md').text
  ok(mdRoot.includes('[하위 (둘)](루트%20페이지%201/하위%20%28둘%29.md)') && mdRoot.includes('![그림 설명](루트%20페이지%201/img-t1.png)') && mdRoot.includes('[책](루트%20페이지%201/책.csv)'), 'md: 상대 경로 링크(멘션·페이지·이미지·DB)', mdRoot)
  const mdSub = files.find((f) => f.name.endsWith('하위 (둘).md')).text
  ok(mdSub.includes('[루트: 페이지/1](../루트%20페이지%201.md)') && mdSub.includes('[손자](하위%20%28둘%29/손자.md)'), 'md: 하위 → 부모 상대 경로', mdSub)
  const csv = files.find((f) => f.name.endsWith('책.csv')).text
  ok(csv.includes('이름,상태,점수,날짜,확인') && csv.includes('"책, 둘",완료,5,,No') && csv.includes('책 하나,읽는 중,4,2026-12-11,Yes'), 'md: CSV 내용', csv)
  ok(files.find((f) => f.name.endsWith('책 하나.md')).text.includes('상태: 읽는 중\n점수: 4'), 'md: 행 페이지 속성 줄')
  files = await exportFiles({ format: 'md', scope: 'all' })
  ok(files.some((f) => f.name === '다른 최상위.md') && files.length === 9, 'md: 전체 작업 공간', files.map((f) => f.name))

  // zip 검증 (CRC까지 직접 읽어 확인)
  fs.writeFileSync(path.join(DIR, 'out-md.zip'), Buffer.from(await zipB64({ format: 'md', scope: 'all' }), 'base64'))
  let pz = {}
  try { const z = readZip(fs.readFileSync(path.join(DIR, 'out-md.zip'))); pz = { bad: z.bad, names: z.names, comp: z.comp, utf8: z.utf8, txt: z.read('루트 페이지 1.md').toString('utf8').slice(0, 20) } } catch (e) { pz = { err: e.message } }
  ok(pz.bad === null && pz.names && pz.names.length === 9 && pz.comp.includes(8) && pz.utf8 && pz.txt.startsWith('# 루트'), 'zip: 검증(CRC, UTF-8 이름, deflate)', pz)

  // ---------- 내보낸 Markdown zip 다시 가져오기 (왕복) ----------
  await load({ format: 'offidia/notes', version: 1, title: '빈', home: 'z', pages: [{ id: 'z', title: '빈 페이지', parent: null, blocks: [] }] })
  const undoLen = async () => page.evaluate(() => window.offidia.status().rev)
  let r = await importPaths([path.join(DIR, 'out-md.zip')])
  let d = await doc()
  const byTitle = (t) => d.pages.find((p) => p.title === t)
  ok(r && r.pages === 4 && r.databases === 1 && r.rows === 3 && r.images === 1, '왕복: 결과 요약', r)
  const P1 = byTitle('루트: 페이지/1'), P2 = byTitle('하위 (둘)'), P3 = byTitle('손자'), DB = byTitle('책')
  ok(P1 && P2 && P3 && DB && P2.parent === P1.id && P3.parent === P2.id && DB.parent === P1.id && !!DB.db, '왕복: 계층', d.pages.map((p) => [p.title, p.parent]))
  const types = P1 ? P1.blocks.map((b) => b.type) : []
  ok(['p', 'h2', 'bullet', 'bullet', 'todo', 'number', 'bullet', 'p', 'quote', 'callout', 'code', 'divider', 'image', 'page', 'database'].join() === types.join(), '왕복: 블록 종류', types)
  if (P1) {
    ok(P1.blocks[0].html.includes(`data-page="${P2.id}"`) && P1.blocks[0].html.includes('<b>굵게</b>'), '왕복: 멘션 재연결', P1.blocks[0].html)
    ok(P1.blocks[3].indent === 1 && P1.blocks[4].checked === true && P1.blocks[7].indent === 1, '왕복: 들여쓰기·체크')
    ok(P1.blocks[8].html === '인용<br>둘째 줄' && P1.blocks[9].icon === '🔥' && P1.blocks[9].html === '콜아웃', '왕복: 인용 줄바꿈·콜아웃', [P1.blocks[8], P1.blocks[9]])
    ok(P1.blocks[10].text === 'const a = 1 < 2\n' && P1.blocks[10].lang === 'javascript', '왕복: 코드', P1.blocks[10])
    ok(/^asset:/.test(P1.blocks[12].src) && d.assets[P1.blocks[12].src.slice(6)] && P1.blocks[12].caption === '그림 설명', '왕복: 이미지 자산', P1.blocks[12])
    ok(P1.blocks[13].page === P2.id && P1.blocks[14].db === DB.id, '왕복: 페이지 링크·인라인 DB 블록')
  }
  const rows = d.pages.filter((p) => DB && p.parent === DB.id)
  ok(rows.map((x) => x.title).join('|') === '책 하나|책, 둘|책 셋' && rows[0].blocks.length === 1 && rows[0].blocks[0].html === '행 본문, "따옴표"', '왕복: 행과 행 본문(속성 줄 제거)', rows.map((x) => [x.title, x.blocks]))
  ok(DB && DB.db.props.map((p) => p.name).join() === '이름,상태,점수,날짜,확인' && rows[0].props && Object.keys(rows[0].props).length === 4, '왕복: DB 속성', DB && [DB.db.props, rows[0].props])
  ok(P2 && P2.blocks[0].html.includes(`data-page="${P1.id}"`) && P2.blocks[1].type === 'page' && P2.blocks[1].page === P3.id, '왕복: 하위 → 부모 멘션')
  // 실행 취소 한 번
  await closeModal()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  d = await doc()
  ok(d.pages.length === 1 && d.pages[0].id === 'z', '가져오기 실행 취소 한 번으로 복구', d.pages.map((p) => p.title))
  await page.keyboard.press('Control+Shift+z')
  await page.waitForTimeout(100)
  ok((await doc()).pages.length === 9, '다시 실행')

  // ---------- 노션 Markdown & CSV zip (UI로: ⋯ → 가져오기 → 파일 선택) ----------
  await load({ format: 'offidia/notes', version: 1, title: '빈', home: 'z', pages: [{ id: 'z', title: '빈 페이지', parent: null, blocks: [{ id: 'zb', type: 'p', html: '' }] }] })
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("가져오기")')
  await page.waitForSelector('.modal .x-form')
  await page.screenshot({ path: path.join(DIR, 'shot-import.png') })
  await page.selectOption('.modal .x-row select', { index: 1 }) // 지금 페이지의 하위로
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button.primary')])
  await chooser.setFiles(path.join(FIX, 'notion-md.zip'))
  await page.waitForSelector('.modal:has-text("가져오기 완료")')
  await page.screenshot({ path: path.join(DIR, 'shot-import-done.png') })
  const doneText = await page.textContent('.modal')
  ok(/페이지 3개/.test(doneText) && /데이터베이스 1개\(행 3개\)/.test(doneText) && /이미지 1개/.test(doneText) && /건너뛴 항목 1개/.test(doneText), '노션 md: 결과 요약 대화상자', doneText)
  await closeModal()
  d = await doc()
  const N = byTitle('프로젝트 노트'), NS = byTitle('하위 페이지'), ND = byTitle('더 깊은 페이지'), NDB = byTitle('읽을 책')
  ok(N && NS && ND && NDB && N.parent === 'z' && NS.parent === N.id && ND.parent === NS.id && NDB.parent === N.id, '노션 md: 해시 제거한 제목과 계층', d.pages.map((p) => [p.title, p.parent]))
  ok(d.pages[0].blocks.some((b) => b.type === 'page' && b.page === (N && N.id)), '노션 md: 대상 페이지에 링크 블록')
  if (N) {
    const t = N.blocks.map((b) => b.type + (b.indent ? b.indent : ''))
    ok(t.join() === 'p,h2,bullet,bullet1,bullet2,todo,todo,number,number,quote,callout,code,divider,table,image,page,database,p', '노션 md: 블록 변환', t)
    ok(N.blocks[0].html === '첫 문단은 두 줄로 이어집니다. <b>굵게</b> <i>기울임</i> <s>취소</s> <code>코드</code> <a href="https://example.com/a_b_c">링크</a> 그리고 snake_case_name.', '노션 md: 문단 잇기와 인라인 서식', N.blocks[0].html)
    ok(N.blocks[6].checked === true && !N.blocks[5].checked, '노션 md: 할 일')
    ok(N.blocks[9].html === '인용 첫 줄<br>인용 둘째 줄', '노션 md: 인용 합치기', N.blocks[9].html)
    ok(N.blocks[10].type === 'callout' && N.blocks[10].icon === '💡' && N.blocks[10].html === '콜아웃 내용입니다', '노션 md: <aside> 콜아웃', N.blocks[10])
    ok(N.blocks[11].lang === 'python' && N.blocks[11].text === 'def hi():\n    return "*not italic*"', '노션 md: 코드 펜스', N.blocks[11])
    ok(N.blocks[13].type === 'table' && JSON.stringify(N.blocks[13].rows.slice(0,2)) === JSON.stringify([['이름','값'],['a','1']]) && N.blocks[13].hrow === true, '노션 md: 표 → table 블록(수정된 기대)', N.blocks[13])
    ok(/^asset:/.test(N.blocks[14].src) && N.blocks[14].caption === '', '노션 md: 이미지 자산(파일 이름 캡션은 버림)', N.blocks[14])
    ok(N.blocks[15].page === NS.id && N.blocks[16].db === NDB.id, '노션 md: 하위 페이지·DB 블록')
    ok(N.blocks[17].html === `본문 속 <a href="#p/${NS.id}" data-page="${NS.id}">하위 페이지</a> 멘션과 없는 파일.`, '노션 md: 본문 멘션, 없는 파일은 글자', N.blocks[17].html)
  }
  const nrows = d.pages.filter((p) => NDB && p.parent === NDB.id)
  ok(nrows.length === 3 && NDB.db.props.map((p) => p.name).join() === '이름,상태,점수,태그', '노션 md: _all.csv 사용', NDB && NDB.db.props)
  ok(nrows[0] && nrows[0].blocks.map((b) => b.type).join() === 'p,bullet' && nrows[0].blocks[0].html === '행 본문 메모입니다.', '노션 md: 행 본문 연결 + 속성 줄 제거', nrows[0] && nrows[0].blocks)
  ok(nrows[2] && nrows[2].blocks.length === 1 && nrows[2].blocks[0].html === '잘린 이름의 본문.', '노션 md: 잘린 파일 이름도 행에 연결', nrows[2] && nrows[2].blocks)
  ok(NS && NS.blocks[0].html.includes(`data-page="${N.id}"`), '노션 md: ../ 링크')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  d = await doc()
  ok(d.pages.length === 1 && d.pages[0].blocks.length === 1, 'UI 가져오기 실행 취소 한 번', d.pages.map((p) => p.title))

  // Part 분할 zip
  r = await importPaths([path.join(FIX, 'notion-parts.zip')])
  ok(r && r.pages === 3 && r.databases === 1 && r.rows === 3 && r.images === 1, '노션 Part 분할(zip 안의 zip)', r)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- 노션 HTML zip ----------
  r = await importPaths([path.join(FIX, 'notion-html.zip')])
  d = await doc()
  const HN = byTitle('HTML 노트'), HS = byTitle('하위'), HD = byTitle('표')
  ok(r && r.pages === 2 && r.databases === 1 && r.rows === 2 && r.images === 1 && r.skipped.some((s) => s.includes('목차')), '노션 html: 요약', r)
  ok(HN && HS && HD && HS.parent === HN.id && HD.parent === HN.id && HN.icon === '🧪' && !!HD.db, '노션 html: 계층·아이콘·DB', d.pages.map((p) => [p.title, p.parent]))
  if (HN) {
    const t = HN.blocks.map((b) => b.type + (b.indent ? b.indent : ''))
    ok(t.join() === 'p,bullet,bullet1,todo,callout,code,image,page,database', '노션 html: 블록', t)
    ok(/^asset:/.test(HN.blocks[6].src) && HN.blocks[7].page === HS.id && HN.blocks[8].db === HD.id && HN.blocks[3].checked === true, '노션 html: 이미지·링크·체크')
  }
  const hrows = d.pages.filter((p) => HD && p.parent === HD.id)
  ok(hrows.length === 2 && hrows[0].title === '행 하나' && hrows[0].blocks.length === 1 && hrows[0].blocks[0].html === '행 하나의 본문', '노션 html: 표 → DB, 행 본문', hrows)
  ok(HD && HD.db.props.map((p) => p.name + ':' + p.type).join() === 'Name:title,Tags:multi_select,Done:checkbox,Score:number', '노션 html: 속성 유형 추론', HD && HD.db.props.map((p) => p.name + ':' + p.type))
  ok(HS && HS.blocks[0].html.includes(`data-page="${HN.id}"`), '노션 html: 상대 링크 → 멘션')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- 낱개 파일 여러 개 + 프런트매터 ----------
  r = await importPaths([path.join(FIX, 'alpha.md'), path.join(FIX, 'beta.md'), path.join(FIX, 'memo.txt'), path.join(FIX, 'people.csv')], { frontmatter: true })
  d = await doc()
  const A = byTitle('프런트 제목'), B = byTitle('Beta 문서'), M = byTitle('memo'), PC = byTitle('people')
  ok(r && r.pages === 3 && r.databases === 1 && A && B && M && PC && !!PC.db, '낱개 파일: md·txt·csv', [r, d.pages.map((p) => p.title)])
  if (A) {
    const t = A.blocks.map((b) => b.type)
    ok(t.join() === 'code,p,h1,p,p,h3,divider' && A.blocks[0].lang === 'yaml' && A.blocks[0].text.includes('tags: [a, b]'), '프런트매터 보존(코드 블록) + 제목', [t, A.blocks[0]])
    ok(A.blocks[1].html === `본문은 <a href="#p/${B.id}" data-page="${B.id}">Beta 문서</a>를 가리킨다.`, '낱개 파일끼리 링크 → 멘션', A.blocks[1].html)
    ok(A.blocks[2].html === 'Setext 제목' && A.blocks[3].html === '한 줄<br>강제 줄바꿈', '밑줄식 제목 · 강제 줄바꿈', [A.blocks[2], A.blocks[3]])
    ok(A.blocks[4].html === '<b>밑줄굵게</b> <i>밑줄기울임</i> <b><i>둘다</i></b> <u>밑줄</u> *별표*', '인라인: __ _ *** <u> 이스케이프', A.blocks[4].html)
  }
  ok(B && B.blocks.length === 2 && B.blocks[0].type === 'code' && B.blocks[0].lang === 'javascript' && B.blocks[0].text === 'const x = `a`' && B.blocks[1].src === 'https://example.com/x.png' && B.blocks[1].caption === '캡션 글', '~~~ 펜스(CRLF) · 원격 이미지 캡션', B && B.blocks)
  ok(M && M.blocks.map((b) => b.type + ':' + b.html).join('|') === 'h1:그냥 글|p:줄 둘', 'txt: 줄마다 블록', M && M.blocks)
  ok(d.pages.filter((p) => PC && p.parent === PC.id).length === 2, 'csv → 새 DB')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  r = await importPaths([path.join(FIX, 'alpha.md')])
  d = await doc()
  ok(byTitle('프런트 제목') && byTitle('프런트 제목').blocks[0].type === 'p', '프런트매터 무시(기본)')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- HTML 내보내기 → 다시 가져오기 ----------
  await load()
  files = await exportFiles({ format: 'html', scope: 'page' })
  ok(files.length === 1 && files[0].name === '루트 페이지 1.html', 'html: 한 페이지 = 파일 하나', files.map((f) => f.name))
  const html1 = files[0].text
  fs.writeFileSync(path.join(DIR, 'out-page.html'), html1)
  ok(html1.includes('<h1 class="page-title">루트: 페이지/1</h1>') && html1.includes('src="data:image/png;base64,') && !html1.includes('contenteditable') && !/<script/i.test(html1) && html1.includes('<details><summary>토글</summary><div class="kids"><p>토글 안</p></div></details>'), 'html: 독립 문서(편집기·스크립트 없음, 이미지 내장, 토글)', html1.slice(html1.indexOf('<body'), html1.indexOf('<body') + 600))
  ok(html1.includes('<ul class="todo"><li class="done"><input type="checkbox" disabled checked><span>할 일</span></li></ul>') && html1.includes('class="tk-keyword"') && html1.includes('<table class="collection-content">') && html1.includes('data-color="blue_bg"'), 'html: 할 일·코드 색칠·DB 표·색')
  files = await exportFiles({ format: 'html', scope: 'subtree', csv: true })
  ok(files.length === 8 && files.some((f) => f.name === '루트 페이지 1/책.csv') && files.some((f) => f.name === '루트 페이지 1/책/책 하나.html'), 'html: 하위 포함 + CSV', files.map((f) => f.name))
  ok(files.find((f) => f.name === '루트 페이지 1.html').text.includes('href="루트%20페이지%201/하위%20%28둘%29.html"') && files.find((f) => f.name.endsWith('손자.html')).text.includes('class="xcrumbs"'), 'html: 상대 링크와 경로 표시')
  fs.writeFileSync(path.join(DIR, 'out-html.zip'), Buffer.from(await zipB64({ format: 'html', scope: 'subtree', csv: false }), 'base64'))
  // 내보낸 HTML을 브라우저로 열어 본다
  const view = await ctx.newPage()
  await view.goto('file:///' + path.join(DIR, 'out-page.html').replace(/\\/g, '/'))
  ok(await view.evaluate(() => document.querySelector('.page-title').textContent === '루트: 페이지/1' && document.querySelector('figure img').naturalWidth === 1 && getComputedStyle(document.querySelector('.callout')).display === 'flex'), 'html: 브라우저에서 열림')
  await view.screenshot({ path: path.join(DIR, 'shot-export-html.png'), fullPage: true })
  await view.close()
  await load({ format: 'offidia/notes', version: 1, title: '빈', home: 'z', pages: [{ id: 'z', title: '빈 페이지', parent: null, blocks: [] }] })
  r = await importPaths([path.join(DIR, 'out-html.zip')])
  d = await doc()
  const X1 = byTitle('루트: 페이지/1'), X2 = byTitle('하위 (둘)'), XD = byTitle('책')
  ok(r && X1 && X2 && XD && X2.parent === X1.id && !!XD.db && X1.icon === '🏠' && d.pages.filter((p) => p.parent === XD.id).length === 3, 'html 왕복: 계층·DB·아이콘', [r, d.pages.map((p) => [p.title, p.parent])])
  if (X1) {
    const t = X1.blocks.map((b) => b.type + (b.indent ? b.indent : ''))
    ok(t.slice(0, 13).join() === 'p,h2,bullet,bullet1,todo,number,toggle,p1,quote,callout,code,divider,image' && X1.blocks.some((b) => b.type === 'page' && b.page === X2.id), 'html 왕복: 블록', t)
    ok(X1.blocks[0].html.includes(`data-page="${X2.id}"`) && X1.blocks[0].html.includes('data-color="red"') && X1.blocks[4].checked === true && X1.blocks[9].icon === '🔥', 'html 왕복: 멘션·색·체크·콜아웃', X1.blocks[0].html)
  }
  const xr = d.pages.find((p) => p.title === '책 하나')
  ok(xr && xr.parent === XD.id && xr.blocks.length === 1 && xr.props && Object.keys(xr.props).length === 4, 'html 왕복: 행 본문·속성(href로 연결)', xr)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- offidia JSON / HTML 합치기 ----------
  await load()
  fs.writeFileSync(path.join(DIR, 'other.json'), JSON.stringify({ ...DOC, title: '다른 문서', assets: { 'img-t1': PNG.replace('AAAAB', 'AAAAC'), 'img-new': PNG } }))
  r = await importPaths([path.join(DIR, 'other.json')])
  d = await doc()
  const ids = d.pages.map((p) => p.id), bids = d.pages.flatMap((p) => p.blocks.map((b) => b.id))
  ok(r && r.pages === 8 && d.pages.length === 16 && new Set(ids).size === 16 && new Set([...ids, ...bids]).size === ids.length + bids.length, 'JSON 합치기: id 충돌 → 새 id', [r, ids])
  const m1 = d.pages[8], m2 = d.pages[9]
  ok(m1.title === '루트: 페이지/1' && m1.id !== 'p1' && m2.parent === m1.id && m1.blocks[0].html.includes(`data-page="${m2.id}"`) && m1.blocks[13].page === m2.id && m1.blocks[14].db === d.pages[11].id && d.pages[12].parent === d.pages[11].id, 'JSON 합치기: 참조(부모·멘션·링크·DB) 다시 잇기', [m1.blocks[0], m1.blocks[13], m1.blocks[14]])
  ok(m1.blocks[12].src === 'asset:img-t1-2' && d.assets['img-t1-2'] && d.assets['img-t1'] === PNG, 'JSON 합치기: 자산 키 충돌', m1.blocks[12])
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  ok((await doc()).pages.length === 8, 'JSON 합치기 실행 취소')
  fs.writeFileSync(path.join(DIR, 'copy.html'), await page.evaluate(() => window.offidia.serialize()))
  r = await importPaths([path.join(DIR, 'copy.html')])
  ok(r && r.pages === 8 && (await doc()).pages.length === 16, 'offidia HTML 파일에서 합치기', r)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  fs.writeFileSync(path.join(DIR, 'tool.py'), 'print(1)\n')
  r = await importPaths([path.join(DIR, 'tool.py')])
  ok(r && r.pages === 0 && r.skipped.length === 1 && (await doc()).pages.length === 8, '지원하지 않는 파일은 건너뜀', r)
  ok(await page.evaluate(() => !!document.querySelector('.modal')) === false, '대화상자 닫힘')

  // ---------- 끌어 놓기 ----------
  const dropped = await page.evaluate(async (b64) => {
    const dt = new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'beta.md', { type: 'text/markdown' }))
    const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })
    document.querySelector('.page').dispatchEvent(ev)
    for (let i = 0; i < 100 && !document.querySelector('.modal'); i++) await new Promise((r) => setTimeout(r, 30))
    for (let i = 0; i < 100 && !/가져오기 완료/.test((document.querySelector('.modal') || {}).textContent || ''); i++) await new Promise((r) => setTimeout(r, 30))
    return (document.querySelector('.modal') || {}).textContent || ''
  }, fs.readFileSync(path.join(FIX, 'beta.md')).toString('base64'))
  ok(/페이지 1개/.test(dropped), '파일 끌어 놓기로 가져오기', dropped)
  await closeModal()
  ok(await page.evaluate(() => document.querySelector('.page-title').textContent) === 'Beta 문서', '가져온 페이지로 이동')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- 내보내기 대화상자 (UI) + 다운로드 ----------
  await load()
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("내보내기")')
  await page.waitForSelector('.modal .x-form')
  await page.selectOption('.modal .x-row:nth-child(1) select', 'md')
  await page.selectOption('.modal .x-row:nth-child(2) select', 'subtree')
  await page.screenshot({ path: path.join(DIR, 'shot-export.png') })
  let [dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
  ok(dl.suggestedFilename() === '루트_ 페이지_1.zip', '대화상자: zip 다운로드', dl.suggestedFilename())
  await dl.saveAs(path.join(DIR, 'dl.zip'))
  let dz = {}
  try { const z = readZip(fs.readFileSync(path.join(DIR, 'dl.zip'))); dz = { bad: z.bad, n: z.names.length } } catch (e) { dz = { err: e.message } }
  ok(dz.bad === null && dz.n === 8, '대화상자: 받은 zip 검증', dz)
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("내보내기")')
  ok(await page.evaluate(() => document.querySelector('.modal .x-row:nth-child(2) select').value) === 'subtree', '대화상자: 마지막 선택 기억')
  await page.selectOption('.modal .x-row:nth-child(1) select', 'html')
  await page.selectOption('.modal .x-row:nth-child(2) select', 'page')
  ;[dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
  ok(dl.suggestedFilename() === '루트 페이지 1.html', '대화상자: HTML 한 파일 다운로드', dl.suggestedFilename())
  const menuText = await page.evaluate(() => { document.querySelector('button[title="더 보기"]').click(); const t = document.querySelector('.menu').textContent; document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return t })
  await page.click('.ws-name')
  const docMenuText = await page.textContent('.doc-menu')
  ok(/Markdown으로 복사/.test(menuText) && !/문서 JSON 복사/.test(docMenuText) && /사본 다운로드/.test(docMenuText), '페이지 메뉴는 Markdown 복사, 문서 메뉴는 사본 다운로드(문서 JSON 복사는 없음)', { menuText, docMenuText })
  await page.keyboard.press('Escape')

  // ---------- 사이드바 페이지 메뉴(오른쪽 클릭) → 그 페이지를 파일로 ----------
  await load(DOC, 'q1') // 지금 페이지는 "다른 최상위", 내보낼 것은 사이드바에서 고른 루트 페이지
  await page.evaluate(() => localStorage.setItem('offidia:export', JSON.stringify({ format: 'md', scope: 'all' })))
  await page.click('.tnode[data-id="p1"] .tt', { button: 'right' })
  ok(await page.isVisible('.menu .item:has-text("내보내기")'), '페이지 메뉴(오른쪽 클릭)에 내보내기')
  await page.click('.menu .item:has-text("내보내기")')
  await page.waitForSelector('.modal .x-form')
  const pmOpts = await page.evaluate(() => [...document.querySelectorAll('.modal .x-row:nth-child(2) option')].map((o) => [o.value, o.textContent]))
  ok(pmOpts.length === 2 && pmOpts[0][0] === 'page' && /루트: 페이지\/1/.test(pmOpts[0][1]) && pmOpts[1][0] === 'subtree' && /7쪽/.test(pmOpts[1][1]), '페이지 메뉴: 범위는 고른 페이지 · 하위 포함만(전체 작업 공간 없음)', pmOpts)
  ok(await page.evaluate(() => document.querySelector('.modal .x-row:nth-child(2) select').value) === 'page', '페이지 메뉴: 기억된 "전체"는 "이 페이지"로')
  await page.selectOption('.modal .x-row:nth-child(2) select', 'subtree')
  ;[dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
  ok(dl.suggestedFilename() === '루트_ 페이지_1.zip', '페이지 메뉴: 고른 페이지 이름의 zip', dl.suggestedFilename())
  await dl.saveAs(path.join(DIR, 'dl-pm.zip'))
  let pmz = {}
  try { const z = readZip(fs.readFileSync(path.join(DIR, 'dl-pm.zip'))); pmz = { bad: z.bad, names: z.names } } catch (e) { pmz = { err: e.message } }
  ok(pmz.bad === null && pmz.names.length === 8 && pmz.names.includes('루트 페이지 1.md') && pmz.names.includes('루트 페이지 1/하위 (둘)/손자.md') && !pmz.names.some((n) => /다른 최상위/.test(n)), '페이지 메뉴: 지금 페이지가 아니라 고른 페이지와 그 하위를 내보냄', pmz)
  ok(await page.evaluate(() => document.querySelector('.page-title').textContent) === '다른 최상위', '페이지 메뉴: 내보내도 지금 페이지는 그대로')
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:export')).scope) === 'all', '페이지 메뉴의 범위가 문서 메뉴의 "전체" 기억을 덮지 않음')
  // ⋯ 단추로 연 메뉴도 같다. HTML 한 파일
  await page.hover('.tnode[data-id="p1"]')
  await page.click('.tnode[data-id="p1"] button[title="페이지 메뉴"]')
  await page.click('.menu .item:has-text("내보내기")')
  await page.waitForSelector('.modal .x-form')
  await page.selectOption('.modal .x-row:nth-child(1) select', 'html')
  ;[dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
  ok(dl.suggestedFilename() === '루트 페이지 1.html', '페이지 메뉴(⋯): HTML 한 파일', dl.suggestedFilename())
  const pmHtml = fs.readFileSync(await dl.path(), 'utf8')
  ok(/<h1 class="page-title">루트: 페이지\/1<\/h1>/.test(pmHtml) && !/다른 최상위/.test(pmHtml), '페이지 메뉴(⋯): 고른 페이지의 HTML')
  // 스크립트 API도 기준 페이지를 받는다
  const apiPm = await exportFiles({ format: 'md', scope: 'page', page: 'p3' })
  ok(apiPm.length === 1 && apiPm[0].name === '손자.md' && /^# 손자/.test(apiPm[0].text), 'API: page로 고른 페이지 내보내기', apiPm)
  const apiBad = await exportFiles({ format: 'md', scope: 'page', page: 'nope' })
  ok(apiBad.length === 1 && apiBad[0].name === '다른 최상위.md', 'API: 없는 page는 지금 페이지로', apiBad.map((f) => f.name))
  // 보기 모드의 페이지 메뉴에도 있다(문서를 바꾸지 않는 항목)
  const mode0 = await page.evaluate(() => window.offidia.status().mode)
  await page.evaluate(() => window.offidia.setMode('view'))
  await page.click('.tnode[data-id="p1"] .tt', { button: 'right' })
  const viewMenu = await page.textContent('.menu')
  ok(/내보내기/.test(viewMenu) && !/삭제/.test(viewMenu), '보기 모드 페이지 메뉴에도 내보내기', viewMenu)
  await page.keyboard.press('Escape')
  if (mode0 === 'edit') await page.evaluate(() => window.offidia.setMode('edit'))
  ok(await page.evaluate(() => window.offidia.status().mode) === mode0, '모드 되돌림', mode0)
  await load()

  // ---------- PDF (인쇄) ----------
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++ } })
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("내보내기")')
  await page.selectOption('.modal .x-row:nth-child(1) select', 'pdf')
  ok(await page.evaluate(() => [...document.querySelectorAll('.modal .x-row')].find((r) => r.textContent.includes('CSV로')).hidden), '대화상자: PDF에서는 CSV 옵션 숨김')
  await page.selectOption('.modal .x-row:nth-child(2) select', 'subtree')
  await page.click('.modal .acts button.primary')
  await page.waitForFunction(() => window.__printed === 1)
  await page.emulateMedia({ media: 'print' })
  const pr = await page.evaluate(() => ({
    arts: document.querySelectorAll('.print-root article.xp').length, cls: document.body.classList.contains('x-printing'),
    app: getComputedStyle(document.getElementById('app')).display, root: getComputedStyle(document.querySelector('.print-root')).display,
    open: document.querySelector('.print-root details').open, title: document.title,
    brk: getComputedStyle(document.querySelectorAll('.print-root article.xp')[1]).breakBefore,
    link: document.querySelector('.print-root a[href^="#x-"]').getAttribute('href'), has: !!document.getElementById('x-p2'),
  }))
  ok(pr.arts === 7 && pr.cls && pr.app === 'none' && pr.root === 'block' && pr.open && pr.brk === 'page' && pr.link === '#x-p2' && pr.has && pr.title === '루트: 페이지/1', 'PDF: 인쇄용 사본(앱 숨김, 하위 페이지 이어 붙임, 쪽 나눔, 토글 펼침)', pr)
  await page.emulateMedia({ media: 'screen' })
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.print-root')).display) === 'none', 'PDF: 화면에서는 사본이 안 보임')
  await page.emulateMedia({ media: null })
  const pdf = await page.pdf({ path: path.join(DIR, 'out.pdf'), format: 'A4' }) // 끝나면 afterprint가 온다
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length
  ok(pdf.length > 5000 && pages >= 7, 'PDF: 실제 PDF 렌더(쪽 수 ≥ 7)', { size: pdf.length, pages })
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  ok(await page.evaluate(() => !document.querySelector('.print-root') && !document.body.classList.contains('x-printing') && /시험 공간/.test(document.title)), 'PDF: 인쇄 뒤 정리')

  // ---------- 링크된 페이지도 함께 ----------
  // 회의록 → 기획서(멘션) · 메모(멘션 + 하위 페이지 블록) · 표에서 링크(표의 칸). 기획서 → 먼 페이지(두 단계라 넣지 않는다)
  const LDOC = { format: 'offidia/notes', version: 1, title: '링크', home: 'a', pages: [
    { id: 'a', title: '회의록', parent: null, blocks: [
      { id: 'a1', type: 'p', html: '참고 <a href="#p/b" data-page="b">기획서</a>, 하위 <a href="#p/c" data-page="c">메모</a>, 외부 <a href="https://example.com">사이트</a>' },
      { id: 'a2', type: 'page', page: 'c' },
      { id: 'a3', type: 'table', rows: [['<a href="#p/k" data-page="k">표 속 링크</a>', '칸']] },
    ] },
    { id: 'b', title: '기획서', parent: null, blocks: [{ id: 'b1', type: 'p', html: '더 멀리 <a href="#p/x" data-page="x">먼 페이지</a>' }] },
    { id: 'c', title: '메모', parent: 'a', blocks: [{ id: 'c1', type: 'p', html: '위로 <a href="#p/a" data-page="a">회의록</a>, 옆 <a href="#p/b" data-page="b">기획서</a>' }] },
    { id: 'k', title: '표에서 링크', parent: 'b', blocks: [] },
    { id: 'x', title: '먼 페이지', parent: null, blocks: [] },
    { id: 'n', title: '혼자', parent: null, blocks: [{ id: 'n1', type: 'p', html: '링크 없음' }] },
  ] }
  await load(LDOC, 'n')
  const lnk = await exportFiles({ format: 'md', scope: 'page', page: 'a', linked: true })
  const lnkMd = (n) => (lnk.find((f) => f.name === n) || {}).text || ''
  ok(lnk.map((f) => f.name).sort().join('|') === '기획서.md|기획서/표에서 링크.md|회의록.md|회의록/메모.md', 'API linked: 한 단계 링크된 페이지만 더함(먼 페이지는 없음)', lnk.map((f) => f.name))
  ok(lnkMd('회의록.md').includes('[기획서](기획서.md)') && lnkMd('회의록.md').includes('[메모](회의록/메모.md)') && lnkMd('회의록.md').includes('[표에서 링크](기획서/표에서%20링크.md)'), 'API linked: 링크가 함께 낸 파일로 이어짐', lnkMd('회의록.md'))
  ok(/더 멀리 먼 페이지/.test(lnkMd('기획서.md')) && !/\]\(/.test(lnkMd('기획서.md')), 'API linked: 두 단계 링크는 글자로', lnkMd('기획서.md'))
  ok((await exportFiles({ format: 'md', scope: 'page', page: 'a' })).map((f) => f.name).join('|') === '회의록.md', 'API: linked 없으면 그 페이지만')
  const lnkHtml = await exportFiles({ format: 'html', scope: 'subtree', page: 'a', linked: true })
  ok(lnkHtml.map((f) => f.name).sort().join('|') === '기획서.html|기획서/표에서 링크.html|회의록.html|회의록/메모.html' && /<a href="기획서.html">기획서<\/a>/.test(lnkHtml.find((f) => f.name === '회의록.html').text), 'API linked: HTML · 하위 포함에서도', lnkHtml.map((f) => f.name))
  // 대화상자: 사이드바 오른쪽 클릭 → 내보내기
  await page.evaluate(() => localStorage.setItem('offidia:export', JSON.stringify({ format: 'md', scope: 'page' })))
  const lk = () => page.evaluate(() => {
    const row = document.querySelector('.modal .x-linked-row'), box = document.querySelector('.modal .x-linked'), inp = row.querySelector('input')
    return { rowHidden: row.hidden, hint: row.querySelector('.x-hint').textContent, checked: inp.checked, disabled: inp.disabled, boxHidden: box.hidden,
      items: [...box.querySelectorAll('.x-linked-item')].map((n) => n.dataset.id + ':' + n.querySelector('.tt').textContent + (n.querySelector('small') ? ':' + n.querySelector('small').textContent : '')) }
  })
  await page.click('.tnode[data-id="a"] .tt', { button: 'right' })
  await page.click('.menu .item:has-text("내보내기")')
  await page.waitForSelector('.modal .x-form')
  let L = await lk()
  ok(!L.rowHidden && L.hint === '+3쪽' && !L.checked && !L.disabled && L.boxHidden && !L.items.length, '링크된 페이지: 꺼 둔 채로는 더해질 쪽 수만', L)
  await page.click('.modal .x-linked-row input')
  L = await lk()
  ok(L.checked && !L.boxHidden && L.items.join('|') === 'b:기획서|c:메모:회의록|k:표에서 링크:기획서', '링크된 페이지: 켜면 함께 나갈 페이지 목록(경로와 함께)', L)
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(DIR, 'shot-export-linked.png') })
  await page.selectOption('.modal .x-row:nth-child(2) select', 'subtree')
  L = await lk()
  ok(L.checked && L.hint === '+2쪽' && L.items.join('|') === 'b:기획서|k:표에서 링크:기획서', '링크된 페이지: 범위를 바꾸면 다시 셈(하위 페이지는 목록에서 빠짐)', L)
  await page.selectOption('.modal .x-row:nth-child(2) select', 'page')
  ;[dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
  ok(dl.suggestedFilename() === '회의록.zip', '링크된 페이지: 여러 파일이라 zip', dl.suggestedFilename())
  let lz = {}
  try { const z = readZip(fs.readFileSync(await dl.path())); lz = { bad: z.bad, names: z.names.slice().sort(), md: z.read('회의록.md').toString('utf8') } } catch (e) { lz = { err: e.message } }
  ok(lz.bad === null && lz.names.join('|') === '기획서.md|기획서/표에서 링크.md|회의록.md|회의록/메모.md' && lz.md.includes('[기획서](기획서.md)'), '링크된 페이지: 받은 zip에 목록의 페이지가 다 있음', lz)
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:export')).linked === true), '링크된 페이지: 선택 기억')
  // 링크가 없는 페이지: 기억된 선택이 켜져 있어도 끄고 막는다
  await page.click('.tnode[data-id="n"] .tt', { button: 'right' })
  await page.click('.menu .item:has-text("내보내기")')
  await page.waitForSelector('.modal .x-form')
  L = await lk()
  ok(!L.rowHidden && L.disabled && !L.checked && L.hint === '없음' && L.boxHidden, '링크된 페이지: 링크가 없으면 "없음"으로 막음', L)
  await page.click('.modal .acts button:not(.primary)')
  await page.waitForTimeout(150)
  // 문서 메뉴의 "전체 작업 공간"에는 이미 다 들어 있다
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("내보내기")')
  await page.waitForSelector('.modal .x-form')
  await page.selectOption('.modal .x-row:nth-child(2) select', 'all')
  L = await lk()
  ok(L.rowHidden && L.boxHidden, '링크된 페이지: 전체 작업 공간에서는 숨김', L)
  await page.click('.modal .acts button:not(.primary)')
  await page.waitForTimeout(150)
  // PDF: 링크된 페이지도 이어 찍고, 링크는 사본 안의 자리로
  await page.evaluate(() => { window.__printed = 0; window.offidia.export({ format: 'pdf', scope: 'page', page: 'a', linked: true }) })
  await page.waitForFunction(() => window.__printed === 1)
  const lpr = await page.evaluate(() => ({ ids: [...document.querySelectorAll('.print-root article.xp')].map((a) => a.id), link: !!document.querySelector('.print-root a[href="#x-b"]'), far: !document.querySelector('.print-root a[href="#x-x"]'), title: document.title }))
  ok(lpr.ids.join('|') === 'x-a|x-b|x-c|x-k' && lpr.link && lpr.far && lpr.title === '회의록', 'PDF linked: 링크된 페이지를 이어 찍음', lpr)
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))

  // ---------- offidia 문서(HTML 파일 하나)로 ----------
  // 회의록 → 기획서(멘션) · 메모(하위 페이지) · 할 일(놓인 데이터베이스, 관계형 → 프로젝트) · 알파(다른 데이터베이스의 행 멘션). 기획서 → 먼 페이지
  const ODOC = { format: 'offidia/notes', version: 1, title: '원본 문서', home: 'n', assets: { 'img-o': PNG }, pages: [
    { id: 'a', title: '회의록', icon: '📝', parent: null, blocks: [
      { id: 'a1', type: 'p', html: '참고 <a href="#p/b" data-page="b">기획서</a>, 행 <a href="#p/r9" data-page="r9">알파</a>' },
      { id: 'a2', type: 'page', page: 'c' },
      { id: 'a3', type: 'database', db: 'db1' },
      { id: 'a4', type: 'image', src: 'asset:img-o' },
    ] },
    { id: 'b', title: '기획서', parent: null, blocks: [{ id: 'b1', type: 'p', html: '더 멀리 <a href="#p/x" data-page="x">먼 페이지</a>' }] },
    { id: 'c', title: '메모', parent: 'a', blocks: [{ id: 'c1', type: 'p', html: '메모 본문' }] },
    { id: 'db1', title: '할 일', parent: 'a', blocks: [], db: { props: [{ id: 'title', name: '이름', type: 'title' }, { id: 'rel', name: '프로젝트', type: 'relation', db: 'db2' }], views: [{ id: 'v1', name: '표', type: 'table' }] } },
    { id: 't1', title: '할 일 하나', parent: 'db1', props: { rel: ['r9'] }, blocks: [] },
    { id: 't2', title: '할 일 둘', parent: 'db1', blocks: [] },
    { id: 'db2', title: '프로젝트', parent: null, blocks: [], db: { props: [{ id: 'title', name: '이름', type: 'title' }, { id: 'st', name: '상태', type: 'select', options: [{ id: 's1', name: '진행', color: 'blue' }] }], views: [{ id: 'v2', name: '표', type: 'table' }] } },
    { id: 'r9', title: '알파', parent: 'db2', props: { st: 's1' }, blocks: [{ id: 'r91', type: 'p', html: '알파 본문' }] },
    { id: 'r8', title: '베타', parent: 'db2', blocks: [] },
    { id: 'x', title: '먼 페이지', parent: null, blocks: [] },
    { id: 'n', title: '혼자', parent: null, blocks: [] },
  ] }
  await load(ODOC, 'n')
  const docFile = async (o, file) => {
    const f = await exportFiles(o)
    if (file) fs.writeFileSync(path.join(DIR, file), f[0].text)
    return f
  }
  const docOf = (html) => { // 내보낸 HTML의 문서 블록
    const m = /<script type="application\/offidia\+json" id="offidia-doc">([\s\S]*?)<\/script>/.exec(html)
    return m ? JSON.parse(m[1]) : null
  }
  let of = await docFile({ format: 'offidia', scope: 'page', page: 'a' })
  let od = docOf(of[0].text)
  ok(of.length === 1 && of[0].name === '회의록.html' && /<html/.test(of[0].text) && /<script[^>]*>[\s\S]*window\.offidia/.test(of[0].text) && od, 'offidia 문서: 앱이 담긴 HTML 파일 하나', of.map((f) => [f.name, f.size]))
  const otitles = (d) => d.pages.map((p) => p.title).sort().join('|')
  ok(od && od.title === '회의록' && od.home === 'a' && otitles(od) === '할 일|할 일 둘|할 일 하나|회의록' && od.docId !== (await doc()).docId, 'offidia 문서: 이 페이지 + 놓인 데이터베이스와 행(새 docId, 첫 페이지)', od && { t: otitles(od), home: od.home })
  const oa = od && od.pages.find((p) => p.id === 'a')
  ok(oa && !oa.blocks.some((b) => b.type === 'page') && /참고 기획서, 행 알파/.test(oa.blocks[0].html) && !/data-page/.test(oa.blocks[0].html) && oa.blocks.some((b) => b.type === 'database' && b.db === 'db1') && od.assets && od.assets['img-o'] === PNG, 'offidia 문서: 담지 않은 페이지 링크는 글자, 하위 페이지 줄은 빠짐, 데이터베이스 · 그림은 그대로', oa && oa.blocks)
  const ot1 = od && od.pages.find((p) => p.id === 't1'), odb1 = od && od.pages.find((p) => p.id === 'db1')
  ok(odb1 && !odb1.db.props.some((x) => x.type === 'relation') && ot1 && Object.values(ot1.props || {}).includes('알파'), 'offidia 문서: 대상을 담지 않은 관계형은 행 제목 글자로', { props: odb1 && odb1.db.props, t1: ot1 && ot1.props })
  // 링크된 페이지도 함께: 다른 데이터베이스의 행은 그 데이터베이스를 자리 표시(속성 · 보기)로 두고 그 행만
  of = await docFile({ format: 'offidia', scope: 'page', page: 'a', linked: true }, 'out-doc.html')
  od = docOf(of[0].text)
  ok(of.length === 1 && od && otitles(od) === '기획서|메모|알파|프로젝트|할 일|할 일 둘|할 일 하나|회의록', 'offidia 문서 linked: 링크된 페이지까지 파일 하나에', od && otitles(od))
  const odb2 = od && od.pages.find((p) => p.id === 'db2'), oa2 = od && od.pages.find((p) => p.id === 'a'), ob = od && od.pages.find((p) => p.id === 'b')
  ok(odb2 && odb2.db && odb2.db.props.length === 2 && !od.pages.some((p) => p.id === 'r8') && od.pages.find((p) => p.id === 'r9').parent === 'db2' && odb1 && od.pages.find((p) => p.id === 'db1').db.props.some((x) => x.type === 'relation'), 'offidia 문서 linked: 행의 데이터베이스는 자리 표시(그 행만), 관계형은 이어짐', odb2)
  ok(oa2 && /data-page="b"/.test(oa2.blocks[0].html) && /data-page="r9"/.test(oa2.blocks[0].html) && oa2.blocks.some((b) => b.type === 'page' && b.page === 'c') && ob && /더 멀리 먼 페이지/.test(ob.blocks[0].html) && !/data-page/.test(ob.blocks[0].html), 'offidia 문서 linked: 함께 담은 페이지로는 멘션 · 하위 페이지가 이어지고, 두 단계는 글자로', oa2 && oa2.blocks[0].html)
  ok((await doc()).pages.length === ODOC.pages.length && (await doc()).title === '원본 문서', 'offidia 문서: 내보내도 이 문서는 그대로')
  // 받은 파일을 브라우저로 열면 offidia 화면 그대로(보기 모드), 담은 페이지만
  const ov = await ctx.newPage()
  const oerr = []
  ov.on('pageerror', (e) => oerr.push(e.message))
  await ov.goto('file:///' + path.join(DIR, 'out-doc.html').replace(/\\/g, '/'))
  await ov.waitForSelector('.page-title')
  await ov.waitForFunction(() => { const i = document.querySelector('.blk[data-id="a4"] img'); return i && i.complete }).catch(() => {})
  const ovs = await ov.evaluate(() => ({ mode: window.offidia.status().mode, title: document.querySelector('.page-title').textContent, side: [...document.querySelectorAll('.tnode .tt')].map((n) => n.textContent),
    mention: !!document.querySelector('.blk a[data-page="b"]'), rows: document.querySelectorAll('.blk[data-id="a3"] .db-tr[data-row]').length,
    img: (document.querySelector('.blk[data-id="a4"] img') || {}).naturalWidth || 0, font: getComputedStyle(document.querySelector('.page-title')).fontFamily, doc: document.title }))
  const mainFont = await page.evaluate(() => getComputedStyle(document.querySelector('.page-title')).fontFamily)
  ok(ovs.mode === 'view' && ovs.title === '회의록' && ovs.doc.includes('회의록') && ovs.mention && ovs.img === 1 && ovs.font === mainFont && !oerr.length, '받은 offidia 문서: 같은 화면 · 보기 모드로 열림', { ovs, oerr })
  ok(ovs.side.includes('기획서') && !ovs.side.includes('혼자') && !ovs.side.includes('먼 페이지') && ovs.rows === 2, '받은 offidia 문서: 담은 페이지만 사이드바에, 데이터베이스 행까지', ovs)
  await ov.screenshot({ path: path.join(DIR, 'shot-export-doc.png') })
  await ov.close()
  // 대화상자: offidia 문서를 고르면 이미지 · CSV 줄은 숨기고, 링크된 페이지 줄은 그대로. 받는 것은 .html 하나
  await page.evaluate(() => localStorage.setItem('offidia:export', JSON.stringify({ format: 'md', scope: 'page', linked: true })))
  await page.click('.tnode[data-id="a"] .tt', { button: 'right' })
  await page.click('.menu .item:has-text("내보내기")')
  await page.waitForSelector('.modal .x-form')
  ok(await page.evaluate(() => document.querySelector('.modal .x-row:nth-child(1) select option').value) === 'offidia', '대화상자: 형식 맨 앞에 offidia 문서')
  await page.selectOption('.modal .x-row:nth-child(1) select', 'offidia')
  const orow = await page.evaluate(() => { const row = (t) => [...document.querySelectorAll('.modal .x-row')].find((r) => r.textContent.includes(t)); return { img: row('이미지 포함').hidden, csv: row('CSV로').hidden, linked: row('링크된 페이지도').hidden, items: document.querySelectorAll('.modal .x-linked-item').length, note: document.querySelector('.modal .x-form > .x-note').textContent } })
  ok(orow.img && orow.csv && !orow.linked && orow.items === 3 && /offidia 파일 하나/.test(orow.note), '대화상자 offidia: 이미지 · CSV 줄 숨김, 링크된 페이지 목록은 그대로', orow)
  ;[dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
  const odl = fs.readFileSync(await dl.path(), 'utf8'), odd = docOf(odl)
  ok(dl.suggestedFilename() === '회의록.html' && odd && otitles(odd) === '기획서|메모|알파|프로젝트|할 일|할 일 둘|할 일 하나|회의록', '대화상자 offidia: zip이 아니라 회의록.html 하나', { name: dl.suggestedFilename(), t: odd && otitles(odd) })
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:export')).format) === 'offidia', '대화상자 offidia: 형식 기억')

  // ---------- 붙여넣기(기존 Markdown 파서) 회귀 ----------
  await load({ format: 'offidia/notes', version: 1, title: 't', home: 'p1', pages: [{ id: 'p1', title: '시험', parent: null, blocks: [{ id: 'b1', type: 'p', html: '' }] }] })
  await page.click('.blk[data-id="b1"] .txt')
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/plain', '# 제목\n줄 하나\n줄 둘 **굵게** <u>글자</u>\n- 목록\n  - 안쪽\n[] 할 일\n```js\nlet a\n```\n| a | b |\n|---|---|\n| 1 | 2 |\n---')
    document.querySelector('.blk[data-id="b1"] .txt').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }))
  })
  await page.waitForTimeout(100)
  d = await doc()
  const pb = d.pages[0].blocks.map((b) => b.type + (b.indent ? b.indent : '') + ':' + (b.html || b.text || ''))
  ok(pb.join('|') === 'h1:제목|p:줄 하나|p:줄 둘 <b>굵게</b> &lt;u&gt;글자&lt;/u&gt;|bullet:목록|bullet1:안쪽|todo:할 일|code:let a|table:|divider:' && JSON.stringify(d.pages[0].blocks.find((b) => b.type === 'table').rows) === JSON.stringify([['a','b'],['1','2']]), '붙여넣기: 줄마다 블록 + 표는 table 블록 하나', pb)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80)
  ok((await doc()).pages[0].blocks.length === 1, '붙여넣기 실행 취소')

  // ---------- 회귀: 입력, 실행 취소, 직렬화 왕복 ----------
  await page.click('.blk[data-id="b1"] .txt')
  await page.keyboard.type('안녕 hello')
  await page.waitForTimeout(1200)
  ok((await doc()).pages[0].blocks[0].html === '안녕 hello', '글 입력')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80)
  ok((await doc()).pages[0].blocks[0].html === '', '입력 실행 취소(입력 전 빈 블록으로 돌아옴)', (await doc()).pages[0].blocks)
  await load()
  const ser = await page.evaluate(() => window.offidia.serialize())
  const before = await page.evaluate(() => JSON.stringify(window.offidia.doc().pages, (k, v) => (k === 'updated' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)))
  ok(ser.includes('id="offidia-doc"') && !ser.includes('class="xdoc print-root"') && !/<body[^>]*x-printing/.test(ser), '직렬화에 인쇄용 사본이 섞이지 않음')
  const back = await page.evaluate((html) => { const m = html.match(/id="offidia-doc">([\s\S]*?)<\/script>/); const okk = window.offidia.loadDoc(m[1]); return okk && JSON.stringify(window.offidia.doc().pages, (k, v) => (k === 'updated' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) }, ser)
  ok(back === before, '직렬화 → loadDoc 왕복')
  await page.click('.tnode:has-text("다른 최상위")')
  ok(await page.evaluate(() => document.querySelector('.page-title').textContent) === '다른 최상위', '페이지 열기')
  ok(errors.length === 0, '콘솔 오류 없음', errors)
  await browser.close()
  console.log(H.fails() ? `\n${H.fails()} FAILED` : '\nALL PASS')
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(2) })
