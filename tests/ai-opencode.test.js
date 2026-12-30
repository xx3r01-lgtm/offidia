// AI 프로바이더 OpenCode: `opencode serve`의 세션으로 채팅하고, offidia 도구는 클라이언트 MCP(WebSocket)로 붙인다.
// 가짜 서버(이 컴퓨터의 임시 포트)가 HTTP · 이벤트(SSE)를, routeWebSocket이 MCP 연결을 흉내 낸다. 모양은 OpenCode 2.6.7에서 받은 것을 따랐다.
const http = require('http')
const H = require('./lib/harness'), { ok, eq } = H
const PW = 'oc-secret', AUTH = 'Basic ' + Buffer.from('opencode:' + PW).toString('base64')
const LS = 'offidia:ai-providers'
const NATIVE = ['shell', 'glob', 'grep', 'webfetch', 'websearch', 'external_directory'].map((action) => ({ action, resource: '*', effect: 'ask' }))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(20)) if (await f()) return true; return false }
;(async () => {
  // ---- 가짜 OpenCode ----
  const seen = [] // { method, path, auth, body }
  let agents = [], files = {}, // 에이전트 권한 · /api/fs/list가 돌려줄 폴더(경로 → 이름들, 폴더는 '/'로 끝난다)
    servers = [], saved = [], // OpenCode의 MCP 서버 · '항상 허용'으로 저장한 권한
    events = null, mcp = null, wsUrl = '', ses = 0, rpc = 100, script = async () => {}
  const waiting = new Map() // JSON-RPC id → resolve
  const emit = (type, data) => events && events.write(`data: ${JSON.stringify({ id: 'evt_1', type, data })}\n\n`)
  const cap = (tools, input) => ({ tools, input, output: ['text'] })
  const MODELS = [{ providerID: 'acme', id: 'chat/pro', capabilities: cap(true, ['text', 'image']) }, { providerID: 'acme', id: 'plain', capabilities: cap(false, ['text']) }]
  /** 모델이 한 단계에 도구들을 부른 것처럼 → 받은 결과들 */
  const callTools = (sid, list) => {
    const got = Promise.all(list.map(([name, args, from = sid]) => new Promise((resolve) => {
      const id = rpc++
      waiting.set(id, resolve)
      mcp.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args, _meta: { 'ai.opencode/sessionID': from } } }))
    })))
    emit('session.step.streamed', { sessionID: sid })
    return got
  }
  const say = (sid, parts, msg = 'msg_a') => { for (const delta of parts) emit('session.text.delta', { sessionID: sid, assistantMessageID: msg, ordinal: 0, delta }) }
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (d) => { raw += d })
    req.on('end', () => {
      const url = new URL(req.url, 'http://x'), path = url.pathname
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-opencode-ticket', 'access-control-allow-methods': '*' }
      const json = (status, body) => { res.writeHead(status, { ...cors, 'content-type': 'application/json' }); res.end(body === undefined ? undefined : JSON.stringify(body)) }
      if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'access-control-allow-methods': 'GET, POST, PUT, DELETE' }); return res.end() }
      const body = raw ? JSON.parse(raw) : null
      seen.push({ method: req.method, path, auth: req.headers.authorization || '', body, ticket: req.headers['x-opencode-ticket'] })
      if (req.headers.authorization !== AUTH) return json(401, { _tag: 'UnauthorizedError', message: 'Authentication required' })
      if (path === '/api/model') return json(200, { data: MODELS })
      if (path === '/api/model/default') return json(200, { data: MODELS[0] })
      if (path === '/api/mcp') { const s = typeof servers === 'function' ? servers() : servers; return s ? json(200, { location: { directory: '/Users/me/work' }, data: s }) : json(500, {}) }
      if (path === '/api/agent') return json(200, { data: agents })
      if (path === '/api/fs/list') { const l = files[url.searchParams.get('path')]; return l ? json(200, { data: l.map((n) => ({ path: '../x/' + n, type: n.endsWith('/') ? 'directory' : 'file' })) }) : json(404, {}) }
      if (path === '/api/skill') return json(200, { data: [{ id: 'catch-up', name: 'Catch up', description: 'Summarize recent work', path: '/s/catch-up/SKILL.md', content: '# x' }] })
      if (path === '/api/permission/saved') return json(200, { data: saved })
      if (path === '/api/event') { res.writeHead(200, { ...cors, 'content-type': 'text/event-stream' }); events = res; return emit('server.connected', {}) }
      if (path === '/api/experimental/client-mcp/token') return json(200, { data: { ticket: 't/1', expires_in: 60 } })
      if (path === '/api/session') return json(200, { data: { id: 'ses_' + ++ses } })
      if (path.endsWith('/prompt')) { json(200, { data: {} }); const sid = path.split('/')[3]; emit('session.step.started', { sessionID: sid }); return void script(sid, body) }
      return json(204)
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const BASE = 'http://127.0.0.1:' + server.address().port
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_|status of (401|500)/ })
  let listed = null
  await page.routeWebSocket(/client-mcp/, (ws) => {
    mcp = ws; wsUrl = ws.url()
    ws.onMessage((t) => {
      const m = JSON.parse(t)
      if (m.id === 0) ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
      else if (m.id === 1) listed = m.result.tools
      else if (waiting.has(m.id)) { waiting.get(m.id)(m.result); waiting.delete(m.id) }
    })
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25' } }))
  })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const sec = '.ai-prov[data-provider="opencode"]'
  const verify = async () => {
    await page.click(`${sec} .ai-verify`)
    await page.waitForFunction((s) => /연결됨|연결하지|HTTP|암호가/.test(document.querySelector(s + ' .ai-msg').textContent), sec)
    return page.locator(`${sec} .ai-msg`).textContent()
  }

  // ---- 설정 ----
  await page.click('.ws-actions .ws-settings'); await page.waitForSelector('.modal.st')
  await page.click('.st-item[data-page="ai"]'); await page.waitForSelector(sec + ' .ai-base')
  await page.click(`${sec} .ai-preset`)
  eq('preset: default port, no /v1 added', await page.inputValue(`${sec} .ai-base`), 'http://localhost:4096')
  await page.fill(`${sec} .ai-base`, BASE + '/')
  await page.fill(`${sec} .ai-key`, 'wrong')
  ok(/암호가 맞지 않습니다/.test(await verify()), 'verify: wrong password')
  await page.fill(`${sec} .ai-key`, PW)
  const msg = await verify()
  ok(/모델 2개 \(도구를 쓰는 모델 1개\)/.test(msg), 'verify: models and tool support counted', msg)
  eq('verify: server default model filled in', await page.inputValue(`${sec} .ai-model`), 'acme/chat/pro')
  eq('models: tool and image support from the server', await ev(`['acme/chat/pro', 'acme/plain'].map((m) => [aiToolSupport('opencode', m).tools, aiVisionSupport('opencode', m)])`), [['yes', 'yes'], ['no', 'no']])
  eq('models: no probe button', await page.locator(`${sec} .ai-probe`).count(), 0)
  await page.selectOption('.ai-active', 'opencode')
  await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' })
  eq('saved settings', await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), LS), { opencode: { base: BASE, key: PW, model: 'acme/chat/pro' }, active: 'opencode' })

  // ---- 채팅 ----
  await page.click('.ai-fab'); await page.waitForSelector('.ai-panel')
  const send = async (q) => { await page.fill('.ai-input', q); await page.keyboard.press('Enter') }
  const idle = () => until(() => ev('!AC.busy'), 8000)
  const last = () => ev('AC.chat.messages[AC.chat.messages.length - 1]')
  const reqs = (m, re) => seen.filter((r) => r.method === m && re.test(r.path))
  const removed = (n) => until(() => reqs('DELETE', new RegExp(`/ses_${n}$`)).length === 1)
  const pre = await ev('AI_OC_NAME')

  // 도구: 읽기 둘을 한꺼번에 → 바꾸기(허용 묻기) → 답
  let results = null, made = null, foreign = null
  script = async (sid) => {
    say(sid, ['살펴볼게요'])
    ;[foreign] = await callTools(sid, [[pre + '_x', {}, 'ses_other']])
    results = await callTools(sid, [['list_pages', {}], ['list_pages', {}]])
    emit('session.step.started', { sessionID: sid })
    ;[made] = await callTools(sid, [['create_page', { title: 'OC 페이지', markdown: '- 하나' }]])
    emit('session.text.delta', { sessionID: 'ses_other', assistantMessageID: 'm', ordinal: 0, delta: '남의 글' })
    say(sid, ['만들었', '습니다'], 'msg_b')
    emit('session.execution.succeeded', { sessionID: sid })
  }
  await send('페이지 만들어 줘')
  await page.waitForSelector('.ai-ask', { timeout: 8000 })
  ok(!made, 'write tool: server waits while the approval card is shown')
  await page.click('.ai-ask .ai-ask-b.primary')
  ok(await idle(), 'chat: finished')
  const msgs = await ev(`AC.chat.messages.map((m) => [m.role, m.content.slice(0, 12), (m.tool_calls || []).map((c) => c.function.name).join()])`)
  eq('chat: steps', msgs.filter((m) => m[0] !== 'tool'), [['user', '페이지 만들어 줘', ''], ['assistant', '살펴볼게요', 'list_pages,list_pages'], ['assistant', '', 'create_page'], ['assistant', '만들었습니다', '']])
  ok(results.length === 2 && results.every((r) => JSON.parse(r.content[0].text).ok !== false), 'read tools: both answered', results)
  ok(JSON.parse(made.content[0].text).ok === true && await ev(`S.doc.pages.some((p) => p.title === 'OC 페이지')`), 'write tool: page created and result returned', made)
  ok(foreign.isError, 'tool call from another session refused', foreign)
  ok(new URL(wsUrl).searchParams.get('ticket') === 't/1' && new URL(wsUrl).searchParams.get('name') === pre && reqs('POST', /token$/)[0].ticket === '1', 'mcp: opened with a ticket', wsUrl)
  ok(listed.length > 20 && listed.every((t) => (pre + '_' + t.name).length <= 64 && t.inputSchema.type === 'object'), 'mcp: offidia tools listed', listed.length)
  const s1 = reqs('POST', /\/session$/)[0].body
  eq('session: model split at the first slash', s1.model, { providerID: 'acme', id: 'chat/pro' })
  eq('session: offidia tools allowed, skills and shell ask, the rest denied', s1.permissions, [{ action: '*', resource: '*', effect: 'deny' }, { action: 'skill', resource: '*', effect: 'ask' }, ...NATIVE, { action: pre + '_*', resource: '*', effect: 'allow' }])
  ok(/AI assistant built into offidia/.test(reqs('PUT', /instructions\/entries\/offidia$/)[0].body.value), 'session: system prompt sent as instructions')
  eq('session: first question sent as is', reqs('POST', /prompt$/)[0].body, { text: '페이지 만들어 줘' })
  ok(await removed(1), 'session: deleted when done')

  // 다음 질문: 새 세션에 지난 대화를 싣는다. 메시지가 바뀌면 줄을 띄운다
  script = async (sid) => { say(sid, ['하나'], 'm1'); say(sid, ['둘'], 'm2'); emit('session.execution.succeeded', { sessionID: sid }) }
  await send('또?'); await idle()
  eq('second question: text of two messages kept apart', (await last()).content, '하나\n\n둘')
  const p2 = reqs('POST', /prompt$/)[1].body.text
  ok(/<conversation>[\s\S]*User: 페이지 만들어 줘[\s\S]*create_page[\s\S]*만들었습니다[\s\S]*<\/conversation>[\s\S]*또\?$/.test(p2), 'second question: earlier chat included', p2.slice(0, 300))

  // 오류
  script = async (sid) => emit('session.execution.failed', { sessionID: sid, error: { type: 'provider', message: 'Free usage limit reached' } })
  await send('오류'); await idle()
  eq('error: message shown', (await last()).error, 'Free usage limit reached')

  // 거부 → 남은 세션을 닫는다
  script = async (sid) => { await callTools(sid, [['create_page', { title: '안 됨' }]]) }
  await send('거부할 것'); await page.waitForSelector('.ai-ask')
  await page.locator('.ai-ask .ai-ask-b', { hasText: '거부' }).click(); await idle()
  ok(await removed(4) && await ev('AI_OC_RUNS.size') === 0, 'deny: waiting session closed')

  // OpenCode의 MCP 서버: permission.asked → 승인 카드 → 허용하면 OpenCode가 실행하고 결과를 받아 적는다
  let per = 0
  const replies = (id) => reqs('POST', new RegExp(`/permission/${id}/reply$`)).map((r) => r.body)
  const askMcp = (sid, action, input) => { const n = ++per; emit('permission.asked', { id: 'per_' + n, sessionID: sid, action, resources: ['*'], metadata: input && { input }, source: { type: 'tool', messageID: 'm', id: 'toolu_' + n } }); return n }
  const fin = (sid, n, x) => emit('session.tool.' + (x.error ? 'failed' : 'success'), { sessionID: sid, id: 'toolu_' + n, executed: false, ...x })
  const answered = (n) => until(() => replies('per_' + n).length === 1, 8000)
  servers = [{ name: 'atlassian', status: { status: 'connected' } }, { name: 'my wiki', status: { status: 'failed' } }, { name: 'offidia_ab12', status: { status: 'connected' } }]
  saved = [{ id: 'psv_1', action: 'atlassian_addComment', resource: '*' }, { id: 'psv_2', action: 'skill', resource: 'deploy' }]
  agents = [{ id: 'build', mode: 'primary', permissions: [{ action: '*', resource: '*', effect: 'allow' }, { action: 'shell', resource: 'rm *', effect: 'deny' }] }, { id: 'title', mode: 'primary', permissions: [{ action: '*', resource: '*', effect: 'deny' }] }]
  let early = null
  script = async (sid) => {
    const n = askMcp(sid, 'atlassian_getJiraIssue', { key: 'AB-1' })
    emit('session.step.streamed', { sessionID: sid })
    await page.waitForSelector('.ai-ask.mcp'); early = replies('per_' + n).length
    await answered(n)
    fin(sid, n, { content: [{ type: 'text', text: '이슈 제목' }] })
    say(sid, ['끝'], 'm9'); emit('session.execution.succeeded', { sessionID: sid })
  }
  seen.length = 0
  await send('지라'); await page.waitForSelector('.ai-ask.mcp', { timeout: 8000 })
  const card = await page.locator('.ai-ask.mcp').textContent()
  ok(/atlassian_getJiraIssue/.test(card) && /"key": "AB-1"/.test(card), 'mcp: card shows the tool and its arguments', card)
  await sleep(100); eq('mcp: nothing approved before the click', [early, replies('per_1').length], [0, 0])
  await page.click('.ai-ask .ai-ask-b.primary'); await idle()
  eq('mcp: allowed once', replies('per_1'), [{ decision: 'once' }])
  const tm = await ev(`AC.chat.messages.filter((m) => m.role === 'tool').pop()`)
  ok(tm.status === 'done' && /이슈 제목/.test(tm.content) && (await last()).content === '끝', 'mcp: result kept in the chat and the answer continues', tm)
  eq('mcp: rules ask per server, keep OpenCode denials, block saved approvals, skip other tabs', reqs('POST', /\/session$/)[0].body.permissions, [{ action: '*', resource: '*', effect: 'deny' }, { action: 'atlassian_*', resource: '*', effect: 'ask' },
    { action: 'my_wiki_*', resource: '*', effect: 'ask' }, { action: 'skill', resource: '*', effect: 'ask' }, ...NATIVE, { action: 'shell', resource: 'rm *', effect: 'deny' }, { action: 'atlassian_addComment', resource: '*', effect: 'deny' }, { action: 'skill', resource: 'deploy', effect: 'deny' }, { action: pre + '_*', resource: '*', effect: 'allow' }])
  const sys = reqs('PUT', /offidia$/)[0].body.value
  ok(/start with atlassian_ come from/.test(sys) && /blocked here[^]*atlassian_addComment, skill deploy/.test(sys) && /"atlassian" \(connected\), "my wiki" \(could not connect\)/.test(sys) && /starts in \/Users\/me\/work/.test(sys) && !/You have no shell/.test(sys), 'mcp: model told about the servers and the blocked tool')
  // 둘을 한꺼번에 불러 첫째를 말과 함께 거부 → 둘째도 거절해 풀어 준다. 인자를 보일 수 없으면 묻지 않고 거절한다
  script = async (sid) => {
    const a = askMcp(sid, 'atlassian_a', { x: 1 }), b = askMcp(sid, 'atlassian_b', { x: 2 })
    emit('session.step.streamed', { sessionID: sid })
    await answered(a); await answered(b)
    fin(sid, a, { error: { type: 'permission.rejected', message: 'no' } }); fin(sid, b, { error: { type: 'permission.rejected', message: 'no' } })
    const c = askMcp(sid, 'atlassian_c', null)
    emit('session.step.streamed', { sessionID: sid }); await answered(c)
    emit('session.execution.succeeded', { sessionID: sid })
  }
  await send('둘'); await page.waitForSelector('.ai-ask.mcp')
  await page.fill('.ai-input', '다른 이슈로'); await page.keyboard.press('Enter'); await idle()
  eq('mcp: denial, skipped call and hidden arguments all rejected', [2, 3, 4].map((n) => replies('per_' + n).map((r) => r.decision).join()), ['reject', 'reject', 'reject'])
  ok(/다른 이슈로/.test(replies('per_2')[0].message), 'mcp: feedback passed on', replies('per_2'))
  // 스킬: 대화마다 처음 한 번만 묻고, '모두 허용'은 없다. MCP 자동 허용을 켜도 스킬은 묻는다
  const skillScript = (id) => async (sid) => {
    const n = ++per
    emit('permission.asked', { id: 'per_' + n, sessionID: sid, action: 'skill', resources: [id], source: { type: 'tool', messageID: 'm', id: 'toolu_' + n } })
    emit('session.step.streamed', { sessionID: sid }); await answered(n)
    fin(sid, n, { content: [{ type: 'text', text: '스킬 지시 ' + id }] }); say(sid, ['했어요']); emit('session.execution.succeeded', { sessionID: sid })
  }
  await ev(`(AC.chat.mcpAuto = true, 0)`)
  script = skillScript('catch-up')
  await send('스킬'); await page.waitForSelector('.ai-ask', { timeout: 8000 })
  const sc = await page.locator('.ai-ask').textContent()
  ok(/스킬 불러오기/.test(sc) && /catch-up/.test(sc) && /Summarize recent work · \/s\/catch-up/.test(sc), 'skill: card shows its name, description and place', sc)
  eq('skill: no allow-all button', await page.locator('.ai-ask .ai-ask-b').count(), 2)
  await page.click('.ai-ask .ai-ask-b.primary'); await idle()
  ok(/스킬 지시 catch-up/.test((await ev(`AC.chat.messages.filter((m) => m.role === 'tool').pop()`)).content), 'skill: instructions loaded')
  const n1 = per
  await send('스킬 또'); await idle()
  eq('skill: not asked again in this chat', [replies('per_' + (n1 + 1)), await page.locator('.ai-ask').count()], [[{ decision: 'once' }], 0])
  script = skillScript('other')
  await send('다른 스킬'); await page.waitForSelector('.ai-ask', { timeout: 8000 })
  await page.locator('.ai-ask .ai-ask-b', { hasText: '거부' }).click(); await idle()
  eq('skill: another one asks, and a denied one is not remembered', await ev('AC.chat.ocSkills'), ['catch-up'])
  await ev(`(AC.chat.mcpAuto = false, 0)`)
  // 셸: 호출 하나에 카드 하나(작업 폴더 밖 + 셸). 명령 전체를 보이고, MCP 자동 허용은 통하지 않는다
  const call = (sid, name, input, actions = [name]) => {
    const n = ++per
    emit('session.tool.input.started', { sessionID: sid, id: 'toolu_' + n, name }); emit('session.tool.called', { sessionID: sid, id: 'toolu_' + n, input })
    actions.forEach((action, i) => emit('permission.asked', { id: 'per_' + n + (i ? '_' + i : ''), sessionID: sid, action, resources: ['조각'], source: { type: 'tool', messageID: 'm', id: 'toolu_' + n } }))
    return n
  }
  const shell = (input, actions, name = 'shell') => async (sid) => {
    const n = call(sid, name, input, actions)
    emit('session.step.streamed', { sessionID: sid }); await answered(n)
    if (actions && actions.length > 1) await answered(n + '_1')
    fin(sid, n, { content: [{ type: 'text', text: '출력' + n }] }); say(sid, ['됨']); emit('session.execution.succeeded', { sessionID: sid })
  }
  await ev(`(AC.chat.mcpAuto = true, 0)`)
  script = shell({ command: 'cd /tmp && ls', workdir: '/tmp' }, ['external_directory', 'shell'])
  await send('셸'); await page.waitForSelector('.ai-ask', { timeout: 8000 })
  const shc = await page.locator('.ai-ask').textContent()
  ok(/명령 실행/.test(shc) && /cd \/tmp && ls/.test(shc) && /OpenCode · \/tmp/.test(shc) && !/조각/.test(shc), 'shell: card shows the whole command and folder', shc)
  eq('shell: no allow-all button', await page.locator('.ai-ask .ai-ask-b').count(), 2)
  await page.click('.ai-ask .ai-ask-b.primary'); await idle()
  eq('shell: one card answers both requests', [replies('per_' + per), replies('per_' + per + '_1'), (await last()).content], [[{ decision: 'once' }], [{ decision: 'once' }], '됨'])
  // 허용 목록: 맞는 것만 묻지 않는다
  await ev(`lsSet(AI_OC_ALLOW_KEY, 'slackcli search\\n~/work/wiki')`)
  files = { '/Users/me/work/wiki': ['a.md', 'sub/'], '/Users/me/work/wiki/sub': ['b.md'] }
  script = shell({ command: 'slackcli search hi' })
  await send('허용된 명령'); await idle()
  eq('allowlist: matching command runs without a card', [replies('per_' + per), (await last()).content], [[{ decision: 'once' }], '됨'])
  const allowed = (name, input) => ev(`aiOcAllowed({ p: aiProvider('opencode'), ctl: new AbortController() }, ${JSON.stringify(name)}, ${JSON.stringify(input)})`)
  const verdicts = async (list) => { const out = []; for (const c of list) if (typeof c === 'string' ? await allowed('shell', { command: c }) : await allowed(...c)) out.push(c); return out }
  const yes = ['slackcli search "a b"', "slackcli search 'x; $(y)'", 'slackcli search ~/work/wiki/a.md', 'cat wiki/a.md', 'head -n 5 /Users/me/work/wiki/sub/b.md', 'ls -la ~/work/wiki', ['glob', { pattern: '*.md', path: '/Users/me/work/wiki/sub' }], ['grep', { pattern: '/x', path: 'wiki' }]]
  eq('allowlist: allowed forms', await verdicts(yes), yes)
  eq('allowlist: chained, substituted, escaping or unknown calls still ask', await verdicts(['slackcli', 'slackcli send hi', 'slackcli search x && rm y', 'slackcli search x; rm y', 'slackcli search x | sh', 'slackcli search x > y', 'slackcli search x &', 'slackcli search x\nrm y',
    'slackcli search $(rm y)', 'slackcli search "$(rm y)"', 'slackcli search `rm y`', 'slackcli search $HOME', 'slackcli search *', 'A=1 slackcli search x', 'slackcli search ~/.ssh/id', 'slackcli search --file=/etc/x', 'slackcli search "~/work/wiki/a.md"',
    'cat ~/work/wiki/../x', 'cat ~/work/wiki/link', 'cat ~/work/wiki/link/x', 'cat ~/work/wiki2/a.md', 'cat ~/work/wiki/a.md /etc/x', 'cat a.md', 'ls', 'rm ~/work/wiki/a.md', 'tail -f ~/work/wiki/a.md', ['shell', { command: 'slackcli search x', background: true }], ['shell', { command: 'slackcli search x', workdir: '/etc' }],
    ['shell', { command: 'slackcli search x', env: {} }], ['glob', { pattern: '../*', path: '/Users/me/work/wiki' }], ['glob', { pattern: '*' }], ['webfetch', { url: 'https://x' }]]), [])
  await ev(`(lsSet(AI_OC_ALLOW_KEY, null), AC.chat.mcpAuto = false, 0)`)
  ok(!await allowed('shell', { command: 'slackcli search hi' }), 'allowlist: empty by default')
  // 서버가 아직 붙는 중이면 기다렸다가 알린다
  let polls = 0
  servers = () => (++polls < 3 ? [] : polls < 5 ? [{ name: 'late', status: { status: 'pending' } }] : [{ name: 'late', status: { status: 'connected' } }])
  script = async (sid) => { say(sid, ['네']); emit('session.execution.succeeded', { sessionID: sid }) }
  seen.length = 0; await send('늦은 서버'); await idle()
  ok(/"late" \(connected\)/.test(reqs('PUT', /offidia$/)[0].body.value), 'mcp: waits for servers that are still connecting', polls)
  servers = [{ name: 'atlassian', status: { status: 'connected' } }, { name: 'my wiki', status: { status: 'failed', error: 'timed out' } }, { name: 'gone', status: { status: 'disabled' } }]
  // 도구가 실패 · 읽기만 모드 · 서버 목록을 못 받음
  script = async (sid) => { const n = askMcp(sid, 'atlassian_d', {}); emit('session.step.streamed', { sessionID: sid }); await answered(n); fin(sid, n, { error: { type: 'x', message: 'Boom' } }); say(sid, ['음']); emit('session.execution.succeeded', { sessionID: sid }) }
  await send('실패'); await page.waitForSelector('.ai-ask.mcp'); await page.click('.ai-ask .ai-ask-b.primary'); await idle()
  const bad = await ev(`AC.chat.messages.filter((m) => m.role === 'tool').pop()`)
  ok(bad.status === 'error' && /Boom/.test(bad.content), 'mcp: tool error shown', bad)
  const rules = async (q) => { script = async (sid) => { say(sid, ['네']); emit('session.execution.succeeded', { sessionID: sid }) }; seen.length = 0; await send(q); await idle(); return reqs('POST', /\/session$/)[0].body.permissions.map((r) => r.effect) }
  await ev(`(AC.perm = AC.chat.perm = 'read', 0)`)
  eq('mcp: none in read-only mode', await rules('읽기'), ['deny', 'allow'])
  await ev(`(AC.perm = AC.chat.perm = 'ask', 0)`)
  // 설정: OpenCode 구획의 읽기 전용 목록 · 새로 고침 · 허용 목록, MCP 분류의 한 줄 요약
  await ev(`(openSettings('ai'), 0)`)
  const badges = () => page.evaluate(() => [...document.querySelectorAll('.oc-servers .mcp-badge')].map((e) => e.dataset.status))
  await until(async () => (await badges()).length === 3)
  eq('settings: servers with their status', await badges(), ['connected', 'failed', 'disabled'])
  await until(async () => /catch-up/.test(await page.locator('.oc-skills').textContent()))
  ok(/catch-up/.test(await page.locator('.oc-skills').textContent()) && await page.locator('.oc-servers input, .oc-skills input').count() === 0, 'settings: skills listed, read-only')
  const kept = servers
  // 붙는 중이던 서버는 창을 열어 둔 채로 실패로 바뀌고 까닭을 보인다. 새로 고침은 실패한 서버만 다시 붙어 보게 한다
  let trino = { status: 'pending' }
  servers = () => [{ name: 'trino', status: trino }, { name: 'gone', status: { status: 'disabled' } }]
  await page.click('.st-row[data-key="ai-opencode-mcp"] .oc-refresh')
  await until(async () => (await badges())[0] === 'pending' && await page.locator('.oc-refresh').first().isEnabled(), 8000)
  eq('settings: connecting server shown as such', await badges(), ['pending', 'disabled'])
  trino = { status: 'failed', error: 'Request timed out' }
  await until(async () => (await badges())[0] === 'failed', 8000)
  ok((await badges())[0] === 'failed' && /Request timed out/.test(await page.locator('.oc-servers').textContent()), 'settings: turns to failed with the reason, without a click')
  seen.length = 0
  await page.click('.st-row[data-key="ai-opencode-mcp"] .oc-refresh')
  await until(() => reqs('POST', /\/connect$/).length > 0)
  trino = { status: 'connected' }
  await until(async () => (await badges())[0] === 'connected', 8000)
  eq('settings: refresh retries only the failed server', [reqs('POST', /\/connect$/).map((r) => r.path), await badges()], [['/api/experimental/mcp/trino/connect'], ['connected', 'disabled']])
  servers = [{ name: 'atlassian', status: { status: 'disabled' } }]
  await page.click('.st-row[data-key="ai-opencode-mcp"] .oc-refresh')
  await until(async () => (await badges()).length === 1)
  eq('settings: refresh shows the change', await badges(), ['disabled'])
  await page.fill('.oc-allow', 'git status')
  eq('settings: allowlist saved in this browser', await ev('aiOcAllowText()'), 'git status')
  await page.fill('.oc-allow', '')
  await page.click('.st-item[data-page="mcp"]')
  ok(/atlassian: 꺼짐/.test(await page.locator('.st-row[data-key="mcp-opencode"]').textContent()), 'settings: MCP page has a short summary')
  await page.click('.st-row[data-key="mcp-opencode"] .st-ctl button:last-child')
  ok(await page.locator('.oc-allow').isVisible(), 'settings: summary leads to the OpenCode section')
  await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' })
  servers = kept
  servers = null
  eq('mcp: none when the server list fails', await rules('목록 없음'), ['deny', 'allow'])
  ok(await ev('AI_OC_RUNS.size') === 0, 'mcp: no session left open')
  servers = []; saved = []
  await until(() => reqs('DELETE', new RegExp(`/ses_${ses}$`)).length === 1)

  // 멈춤
  script = async (sid) => say(sid, ['쓰는 중'])
  await send('멈출 것')
  await until(async () => (await last()).content === '쓰는 중')
  await page.click('.ai-send'); await idle()
  ok((await last()).stopped === true && await removed(ses), 'stop: session removed', await last())

  // 연결 끊김
  script = async () => events.destroy()
  await send('끊김'); await idle()
  ok(/opencode serve --cors null/.test((await last()).error), 'dropped connection: hint with the CORS option', (await last()).error)

  // 도구 없는 요청(회의 요약 · 플러그인)과 그림 · 긴 지시 · 긴 결과
  script = async (sid) => { say(sid, ['요약']); emit('session.execution.succeeded', { sessionID: sid }) }
  mcp = null; seen.length = 0
  const PNG = 'data:image/png;base64,iVBORw0KGgo='
  const r = await ev(`aiChatStream(aiProvider(), 'acme/chat/pro', [{ role: 'system', content: '가'.repeat(90000) }, { role: 'user', content: [{ type: 'text', text: '무엇?' }, { type: 'image_url', image_url: { url: '${PNG}' } }] }], { onDelta: () => {} })`)
  const pr = reqs('POST', /prompt$/)[0].body
  ok(r.text === '요약' && !mcp && reqs('POST', /\/session$/)[0].body.permissions.length === 1, 'no tools: plain answer without an MCP connection', r)
  ok(!reqs('PUT', /./).length && pr.text.startsWith('<instructions>') && /무엇\?/.test(pr.text), 'long system prompt: moved into the prompt')
  eq('image: sent as a file', pr.files, [{ uri: PNG, name: 'image-1' }])
  ok(await ev(`(() => { const t = aiOcResult('가'.repeat(60000)); return aiOcBytes(t) < 51200 && t.endsWith('가…(truncated)') })()`), 'long tool result: cut below the OpenCode limit')
  ok(seen.every((x) => x.auth === AUTH), 'password sent as basic auth on every request')

  ok(!errs.length, 'no console errors', errs.slice(0, 5))

  // 답을 받는 중에 페이지를 떠나도 세션을 지운다
  script = async (sid) => say(sid, ['쓰는 중'])
  await send('떠날 것')
  await until(async () => (await last()).content === '쓰는 중')
  await page.goto('about:blank')
  ok(await removed(ses), 'leaving the page: running session removed')

  server.closeAllConnections(); server.close()
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
