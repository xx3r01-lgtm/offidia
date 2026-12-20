// ---- 테마: 시스템 / 라이트 / 다크 (Ctrl+Shift+L) ------------------------------------
// CSS는 @media (prefers-color-scheme: dark) 규칙으로 쓰여 있다. 스타일시트의 그 미디어 조건을 실행 중에
// 바꿔 끼워 강제로 켜거나 끈다(새로 추가되는 같은 꼴의 규칙도 함께 따라온다). 모든 조건에 screen을 붙여
// 인쇄는 언제나 라이트. 설정은 이 브라우저(localStorage)에 두고 파일은 건드리지 않는다.
const THEME_KEY = 'offidia:theme'
const THEME_LABEL = { system: tt('시스템 설정'), light: tt('라이트'), dark: tt('다크') }
const themeRules = [] // [CSSMediaRule, 원래 조건]
const getTheme = () => { const t = lsGet(THEME_KEY, 'system'); return THEME_LABEL[t] ? t : 'system' }
const isDark = () => { const t = getTheme(); return t === 'dark' || (t === 'system' && !!window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) }
function themedQuery(orig, theme) {
  let q = orig
  if (theme !== 'system') q = q.replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (m, v) => (v.toLowerCase() === theme ? '(min-width:0px)' : '(max-width:0px)'))
  return q.split(',').map((s) => { s = s.trim(); return /^(only\s+|not\s+)?(screen|print|all)\b/i.test(s) ? s : 'screen and ' + s }).join(', ')
}
function applyTheme() {
  const theme = getTheme()
  const known = new Set(themeRules.map((x) => x[0]))
  const walk = (rules) => {
    for (const r of rules) {
      if (typeof CSSMediaRule !== 'undefined' && r instanceof CSSMediaRule && !known.has(r) && /prefers-color-scheme/i.test(r.media.mediaText)) themeRules.push([r, r.media.mediaText])
      if (r.cssRules && r.cssRules.length) walk(r.cssRules)
    }
  }
  for (const sheet of Array.from(document.styleSheets)) { try { walk(sheet.cssRules) } catch { /* 다른 출처의 시트 */ } }
  for (const [r, orig] of themeRules) { try { r.media.mediaText = themedQuery(orig, theme) } catch { /* 그대로 둔다 */ } }
  document.documentElement.dataset.theme = theme === 'system' ? (isDark() ? 'dark' : 'light') : theme
  document.documentElement.dataset.themeMode = theme
}
function setTheme(t) {
  lsSet(THEME_KEY, t === 'system' || !THEME_LABEL[t] ? null : t)
  moTurn(applyTheme) // 누른 자리에서 새 테마가 원으로 번진다(움직임 줄이기면 바로)
}
function toggleTheme() {
  const t = isDark() ? 'light' : 'dark'
  setTheme(t)
  toast(tt('{theme} 모드', { theme: THEME_LABEL[t] }), 1400)
}
