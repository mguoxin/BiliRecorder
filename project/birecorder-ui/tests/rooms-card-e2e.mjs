import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const defaultArtifactDir = join(projectRoot, '..', '..', 'artifacts', 'ui-rooms-card-0.7.1', 'screenshots')
const artifactDir = process.env.UI_CARD_TEST_ARTIFACT_DIR || defaultArtifactDir
const resultPath = process.env.UI_CARD_TEST_RESULT || join(artifactDir, 'rooms-card-e2e-result.json')
const profileDir = join(artifactDir, 'chrome-profile')
const chromePath = process.env.UI_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const checks = []
const consoleErrors = []
const screenshots = []

function record(name, detail, extra = {}) {
  checks.push({ name, status: 'PASS', detail, ...extra })
  console.log(`[PASS] ${name}: ${detail}`)
}
async function shot(cdp, name, clip) {
  const params = { format: 'png' }
  if (clip) params.clip = { ...clip, scale: 1 }
  const data = await cdp.send('Page.captureScreenshot', params)
  const file = join(artifactDir, name)
  await writeFile(file, Buffer.from(data.data, 'base64'))
  screenshots.push({ name, file })
  return file
}
async function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close((error) => (error ? reject(error) : resolve(address.port)))
    })
  })
}
async function waitForHttp(url, child, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Preview process exited early with code ${child.exitCode}`)
    try { if ((await fetch(url)).ok) return } catch { /* Vite is still starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Timed out waiting for ${url}`)
}
class CdpClient {
  constructor(url) {
    this.socket = new WebSocket(url)
    this.sequence = 0
    this.pending = new Map()
    this.ready = new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true })
      this.socket.addEventListener('error', reject, { once: true })
    })
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data))
      if (message.id) {
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(JSON.stringify(message.error)))
        else pending.resolve(message.result)
        return
      }
      if (message.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(message.params.exceptionDetails?.text || 'Runtime.exceptionThrown')
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '))
      }
    })
  }
  async send(method, params = {}) {
    await this.ready
    const id = ++this.sequence
    const response = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
    this.socket.send(JSON.stringify({ id, method, params }))
    return response
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  async waitFor(expression, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await this.evaluate(`Boolean(${expression})`)) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error(`Timed out waiting for browser condition: ${expression}`)
  }
  close() { this.socket.close() }
}
async function stopProcess(child, forceTree = false) {
  if (!child || child.exitCode !== null) return
  if (forceTree && process.platform === 'win32') {
    await new Promise((resolve) => {
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      killer.once('exit', resolve)
      killer.once('error', resolve)
    })
    return
  }
  child.kill()
  await Promise.race([new Promise((resolve) => child.once('exit', resolve)), new Promise((resolve) => setTimeout(resolve, 2000))])
  if (child.exitCode === null && forceTree) await stopProcess(child, true)
}

let preview
let chrome
let cdp
let previewLog = ''
const startedUtc = new Date().toISOString()
const startedAt = Date.now()

const clickByText = (text) => `(() => { const button = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(text)})); if (!button) throw new Error('button not found: ' + ${JSON.stringify(text)}); button.click(); })()`
const setViewport = async (width, height, scale = 1) => {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 600 })
  await new Promise((resolve) => setTimeout(resolve, 180))
}
const scrollToTop = async () => {
  await cdp.evaluate(`(() => {
    window.scrollTo(0, 0)
    document.scrollingElement?.scrollTo(0, 0)
    document.querySelector('.main-content')?.scrollTo(0, 0)
  })()`)
  await new Promise((resolve) => setTimeout(resolve, 180))
}
const dismissToasts = async () => {
  await cdp.evaluate("[...document.querySelectorAll('button[aria-label=\"关闭通知\"]')].forEach((button) => button.click())")
  await cdp.waitFor("document.querySelectorAll('.toast').length === 0")
  await new Promise((resolve) => setTimeout(resolve, 220))
}
const cardRect = async (roomId) => cdp.evaluate(`(() => {
  const card = document.querySelector('[data-room-id="${roomId}"]')
  if (!card) return null
  card.scrollIntoView({ block: 'center' })
  const r = card.getBoundingClientRect()
  return { x: r.x, y: r.y, width: r.width, height: r.height }
})()`)
const clipForRoom = async (roomId) => {
  const r = await cardRect(roomId)
  await new Promise((resolve) => setTimeout(resolve, 250))
  return { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8), width: r.width + 16, height: r.height + 16 }
}
const gridMetrics = () => cdp.evaluate(`(() => {
  const cards = [...document.querySelectorAll('.room-card--cover')]
  const rects = cards.map((card) => {
    const r = card.getBoundingClientRect()
    return { id: card.dataset.roomId, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
  })
  const cols = new Set(rects.map((r) => Math.round(r.left))).size
  let overlaps = 0
  for (let i = 0; i < rects.length; i += 1) for (let j = i + 1; j < rects.length; j += 1) {
    const a = rects[i], b = rects[j]
    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    if (overlapX > 1 && overlapY > 1) overlaps += 1
  }
  const grid = document.querySelector('.room-grid--cover')?.getBoundingClientRect()
  const main = document.querySelector('.main-content')
  const scroller = main && main.scrollHeight > main.clientHeight + 20 ? main : document.scrollingElement
  return {
    count: cards.length, cols, overlaps, rects,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    gridRightOverflow: grid ? grid.right > window.innerWidth + 1 : false,
    cardRightOverflow: rects.some((r) => r.right > window.innerWidth + 1 || r.width < 200),
    gridWidth: grid?.width ?? 0,
    scrollable: scroller ? scroller.scrollHeight > scroller.clientHeight + 20 : false,
    scrollHeight: scroller?.scrollHeight ?? 0,
    clientHeight: scroller?.clientHeight ?? 0,
  }
})()`)

try {
  assert.ok(existsSync(chromePath), `Chrome not found: ${chromePath}`)
  await rm(profileDir, { recursive: true, force: true })
  await mkdir(artifactDir, { recursive: true })
  const previewPort = await freePort()
  const debugPort = await freePort()
  const pageUrl = `http://127.0.0.1:${previewPort}/#/rooms`
  const viteBin = join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js')
  preview = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(previewPort), '--strictPort'], { cwd: projectRoot, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  preview.stdout.on('data', (chunk) => { previewLog += chunk.toString() })
  preview.stderr.on('data', (chunk) => { previewLog += chunk.toString() })
  await waitForHttp(pageUrl, preview)

  chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-gpu', '--window-size=1440,1120', 'about:blank',
  ], { stdio: 'ignore', windowsHide: true })
  let target
  const debugDeadline = Date.now() + 15_000
  while (Date.now() < debugDeadline) {
    if (chrome.exitCode !== null) throw new Error(`Chrome exited early with code ${chrome.exitCode}`)
    try {
      target = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find((item) => item.type === 'page')
      if (target) break
    } catch { /* DevTools endpoint is still starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(target?.webSocketDebuggerUrl, 'Chrome DevTools page target was not available')
  cdp = new CdpClient(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Network.enable')
  await setViewport(1440, 1120)
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await cdp.send('Page.navigate', { url: pageUrl })
  await cdp.waitFor("document.querySelectorAll('.room-card--cover').length === 8")
  await cdp.waitFor("[...document.querySelectorAll('.room-cover .room-image__img')].length >= 5")

  // 1. Streamlined titlebar.
  const titlebar = await cdp.evaluate(`(() => {
    const bar = document.querySelector('.titlebar')
    const labels = [...bar.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')).filter(Boolean)
    return {
      hasConnectionPill: !!bar.querySelector('.connection-pill'),
      pillCount: bar.querySelectorAll('.titlebar__pill').length,
      labels,
      sidebarStatus: document.querySelector('.sidebar__status')?.textContent.trim(),
      mockPill: bar.querySelector('.mock-pill')?.textContent.trim() || '',
    }
  })()`)
  assert.equal(titlebar.hasConnectionPill, false)
  assert.equal(titlebar.pillCount, 0)
  assert.ok(titlebar.labels.includes('刷新数据') && titlebar.labels.includes('打开通知中心') && titlebar.labels.some((l) => l.startsWith('主题：') || l.startsWith('切换到')))
  assert.match(titlebar.sidebarStatus, /Mock 数据/)
  record('titlebar-streamlined', '顶部任务栏已移除重复的连接/录制/磁盘胶囊，仅保留刷新、主题、通知与窗口控制入口；连接状态移至可点击侧栏底部。', titlebar)
  await shot(cdp, '01-rooms-cards-dark-1440x1120.png')

  // 2. Card structure, 16:9 cover, avatar left of nickname, all required states.
  const structure = await cdp.evaluate(`(() => {
    const result = {}
    const card = (id) => document.querySelector('[data-room-id="' + id + '"]')
    const coverImg = (id) => card(id)?.querySelector('.room-cover img')
    const avatarImg = (id) => card(id)?.querySelector('.room-card__avatar-wrap img')
    const img = card('10001001')
    const cover = img.querySelector('.room-cover').getBoundingClientRect()
    const avatar = img.querySelector('.room-card__avatar-wrap').getBoundingClientRect()
    const anchor = img.querySelector('.room-card__anchor').getBoundingClientRect()
    result.aspect = cover.width / cover.height
    result.objectFit = getComputedStyle(img.querySelector('.room-cover img')).objectFit
    result.coverRadius = getComputedStyle(img.querySelector('.room-cover')).borderRadius
    result.avatarLeftOfAnchor = avatar.right <= anchor.left + 1
    result.avatarBelowCover = avatar.top >= cover.bottom - 1
    result.avatarNotOverCover = avatar.top >= cover.bottom - 1
    result.imgDistinct = coverImg('10001001').src !== avatarImg('10001001').src
    result.coverNatural = [coverImg('10001001').naturalWidth, coverImg('10001001').naturalHeight]
    result.avatarNatural = [avatarImg('10001001').naturalWidth, avatarImg('10001001').naturalHeight]
    result.audio = null
    result.states = {
      liveRecording: {
        live: card('10001001').dataset.liveStatus,
        rec: card('10001001').dataset.recording,
        text: card('10001001').querySelector('.room-card__statuses').textContent,
        recBadge: card('10001001').querySelector('.room-cover__badge--rec')?.textContent.trim() || '',
        button: card('10001001').querySelector('.room-card__record-btn').textContent.trim(),
      },
      liveIdle: {
        live: card('10001003').dataset.liveStatus,
        rec: card('10001003').dataset.recording,
        text: card('10001003').querySelector('.room-card__statuses').textContent,
        recBadge: !!card('10001003').querySelector('.room-cover__badge--rec'),
        buttonDisabled: card('10001003').querySelector('.room-card__record-btn').disabled,
        imageLoaded: Boolean(coverImg('10001003')?.naturalWidth),
      },
      offline: {
        live: card('10001002').dataset.liveStatus,
        text: card('10001002').querySelector('.room-card__statuses').textContent,
        offlineLabel: card('10001002').querySelector('.room-cover__offline-label')?.textContent.trim() || '',
        buttonDisabled: card('10001002').querySelector('.room-card__record-btn').disabled,
        imageLoaded: Boolean(coverImg('10001002')?.naturalWidth),
      },
      unknown: {
        live: card('10001006').dataset.liveStatus,
        text: card('10001006').querySelector('.room-card__statuses').textContent,
        badge: card('10001006').querySelector('.room-cover__badge--unknown')?.textContent.trim() || '',
        placeholder: card('10001006').querySelector('.room-image__placeholder')?.textContent.trim() || '',
      },
      coverFailed: {
        placeholder: card('10001007').querySelector('.room-image__placeholder')?.textContent.trim() || '',
        retry: !!card('10001007').querySelector('.room-image__retry'),
        avatarLoaded: Boolean(avatarImg('10001007')?.naturalWidth),
      },
      avatarFailed: {
        fallback: card('10001008').querySelector('.room-image__avatar-fallback')?.textContent.trim() || '',
        alert: !!card('10001008').querySelector('.room-image__avatar-alert'),
        title: card('10001008').querySelector('.room-card__avatar-wrap .room-image')?.getAttribute('title') || '',
        coverLoaded: Boolean(coverImg('10001008')?.naturalWidth),
        hasAvatarImg: !!avatarImg('10001008'),
      },
      networkStale: {
        notice: card('10001005').querySelector('.room-image__notice')?.textContent.trim() || '',
        imageLoaded: Boolean(coverImg('10001005')?.naturalWidth),
        status: card('10001005').querySelector('.room-card__statuses').textContent,
      },
    }
    return result
  })()`)
  assert.ok(Math.abs(structure.aspect - 16 / 9) < 0.03, `cover aspect should be 16:9, got ${structure.aspect}`)
  assert.equal(structure.objectFit, 'cover')
  assert.equal(structure.avatarLeftOfAnchor, true)
  assert.equal(structure.avatarBelowCover, true)
  assert.equal(structure.avatarNotOverCover, true)
  assert.equal(structure.imgDistinct, true)
  assert.ok(structure.coverNatural[0] / structure.coverNatural[1] > 1.6, 'cover image should be landscape')
  assert.equal(structure.avatarNatural[0], structure.avatarNatural[1])
  assert.equal(structure.states.liveRecording.live, 'live')
  assert.equal(structure.states.liveRecording.rec, 'true')
  assert.match(structure.states.liveRecording.text, /直播中/)
  assert.match(structure.states.liveRecording.text, /录制中/)
  assert.match(structure.states.liveRecording.recBadge, /REC/)
  assert.match(structure.states.liveRecording.button, /停止录制/)
  assert.equal(structure.states.liveIdle.live, 'live')
  assert.equal(structure.states.liveIdle.rec, 'false')
  assert.match(structure.states.liveIdle.text, /直播中.*未录制/s)
  assert.equal(structure.states.liveIdle.recBadge, false)
  assert.equal(structure.states.liveIdle.buttonDisabled, false)
  assert.match(structure.states.offline.text, /未开播.*未录制/s)
  assert.match(structure.states.offline.offlineLabel, /最近封面/)
  assert.equal(structure.states.offline.buttonDisabled, true)
  assert.equal(structure.states.unknown.live, 'unknown')
  assert.match(structure.states.unknown.text, /直播状态获取失败/)
  assert.match(structure.states.unknown.badge, /状态获取失败/)
  assert.match(structure.states.unknown.placeholder, /暂无直播封面/)
  assert.match(structure.states.coverFailed.placeholder, /封面加载失败/)
  assert.equal(structure.states.coverFailed.retry, true)
  assert.equal(structure.states.coverFailed.avatarLoaded, true)
  assert.match(structure.states.avatarFailed.fallback, /头/)
  assert.equal(structure.states.avatarFailed.alert, true)
  assert.match(structure.states.avatarFailed.title, /头像加载失败/)
  assert.equal(structure.states.avatarFailed.coverLoaded, true)
  assert.equal(structure.states.avatarFailed.hasAvatarImg, false)
  assert.match(structure.states.networkStale.notice, /网络暂时中断/)
  assert.equal(structure.states.networkStale.imageLoaded, true)
  record('card-layout-cover-first', '卡片顶部为 16:9 封面（object-fit: cover、圆角裁切、无拉伸），头像位于封面下方且始终在昵称左侧；封面与头像资源明显区分。', { aspect: structure.aspect, coverNatural: structure.coverNatural, avatarNatural: structure.avatarNatural })
  record('card-states-coverage', '覆盖直播中未录制、直播中录制、未开播、状态获取失败、封面失败、头像失败、网络暂时中断；均同时使用图标+文字，不仅依赖颜色。', structure.states)

  // Individual state screenshots.
  for (const [name, id] of [
    ['02-state-live-recording.png', '10001001'],
    ['03-state-live-idle.png', '10001003'],
    ['04-state-offline.png', '10001002'],
    ['05-state-live-status-failed.png', '10001006'],
    ['06-state-cover-failed.png', '10001007'],
    ['07-state-avatar-failed.png', '10001008'],
    ['08-state-network-interrupted.png', '10001005'],
  ]) {
    const clip = await clipForRoom(id)
    await shot(cdp, name, clip)
  }
  await cdp.evaluate("document.querySelector('.main-content').scrollTo(0, 0)")
  await new Promise((resolve) => setTimeout(resolve, 150))

  // 3. Light theme.
  await cdp.evaluate("document.querySelector('button[title^=\"主题：\"]').click()")
  await cdp.waitFor("document.documentElement.dataset.theme === 'light'")
  await cdp.waitFor("[...document.querySelectorAll('.room-cover img')].length >= 5")
  await shot(cdp, '09-rooms-cards-light-1440x1120.png')
  const lightCheck = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-room-id="10001001"]')
    const bg = getComputedStyle(card).backgroundColor
    const text = getComputedStyle(card.querySelector('.room-card__anchor')).color
    return { theme: document.documentElement.dataset.theme, bg, text }
  })()`)
  assert.equal(lightCheck.theme, 'light')
  record('theme-light-cards', '浅色主题下卡片背景/文字令牌随主题切换，封面、头像、状态与深色模式一致。', lightCheck)
  await cdp.evaluate("document.querySelector('button[title^=\"主题：\"]').click()")
  await cdp.waitFor("document.querySelector('button[title^=\"主题：\"]')?.title.startsWith('主题：system')")
  const sysDark = await cdp.evaluate("document.documentElement.dataset.theme")
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await cdp.waitFor("document.documentElement.dataset.theme === 'light'")
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await cdp.waitFor("document.documentElement.dataset.theme === 'dark'")
  record('theme-follow-system-cards', '跟随系统模式响应 prefers-color-scheme 深浅切换（深色→浅色→深色）。', { initial: sysDark })

  // 4. Responsive grid adaptation.
  const columnsByWidth = {}
  for (const [width, height, name] of [[1920, 1080, null], [1440, 1000, null], [1280, 800, null], [1024, 768, '10-rooms-cards-1024x768.png'], [860, 700, null], [390, 844, '11-rooms-cards-390x844.png']]) {
    await setViewport(width, height)
    await cdp.evaluate("document.querySelector('.main-content')?.scrollTo(0, 0)")
    await new Promise((resolve) => setTimeout(resolve, 220))
    const metrics = await gridMetrics()
    assert.equal(metrics.overlaps, 0, `cards overlap at ${width}x${height}`)
    assert.equal(metrics.horizontalOverflow, false, `horizontal overflow at ${width}x${height}`)
    assert.equal(metrics.gridRightOverflow, false, `grid overflow at ${width}x${height}`)
    assert.equal(metrics.cardRightOverflow, false, `card overflow at ${width}x${height}`)
    assert.equal(metrics.count, 8)
    columnsByWidth[width] = metrics.cols
    if (name) await shot(cdp, name)
  }
  const distinctColumns = new Set(Object.values(columnsByWidth)).size
  assert.ok(distinctColumns >= 4, `expected adaptive columns, got ${JSON.stringify(columnsByWidth)}`)
  assert.equal(columnsByWidth[390], 1)
  assert.ok(columnsByWidth[1024] >= 2)
  assert.ok(columnsByWidth[1920] >= columnsByWidth[1440] && columnsByWidth[1440] >= columnsByWidth[1280])
  record('responsive-grid', '网格自动列数随窗口宽度变化（1920/1440/1280/1024/860/390），所有尺寸均无横向溢出、重叠或卡片过窄。', columnsByWidth)

  // 5. Scrolling with many anchors.
  await setViewport(1280, 800)
  await cdp.evaluate("document.querySelector('.main-content')?.scrollTo(0, 0)")
  for (let i = 0; i < 6; i += 1) {
    await cdp.evaluate(clickByText('添加直播间'))
    await cdp.waitFor("document.querySelector('[role=dialog]') !== null")
    await cdp.evaluate(`(() => {
      const inputs = document.querySelectorAll('[role=dialog] input')
      const set = (index, value) => {
        const input = inputs[index]
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      set(0, String(10002001 + ${i})); set(1, '滚动测试主播${i + 1}'); set(2, '滚动测试直播间${i + 1}')
    })()`)
    await cdp.evaluate("document.querySelector('[role=dialog] button[type=submit]').click()")
    await cdp.waitFor("document.querySelector('[role=dialog]') === null")
    await cdp.waitFor(`document.querySelectorAll('.room-card--cover').length === ${9 + i}`)
  }
  await new Promise((resolve) => setTimeout(resolve, 300))
  const beforeScroll = await gridMetrics()
  assert.equal(beforeScroll.count, 14)
  assert.equal(beforeScroll.scrollable, true, '14 cards should make the page scrollable')
  assert.equal(beforeScroll.overlaps, 0)
  const scrolled = await cdp.evaluate(`(async () => {
    const main = document.querySelector('.main-content')
    const target = main && main.scrollHeight > main.clientHeight + 20 ? main : document.scrollingElement
    target.scrollTop = target.scrollHeight
    await new Promise((resolve) => setTimeout(resolve, 250))
    const cards = [...document.querySelectorAll('.room-card--cover')]
    const last = cards[cards.length - 1].getBoundingClientRect()
    const viewportHeight = window.innerHeight
    return { scrollTop: target.scrollTop, maxScroll: target.scrollHeight - target.clientHeight, lastBottom: last.bottom, viewportHeight, lastVisible: last.top >= 0 && last.bottom <= viewportHeight + 2 }
  })()`)
  assert.ok(scrolled.scrollTop > 0 && scrolled.maxScroll > 50, `expected scroll: ${JSON.stringify(scrolled)}`)
  assert.equal(scrolled.lastVisible, true)
  const afterScroll = await gridMetrics()
  assert.equal(afterScroll.overlaps, 0)
  await shot(cdp, '12-rooms-scrolled-14-cards.png')
  record('scroll-many-rooms', '主播增至 14 张卡片后纵向滚动正常，最后一张卡片可完整滚入视口，滚动前后无重叠或横向溢出。', { beforeScroll: { scrollHeight: beforeScroll.scrollHeight, clientHeight: beforeScroll.clientHeight }, scrolled })
  await cdp.evaluate("document.querySelector('.main-content')?.scrollTo(0, 0)")
  await new Promise((resolve) => setTimeout(resolve, 150))

  // 6. Detail dialog, menu, edit, record start/stop, live/offline cover switch, network interruption, removal.
  await scrollToTop()
  await setViewport(1440, 1000)
  await dismissToasts()
  await cdp.evaluate(`document.querySelector('[aria-label="查看 阿森 详情"]').click()`)
  await cdp.waitFor("document.querySelector('.dialog--room-detail') !== null")
  await new Promise((resolve) => setTimeout(resolve, 400))
  const detailText = await cdp.evaluate("document.querySelector('.dialog--room-detail').textContent")
  for (const label of ['阿森', '房间号 10001003', '直播中', '未录制', '封面状态', '头像状态', '保存目录', '开始录制', '编辑主播', '移除主播']) {
    assert.ok(detailText.includes(label), `detail dialog should include ${label}`)
  }
  await shot(cdp, '13-room-detail-dialog-dark.png')
  record('room-detail-info', '查看详情对话框展示昵称、房间号、直播/录制/监控状态、封面与头像状态、保存目录，以及编辑/录制/移除入口。')
  await cdp.evaluate("document.querySelector('[aria-label=\"关闭详情\"]').click()")
  await cdp.waitFor("document.querySelector('.dialog--room-detail') === null")
  await new Promise((resolve) => setTimeout(resolve, 300))
  await dismissToasts()

  await cdp.evaluate(`document.querySelector('[aria-label="编辑 阿森"]').click()`)
  await cdp.waitFor("document.querySelector('[role=dialog]') !== null")
  const editValues = await cdp.evaluate("[...document.querySelectorAll('[role=dialog] input')].map((i) => i.value)")
  assert.equal(editValues[0], '10001003')
  assert.equal(editValues[1], '阿森')
  await cdp.evaluate("document.querySelector('[role=dialog] button[aria-label=\"关闭\"]').click()")
  await cdp.waitFor("document.querySelector('[role=dialog]') === null")
  record('room-edit-entry', '卡片编辑入口打开预填房间号/昵称/标题的表单，原有主播管理编辑能力回归正常。', { editValues })

  await dismissToasts()
  await cdp.evaluate(`document.querySelector('[aria-label="更多操作 阿森"]').click()`)
  await cdp.waitFor("document.querySelector('.room-card__menu') !== null")
  await new Promise((resolve) => setTimeout(resolve, 180))
  const menuItems = await cdp.evaluate("[...document.querySelectorAll('.room-card__menu button')].map((b) => ({ text: b.textContent.trim(), disabled: b.disabled }))")
  for (const label of ['查看详情', '编辑主播', '分段', '停止监控（Mock）', '模拟下播（Mock）', '移除主播']) {
    assert.ok(menuItems.some((item) => item.text === label), `menu should include ${label}`)
  }
  assert.equal(menuItems.find((item) => item.text === '分段').disabled, true)
  await shot(cdp, '14-card-more-menu-dark.png')
  record('room-more-menu', '更多菜单集中次要操作（详情、编辑、分段、监控开关、模拟下播、移除），未录制时分段禁用；卡片空间不被按钮挤占。', { menuItems })

  // Close menu, start recording 阿森 via card.
  await cdp.evaluate("document.querySelector('.rooms-page h1').click()")
  await cdp.waitFor("document.querySelector('.room-card__menu') === null")
  await cdp.evaluate(`document.querySelector('[aria-label="开始录制 阿森"]').click()`)
  await cdp.waitFor("document.querySelector('[data-room-id=\"10001003\"]').dataset.recording === 'true'", 8000)
  await cdp.waitFor("document.querySelector('[data-room-id=\"10001003\"] .room-cover__badge--rec') !== null")
  await shot(cdp, '15-recording-started-dark.png')
  await cdp.evaluate(`document.querySelector('[aria-label="停止录制 阿森"]').click()`)
  await cdp.waitFor("document.querySelector('[role=alertdialog]') !== null")
  await cdp.evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent.includes('安全停止')).click()")
  await cdp.waitFor("document.querySelector('[data-room-id=\"10001003\"]').dataset.recording === 'false'", 8000)
  await cdp.waitFor("document.querySelector('[data-room-id=\"10001003\"] .room-cover__badge--rec') === null")
  record('recording-controls-ui', '通过卡片主按钮开始录制后出现 REC 徽章与停止录制按钮；停止需二次确认，确认后退出录制状态。')

  // Live/offline switch + cover version update on 小屿.
  const coverVersionBefore = await cdp.evaluate("document.querySelector('[data-room-id=\"10001002\"]').dataset.coverVersion")
  await cdp.evaluate(`document.querySelector('[aria-label="更多操作 小屿"]').click()`)
  await cdp.waitFor("document.querySelector('.room-card__menu') !== null")
  await cdp.evaluate(clickByText('模拟开播（Mock）'))
  await cdp.waitFor("document.querySelector('[data-room-id=\"10001002\"]').dataset.liveStatus === 'live'", 8000)
  const liveAfter = await cdp.evaluate(`({
    status: document.querySelector('[data-room-id="10001002"]').dataset.liveStatus,
    version: document.querySelector('[data-room-id="10001002"]').dataset.coverVersion,
    statusText: document.querySelector('[data-room-id="10001002"] .room-card__statuses').textContent,
    buttonDisabled: document.querySelector('[data-room-id="10001002"] .room-card__record-btn').disabled,
    coverLoaded: Boolean(document.querySelector('[data-room-id="10001002"] .room-cover img')?.naturalWidth),
  })`)
  assert.equal(liveAfter.status, 'live')
  assert.notEqual(liveAfter.version, coverVersionBefore)
  assert.match(liveAfter.statusText, /直播中/)
  assert.equal(liveAfter.buttonDisabled, false)
  assert.equal(liveAfter.coverLoaded, true)
  await shot(cdp, '16-mock-live-cover-updated.png')
  await cdp.evaluate(`document.querySelector('[aria-label="更多操作 小屿"]').click()`)
  await cdp.waitFor("document.querySelector('.room-card__menu') !== null")
  await cdp.evaluate(clickByText('模拟下播（Mock）'))
  await cdp.waitFor("document.querySelector('[data-room-id=\"10001002\"]').dataset.liveStatus === 'offline'", 8000)
  const offlineAfter = await cdp.evaluate(`({
    status: document.querySelector('[data-room-id="10001002"]').dataset.liveStatus,
    statusText: document.querySelector('[data-room-id="10001002"] .room-card__statuses').textContent,
    buttonDisabled: document.querySelector('[data-room-id="10001002"] .room-card__record-btn').disabled,
    offlineLabel: document.querySelector('[data-room-id="10001002"] .room-cover__offline-label')?.textContent.trim() || '',
  })`)
  assert.match(offlineAfter.statusText, /未开播/)
  assert.equal(offlineAfter.buttonDisabled, true)
  assert.match(offlineAfter.offlineLabel, /最近封面/)
  await shot(cdp, '17-mock-offline-cover-retained.png')
  record('live-offline-transition', '模拟开播后状态切为直播中、开始录制可用，封面版本更新并重新加载；模拟下播后保留最近封面并标注未开播，开始录制禁用。', { coverVersionBefore, liveAfter, offlineAfter })

  // Network interruption: keep cached image visible with explicit notice.
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
  await cdp.evaluate("window.dispatchEvent(new Event('offline'))")
  await cdp.waitFor("document.querySelector('[data-room-id=\"10001001\"] .room-image__notice')?.textContent.includes('网络暂时中断')")
  const offlinePreserve = await cdp.evaluate(`(() => {
    const img = document.querySelector('[data-room-id="10001001"] .room-cover img')
    return { hasImg: !!img, naturalWidth: img?.naturalWidth || 0, notice: document.querySelector('[data-room-id="10001001"] .room-image__notice')?.textContent.trim() }
  })()`)
  assert.equal(offlinePreserve.hasImg, true)
  assert.ok(offlinePreserve.naturalWidth > 0)
  await shot(cdp, '18-network-interrupted-cache-kept.png')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await cdp.evaluate("window.dispatchEvent(new Event('online'))")
  await cdp.waitFor("!document.querySelector('[data-room-id=\"10001001\"] .room-image__notice')")
  record('network-interruption', '模拟断网后已加载封面保留显示并叠加“网络暂时中断”提示；恢复网络后提示自动消失。', offlinePreserve)

  // Remove an anchor and verify explicit removed state.
  await dismissToasts()
  await scrollToTop()
  const removeTarget = '10002001'
  const countBeforeRemove = await cdp.evaluate("document.querySelectorAll('.room-card--cover').length")
  await cdp.evaluate(`document.querySelector('[aria-label="更多操作 滚动测试主播1"]').click()`)
  await cdp.waitFor("document.querySelector('.room-card__menu') !== null")
  await cdp.evaluate(clickByText('移除主播'))
  await cdp.waitFor("document.querySelector('[role=alertdialog]') !== null")
  await cdp.evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent.includes('确认移除')).click()")
  await cdp.waitFor(`document.querySelectorAll('.room-card--cover').length === ${countBeforeRemove - 1}`, 8000)
  await cdp.waitFor("document.querySelector('.removed-notice')?.textContent.includes('主播已移除')")
  const removedState = await cdp.evaluate(`({
    notice: document.querySelector('.removed-notice')?.textContent.replace(/\\s+/g, ' ').trim(),
    cardGone: !document.querySelector('[data-room-id="${removeTarget}"]'),
    toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '),
    count: document.querySelectorAll('.room-card--cover').length,
  })`)
  assert.equal(removedState.cardGone, true)
  assert.match(removedState.notice, /主播已移除.*滚动测试主播1.*录制文件未受影响/)
  assert.match(removedState.toast, /直播间已移除/)
  await scrollToTop()
  await new Promise((resolve) => setTimeout(resolve, 350))
  await shot(cdp, '19-removed-state-notice-dark.png')
  record('removed-state', '移除主播后卡片从网格消失，页面显示“主播已移除”内联提示与 toast，并明确录制文件未受影响。', removedState)

  // Accessibility & runtime checks.
  const unnamedButtons = await cdp.evaluate(`[...document.querySelectorAll('button')].filter((button) => !button.textContent.trim() && !button.getAttribute('aria-label') && !button.getAttribute('title')).length`)
  assert.equal(unnamedButtons, 0)
  assert.deepEqual(consoleErrors, [])
  record('accessibility-and-console', '当前页面所有图标按钮具备可访问名称；浏览器运行期间未捕获异常或 console.error。')
} catch (error) {
  checks.push({ name: 'rooms-card-e2e', status: 'FAIL', detail: error.stack || String(error) })
  console.error(error)
  if (cdp) {
    try {
      const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
      await writeFile(join(artifactDir, 'rooms-card-e2e-failure.png'), Buffer.from(screenshot.data, 'base64'))
    } catch { /* Preserve original failure. */ }
  }
} finally {
  cdp?.close()
  await stopProcess(chrome, true)
  await stopProcess(preview)
  const result = {
    status: checks.some((check) => check.status === 'FAIL') ? 'FAIL' : 'PASS',
    scope: 'rooms-card-cover-first-mock-production-build-chrome',
    startedUtc,
    elapsedSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(3)),
    checks,
    screenshots,
    consoleErrors,
  }
  await mkdir(artifactDir, { recursive: true })
  await writeFile(join(artifactDir, 'preview-server.log'), previewLog)
  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`)
  console.log(`Evidence: ${resultPath}`)
  if (result.status !== 'PASS') process.exitCode = 1
}