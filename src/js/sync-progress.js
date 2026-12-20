// ===================================================================
// 저장 진행: 동기화 저장이 길어지면 얼마나 보냈는지와 남은 시간을 보인다
// ===================================================================
// · 대상: 연결된 곳에 쓰는 저장(sync-file.js의 writeNow — 로컬 파일 · 클라우드 · 서버)과 클라우드에 새 파일 올리기(cloud-ui.js).
// · 대부분의 저장은 SAVE_PROG.show 안에 끝나므로 지금처럼 "저장 중…"만 잠깐 보인다. 그보다 길어지면 상태 표시가 차례로 바뀐다:
//     "저장 준비 중…"            문서를 HTML로 묶기(큰 문서는 자산 Blob 만들기) · 토큰 갱신 · 쓰기 전 버전 확인
//     "저장 중… 42% · 약 8초 남음" 보내는 중. 작은 막대가 붙고, 툴팁에 보낸 양 / 전체와 속도가 보인다
//     "저장 마무리 중…"          다 보냈고 서버의 응답 · 파일 닫기를 기다린다
// · 보낸 바이트: 클라우드 · 서버는 XMLHttpRequest의 업로드 진행으로 잰다(fetch는 올리는 진행을 알려 주지 않는다 — xhrSend).
//   로컬 파일은 큰 데이터를 SAVE_PROG.chunk씩 나눠 쓰며 센다(writeChunked). 작은 것은 한 번에 쓴다(금방 끝난다).
// · 남은 시간 = 남은 바이트 ÷ 최근 SAVE_PROG.window 동안의 속도. SAVE_PROG.measure만큼 잰 뒤부터 보이고, 글은 SAVE_PROG.text마다만 바꾼다.
// · 진행을 모르는 저장(작은 로컬 쓰기, 다른 출처의 WebDAV 주소 — 넘겨주기를 막으려고 fetch로 보낸다)은 "저장 중…"만 보인다.
// · 내려받기(클라우드 · 서버의 최신 내용)도 같은 추적기로 잰다: 응답 본문을 조각으로 읽으며 센다(readBody). 전체는 미리 본 파일 크기다.
//   보이는 곳은 그때 하는 일을 따른다(loadTracker): 클라우드에 잇는 중이면 위쪽 띠(cloudBusyBar), 이어진 뒤 바뀐 내용을 받으면 상태 표시
//   "불러오는 중… 20% · 약 8초 남음", 그 밖에 처음 잇는 중이면 알림.
// · 동기화 중: 다른 곳과 내용을 맞추는 동안(클라우드에 잇는 중 · 연결이 끊겼다가 다시 저장하는 중)은 상태 표시가 "동기화 중… 20% · 약 8초 남음"이다
//   (sync-file.js의 syncingNow). 보기 모드에서도 보인다. 끊겼다가 다시 저장하는 것이 오래 걸리면 위쪽 띠에도 알린다(syncRetryBand).
// show: 이보다 오래 걸리면 진행을 보인다 · tick: 다시 그릴지 보는 간격 · window: 속도를 재는 구간 · measure: 남은 시간을 내기 전에 잴 시간
// text: 남은 시간 · 속도를 다시 내는 간격 · chunk: 로컬 파일에 나눠 쓰는 크기
const SAVE_PROG = { show: 600, tick: 200, window: 5000, measure: 1000, text: 1000, chunk: 16 << 20 }

/**
 * 저장 하나의 진행을 잰다. draw: 다시 그릴 때(상태 표시 · 알림). 보일 때가 된 뒤에만, 바뀐 것이 있거나 SAVE_PROG.text마다 부른다.
 * 쓰는 쪽: progress(sent, total) — 보내는 동안 부른다(total이 0이면 진행을 모른다). 끝나면 stop().
 * 읽는 쪽: shown(보일 만큼 오래 걸렸다) · text() 상태 표시 글('' 이면 아직 보이지 않는다) · brief() '42% · 약 8초 남음'
 *         · frac() 막대의 비율(모르면 -1) · detail() 툴팁 '12 MB / 29 MB · 2.1 MB/s'
 * now: 시계(테스트가 바꾼다)
 */
function saveTracker(draw, now = () => performance.now()) {
  const t = {
    t0: now(), phase: 'prepare', sent: 0, total: 0, samples: [], eta: '', etaAt: -Infinity, drawn: 0, changed: true, done: false, timer: 0,
    get shown() { return now() - t.t0 >= SAVE_PROG.show },
    progress(sent, total) {
      if (t.done) return
      sent = Math.max(0, +sent || 0); total = Math.max(0, +total || 0)
      // 처음이거나 다시 보낸다(토큰을 새로 받고 · 412 뒤 다시 쓰기): 속도를 처음부터 잰다
      if (t.phase !== 'send' || total !== t.total || sent < t.sent) { t.samples = []; t.eta = ''; t.etaAt = -Infinity }
      t.phase = 'send'; t.sent = Math.min(sent, total || sent); t.total = total
      const n = now(), s = t.samples
      s.push([n, t.sent])
      while (s.length > 2 && n - s[1][0] >= SAVE_PROG.window) s.shift()
      t.changed = true
    },
    /** 최근 구간의 속도(바이트/초). 아직 충분히 재지 못했으면 0 */
    rate() {
      const s = t.samples, n = now()
      if (s.length < 2 || n - s[0][0] < SAVE_PROG.measure) return 0
      return Math.max(0, (s[s.length - 1][1] - s[0][1]) / ((n - s[0][0]) / 1000))
    },
    /** '약 8초 남음'. 아직 잴 수 없거나 멈춰 있으면 '' */
    left() {
      const n = now()
      if (n - t.etaAt < SAVE_PROG.text) return t.eta
      t.etaAt = n
      const r = t.rate()
      t.eta = r > 0 && t.total > t.sent ? tt('약 {left} 남음', { left: saveDur(((t.total - t.sent) / r) * 1000) }) : ''
      return t.eta
    },
    brief() {
      if (t.phase !== 'send' || !t.total || t.sent >= t.total) return ''
      const left = t.left()
      return Math.floor((t.sent / t.total) * 100) + '%' + (left ? ' · ' + left : '')
    },
    text() {
      if (!t.shown) return ''
      if (t.phase === 'prepare') return tt('저장 준비 중…')
      if (!t.total) return tt('저장 중…')
      if (t.sent >= t.total) return tt('저장 마무리 중…')
      return tt('저장 중…') + ' ' + t.brief()
    },
    /** 내려받기의 상태 표시 글: '불러오는 중… 20% · 약 8초 남음' */
    loadText() { const b = t.brief(); return tt('불러오는 중…') + (b ? ' ' + b : '') },
    frac() { return t.phase === 'send' && t.total ? Math.min(1, t.sent / t.total) : -1 },
    detail() {
      if (t.phase !== 'send' || !t.total) return ''
      const r = t.rate()
      return (fmtBytes(t.sent) || '0 B') + ' / ' + fmtBytes(t.total) + (r ? ' · ' + fmtBytes(r) + '/s' : '')
    },
    stop() { t.done = true; clearInterval(t.timer) },
  }
  t.timer = setInterval(() => {
    if (t.done || !t.shown) return
    const n = now()
    if (!t.changed && n - t.drawn < SAVE_PROG.text) return
    t.changed = false; t.drawn = n
    draw(t)
  }, SAVE_PROG.tick)
  return t
}
/** 남은 시간 글(짧은 저장용): 10초 안은 1초, 1분 안은 5초, 10분 안은 10초 단위로 둥근다. 더 길면 분 · 시간(notionDur) */
function saveDur(ms) {
  const s = Math.max(1, Math.round(ms / 1000))
  if (s < 10) return tt('{n}초', { n: s })
  if (s < 60) return tt('{n}초', { n: Math.min(55, Math.round(s / 5) * 5) })
  if (s < 600) {
    const r = Math.round(s / 10) * 10, m = Math.floor(r / 60), x = r % 60
    return x ? tt('{m}분 {s}초', { m, s: x }) : tt('{n}분', { n: m })
  }
  return notionDur(ms)
}

/**
 * 클라우드 · 서버 파일(hd)에서 최신 내용을 내려받는 진행. size: 파일 정보에서 본 크기. 돌려주는 값은 추적기(progress · stop).
 * 보이는 곳: hd가 이어진 곳이면 상태 표시(F.load). 아니면 저장 대상으로 삼으려고 받는 중이다(F.join): 상태 표시가 "동기화 중…"이고,
 * 클라우드에 잇는 중이면 위쪽 띠(hd.onStep — cloud-ui.js의 cloudBusyBar), 그 밖이면 알림에도 보인다. 끝나면 상태 표시를 되돌리고, 띄운 알림은 걷는다.
 */
function loadTracker(hd, size) {
  let toasted = ''
  const t = saveTracker(() => {
    if (F.handle === hd && !hd.onStep) { F.load = t; renderStatus(); return }
    t.label = handleLabel(hd); F.join = t; renderStatus()
    if (hd.onStep) hd.onStep('read', size, t)
    else {
      toasted = tt('{target}에서 내려받는 중…', { target: handleLabel(hd) })
      const b = t.brief()
      toastUpdate(b ? toasted + ' ' + b : toasted, 10000)
    }
  })
  const stop = t.stop
  t.stop = () => {
    stop()
    if (F.load === t) { F.load = null; renderStatus() }
    if (F.join === t) { F.join = null; renderStatus() }
    if (toasted && toastEl && !toastEl.hidden && toastEl.textContent.startsWith(toasted)) hideToast()
  }
  return t
}

/**
 * 위쪽 띠의 진행 표시: 돌림표 · 무엇을 하는지(head()) · 단계(what) · 막대와 '20% · 약 8초 남음' · 단추(buttons()).
 * 같은 kind의 띠가 이미 떠 있으면 단계와 막대만 고친다. prog: 진행(saveTracker) — 없거나 비율을 모르면 막대를 감춘다. barLabel: 막대의 이름.
 * 막대와 남은 시간은 자주 바뀌므로 알려 주는 자리(role=status) 밖에 둔다 — 화면 낭독기가 1초마다 읽지 않게
 */
function progressBand(kind, head, what, prog, barLabel, buttons) {
  if (!(bannerKind() === kind && $('.cl-bar-step', ui.banner))) {
    showBanner(kind, [h('span', { class: 'cl-spin', 'aria-hidden': 'true' }),
      h('span', { class: 'grow', role: 'status' }, head(), ' ', h('span', { class: 'cl-bar-step' }, what)),
      h('span', { class: 'cl-bar-prog', hidden: true },
        h('span', { class: 'sbar', role: 'progressbar', 'aria-label': barLabel, 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('i')),
        h('span', { class: 'cl-bar-eta' })),
      ...buttons()])
  }
  const B = ui.banner, st = $('.cl-bar-step', B), pg = $('.cl-bar-prog', B)
  if (st.textContent !== what) st.textContent = what
  const frac = prog ? prog.frac() : -1
  pg.hidden = frac < 0
  if (frac < 0) return
  const pct = Math.floor(frac * 100), bar = $('.sbar', pg)
  bar.setAttribute('aria-valuenow', String(pct))
  $('i', bar).style.width = pct + '%'
  $('.cl-bar-eta', pg).textContent = prog.brief()
  pg.title = prog.detail()
}
/**
 * 연결이 끊겼다가(저장 · 읽기 실패 — "연결 끊김 · 다시 시도 중") 다시 저장하는 것이 오래 걸린다: 위쪽 띠에 다시 동기화하는 중임을 알린다.
 * 상태 표시는 "동기화 중… 42% · 약 8초 남음"이다(sync-file.js의 syncingNow). 다른 것을 묻는 띠(충돌 · 임시본 …)는 덮지 않는다.
 * 저장이 끝나면(성공이든 실패든) 걷는다(syncRetryBandHide). 빨리 실패하는 다시 시도(오프라인)는 SAVE_PROG.show 안에 끝나 띠가 뜨지 않는다.
 */
function syncRetryBand(hd, prog) {
  if (bannerKind() && bannerKind() !== 'sync-retry') return
  const what = prog.phase === 'send' && prog.total ? tt('변경 내용 올리기 · {size}', { size: cloudSize(prog.total) }) : tt('변경 내용 올리기')
  progressBand('sync-retry', () => ttParts('{target}에 다시 연결해 동기화하는 중…', { target: h('b', null, handleLabel(hd)) }), what, prog, tt('변경 내용 올리기'), () => [])
}
function syncRetryBandHide() { if (bannerKind() === 'sync-retry') hideBanner() }
/**
 * 성공한 fetch 응답의 본문을 조각으로 읽으며 받은 바이트를 progress(loaded, total)로 알린다(내려받기 진행).
 * total: 미리 아는 크기(파일 정보). 없으면 Content-Length. 받은 것이 그보다 커지면(압축된 응답의 길이였다) 모름(0)으로 알린다.
 * alive: 조각을 받을 때마다 부른다(시간 제한을 마지막 진행부터 재게). 모인 조각은 SAVE_PROG.chunk마다 Blob으로 넘겨 탭의 메모리에 쌓지 않는다.
 * as가 'blob'이면 Blob, 아니면 글(UTF-8).
 */
async function readBody(r, { as, total, progress, alive }) {
  if (!r.body || typeof r.body.getReader !== 'function') return as === 'blob' ? r.blob() : r.text()
  total = total > 0 ? total : +r.headers.get('content-length') || 0
  const reader = r.body.getReader(), parts = []
  let buf = [], held = 0, got = 0
  progress(0, total)
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (alive) alive()
    buf.push(value); held += value.length; got += value.length
    if (held >= SAVE_PROG.chunk) { parts.push(new Blob(buf)); buf = []; held = 0 }
    progress(got, got <= total ? total : 0)
  }
  if (buf.length) parts.push(new Blob(buf))
  const blob = new Blob(parts, { type: r.headers.get('content-type') || '' })
  return as === 'blob' ? blob : blob.text()
}

/** 로컬 파일 쓰기(createWritable). 큰 데이터는 SAVE_PROG.chunk씩 나눠 쓰며 쓴 만큼을 onProgress(sent, total)로 알린다. 작은 것은 한 번에 */
async function writeChunked(w, data, onProgress) {
  const C = SAVE_PROG.chunk
  if (typeof data === 'string' && data.length > C) data = new Blob([data]) // 큰 글도 나눠 쓴다(쓴 만큼을 알 수 있게)
  const size = typeof data === 'string' ? 0 : data.size
  if (size <= C) { if (onProgress) onProgress(0, 0); await w.write(data); return }
  if (onProgress) onProgress(0, size)
  for (let off = 0; off < size; off += C) {
    const end = Math.min(size, off + C)
    await w.write(data.slice(off, end))
    if (onProgress) onProgress(end, size)
  }
}

/**
 * 올리기 요청: fetch 대신 XMLHttpRequest로 보낸다. 보낸 바이트를 o.progress(loaded, total)로 알려 준다(fetch는 알려 주지 않는다).
 * o: { method, headers, body, timeout, signal, progress, credentials('include'이면 다른 출처에도 쿠키 · 인증을 싣는다. 같은 출처는 늘 싣는다) }
 * 시간 제한(timeout)은 마지막 진행부터 잰다: 큰 파일이 느리게라도 올라가는 동안에는 끊지 않는다.
 * 돌려주는 값은 cloudFetch · davFetch가 fetch 응답을 읽은 것과 같은 모양 { status, ok, headers.get(), body(글) }.
 * 실패는 이름으로 나눈다: AbortError(signal) · TimeoutError · NetworkError. 부르는 쪽이 자기 글로 바꾼다.
 */
function xhrSend(url, o = {}) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    let timer = 0, over = false
    const end = () => { over = true; clearTimeout(timer); if (o.signal) o.signal.removeEventListener('abort', onAbort) }
    const fail = (name) => {
      if (over) return
      end()
      try { x.abort() } catch { /* 이미 끝났다 */ }
      const e = new Error(name); e.name = name; reject(e)
    }
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => fail('TimeoutError'), o.timeout || 120000) }
    const onAbort = () => fail('AbortError')
    if (o.signal) { if (o.signal.aborted) { fail('AbortError'); return } o.signal.addEventListener('abort', onAbort) }
    x.open(o.method || 'GET', url)
    x.withCredentials = o.credentials === 'include'
    for (const [k, v] of Object.entries(o.headers || {})) if (v != null) x.setRequestHeader(k, v)
    x.upload.onprogress = (e) => { arm(); if (o.progress) o.progress(e.loaded, e.lengthComputable ? e.total : 0) }
    x.onprogress = arm // 응답을 받는 동안에도 살아 있다
    x.onerror = () => fail('NetworkError')
    x.onload = () => {
      if (over) return
      end()
      resolve({ status: x.status, ok: x.status >= 200 && x.status < 300, headers: { get: (n) => x.getResponseHeader(n) }, body: x.responseText || '' })
    }
    arm()
    x.send(o.body == null ? null : o.body)
  })
}
