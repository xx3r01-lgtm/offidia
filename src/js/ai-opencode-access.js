// ---- OpenCode가 주는 것: MCP 서버 · 스킬 목록과 셸 · 파일 허용 목록 ----------------------------------------------
// 설정 › AI › OpenCode에 보이는 칸과, 승인 카드 없이 실행해도 되는 호출을 가리는 규칙. 부르는 쪽은 ai-opencode.js.
// · MCP 서버와 스킬은 OpenCode에서 고친다. 여기서는 상태만 보인다(설정을 열 때 · 채팅을 보낼 때 · 단추를 누를 때 다시 받는다).
// · 허용 목록은 이 브라우저의 localStorage에만 둔다(offidia:ai-opencode-allow). 한 줄에 하나, 처음에는 비어 있다.
//   명령: 'slackcli', 'git status'처럼 앞에서부터 낱말이 같으면 뒤의 인자와 상관없이 맞는다.
//   폴더: '/' 나 '~/'로 시작한다. 그 안의 파일을 읽고 찾는 호출(cat · head · tail · ls · wc · glob · grep)이 맞고, 허용한 명령의 경로 인자도 이 안이어야 한다.
// · 조금이라도 분명하지 않으면 묻는다: 이어 붙인 명령 · 파이프 · 리디렉션 · 치환 · 와일드카드, '..', 심볼릭 링크, 뒤에서 도는 명령.
const AI_OC_ALLOW_KEY = 'offidia:ai-opencode-allow'
const AI_OC_WAIT = 4000 // 서버가 MCP에 다 붙기를 기다리는 상한. OpenCode는 한동안 쓰지 않으면 연결을 내렸다가 첫 요청에 다시 붙는다
const AI_OC_WAIT_EMPTY = 2000 // 목록이 아직 비어 있을 때
const AI_OC_POLL = 3000 // 설정 창이 떠 있는 동안 붙는 중인 서버의 상태를 다시 받는 간격. OpenCode는 닿지 않는 서버를 30초~1분 뒤에야 실패로 적는다
const AI_OC_SLOW = new Set() // 기다려도 붙지 않던 서버(이름): 다음 채팅부터는 기다리지 않는다
const AI_OC_READERS = ['cat', 'head', 'tail', 'ls', 'wc']
const AI_OC_INFO = { base: '', dir: '', servers: null, skills: null, error: '', busy: false, none: false } // 마지막으로 받은 목록. none: 기다려도 서버가 하나도 없었다
const aiOcInfoChanged = () => window.dispatchEvent(new Event('offidia:ai-opencode'))

// ---- MCP 서버 목록 ----
/** OpenCode의 MCP 서버 [{ name, title, status, error }]. 막 붙는 중이면 조금 기다린다. 실패하면 던진다 */
async function aiOcServers(api, base) {
  if (AI_OC_INFO.base !== base) { Object.assign(AI_OC_INFO, { base, dir: '', servers: null, skills: null, error: '', none: false }); AI_OC_SLOW.clear() }
  const from = Date.now()
  let list
  for (;;) {
    const r = await api('GET', '/api/mcp')
    if (!isObj(r) || !Array.isArray(r.data)) throw aiFail(tt('응답을 읽지 못했습니다'))
    list = r.data.filter((s) => isObj(s) && str(s.name) && !/^offidia_[0-9a-f]{1,4}$/.test(s.name)) // 다른 탭의 offidia는 뺀다
      .map((s) => ({ name: s.name, title: str(s.title), status: str(isObj(s.status) && s.status.status), error: str(isObj(s.status) && s.status.error) }))
    AI_OC_INFO.dir = str(isObj(r.location) && r.location.directory)
    const wait = !list.length ? (AI_OC_INFO.none ? 0 : AI_OC_WAIT_EMPTY) : list.some((s) => s.status === 'pending' && !AI_OC_SLOW.has(s.name)) ? AI_OC_WAIT : 0
    if (Date.now() - from >= wait) break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  for (const s of list) if (s.status === 'pending') AI_OC_SLOW.add(s.name); else AI_OC_SLOW.delete(s.name)
  Object.assign(AI_OC_INFO, { servers: list, error: '', none: !list.length })
  aiOcInfoChanged()
  return list
}
/** 설정 창에 보일 목록을 다시 받는다. retry(새로 고침 단추): 연결하지 못한 서버는 다시 붙어 보게 한다 — OpenCode는 스스로 다시 시도하지 않는다(VPN을 켠 뒤 등). 설정은 바꾸지 않는다 */
async function aiOcRefresh(retry = false) {
  const p = aiProvider('opencode')
  if (!p || AI_OC_INFO.busy) return
  AI_OC_INFO.busy = true; aiOcInfoChanged()
  const api = (method, path) => aiOcApi(p, method, path)
  try {
    const failed = (await aiOcServers(api, p.base)).filter((s) => s.status === 'failed')
    if (retry && failed.length) {
      for (const s of failed) api('POST', `/api/experimental/mcp/${encodeURIComponent(s.name)}/connect`).catch(() => { /* 결과는 목록의 상태로 본다 */ }) // 오래 걸리므로 기다리지 않는다
      await new Promise((resolve) => setTimeout(resolve, 300))
      await aiOcServers(api, p.base)
    }
    const r = await api('GET', '/api/skill')
    if (AI_OC_INFO.base === p.base) AI_OC_INFO.skills = (isObj(r) && Array.isArray(r.data) ? r.data : []).filter((s) => isObj(s) && str(s.id)).map((s) => ({ id: s.id, description: str(s.description).replace(/\s+/g, ' ').trim() }))
  } catch (e) { Object.assign(AI_OC_INFO, { servers: null, skills: null, error: str(e && e.message) || tt('응답을 받지 못했습니다') }) }
  AI_OC_INFO.busy = false; aiOcInfoChanged()
}

// ---- 허용 목록 ----
const aiOcAllowText = () => str(lsGet(AI_OC_ALLOW_KEY, ''))
/** 허용 목록 → { commands: [낱말들], folders: [절대 경로] }. home을 모르면 '~/' 줄은 쓰지 않는다 */
function aiOcAllowList(home) {
  const commands = [], folders = []
  for (const raw of aiOcAllowText().split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (/^(\/|~(\/|$))/.test(line)) {
      const path = line.startsWith('~') ? home && home + line.slice(1) : line
      if (path) folders.push(path.replace(/(.)\/+$/, '$1'))
    } else { const w = aiOcWords(line.replace(/\s+\*$/, '')); if (w && w.length) commands.push(w.map((x) => x.text)) }
  }
  return { commands, folders }
}
/** 셸 명령 → 낱말 [{ text, quoted }]. 셸이 글자 그대로 받는 단순한 명령이 아니면 null */
function aiOcWords(cmd) {
  const out = []
  let word = null
  for (let i = 0; i < cmd.length;) {
    const c = String.fromCodePoint(cmd.codePointAt(i))
    if (c === ' ' || c === '\t') { if (word) out.push(word); word = null; i++; continue }
    const first = !word
    if (first) word = { text: '', quoted: false }
    if (c === "'" || c === '"') {
      const end = cmd.indexOf(c, i + 1), s = cmd.slice(i + 1, end)
      if (end < 0 || /[\r\n]/.test(s) || (c === '"' && /[$`\\!]/.test(s))) return null
      word.text += s; word.quoted = true; i = end + 1
      continue
    }
    if (c === '~' ? !(first && /^~(\/|\s|$)/.test(cmd.slice(i))) : c === '=' ? first : !/[\p{L}\p{N}_./:@,+%-]/u.test(c)) return null
    word.text += c; i += c.length
  }
  if (word) out.push(word)
  return out
}
/** path(절대 경로)가 허용한 폴더 안에 정말 있는지. 폴더부터 한 단계씩 목록을 받아 본다: OpenCode는 심볼릭 링크를 목록에서 빼므로 링크로 빠져나가지 못한다 */
async function aiOcInside(run, path, folders) {
  const p = path.replace(/(.)\/$/, '$1')
  if (!p.startsWith('/') || p.slice(1).split('/').some((s) => s === '..' || s === '.' || (!s && p !== '/'))) return false
  for (const f of folders) {
    if (p === f) return true
    const root = f === '/' ? '/' : f + '/'
    if (!p.startsWith(root)) continue
    const parts = p.slice(root.length).split('/')
    let at = f, ok = true
    for (let i = 0; ok && i < parts.length; i++) {
      const r = await aiOcApi(run.p, 'GET', '/api/fs/list?path=' + encodeURIComponent(at), undefined, { signal: run.ctl.signal }).catch(() => null)
      const e = r && Array.isArray(r.data) ? r.data.find((x) => isObj(x) && str(x.path).replace(/\/$/, '').split('/').pop() === parts[i]) : null
      ok = !!e && (e.type === 'directory' || (e.type === 'file' && i === parts.length - 1))
      at = (at === '/' ? '' : at) + '/' + parts[i]
    }
    if (ok) return true
  }
  return false
}
/** 묻지 않고 실행해도 되는 호출인지. 모르는 도구 · 인자는 모두 묻는다 */
async function aiOcAllowed(run, name, input) {
  const dir = AI_OC_INFO.base === run.p.base ? AI_OC_INFO.dir : '', home = (/^(\/(?:Users|home)\/[^/]+|\/root)(?=\/|$)/.exec(dir) || [''])[0]
  const { commands, folders } = aiOcAllowList(home)
  if ((!commands.length && !folders.length) || !dir.startsWith('/')) return false
  const only = (...keys) => Object.keys(input).every((k) => keys.includes(k))
  const inside = (p, cwd) => aiOcInside(run, p.startsWith('/') ? p : p === '~' || p.startsWith('~/') ? (home ? home + p.slice(1) : '') : p === '.' ? cwd : cwd + '/' + p.replace(/^\.\//, ''), folders)
  if (name === 'glob' || name === 'grep') {
    if (!only('pattern', 'path', 'include', 'limit')) return false
    const globs = [name === 'glob' ? str(input.pattern) : '', str(input.include)]
    return !globs.some((g) => /^[/~]|\.\./.test(g)) && !/^~/.test(str(input.path)) && inside(str(input.path) || dir, dir)
  }
  if (name !== 'shell' || !only('command', 'workdir', 'description', 'timeout')) return false
  const cwd = str(input.workdir) || dir, words = aiOcWords(str(input.command))
  if (!words || !words.length || !cwd.startsWith('/') || words[0].quoted) return false
  if (cwd !== dir && !await inside(cwd, dir)) return false
  const cmd = commands.filter((c) => c.length <= words.length && c.every((t, i) => t === words[i].text)).sort((a, b) => b.length - a.length)[0]
  let paths
  if (cmd) {
    const rest = words.slice(cmd.length)
    if (rest.some((w) => w.text.includes('/') && /^[-@]|[:=]/.test(w.text))) return false // --file=/x · @/x · 주소: 어디를 가리키는지 모른다
    paths = rest.filter((w) => w.text.includes('/') || /^~|^\.\.?$/.test(w.text))
  } else {
    if (!AI_OC_READERS.includes(words[0].text)) return false
    const rest = words.slice(1), opt = (w) => /^-[A-Za-z]{1,4}$/.test(w.text) && !(words[0].text === 'tail' && /f/i.test(w.text))
    paths = rest.filter((w, i) => !opt(w) && !(/^\d+$/.test(w.text) && i > 0 && /^-[nc]$/.test(rest[i - 1].text)))
    if (!paths.length) { if (words[0].text !== 'ls') return false; paths = [{ text: cwd, quoted: false }] }
  }
  for (const w of paths) if ((w.quoted && w.text.startsWith('~')) || !w.text || w.text.startsWith('-') || !await inside(w.text, cwd)) return false
  return true
}

// ---- 설정 창 ----
const aiOcStatusText = (s) => ({ connected: tt('연결됨'), pending: tt('연결하는 중…'), disabled: tt('꺼짐', null, 'mcp'), failed: tt('연결하지 못함'), needs_auth: tt('OpenCode에서 로그인 필요') }[s] || s)
/** 설정 › AI › OpenCode의 읽기 전용 목록과 허용 목록 칸 → { servers, skills, allow, refresh, brief, wake(), dispose() }. brief: MCP 분류에 보일 한 줄 */
function aiOcPanel() {
  const servers = h('div', { class: 'oc-servers' }), skills = h('div', { class: 'oc-skills' }), brief = h('span', { class: 'oc-brief' })
  const button = () => h('button', { type: 'button', class: 'xb st-btn oc-refresh', onclick: () => { void aiOcRefresh(true) } }, tt('새로 고침'))
  const refresh = button(), refresh2 = button()
  const area = h('textarea', { class: 'st-in oc-allow', rows: 4, spellcheck: 'false', autocomplete: 'off', placeholder: 'slackcli search\ngit status\n~/work/wiki', 'aria-label': tt('허용 목록') })
  area.value = aiOcAllowText()
  area.addEventListener('input', () => lsSet(AI_OC_ALLOW_KEY, area.value.trim() ? area.value : null))
  const allow = h('div', null, tt('한 줄에 하나씩, 명령이나 폴더를 적으면 묻지 않고 실행합니다. 명령은 앞부분이 같으면 뒤의 인자와 상관없이 맞습니다. 폴더는 / 나 ~/ 로 시작하고, 그 안의 파일을 읽고 찾는 것만 묻지 않습니다. 이어 붙인 명령이나 분명하지 않은 것은 늘 묻습니다.'), area)
  const row = (name, desc, badge) => h('div', { class: 'mcp-tool' }, h('span', { class: 'mcp-tool-t' }, h('span', { class: 'mcp-tool-n' }, name), desc ? h('span', { class: 'mcp-tool-d', title: desc }, desc) : null), badge)
  let timer = 0
  const paint = () => {
    const p = aiProvider('opencode'), I = AI_OC_INFO, mine = p && I.base === p.base
    clearTimeout(timer) // 붙는 중인 서버가 있으면 결과가 나올 때까지 조용히 다시 받는다(받으면 다시 그린다)
    if (mine && !I.busy && (I.servers || []).some((s) => s.status === 'pending')) timer = setTimeout(() => { aiOcServers((m, path) => aiOcApi(p, m, path), p.base).catch(() => { void aiOcRefresh() }) }, AI_OC_POLL)
    const none = !p ? tt('서버 주소를 넣으면 목록을 보입니다.') : I.busy ? tt('확인하는 중…') : mine && I.error ? I.error : ''
    for (const b of [refresh, refresh2]) b.disabled = !p || I.busy
    const list = mine ? I.servers : null, sk = mine ? I.skills : null
    const word = (s) => aiOcStatusText(s.status)
    servers.replaceChildren(tt('OpenCode에서 켜고 끕니다. 여기서는 상태만 보입니다.'), ...(list && list.length
      ? [h('div', { class: 'mcp-tools' }, list.map((s) => row(s.title && s.title !== s.name ? `${s.title} (${s.name})` : s.name, s.error, h('span', { class: 'mcp-badge' + (s.status === 'connected' ? ' ro' : /^(failed|needs_auth)$/.test(s.status) ? ' danger' : ''), dataset: { status: s.status } }, word(s)))))]
      : [h('div', { class: 'oc-none' }, none || (list ? tt('OpenCode에 설정한 MCP 서버가 없습니다.') : ''))]))
    skills.replaceChildren(tt('AI가 대화마다 처음 불러올 때 묻습니다.'), ...(sk && sk.length ? [h('div', { class: 'mcp-tools' }, sk.map((s) => row(s.id, s.description)))] : [h('div', { class: 'oc-none' }, none || (sk ? tt('OpenCode에 스킬이 없습니다.') : ''))]))
    brief.textContent = list && list.length ? list.map((s) => `${s.name}: ${word(s)}`).join(' · ') : none || (list ? tt('OpenCode에 설정한 MCP 서버가 없습니다.') : '')
  }
  window.addEventListener('offidia:ai-opencode', paint)
  window.addEventListener('offidia:ai-settings', paint)
  paint()
  let woke = false
  return { servers, skills, allow, refresh, refresh2, brief,
    wake: () => { if (woke || !aiProvider('opencode')) return; woke = true; void aiOcRefresh() },
    dispose: () => { clearTimeout(timer); window.removeEventListener('offidia:ai-opencode', paint); window.removeEventListener('offidia:ai-settings', paint) } }
}
