(() => {
  const E = window.__ev
  const out = []
  const ok = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); out.push((g === w ? 'ok   ' : 'FAIL ') + name + (g === w ? '' : ` got ${g} want ${w}`)) }
  // 테스트 문서
  const today = new Date(), ymd = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
  const doc = { format: 'offidia/notes', version: 1, title: 't', home: 'h', pages: [
    { id: 'h', title: 'home', blocks: [{ id: 'b1', type: 'database', db: 'T' }, { id: 'b2', type: 'database', db: 'P' }] },
    { id: 'P', title: '프로젝트', parent: 'h', blocks: [], db: { props: [{ id: 'title', name: '이름', type: 'title' }], views: [{ id: 'v1', type: 'table' }] } },
    { id: 'p1', title: '알파', parent: 'P', blocks: [], props: {} },
    { id: 'p2', title: '베타', parent: 'P', blocks: [], props: {} },
    { id: 'T', title: '작업', parent: 'h', blocks: [], db: { props: [
      { id: 'title', name: '이름', type: 'title' },
      { id: 'st', name: '상태', type: 'status', options: [{ id: 'o1', name: '시작 전', color: 'default' }, { id: 'o2', name: '진행 중', color: 'blue' }, { id: 'o3', name: '검토', color: 'yellow' }, { id: 'o4', name: '완료', color: 'green' }] },
      { id: 'n', name: '가격', type: 'number' }, { id: 'q', name: '수량', type: 'number' },
      { id: 'd', name: '기간', type: 'date' }, { id: 'ck', name: '끝', type: 'checkbox' },
      { id: 'tg', name: '태그', type: 'multi_select', options: [{ id: 't1', name: 'A', color: 'red' }, { id: 't2', name: 'B', color: 'blue' }] },
      { id: 'f1', name: '합', type: 'formula', expr: 'prop("가격") * prop("수량")' },
      { id: 'f2', name: '글', type: 'formula', expr: 'if(prop("끝"), "완료!", concat(prop("이름"), " / ", format(prop("합"))))' },
      { id: 'f3', name: '마감', type: 'formula', expr: 'dateAdd(dateEnd(prop("기간")), 7, "days")' },
      { id: 'f4', name: '큰가', type: 'formula', expr: 'prop("합") >= 100 and not empty(prop("이름"))' },
      { id: 'f5', name: '순환', type: 'formula', expr: 'prop("순환") + 1' },
    ], views: [{ id: 'v1', type: 'table' }, { id: 'v2', type: 'board', group: 'st' }, { id: 'v3', type: 'calendar', date: 'd' }] } },
    { id: 'r1', title: '하나', parent: 'T', blocks: [], props: { st: 'o1', n: 10, q: 5, d: '2026-12-01/2026-12-05', tg: ['t1', 't2'] } },
    { id: 'r2', title: '둘', parent: 'T', blocks: [], props: { st: 'o4', n: 100, q: 2, d: '2026-12-10', ck: true } },
    { id: 'r3', title: '셋', parent: 'T', blocks: [], props: { st: 'o3', n: 1.5, q: 2, d: '2026-12-03T09:00/2026-12-03T10:30' } },
  ] }
  ok('loadDoc', window.offidia.loadDoc(doc), true)
  E('setMode("edit")')
  const fx = (expr, row = 'r1') => E(`(() => { const dbp = dbPageOf('T'); const f = fxCompile(${JSON.stringify(expr)}); if (f.err) return 'ERR ' + f.err; try { return fxOut(fxEval(f.ast, { row: pageById('${row}'), dbp })) } catch (e) { return 'ERR ' + e.message } })()`)
  ok('arith', fx('1 + 2 * 3 - 4 / 2'), 5)
  ok('pow/unary', fx('-2 ^ 2 + 2 ^ -1'), -3.5)
  ok('float', fx('0.1 + 0.2'), 0.3)
  ok('paren mod', fx('(7 + 3) % 4'), 2)
  ok('prop mult', fx('prop("가격") * prop("수량")'), 50)
  ok('bare name', fx('가격 + 1'), 11)
  ok('concat', fx('"a" + 1 + true'), 'a1true')
  ok('if', fx('if(prop("가격") > 5, "big", "small")'), 'big')
  ok('ternary', fx('prop("가격") > 50 ? "big" : "small"'), 'small')
  ok('ifs', fx('ifs(false, 1, 2 > 1, 2, 3)'), 2)
  ok('and or not', fx('and(true, 1 == 1) && !(false or false) and not false'), true)
  ok('cmp str', fx('"abc" < "abd"'), true)
  ok('length', fx('length("한글abc")'), 5)
  ok('contains', fx('contains(prop("태그"), "B")'), true)
  ok('multi str', fx('prop("태그")'), 'A, B')
  ok('replace', fx('replaceAll("a-b-c", "-", "+")'), 'a+b+c')
  ok('replace1', fx('replace("a-b-c", "-", "+")'), 'a+b-c')
  ok('lower upper', fx('lower("AbC") + upper("x")'), 'abcX')
  ok('round', fx('round(3.14159, 2) + floor(2.9) + ceil(2.1) + abs(-1)'), 9.14)
  ok('min max sum', fx('min(3, 1, 2) + max(3, 1, 2) * 10 + sum(1, 2, 3) * 100'), 631)
  ok('toNumber', fx('toNumber("1,234") + 1'), 1235)
  ok('empty', fx('empty(prop("끝")) and empty("") and not empty("x")'), true)
  ok('status name', fx('prop("상태")'), '시작 전')
  ok('date prop', fx('prop("기간")'), '2026-12-01/2026-12-05')
  ok('dateEnd', fx('dateEnd(prop("기간"))'), '2026-12-05')
  ok('dateAdd', fx('dateAdd(dateStart(prop("기간")), 1, "months")'), '2027-01-01')
  ok('dateAdd clamp', fx('dateAdd(parseDate("2026-01-31"), 1, "months")'), '2026-02-28')
  ok('dateBetween', fx('dateBetween(dateEnd(prop("기간")), dateStart(prop("기간")), "days")'), 4)
  ok('dateBetween months', fx('dateBetween(parseDate("2026-03-15"), parseDate("2026-01-20"), "months")'), 1)
  ok('formatDate', fx('formatDate(prop("기간"), "YYYY/MM/DD dddd")'), '2026/12/01 화요일')
  ok('time date', fx('formatDate(dateEnd(prop("기간")), "HH:mm")', 'r3'), '10:30')
  ok('hours between', fx('dateBetween(dateEnd(prop("기간")), prop("기간"), "minutes")', 'r3'), 90)
  ok('today', fx('formatDate(today())'), ymd(today))
  ok('now >', fx('now() > today() or hour(now()) == 0'), true)
  ok('year', fx('year(prop("기간")) + month(prop("기간")) + date(prop("기간"))'), 2039)
  ok('method', fx('prop("이름").length() + "ab".upper().length()'), 4)
  ok('let', fx('let(total, prop("가격") * prop("수량"), if(total >= 50, total * 2, total))'), 100)
  ok('lets sequential', fx('lets(a, 2, b, a * 3, a + b)'), 8)
  ok('let shadows prop', fx('let(가격, 1, 가격 + 1)'), 2)
  ok('let nested scope', fx('let(x, 1, let(x, 2, x) + x)'), 3)
  ok('map current', fx('map(prop("태그"), upper(current))'), 'A, B')
  ok('map method', fx('prop("태그").map(concat(current, "!"))'), 'A!, B!')
  ok('filter current', fx('filter(prop("태그"), current != "A")'), 'B')
  ok('find some every', fx('find(prop("태그"), current == "B") + format(some(prop("태그"), current == "C")) + format(every(prop("태그"), length(current) == 1))'), 'Bfalsetrue')
  ok('find none', fx('find(prop("태그"), current == "C")'), null)
  ok('sort list', fx('sort(map(prop("태그"), if(current == "A", 2, 1)))'), '1, 2')
  ok('sort by key', fx('sort(prop("태그"), if(current == "A", 2, 1))'), 'B, A')
  ok('flat includes', fx('flat(map(prop("태그"), prop("태그"))).length() + if(includes(prop("태그"), "B"), 10, 0)'), 14)
  ok('err let shape', String(fx('let(1, 2, 3)')).startsWith('ERR'), true)
  ok('err unknown var', String(fx('let(x, 1, y)')).startsWith('ERR'), true)
  ok('rename keeps let var', E(`fxRenameProp('let(가격, 1, 가격 + prop("가격"))', '가격', '단가')`), 'let(가격, 1, 가격 + prop("단가"))')
  ok('err paren', String(fx('(1 + 2')).startsWith('ERR'), true)
  ok('err unknown fn', String(fx('nope(1)')).startsWith('ERR'), true)
  ok('err unknown prop', String(fx('prop("없음")')).startsWith('ERR'), true)
  ok('no proto', String(fx('constructor')).startsWith('ERR'), true)
  ok('no proto call', String(fx('toString()')).startsWith('ERR'), true)
  ok('no proto call2', String(fx('__proto__(1)')).startsWith('ERR'), true)
  ok('div0', fx('1/0'), null)
  // 값 계층
  const V = (rid, pid, fn = 'valText') => E(`${fn}(pageById('${rid}'), propById(dbPageOf('T'), '${pid}'))`)
  ok('f1', V('r1', 'f1'), '50')
  ok('f1 kind', E(`effType(propById(dbPageOf('T'), 'f1'))`), 'number')
  ok('f2', V('r1', 'f2'), '하나 / 50')
  ok('f2 r2', V('r2', 'f2'), '완료!')
  ok('f3 kind', E(`effType(propById(dbPageOf('T'), 'f3'))`), 'date')
  ok('f3', V('r1', 'f3'), '2026년 12월 12일')
  ok('f4 kind', E(`effType(propById(dbPageOf('T'), 'f4'))`), 'checkbox')
  ok('f4 r2', V('r2', 'f4', 'propVal'), true)
  ok('cycle', V('r1', 'f5', 'propVal'), null)
  ok('date range text', V('r1', 'd'), '2026년 12월 1일 → 12월 5일')
  ok('date range same day', V('r3', 'd'), '2026년 12월 3일 09:00 → 10:30')
  ok('valDate', V('r1', 'd', 'valDate'), { start: '2026-12-01', end: '2026-12-05' })
  ok('valNum', V('r1', 'f1', 'valNum'), 50)
  ok('valItems', V('r1', 'tg', 'valItems'), ['A', 'B'])
  // 상태 그룹 (1.3.0 문서 → 자리로 추론)
  ok('groups', E(`propById(dbPageOf('T'), 'st').options.map((o) => o.group)`), ['todo', 'doing', 'doing', 'done'])
  // 필터·정렬
  const rowsOf = (filters, sorts = []) => E(`viewRows(dbPageOf('T'), { filters: ${JSON.stringify(filters)}, sorts: ${JSON.stringify(sorts)}, hidden: [] }).map((r) => r.id)`)
  ok('filter group', rowsOf([{ prop: 'st', op: 'is', value: 'g:doing' }]), ['r3'])
  ok('filter group not', rowsOf([{ prop: 'st', op: 'is_not', value: 'g:done' }]), ['r1', 'r3'])
  ok('filter formula num', rowsOf([{ prop: 'f1', op: 'gt', value: 40 }]), ['r1', 'r2'])
  ok('filter formula check', rowsOf([{ prop: 'f4', op: 'checked', value: '' }]), ['r2'])
  ok('filter date in range', rowsOf([{ prop: 'd', op: 'is', value: '2026-12-03' }]), ['r1', 'r3'])
  ok('filter date after', rowsOf([{ prop: 'd', op: 'after', value: '2026-12-04' }]), ['r1', 'r2'])
  ok('filter formula date', rowsOf([{ prop: 'f3', op: 'before', value: '2026-12-11' }]), ['r3'])
  ok('sort formula', rowsOf([], [{ prop: 'f1', desc: true }]), ['r2', 'r1', 'r3'])
  ok('sort status', rowsOf([], [{ prop: 'st', desc: true }]), ['r2', 'r3', 'r1'])
  ok('formulaCheck err', !!E(`formulaCheck(dbPageOf('T'), 'prop("없음") + 1').error`), true)
  ok('formulaCheck ok', E(`formulaCheck(dbPageOf('T'), 'prop("가격") + 1').sample`), '첫 행: 11')
  ok('formulaCheck let/map', E(`formulaCheck(dbPageOf('T'), 'let(tags, prop("태그"), map(tags, upper(current)))').sample`), '첫 행: A, B')
  ok('formulaCheck unknown var', !!E(`formulaCheck(dbPageOf('T'), 'let(x, 1, y)').error`), true)
  ok('formulaCheck current outside', !!E(`formulaCheck(dbPageOf('T'), 'current + 1').error`), true)
  return out.join('\n')
})()
