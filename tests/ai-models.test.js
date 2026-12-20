// 모델이 도구(함수 호출)를 쓰는지 고를 때 보인다: 모델 이름 짐작(OpenAI) · 모델 정보(OpenRouter supported_parameters) ·
// 써 본 결과(채팅 · "직접 확인"). 설정의 고르기 목록 · 모델 칸 아래 줄 · 채팅 창 모델 단추 · 빈 대화 안내 · tools를 보낼지.
// 프로바이더 주소는 가로채 가짜 응답을 준다(네트워크를 쓰지 않는다).
const H = require('./lib/harness'), { ok, eq } = H
const OPENAI_KEY = 'sk-test-openai-1234567890abcd'
const OR_KEY = 'sk-or-v1-test-openrouter-wxyz'
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of 40[014]/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)

  // ---- 가짜 프로바이더 ----
  const chats = [] // 대화 요청 { api: 'responses'|'chat', host, model, tools, stream } — OpenAI는 Responses API, OpenRouter는 Chat Completions
  let probeReply = null // 다음 chat/completions 응답을 바꾼다 [status, message]
  const script = [] // 차례로 쓸 대화 응답 함수 (route, body, api) => fulfill
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const noTools = new Set(['acme/no-tools', 'acme/legacy', 'o1-mini'])
  await page.route(/^https:\/\/(api\.openai\.com|openrouter\.ai)\//, (route) => {
    const req = route.request(), url = req.url()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const auth = req.headers().authorization || ''
    if (url === 'https://api.openai.com/v1/models') {
      if (auth !== 'Bearer ' + OPENAI_KEY) return json(route, 401, { error: { message: 'Incorrect API key provided' } })
      return json(route, 200, { data: ['gpt-5.2', 'gpt-4o-mini-tts', 'o1-mini', 'gpt-5-search-api', 'text-embedding-3-small'].map((id) => ({ id, object: 'model' })) })
    }
    if (url === 'https://openrouter.ai/api/v1/key') return json(route, 200, { data: { usage: 1, is_free_tier: false } })
    if (url === 'https://openrouter.ai/api/v1/models') return json(route, 200, { data: [
      { id: 'google/gemini-x', supported_parameters: ['max_tokens', 'tools', 'tool_choice'] },
      { id: 'acme/no-tools', supported_parameters: ['max_tokens'] },
      { id: 'acme/legacy' },
    ] })
    if (url.endsWith('/chat/completions') || url.endsWith('/responses')) {
      const b = JSON.parse(req.postData() || '{}'), api = url.endsWith('/responses') ? 'responses' : 'chat'
      chats.push({ api, host: new URL(url).host, model: b.model, tools: !!b.tools, stream: !!b.stream, auth })
      if (script.length) return script.shift()(route, b, api)
      if (probeReply) { const [st, m] = probeReply; probeReply = null; return json(route, st, { error: { message: m } }) }
      if (b.tools && noTools.has(b.model)) return json(route, 404, { error: { message: 'No endpoints found that support tool use.' } })
      if (api === 'responses') return json(route, 200, { id: 'resp_1', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '네, 답합니다.' }] }] })
      return json(route, 200, { choices: [{ index: 0, message: { role: 'assistant', content: '네, 답합니다.' } }] })
    }
    return json(route, 404, { error: { message: 'not found' } })
  })

  // ---- 1. OpenAI 모델 이름으로 짐작(화면에 보인 목록의 모델들) ----
  const guess = await ev(`(${JSON.stringify(['gpt-4.1-mini', 'gpt-4o-2024-11-20', 'gpt-5.1', 'gpt-5.2-2025-12-11', 'gpt-4o-mini-tts', 'gpt-4o-mini-transcribe-2025-12-15', 'gpt-4o-transcribe-diarize',
    'text-embedding-3-small', 'dall-e-3', 'gpt-image-1', 'gpt-realtime', 'gpt-3.5-turbo-instruct', 'o1-mini', 'chatgpt-4o-latest', 'gpt-5-search-api', 'gpt-5.2-pro', 'gpt-5-codex', 'o3', 'o4-mini', 'ft:gpt-4o-mini-2024-07-18:acme::x1', 'mystery'])}).map((m) => aiGuessOpenAi(m))`)
  eq('guess: openai names (-pro · codex via the Responses API)', guess, ['yes', 'yes', 'yes', 'yes', 'nochat', 'nochat', 'nochat', 'nochat', 'nochat', 'nochat', 'nochat', 'nochat', 'no', 'no', '', 'yes', 'yes', 'yes', 'yes', 'yes', ''])

  // ---- 2. 설정: 저장된 키가 있으면 열 때 목록을 받아 고르기 목록에 도구 여부를 붙인다 ----
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openai', openai: { key: a }, openrouter: { key: b, model: 'acme/no-tools' } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ws-actions .ws-settings'); await page.waitForSelector('.modal.st') // 설정 창 › AI (칸이 창에 바로 있다)
  await page.click('.st-item[data-page="ai"]'); await page.waitForSelector('.ai-prov .ai-model')
  const sec = (id) => `.ai-prov[data-provider="${id}"]`
  const opts = (id) => page.evaluate((s) => [...document.querySelectorAll(s + ' datalist option')].map((o) => [o.value, o.label]), sec(id))
  await page.waitForFunction(() => document.querySelectorAll('.ai-prov datalist option').length >= 6)
  eq('list openai: chat models with tool labels (tts · embeddings left out)', await opts('openai'), [['gpt-5-search-api', '도구 확인 안 됨'], ['gpt-5.2', '도구 사용'], ['o1-mini', '도구 못 씀']])
  eq('list openrouter: from supported_parameters', await opts('openrouter'), [['acme/legacy', '도구 못 씀'], ['acme/no-tools', '도구 못 씀'], ['google/gemini-x', '도구 사용']])
  const cap = async (id) => page.evaluate((s) => { const c = document.querySelector(s + ' .ai-cap'); return { tools: c.dataset.tools, text: c.textContent } }, sec(id))
  let c = await cap('openai')
  ok(c.tools === 'yes' && /도구를 씁니다/.test(c.text) && /모델 이름으로 짐작/.test(c.text), 'cap: empty model = default gpt-5-mini, uses tools (guessed from the name)', c)
  ok(/비워 두면 gpt-5-mini/.test(await page.getAttribute(`${sec('openai')} .ai-model`, 'placeholder')), 'placeholder names the default model')
  c = await cap('openrouter')
  ok(c.tools === 'no' && /못 씁니다/.test(c.text) && /프로바이더의 모델 정보/.test(c.text), 'cap: saved OpenRouter model without tools', c)
  await page.fill(`${sec('openrouter')} .ai-model`, 'google/gemini-x:free')
  ok((await cap('openrouter')).tools === 'yes', 'cap: ":free" variant falls back to the base model')
  await page.fill(`${sec('openai')} .ai-model`, 'o1-mini')
  ok((await cap('openai')).tools === 'no', 'cap: follows what is typed')
  await page.screenshot({ path: H.tmp('shot-models-dialog.png') })

  // ---- 3. 직접 확인: 도구를 붙인 요청 한 번 ----
  await page.fill(`${sec('openai')} .ai-model`, 'gpt-5-search-api')
  c = await cap('openai')
  ok(c.tools === 'unknown' && !/null/.test(c.text) && /아직 모릅니다/.test(c.text), 'cap: unknown for an uncertain family', c)
  let n0 = chats.length
  await page.click(`${sec('openai')} .ai-probe`)
  await page.waitForFunction((s) => document.querySelector(s + ' .ai-cap').dataset.tools !== 'unknown', sec('openai'))
  c = await cap('openai')
  ok(c.tools === 'yes' && /써 보고 확인함/.test(c.text) && /다시 확인/.test(c.text), 'probe: accepted → uses tools (tried)', c)
  ok(chats.length === n0 + 1 && chats[n0].api === 'responses' && chats[n0].tools && chats[n0].stream && chats[n0].model === 'gpt-5-search-api' && chats[n0].host === 'api.openai.com' && chats[n0].auth === 'Bearer ' + OPENAI_KEY,
    'probe: one streamed Responses request with a tool, to that provider only', chats.slice(n0))
  ok(/도구를 씁니다/.test(await page.locator(`${sec('openai')} .ai-msg`).textContent()), 'probe: message')
  // Responses API를 받지 않는 모델이면 Chat Completions로 확인한다
  const noResp = (m) => (route) => json(route, 400, { error: { message: `The model ${m} is not supported with the Responses API.` } })
  await page.fill(`${sec('openai')} .ai-model`, 'gpt-4o-audio-preview')
  script.push(noResp('gpt-4o-audio-preview'))
  n0 = chats.length
  await page.click(`${sec('openai')} .ai-probe`)
  await page.waitForFunction((s) => document.querySelector(s + ' .ai-cap').dataset.tools !== 'unknown', sec('openai'))
  ok((await cap('openai')).tools === 'yes' && chats.slice(n0).map((x) => x.api).join() === 'responses,chat', 'probe: no Responses API → checked with Chat Completions', chats.slice(n0))
  // 채팅 모델이 아니라고 하면
  await page.fill(`${sec('openai')} .ai-model`, 'mystery-speech')
  script.push(noResp('mystery-speech'), (route) => json(route, 404, { error: { message: 'This is not a chat model and thus not supported in the v1/chat/completions endpoint. Did you mean to use v1/completions?' } }))
  await page.click(`${sec('openai')} .ai-probe`)
  await page.waitForFunction((s) => document.querySelector(s + ' .ai-cap').dataset.tools !== 'unknown', sec('openai'))
  eq('probe: not a chat model → not for chat', (await cap('openai')).tools, 'nochat')
  // 키 오류면 모르는 채로 두고 오류를 보인다
  await page.fill(`${sec('openai')} .ai-model`, 'gpt-4o-search-preview')
  probeReply = [401, 'Incorrect API key provided']
  await page.click(`${sec('openai')} .ai-probe`)
  await page.waitForFunction((s) => /키가 맞지/.test(document.querySelector(s + ' .ai-msg').textContent), sec('openai'))
  ok((await cap('openai')).tools === 'unknown' && (await page.locator(`${sec('openai')} .ai-msg.err`).count()) === 1, 'probe: auth error keeps it unknown and shows the error')
  // 도구를 거절하는 모델
  await page.fill(`${sec('openrouter')} .ai-model`, 'acme/legacy')
  await page.click(`${sec('openrouter')} .ai-probe`)
  await page.waitForFunction((s) => /못 씁니다/.test(document.querySelector(s + ' .ai-msg').textContent), sec('openrouter'))
  c = await cap('openrouter')
  ok(c.tools === 'no' && /써 보고 확인함/.test(c.text), 'probe: rejected → no tools (tried)', c)
  // 연결 확인: 도구를 쓰는 모델 수
  await page.click(`${sec('openai')} .ai-verify`)
  await page.waitForFunction((s) => /연결됨/.test(document.querySelector(s + ' .ai-msg').textContent), sec('openai'))
  ok(/모델 5개 \(도구를 쓰는 모델 2개\)/.test(await page.locator(`${sec('openai')} .ai-msg`).textContent()), 'verify: counts models that use tools', await page.locator(`${sec('openai')} .ai-msg`).textContent())
  eq('list: tried results show in the list too', (await opts('openai')).find((o) => o[0] === 'gpt-5-search-api'), ['gpt-5-search-api', '도구 사용'])
  await page.screenshot({ path: H.tmp('shot-models-probe.png') })
  await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' })

  // ---- 4. 채팅 창: 도구를 못 쓰는 모델이면 미리 알리고 tools를 보내지 않는다 ----
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openrouter', openai: { key: a }, openrouter: { key: b, model: 'acme/no-tools' } })), [OPENAI_KEY, OR_KEY])
  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  ok(await page.locator('.ai-model-btn.no-tools').count() === 1 && /도구를 못 씁니다/.test(await page.getAttribute('.ai-model-btn', 'title')), 'panel: model button marked')
  ok(/acme\/no-tools.*도구를 못 써서/.test(await page.locator('.ai-notools').textContent()), 'panel: empty chat warns before asking', await page.locator('.ai-hello').textContent())
  const idle = () => page.waitForFunction(() => !document.querySelector('.ai-a.busy'))
  const send = async (t) => { await page.fill('.ai-input', t); await page.press('.ai-input', 'Enter'); await idle() }
  n0 = chats.length
  await send('페이지 만들어 줘')
  ok(chats.length === n0 + 1 && !chats[n0].tools, 'panel: known no-tools model gets no tools (no failed request first)', chats.slice(n0))
  ok(/도구 호출을 지원하지 않아/.test(await page.locator('.ai-a:last-child .ai-note').textContent()), 'panel: note on the answer')
  await send('다시')
  ok(await page.locator('.ai-a:last-child .ai-note').count() === 0, 'panel: note shown once per chat')
  await page.click('.ai-model-btn'); await page.waitForSelector('.menu.ai-menu')
  const hints = await page.evaluate(() => [...document.querySelectorAll('.menu.ai-menu .item')].map((e) => e.textContent))
  ok(hints.some((t) => /OpenRouter · acme\/no-tools.*도구 못 씀/.test(t)) && hints.some((t) => /OpenAI · gpt-5-mini.*도구 사용/.test(t)), 'model menu: each provider shows tool support', hints)
  await page.screenshot({ path: H.tmp('shot-models-panel.png') })
  // 도구를 쓰는 OpenAI로 바꾸면 경고가 사라지고 tools를 보낸다. 받아 주면 써 본 결과로 기억한다
  await page.click('.menu.ai-menu .item:has-text("OpenAI · gpt-5-mini")')
  ok(await page.locator('.ai-model-btn.no-tools').count() === 0, 'switch: warning gone')
  n0 = chats.length
  await send('요약해 줘')
  ok(chats[n0].tools && chats[n0].model === 'gpt-5-mini' && chats[n0].api === 'responses', 'switch: tools sent (OpenAI via the Responses API)')
  eq('learned: accepted tools remembered', await ev('aiToolSupport("openai", "gpt-5-mini")'), { tools: 'yes', from: 'tried' })
  // 목록에 없는 모델이 채팅에서 도구를 거절하면 기억하고, 다음부터는 처음부터 보내지 않는다
  noTools.add('acme/new')
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openrouter', openai: { key: a }, openrouter: { key: b, model: 'acme/new' } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ai-ib[title="새 채팅"]')
  ok(await page.locator('.ai-notools').count() === 0, 'unknown model: no warning yet')
  n0 = chats.length
  await send('안녕')
  ok(chats.length === n0 + 2 && chats[n0].tools && !chats[n0 + 1].tools, 'unknown model: tried with tools, resent without')
  eq('learned: rejection remembered', await ev('aiToolSupport("openrouter", "acme/new")'), { tools: 'no', from: 'tried' })
  ok(await page.locator('.ai-model-btn.no-tools').count() === 1, 'learned: model button marked right away')
  await page.click('.ai-ib[title="새 채팅"]')
  ok(await page.locator('.ai-notools').count() === 1, 'learned: next chat warns before asking')
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()))
  await page.screenshot({ path: H.tmp('shot-models-hello.png') })

  // ---- 5. 'tools'라는 말이 든 다른 오류를 "도구를 못 쓰는 모델"로 읽지 않는다 ----
  const re = (t) => ev(`AI_NOTOOLS_RE.test(${JSON.stringify(t)})`)
  for (const t of ['No endpoints found that support tool use.', "'tools' is not supported with this model.", 'tools is not supported in this model', 'Unsupported parameter: \'tools\' is not supported with this model.',
    'This model does not support tools', 'Function calling is not supported for this model', 'tool use is not supported', 'model X does not support function calling']) ok(await re(t), 'no-tools message: ' + t)
  for (const t of ['Function call is missing a thought_signature in functionCall parts. This is required for tools to work correctly.', "Invalid 'tools[3].function.parameters': schema must be an object",
    'tools[0].function_declarations[1].parameters.properties[values]: should be non-empty for OBJECT type', "messages with role 'tool' must be a response to a preceding message with 'tool_calls'",
    'Expected `thinking` or `redacted_thinking`, but found `tool_use`.', 'Invalid schema for function \'read_page\'']) ok(!(await re(t)), 'other error, not no-tools: ' + t)

  // ---- 6. 생각 블록(reasoning_details)을 돌려줘야 도구 호출을 이어 가는 모델(Gemini 생각 서명 등) ----
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openrouter', openai: { key: a }, openrouter: { key: b, model: 'google/gemini-x' } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ai-ib[title="새 채팅"]')
  const sse = (route, chunks) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: chunks.map((c) => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n' })
  const delta = (d) => ({ choices: [{ index: 0, delta: d }] })
  const SIG = 'Function call is missing a thought_signature in functionCall parts. This is required for tools to work correctly, and missing thought_signature may lead to degraded model performance.'
  const want = [{ type: 'reasoning.text', index: 0, text: '페이지를 먼저 봐야겠다' }, { type: 'reasoning.encrypted', index: 1, data: 'U0lHLTEyMw==', id: 'call_r1' }]
  let sent = null
  const firstStep = (route) => sse(route, [
    delta({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: '페이지를 ' }] }),
    delta({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: '먼저 봐야겠다' }] }),
    delta({ reasoning_details: [{ type: 'reasoning.encrypted', index: 1, data: 'U0lHLTEyMw==', id: 'call_r1' }], tool_calls: [{ index: 0, id: 'call_r1', type: 'function', function: { name: 'list_pages', arguments: '' } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '{}' } }] }),
  ])
  script.push(firstStep, (route, b) => {
    const a = b.messages.find((m) => m.role === 'assistant' && m.tool_calls)
    sent = a && a.reasoning_details
    if (JSON.stringify(sent) !== JSON.stringify(want)) return json(route, 400, { error: { message: SIG } })
    return sse(route, [delta({ content: '페이지 목록을 봤습니다.' })])
  })
  n0 = chats.length
  await send('페이지 목록 보여 줘')
  eq('reasoning: sent back with the tool call (fragments joined)', sent, want)
  ok(chats.length === n0 + 2 && chats.every((c, i) => i < n0 || c.tools), 'reasoning: both steps with tools, no retry without them', chats.slice(n0))
  ok(/페이지 목록을 봤습니다/.test(await page.locator('.ai-a:last-child').textContent()) && await page.locator('.ai-a:last-child .ai-note').count() === 0, 'reasoning: answer, no no-tools note')
  ok(!(await ev('JSON.stringify(aiLoadChats())')).includes('reasoning_details'), 'reasoning: dropped from the saved chat once the turn ends')
  // 그래도 거절하면: 오류를 그대로 보이고(도구를 빼고 다시 보내지 않는다) 도구 못 씀으로 기억하지 않는다
  script.push(firstStep, (route) => json(route, 400, { error: { message: SIG } }))
  n0 = chats.length
  await send('다시 보여 줘')
  ok(chats.length === n0 + 2 && chats[n0 + 1].tools, 'other tools error: not resent without tools', chats.slice(n0))
  ok(/thought_signature/.test(await page.locator('.ai-a:last-child .ai-err').textContent()) && await page.locator('.ai-a:last-child .ai-note').count() === 0, 'other tools error: shown as the error itself', await page.locator('.ai-a:last-child').textContent())
  ok(!/모델 이름을 확인/.test(await page.locator('.ai-a:last-child .ai-err').textContent()), 'other tools error: no "check the model name" hint')
  eq('other tools error: not learned as no tools', (await ev('aiToolSupport("openrouter", "google/gemini-x")')).tools, 'yes')
  // OpenRouter가 원래 프로바이더의 말을 metadata.raw에 담아 오면 그것도 보인다
  script.push((route) => json(route, 400, { error: { message: 'Provider returned error', code: 400, metadata: { provider_name: 'Google AI Studio',
    raw: JSON.stringify({ error: { code: 400, message: 'tools[0].function_declarations[1].parameters.properties[values]: should be non-empty for OBJECT type' } }) } } }))
  await send('또')
  const errText = await page.locator('.ai-a:last-child .ai-err').textContent()
  ok(/Provider returned error — Google AI Studio: tools\[0\]\.function_declarations.*non-empty/.test(errText), 'upstream error: provider and its message shown', errText)
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()))
  await page.screenshot({ path: H.tmp('shot-models-error.png') })

  // ---- 7. OpenAI(Responses API): 받은 생각 항목(암호화)을 같은 질문의 다음 단계에 도구 호출과 함께 그대로 돌려준다 ----
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openai', openai: { key: a, model: 'gpt-6.2-sol' }, openrouter: { key: b } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ai-ib[title="새 채팅"]')
  const evs = (route, list) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: list.map((o) => `event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`).join('') })
  const RS = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'ENC-ABC' }
  const FC = { type: 'function_call', id: 'fc_1', call_id: 'call_o1', name: 'list_pages', arguments: '{}', status: 'completed' }
  let second = null
  script.push((route, b) => { second = null; return evs(route, [
    { type: 'response.output_item.done', output_index: 0, item: RS },
    { type: 'response.function_call_arguments.delta', item_id: 'fc_1', output_index: 1, delta: '{}' },
    { type: 'response.output_item.done', output_index: 1, item: FC },
    { type: 'response.completed', response: { id: 'resp_a', status: 'completed', output: [RS, FC] } },
  ]) }, (route, b) => { second = b; return evs(route, [
    { type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: '페이지 ' },
    { type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: '두 개입니다.' },
    { type: 'response.completed', response: { id: 'resp_b', status: 'completed', output: [{ type: 'message', id: 'msg_1', role: 'assistant', content: [{ type: 'output_text', text: '페이지 두 개입니다.' }] }] } },
  ]) })
  n0 = chats.length
  await send('페이지 몇 개야?')
  ok(chats.slice(n0).every((x) => x.api === 'responses' && x.tools && x.model === 'gpt-6.2-sol') && chats.length === n0 + 2, 'responses: both steps to /v1/responses with tools', chats.slice(n0))
  const inp = second ? second.input : []
  const at = (pred) => inp.findIndex(pred)
  const iR = at((x) => x.type === 'reasoning'), iF = at((x) => x.type === 'function_call'), iO = at((x) => x.type === 'function_call_output')
  ok(second && second.store === false && (second.include || []).includes('reasoning.encrypted_content') && inp[0].role === 'developer' && /careful agent/.test(inp[0].content), 'responses: store false, asks for encrypted reasoning, instructions as a developer message', second && { store: second.store, include: second.include })
  ok(iR >= 0 && inp[iR].encrypted_content === 'ENC-ABC' && iR < iF && inp[iF].call_id === 'call_o1' && iF < iO && inp[iO].call_id === 'call_o1' && JSON.parse(inp[iO].output).pages,
    'responses: reasoning item sent back before its function call, then the tool result', inp.map((x) => x.type || x.role))
  ok(/페이지 두 개입니다/.test(await page.locator('.ai-a:last-child').textContent()) && await page.locator('.ai-a:last-child .ai-note').count() === 0, 'responses: streamed answer shown')
  ok(!(await ev('JSON.stringify(aiLoadChats())')).includes('ENC-ABC'), 'responses: reasoning items dropped from the saved chat once the turn ends')
  // 지난 질문의 도구 호출은 생각 항목 없이(호출 · 결과만) 보낸다
  script.push((route, b) => { second = b; return json(route, 200, { id: 'resp_c', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '네.' }] }] }) })
  await send('고마워')
  ok(!second.input.some((x) => x.type === 'reasoning') && second.input.some((x) => x.type === 'function_call' && x.call_id === 'call_o1' && !x.id), 'responses: earlier turns resend calls without reasoning or item ids', second.input.map((x) => x.type || x.role))
  // Responses API를 받지 않는 모델: Chat Completions로 다시 보내고, 그 뒤로는 처음부터 그쪽으로
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openai', openai: { key: a, model: 'gpt-4o-audio-preview' }, openrouter: { key: b } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ai-ib[title="새 채팅"]')
  script.push(noResp('gpt-4o-audio-preview'))
  n0 = chats.length
  await send('안녕')
  await send('또 안녕')
  eq('fallback: Responses refused → Chat Completions, then straight there', chats.slice(n0).map((x) => x.api), ['responses', 'chat', 'chat'])
  ok(/네, 답합니다/.test(await page.locator('.ai-a:last-child').textContent()), 'fallback: answer shown')

  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
