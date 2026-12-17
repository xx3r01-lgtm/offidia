// AI 채팅의 이미지(ai-images.js): 첨부(클립 단추 · 붙여넣기 · 끌어 놓기)를 메시지 조각으로 보내고, 기록에는 열쇠만 두고 그림은 IndexedDB에.
// view_images 도구로 문서의 이미지 블록을 모델에게 보인다(도구 결과 뒤 사용자 메시지). 이미지를 못 읽는 모델이면 글 표시로 다시 보낸다.
// 프로바이더 주소는 가로채 미리 적어 둔 응답을 돌려준다(네트워크를 쓰지 않는다).
const H = require('./lib/harness'), { ok, eq } = H
const { routeOpenAI } = require('./lib/openai-route')
const KEY = 'sk-test-openai-1234567890abcd', OR_KEY = 'sk-or-v1-test-openrouter-wxyz'
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|ERR_ACCESS_DENIED|status of 40[0-4]/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const n = (sel) => page.locator(sel).count()
  const docId = await page.evaluate(() => window.offidia.doc().docId)
  const chats = () => page.evaluate((k) => localStorage.getItem(k) || '', 'offidia:ai-chats:' + docId)
  await page.evaluate(([k, o]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openai', openai: { key: k }, openrouter: { key: o, model: 'acme/vision' } })), [KEY, OR_KEY])

  // ---- 가짜 프로바이더: queue의 응답을 하나씩. { calls: [[이름, 인자]] } 도구 호출 · { text } 글 · { error: [상태, 메시지], ifImages?: true } 오류 ----
  const reqs = [] // { api: 'responses'|'chat', body: Chat Completions 모양, raw: 보낸 그대로 }
  let queue = [], seq = 0
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const data = (o) => `data: ${JSON.stringify(o)}\n\n`
  const hasImg = (raw) => JSON.stringify(raw).includes('data:image/')
  const answer = (route, raw, body) => {
    let r = queue[0] || { text: '(대본 없음)' }
    if (r.error && (!r.ifImages || hasImg(raw))) { queue.shift(); return route.fulfill({ status: r.error[0], headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: r.error[1] } }) }) }
    if (r.error) { queue.shift(); r = queue[0] || { text: '(대본 없음)' } }
    queue.shift()
    const calls = (r.calls || []).map(([name, args]) => ({ id: 'call_' + ++seq, name, args: JSON.stringify(args) }))
    let sse = r.text ? data({ choices: [{ index: 0, delta: { content: r.text } }] }) : ''
    calls.forEach((c, i) => { sse += data({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, id: c.id, type: 'function', function: { name: c.name, arguments: c.args } }] } }] }) })
    sse += data({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }) + 'data: [DONE]\n\n'
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse })
  }
  await routeOpenAI(page, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = JSON.parse(req.postData() || '{}')
    const raw = body._raw || body
    reqs.push({ api: body._api, body, raw })
    return answer(route, raw, body)
  })
  await page.route(/^https:\/\/openrouter\.ai\//, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (req.url().endsWith('/models')) return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ data: [
      { id: 'acme/vision', supported_parameters: ['tools'], architecture: { input_modalities: ['text', 'image'] } },
      { id: 'acme/textonly', supported_parameters: ['tools'], architecture: { input_modalities: ['text'] } },
      { id: 'acme/unknown', supported_parameters: ['tools'] },
    ] }) })
    const body = JSON.parse(req.postData() || '{}')
    reqs.push({ api: 'openrouter', body, raw: body })
    return answer(route, body, body)
  })
  // 문서 안 바깥 이미지: 하나는 다른 출처 읽기를 허용하고, 하나는 막는다
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d'); g.fillStyle = '#e03e3e'; g.fillRect(0, 0, 64, 48); g.fillStyle = '#fff'; g.fillRect(10, 10, 20, 20); return c.toDataURL('image/png') })
  const pngBuf = Buffer.from(png.split(',')[1], 'base64')
  await page.route('https://img.example/ok.png', (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: pngBuf }))
  await page.route('https://img.example/blocked.png', (route) => route.abort('accessdenied')) // 다른 출처 읽기를 막은 것처럼(fetch가 실패한다)
  const last = () => reqs[reqs.length - 1]
  const idle = () => page.waitForFunction(() => !document.querySelector('.ai-a.busy'))
  const send = async (text) => { await page.fill('.ai-input', text); await page.press('.ai-input', 'Enter') }
  /** Responses 입력(raw.input)의 사용자 항목들 → [{ text, images: [url…] }] */
  const userItems = (raw) => (raw.input || []).filter((it) => it.role === 'user').map((it) => ({
    text: typeof it.content === 'string' ? it.content : it.content.filter((c) => c.type === 'input_text').map((c) => c.text).join('\n'),
    images: typeof it.content === 'string' ? [] : it.content.filter((c) => c.type === 'input_image').map((c) => c.image_url) }))
  /** 페이지에서 만든 그림 파일 → 붙여넣기 · 끌어 놓기 */
  const dropFile = (kind, w, h, extra = '') => page.evaluate(async ([kind, w, h, extra]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const g = c.getContext('2d'); g.fillStyle = '#2383e2'; g.fillRect(0, 0, w, h)
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
    const dt = new DataTransfer()
    dt.items.add(new File([blob], `blue-${w}.png`, { type: 'image/png' }))
    if (extra) dt.setData('text/plain', extra)
    if (kind === 'paste') {
      const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
      document.querySelector('.ai-input').dispatchEvent(e)
      return e.defaultPrevented
    }
    const t = document.querySelector('.ai-list')
    t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
    const cover = !!document.querySelector('.drop-cover')
    const e = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })
    t.dispatchEvent(e)
    return { prevented: e.defaultPrevented, cover }
  }, [kind, w, h, extra])
  const attCount = (n0) => page.waitForFunction((k) => window.__ev('AC.imgs.length') === k && document.querySelectorAll('.ai-atts .ai-att img').length === k, n0)

  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  ok((await n('.ai-cbar .ai-attach')) === 1 && await page.evaluate(() => document.querySelector('.ai-atts').hidden), 'compose: attach button, no attachments yet')
  ok(/이미지 첨부/.test(await page.getAttribute('.ai-attach', 'title')), 'attach: button explains itself', await page.getAttribute('.ai-attach', 'title'))

  // ---- 1. 첨부: 단추 · 붙여넣기 · 끌어 놓기 ----
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.ai-attach')])
  await chooser.setFiles({ name: 'red.png', mimeType: 'image/png', buffer: pngBuf })
  await attCount(1)
  ok(true, 'attach: picked image shows as a thumbnail')
  ok(await page.evaluate(() => !document.querySelector('.ai-send').disabled), 'attach: can send an image without text')
  const small = await ev('({ w: AC.imgs[0].w, h: AC.imgs[0].h, png: AC.imgs[0].url.startsWith("data:image/png") })')
  eq('attach: small PNG kept as is', small, { w: 64, h: 48, png: true })
  ok(await dropFile('paste', 3000, 1000), 'paste: image paste handled by the chat box')
  await attCount(2)
  const big = await ev('({ w: AC.imgs[1].w, h: AC.imgs[1].h, jpeg: AC.imgs[1].url.startsWith("data:image/jpeg") })')
  eq('attach: big image scaled to 1568px and sent as JPEG (opaque)', big, { w: 1568, h: 523, jpeg: true })
  eq('paste: with text on the clipboard the text wins (no attachment)', await dropFile('paste', 40, 40, '글'), false)
  const blocks0 = await ev("curPage().blocks.filter((b) => b.type === 'image').length")
  const dropped = await dropFile('drop', 30, 20)
  await attCount(3)
  ok(dropped.prevented && !dropped.cover, 'drop: dropping on the chat attaches (no page drop cover)', dropped)
  await page.waitForTimeout(300)
  eq('drop: nothing inserted into the page', await ev("curPage().blocks.filter((b) => b.type === 'image').length"), blocks0)
  await page.hover('.ai-atts .ai-att:nth-child(3)')
  await page.click('.ai-atts .ai-att:nth-child(3) .ai-x')
  await attCount(2)
  ok(true, 'remove: × takes an attachment off')
  await page.click('.ai-atts .ai-att:nth-child(1) img')
  await page.waitForSelector('.db-lightbox img')
  await page.keyboard.press('Escape')
  ok((await n('.db-lightbox')) === 0 && (await n('.ai-panel')) === 1, 'view: thumbnail opens big, Esc closes it and keeps the chat open')

  // ---- 2. 보내기: 메시지 조각 · 기록에는 열쇠만 · IndexedDB ----
  queue = [{ text: '빨간 그림과 파란 그림입니다.' }]
  await page.click('.ai-input')
  await send('이 그림들 설명해 줘')
  await idle()
  const s1 = last()
  eq('send: OpenAI via Responses API', s1.api, 'responses')
  const u1 = userItems(s1.raw)
  ok(u1.length === 1 && u1[0].text === '이 그림들 설명해 줘' && u1[0].images.length === 2 && u1[0].images.every((u) => /^data:image\/(png|jpeg);base64,/.test(u)), 'send: text and two input_image parts', u1.map((x) => ({ text: x.text, n: x.images.length })))
  ok(s1.raw.input.find((it) => it.role === 'user').content.filter((c) => c.type === 'input_image').every((c) => c.detail === 'auto'), 'send: images use detail auto')
  ok(await page.evaluate(() => document.querySelector('.ai-atts').hidden && !window.__ev('AC.imgs.length')), 'send: attachments cleared from the box')
  eq('bubble: two images above the text', await page.evaluate(() => [document.querySelectorAll('.ai-u .ai-uimgs .ai-att img').length, document.querySelector('.ai-u .ai-bubble').textContent]), [2, '이 그림들 설명해 줘'])
  const stored = await chats()
  const keys = JSON.parse(stored)[0].messages[0].images.map((x) => x.key)
  ok(keys.length === 2 && keys.every((k) => /^ai-[a-z0-9]+$/.test(k)) && !stored.includes('data:image'), 'history: only image keys in localStorage', { keys, size: stored.length })
  const idbKeys = () => page.evaluate(() => window.__ev("aiImgTx('readonly', (st) => st.getAllKeys()).then((r) => r.result)"))
  ok((await idbKeys()).filter((k) => keys.includes(k)).length === 2, 'history: images stored in IndexedDB', await idbKeys())
  eq('vision: learned that the model reads images', await ev("aiVisionSupport('openai', 'gpt-5-mini')"), 'yes')

  // 다음 질문에도 지난 그림이 함께 간다. 메모리에서 지워도 IndexedDB에서 다시 읽는다
  await ev('AI_IMG_CACHE.clear()')
  await ev('aiLoadChat(AC.chat.id)')
  await page.waitForFunction(() => [...document.querySelectorAll('.ai-u .ai-uimgs .ai-att img')].filter((i) => i.src.startsWith('data:')).length === 2)
  ok(true, 'reload: thumbnails come back from IndexedDB')
  queue = [{ text: '네.' }]
  await send('첫 번째 그림의 색은?')
  await idle()
  const u2 = userItems(last().raw)
  ok(u2.length === 2 && u2[0].images.length === 2 && u2[1].images.length === 0, 'history: earlier images sent again with the next question', u2.map((x) => x.images.length))

  // 이 브라우저에 그림이 없는 기록: 그림 자리 · 모델에는 글 표시
  await page.click('.ai-ib[title="새 채팅"]')
  await ev("(() => { AC.chat = aiNewChat(); AC.chat.messages.push({ role: 'user', content: '이거 봐', at: nowIso(), images: [{ key: 'ai-gone' }] }, { role: 'assistant', content: '봤습니다.', at: nowIso() }); aiRender() })()")
  await page.waitForSelector('.ai-u .ai-att.missing')
  ok(true, 'missing: image gone from this browser shows a placeholder')
  queue = [{ text: '알겠습니다.' }]
  await send('다시 봐')
  await idle()
  const u3 = userItems(last().raw)
  ok(u3[0].images.length === 0 && /no longer available/.test(u3[0].text), 'missing: model gets a note instead of the image', u3[0])

  // ---- 3. view_images: 문서의 이미지 블록을 모델에게 보인다 ----
  await ev(`commit(() => { S.doc.assets['img-aitest'] = ${JSON.stringify(png)}; const p = curPage(); p.blocks.push(newBlock('image', { src: 'asset:img-aitest', caption: '빨간 상자' }), newBlock('image', { src: 'https://img.example/ok.png' }), newBlock('image', { src: 'https://img.example/blocked.png' })) })`)
  const imgIds = await ev("curPage().blocks.filter((b) => b.type === 'image').map((b) => b.id)")
  await page.click('.ai-ib[title="새 채팅"]')
  queue = [{ calls: [['view_images', { page_id: 'p-start' }]] }, { text: '빨간 상자가 보입니다.' }]
  await send('이 페이지 그림에 뭐가 있어?')
  await idle()
  const v1 = reqs[reqs.length - 2], v2 = last()
  ok(/view_images/.test(v1.body.messages[0].content), 'view: system prompt tells the model to call view_images')
  ok((v1.body.tools || []).some((t) => t.function.name === 'view_images'), 'view: tool offered')
  const out = JSON.parse(v2.raw.input.find((it) => it.type === 'function_call_output').output)
  ok(out.total_images === 3 && out.shown.length === 2 && out.shown[0].block_id === imgIds[0] && out.shown[1].block_id === imgIds[1], 'view: local and CORS-readable images shown', out)
  ok(out.failed && out.failed.length === 1 && out.failed[0].block_id === imgIds[2] && /does not let pages read it/.test(out.failed[0].error), 'view: blocked remote image reported, not sent', out.failed)
  ok(!JSON.stringify(out).includes('data:image'), 'view: tool result JSON carries no image data')
  const k = v2.raw.input.findIndex((it) => it.type === 'function_call_output'), after = v2.raw.input[k + 1]
  ok(after && after.role === 'user' && after.content.filter((c) => c.type === 'input_image').length === 2 && /view_images/.test(after.content[0].text) && after.content[0].text.includes('빨간 상자'), 'view: images follow the tool result as a user message', after && after.content.map((c) => c.type))
  ok(/“시작하기”의 이미지 2장 봄/.test(await page.locator('.ai-a:last-child .ai-step-t').first().textContent()), 'view: step line says how many images were seen')
  ok(!(await chats()).includes('data:image'), 'view: tool images are not kept in the history')
  queue = [{ text: '네.' }]
  await send('고마워')
  await idle()
  ok(!JSON.stringify(last().raw).includes('data:image'), 'view: next question does not resend tool images')

  // ---- 4. OpenRouter(Chat Completions): image_url 조각 ----
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('offidia:ai-providers')); s.active = 'openrouter'; localStorage.setItem('offidia:ai-providers', JSON.stringify(s)) })
  await page.click('.ai-ib[title="새 채팅"]')
  await dropFile('paste', 50, 50)
  await attCount(1)
  queue = [{ text: '파란 사각형입니다.' }]
  await send('무엇이 보여?')
  await idle()
  const o1 = last()
  const oc = o1.body.messages.find((m) => m.role === 'user').content
  ok(o1.api === 'openrouter' && Array.isArray(oc) && oc[0].type === 'text' && oc[0].text === '무엇이 보여?' && oc[1].type === 'image_url' && /^data:image\//.test(oc[1].image_url.url), 'openrouter: text + image_url parts', Array.isArray(oc) ? oc.map((c) => c.type) : oc)
  ok(!o1.body.messages.some((m) => '_aux' in m || '_items' in m), 'openrouter: no internal fields sent')

  // ---- 5. 이미지를 못 읽는 모델: 글 표시로 다시 보내고 알린다 · 기억해서 다음부터는 처음부터 빼고 view_images도 주지 않는다 ----
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('offidia:ai-providers')); s.openrouter.model = 'acme/blind'; localStorage.setItem('offidia:ai-providers', JSON.stringify(s)) })
  await page.click('.ai-ib[title="새 채팅"]')
  eq('blind: unknown before trying', await ev("aiVisionSupport('openrouter', 'acme/blind')"), '')
  await dropFile('paste', 50, 50)
  await attCount(1)
  const before = reqs.length
  queue = [{ error: [404, 'No endpoints found that support image input'], ifImages: true }, { text: '그림은 못 보지만 답합니다.' }]
  await send('이 그림 뭐야?')
  await idle()
  eq('blind: retried once', reqs.length - before, 2)
  const b2 = last().body.messages.find((m) => m.role === 'user')
  ok(typeof b2.content === 'string' && /이 그림 뭐야\?/.test(b2.content) && /Image omitted/.test(b2.content) && !hasImg(last().raw), 'blind: retry carries a note instead of the image', b2.content)
  ok(/이미지를 읽지 못해 이미지 없이 보냈습니다/.test(await page.locator('.ai-a:last-child .ai-note').first().textContent()), 'blind: user is told the image was left out')
  ok((await n('.ai-a:last-child .ai-err')) === 0, 'blind: no error shown')
  eq('blind: learned', await ev("aiVisionSupport('openrouter', 'acme/blind')"), 'no')
  ok(await page.evaluate(() => document.querySelector('.ai-attach').classList.contains('warn') && /이미지 못 읽음/.test(document.querySelector('.ai-model-btn').title)), 'blind: attach button and model button warn')
  const before2 = reqs.length
  queue = [{ text: '네.' }]
  await send('다시 물어볼게')
  await idle()
  eq('blind: known model gets one request without images', reqs.length - before2, 1)
  ok(!hasImg(last().raw) && !(last().body.tools || []).some((t) => t.function.name === 'view_images') && !/view_images/.test(last().body.messages[0].content), 'blind: no images, no view_images tool, no prompt about it')
  await dropFile('paste', 20, 20)
  await page.waitForFunction(() => /이미지를 읽지 못합니다/.test((document.querySelector('.toast') || {}).textContent || ''))
  ok(true, 'blind: attaching warns the model cannot read images')
  await page.click('.ai-ib[title="새 채팅"]')

  // ---- 6. 이미지를 읽는지 미리 아는 길: OpenRouter 목록 · OpenAI 이름 ----
  await ev("aiFetchModels('openrouter')")
  eq('list: input_modalities without image → no (acme/vision was learned by trying)', await ev("[aiVisionSupport('openrouter', 'acme/textonly'), aiVisionSupport('openrouter', 'acme/textonly:free'), aiVisionSupport('openrouter', 'acme/vision'), aiVisionSupport('openrouter', 'acme/unknown')]"), ['no', 'no', 'yes', ''])
  eq('name: OpenAI guesses', await ev("['gpt-5-mini', 'gpt-4o', 'gpt-4.1-nano', 'o3', 'gpt-3.5-turbo', 'o3-mini', 'gpt-4', 'my-model'].map((m) => aiVisionSupport('openai', m))"), ['yes', 'yes', 'yes', 'yes', 'no', 'no', 'no', ''])
  eq('regex: capability errors only', await ev("['Invalid content type. image_url is only supported by certain models.', 'This model does not support image inputs.', 'Invalid image data', 'Image exceeds the maximum size'].map((m) => AI_NOIMAGE_RE.test(m))"), [true, true, false, false])

  // ---- 7. 한도 · 치우기 ----
  const many = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 8; c.height = 8
    const files = []
    for (let i = 0; i < 12; i++) { const g = c.getContext('2d'); g.fillStyle = `rgb(${i * 20},0,0)`; g.fillRect(0, 0, 8, 8); files.push(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], `c${i}.png`, { type: 'image/png' })) }
    await window.__ev('aiAttachFiles')(files)
    return window.__ev('AC.imgs.length')
  })
  eq('limit: at most 10 images per message', many, 10)
  await page.click('.ai-ib[title="새 채팅"]')
  eq('new chat: attachments cleared', await ev('AC.imgs.length'), 0)
  await ev("aiImgPut([{ key: 'ai-orphan', url: 'data:image/png;base64,AAAA' }]).then(() => AI_IMG_CACHE.delete('ai-orphan'))")
  ok((await idbKeys()).includes('ai-orphan'), 'gc: orphan stored')
  await ev('aiImgGc()')
  const kept = await idbKeys()
  ok(!kept.includes("ai-orphan") && keys.every((x) => kept.includes(x)), "gc: orphan removed, images of saved chats kept", kept)
  const firstChat = JSON.parse(await chats()).find((c) => c.messages.some((m) => m.images && m.images.some((x) => keys.includes(x.key))))
  await ev(`(() => { AI_IMG_CACHE.clear(); aiDeleteChat(${JSON.stringify(firstChat.id)}) })()`)
  let gone = false
  for (let t = 0; t < 40 && !gone; t++) { await page.waitForTimeout(150); gone = !(await idbKeys()).some((x) => keys.includes(x)) }
  ok(gone, 'gc: deleting a chat removes its images', await idbKeys())

  await page.screenshot({ path: H.tmp('shot-ai-images.png') })
  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
