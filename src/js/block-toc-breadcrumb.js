// ---- 목차 · 이동 경로 ----------------------------------------------------------------
function tocEntries(list = curPage().blocks) {
  return list.filter((b) => isHeading(b.type)).map((b) => ({ id: b.id, level: +b.type[1], text: htmlToText(b.html).trim(), dir: blockTextDir(b) })).filter((e) => e.text)
}
defineBlock('toc', {
  live: true,
  sig: () => JSON.stringify(tocEntries()),
  render(b, el) {
    const list = tocEntries(), top = Math.min(3, ...list.map((e) => e.level))
    el.dataset.sig = JSON.stringify(list)
    el.append(h('nav', { class: 'body toc', 'data-norubber': '', 'aria-label': tt('목차') }, list.length
      ? list.map((e) => h('a', { class: 'toc-i', href: '#', dir: e.dir, style: `--lv:${e.level - top}`, onclick: (ev) => { ev.preventDefault(); scrollToBlock(e.id) } }, e.text))
      : h('div', { class: 'toc-empty' }, tt('제목 블록을 추가하면 여기에 목차가 생깁니다'))))
  },
  md(b, pad, list) { const es = tocEntries(list), top = Math.min(3, ...es.map((e) => e.level)); return es.length ? es.map((e) => '  '.repeat(e.level - top) + '- ' + e.text).join('\n') : null },
  html(b, list) { return tocEntries(list).map((e) => `<p${e.dir === 'rtl' ? ' dir="rtl"' : ''}>${'&nbsp;'.repeat((e.level - 1) * 4)}${escapeHtml(e.text)}</p>`).join('') },
  slash: [{ t: 'toc', label: tt('목차'), hint: tt('이 페이지의 제목들로 가는 링크'), icon: '☰', kw: 'toc table of contents outline 목차 차례 개요', make: () => [newBlock('toc'), newBlock('p')] }],
})
const crumbTrail = (p = curPage()) => [...ancestors(p), p]
const crumbText = (q) => `${iconText(q.icon, q.db ? '🗂️' : '📄')} ${q.title || tt('제목 없음')}` // 글자만 쓰는 곳(sig · html)
defineBlock('breadcrumb', {
  live: true,
  sig: () => crumbTrail().map((q) => q.id + '\n' + str(q.icon) + '\n' + crumbText(q)).join('\n'),
  render(b, el) {
    const trail = crumbTrail()
    el.dataset.sig = BLOCK_DEFS.breadcrumb.sig()
    el.append(h('nav', { class: 'body bcrumb', 'data-norubber': '', 'aria-label': tt('이동 경로') }, trail.flatMap((q, i) => [
      i ? h('span', { class: 'sep' }, '/') : null,
      h('a', { href: '#p/' + q.id, class: i === trail.length - 1 ? 'cur' : null, title: q.title || tt('제목 없음') }, pageIcon(q), ' ', q.title || tt('제목 없음'))])))
  },
  md: () => crumbTrail().map((q) => `[${q.title || tt('제목 없음')}](#p/${q.id})`).join(' / '),
  html: () => `<p>${crumbTrail().map((q) => escapeHtml(crumbText(q))).join(' / ')}</p>`,
  slash: [{ t: 'breadcrumb', label: tt('이동 경로'), hint: tt('이 페이지의 상위 페이지 경로'), icon: '⋯/', kw: 'breadcrumb path 이동 경로 상위 브레드크럼 위치', make: () => [newBlock('breadcrumb'), newBlock('p')] }],
})

