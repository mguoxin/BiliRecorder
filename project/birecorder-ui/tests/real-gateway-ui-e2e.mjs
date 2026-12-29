import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdir, rm, writeFile, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startMockBackend } from '../../birecorder-gateway/test/mock-backend.js'

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const repoRoot = resolve(projectRoot, '../..')
const artifactDir = process.env.UI_REAL_GATEWAY_ARTIFACT_DIR || join(repoRoot, 'artifacts', 'ui-brand-unification', 'real-gateway-ui')
const resultPath = process.env.UI_REAL_GATEWAY_RESULT || join(artifactDir, 'result.json')
const chromePath = process.env.UI_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const gatewayRoot = resolve(projectRoot, '../birecorder-gateway')
const gatewayEntry = join(gatewayRoot, 'gateway.js')
const staticRoot = join(projectRoot, 'dist-gateway')
const runtimeDir = join(artifactDir, 'runtime')
const logDir = join(artifactDir, 'logs')
const checks = []
const consoleErrors = []

function record(name, detail, extra = {}) {
  checks.push({ name, status: 'PASS', detail, ...extra })
  console.log(`[PASS] ${name}: ${detail}`)
}

async function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close((error) => error ? reject(error) : resolvePort(port))
    })
  })
}

async function sleep(ms) { return new Promise((resolveSleep) => setTimeout(resolveSleep, ms)) }

async function stopGateway(child) {
  if (!child || child.exitCode !== null) return
  const exited = new Promise((resolveExit) => child.once('exit', resolveExit))
  try { child.send({ type: 'shutdown' }) } catch { /* fall through */ }
  const graceful = await Promise.race([exited.then(() => true), sleep(8000).then(() => false)])
  if (!graceful) await stopTree(child)
}

async function stopTree(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    await new Promise((resolveKill) => {
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      killer.once('exit', resolveKill)
      killer.once('error', resolveKill)
    })
    return
  }
  child.kill('SIGTERM')
  await Promise.race([new Promise((resolveExit) => child.once('exit', resolveExit)), sleep(1500)])
}

function startGateway(mockPort) {
  return new Promise((resolveReady, rejectReady) => {
    const child = spawn(process.execPath, [
      gatewayEntry,
      '--runtime-dir', runtimeDir,
      '--log-dir', logDir,
      '--static-root', staticRoot,
      '--external-backend', String(mockPort),
    ], {
      cwd: gatewayRoot,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    })
    let output = ''
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        rejectReady(new Error(`Gateway startup timeout. Output: ${output.slice(-2000)}`))
      }
    }, 20_000)
    child.stdout.on('data', (chunk) => { output += chunk.toString() })
    child.stderr.on('data', (chunk) => { output += chunk.toString() })
    child.on('message', (message) => {
      if (message?.type === 'ready' && !settled) {
        settled = true
        clearTimeout(timer)
        resolveReady({ child, ready: message, output })
      }
    })
    child.once('exit', (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        rejectReady(new Error(`Gateway exited before ready with code ${code}. Output: ${output.slice(-2000)}`))
      }
    })
  })
}

class Cdp {
  constructor(url) {
    this.socket = new WebSocket(url)
    this.id = 0
    this.pending = new Map()
    this.ready = new Promise((resolveOpen, rejectOpen) => {
      this.socket.addEventListener('open', resolveOpen, { once: true })
      this.socket.addEventListener('error', rejectOpen, { once: true })
    })
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data))
      if (message.id) {
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(JSON.stringify(message.error)))
        else pending.resolve(message.result)
      } else if (message.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(message.params.exceptionDetails?.text || 'exception')
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '))
      }
    })
  }
  async send(method, params = {}) {
    await this.ready
    const id = ++this.id
    const promise = new Promise((resolveSend, rejectSend) => this.pending.set(id, { resolve: resolveSend, reject: rejectSend }))
    this.socket.send(JSON.stringify({ id, method, params }))
    return promise
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  async waitFor(expression, timeout = 10_000) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      if (await this.evaluate(`Boolean(${expression})`)) return
      await sleep(60)
    }
    throw new Error(`timeout: ${expression}`)
  }
  async screenshot(name) {
    const shot = await this.send('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(artifactDir, name), Buffer.from(shot.data, 'base64'))
  }
  close() { this.socket.close() }
}

let mock
let gateway
let chrome
let cdp
const startedAt = new Date().toISOString()
let restartInfo = null
try {
  assert.ok(existsSync(chromePath), `Chrome not found: ${chromePath}`)
  assert.ok(existsSync(gatewayEntry), `Gateway not found: ${gatewayEntry}`)
  assert.ok(existsSync(join(staticRoot, 'index.html')), 'dist-gateway must be built before this test')
  await rm(artifactDir, { recursive: true, force: true })
  await mkdir(runtimeDir, { recursive: true })
  await mkdir(logDir, { recursive: true })

  mock = await startMockBackend()
  gateway = await startGateway(mock.port)
  record('real-gateway-start', `真实 gateway.js 进程启动成功（pid ${gateway.ready.gatewayPid}），隔离 runtime 目录和真实 SQLite 产品库。`, {
    origin: gateway.ready.origin,
    runtimeDir,
  })

  const debugPort = await freePort()
  chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${join(artifactDir, 'chrome-profile')}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,1000', 'about:blank',
  ], { stdio: 'ignore', windowsHide: true })
  let target
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
      target = targets.find((item) => item.type === 'page')
      if (target) break
    } catch { /* starting */ }
    await sleep(100)
  }
  assert.ok(target?.webSocketDebuggerUrl, 'Chrome target missing')
  cdp = new Cdp(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })

  const pageUrl = `${gateway.ready.origin}/ui/#bootstrap=${gateway.ready.bootstrapSecret}`
  await cdp.send('Page.navigate', { url: pageUrl })
  await cdp.waitFor("document.querySelector('.sidebar__status')?.textContent.includes('网关已连接')")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '主播管理'")
  assert.equal(await cdp.evaluate("!!document.querySelector('.mock-pill')"), false)
  assert.equal(await cdp.evaluate('location.hash'), '#/rooms')
  record('real-gateway-ui-bootstrap', '构建后的 dist-gateway 由真实 gateway.js 静态托管，经一次性 bootstrap 换取会话令牌并连接真实 /api/snapshot。')

  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('添加直播间')).click()")
  await cdp.waitFor("document.querySelector('[role=dialog]') !== null")
  const singleInput = await cdp.evaluate("document.querySelectorAll('[role=dialog] input:not([type=checkbox])').length")
  assert.equal(singleInput, 1)
  await cdp.evaluate(`(() => {
    const input = document.querySelector('[role=dialog] input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '7654321')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.evaluate("document.querySelector('[role=dialog] button[type=submit]').click()")
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 1")
  const createdCard = await cdp.evaluate("({ roomId: document.querySelector('.room-card').dataset.roomId, text: document.querySelector('.room-card').textContent })")
  assert.equal(createdCard.roomId, '7654321')
  assert.match(createdCard.text, /Mock 主播/)
  const apiSnapshot = await cdp.evaluate("fetch('/api/snapshot').then((r) => r.json()).then((s) => s.rooms.map((room) => ({ roomId: room.roomId, anchor: room.anchor, title: room.title, monitoring: room.monitoring })))")
  assert.equal(apiSnapshot.length, 1)
  assert.equal(apiSnapshot[0].roomId, 7654321)
  assert.equal(apiSnapshot[0].anchor, 'Mock 主播')
  assert.match(await cdp.evaluate('document.querySelector(".kpi-strip .kpi .kpi__value")?.textContent ?? ""'), /\d/)
  await cdp.screenshot('real-gateway-rooms-dark.png')
  record('real-gateway-room-create', '主播管理通过真实 UI 表单新增房间 7654321，UI 卡片与真实 /api/snapshot 返回的 roomId/anchor 一致。')

  const dbFiles = await readdir(runtimeDir)
  const dbStat = await stat(join(runtimeDir, 'birecorder.db'))
  assert.ok(dbFiles.includes('birecorder.db') && dbStat.size > 0)
  const migrationReport = join(runtimeDir, 'migration-v1-report.json')
  assert.ok(existsSync(migrationReport), 'real gateway should create migration report in isolated runtime dir')
  record('real-sqlite-created', `真实网关在隔离 runtime 目录创建 birecorder.db（${dbStat.size} 字节）与迁移报告。`, { dbBytes: dbStat.size })

  // 真实重启后验证房间持久化与自动恢复（同一 runtime 目录）。
  await stopGateway(gateway.child)
  gateway = null
  await sleep(300)
  gateway = await startGateway(mock.port)
  restartInfo = { origin: gateway.ready.origin, gatewayPid: gateway.ready.gatewayPid }
  const pageUrl2 = `${gateway.ready.origin}/ui/#bootstrap=${gateway.ready.bootstrapSecret}`
  await cdp.send('Page.navigate', { url: pageUrl2 })
  await cdp.waitFor("document.querySelector('.sidebar__status')?.textContent.includes('网关已连接')")
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 1")
  assert.equal(await cdp.evaluate("document.querySelector('.room-card').dataset.roomId"), '7654321')
  assert.match(await cdp.evaluate("document.querySelector('.room-card').textContent"), /Mock 主播/)
  const restored = await cdp.evaluate("fetch('/api/snapshot').then((r) => r.json()).then((s) => s.rooms.map((room) => ({ roomId: room.roomId, monitoring: room.monitoring })))")
  assert.equal(restored[0].roomId, 7654321)
  record('real-gateway-restart-room-restore', '关闭并重启真实 gateway.js 后，同一 runtime 目录的房间 7654321 自动恢复到 Mock 后端与 UI 卡片。')

  // 录制控制真实 UI 数据流 → 网关 → 后端 start/stop。
  const triggerRecord = async () => {
    const clicked = await cdp.evaluate(`(() => {
      const card = document.querySelector('.room-card')
      const button = [...card.querySelectorAll('button')].find((b) => /^开始录制/.test(b.getAttribute('aria-label') || b.textContent.trim()) && !b.disabled)
      if (!button) return false
      button.click()
      return true
    })()`)
    assert.equal(clicked, true, '录制 button should be enabled for live mock room')
  }
  await triggerRecord()
  await cdp.waitFor("document.querySelector('.room-card .recording-strip') !== null", 10_000)
  const recordingSnapshot = await cdp.evaluate("fetch('/api/snapshot').then((r) => r.json()).then((s) => s.rooms.map((room) => ({ roomId: room.roomId, recording: room.recording, liveStatus: room.liveStatus })))")
  assert.equal(recordingSnapshot[0].recording, true)
  const recordingKpi = await cdp.evaluate("document.querySelector('.kpi-strip .kpi:nth-child(2) .kpi__value')?.textContent")
  assert.equal(recordingKpi?.trim(), '1')
  await cdp.screenshot('real-gateway-recording-dark.png')
  record('real-gateway-recording-state', '通过真实 UI 点击录制后，gateway 代理后端进入 recording 状态，房间卡片显示 REC 且 KPI 录制数与 /api/snapshot 一致。')
  const stopClicked = await cdp.evaluate(`(() => {
    const button = [...document.querySelectorAll('.room-card button')].find((b) => /^停止录制/.test(b.getAttribute('aria-label') || b.textContent.trim()))
    if (!button) return false
    button.click()
    return true
  })()`)
  assert.equal(stopClicked, true)
  await cdp.waitFor("document.querySelector('[role=alertdialog]') !== null", 5000)
  await cdp.evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent.includes('安全停止')).click()")
  await cdp.waitFor("document.querySelector('.room-card .recording-strip') === null", 10_000)
  record('real-gateway-recording-stop', '通过真实 UI 停止录制后，卡片退出 REC 状态且恢复普通操作。')

  // 设置真实保存与回读。
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('设置')).click()")
  await cdp.waitFor("document.querySelector('.settings-page') !== null")
  await cdp.evaluate(`(() => {
    const select = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.text === '超清'))
    if (!select) throw new Error('quality select missing')
    select.value = '超清'; select.dispatchEvent(new Event('change', { bubbles: true }))
    const field = [...document.querySelectorAll('.field')].find((f) => f.textContent.includes('自动分段时长'))
    const input = field.querySelector('input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '75')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const attempts = [...document.querySelectorAll('.field')].find((f) => f.textContent.includes('最大尝试次数'))
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(attempts.querySelector('input'), '4')
    attempts.querySelector('input').dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('保存设置')).click()")
  await cdp.waitFor("document.body.textContent.includes('设置已保存')", 12_000)
  await sleep(400)
  const saved = await cdp.evaluate("fetch('/api/snapshot').then((r) => r.json()).then((s) => ({ quality: s.settings.defaultQuality, segment: s.settings.segmentMinutes, attempts: s.settings.remuxMaxAttempts }))")
  assert.equal(saved.quality, '超清')
  assert.equal(saved.segment, 75)
  assert.equal(saved.attempts, 4)
  await cdp.send('Page.reload')
  await cdp.waitFor("document.querySelector('.sidebar__status')?.textContent.includes('网关已连接')")
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('设置')).click()")
  await cdp.waitFor("document.querySelector('.settings-page') !== null")
  assert.equal(await cdp.evaluate("[...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.text === '超清')).value"), '超清')
  assert.equal(await cdp.evaluate("[...document.querySelectorAll('.field')].find((f) => f.textContent.includes('自动分段时长')).querySelector('input').value"), '75')
  record('real-gateway-settings-roundtrip', '设置页修改默认清晰度/分段时长/自动封装最大尝试次数后，真实 gateway /api/snapshot 返回新值且页面重载后回读一致。')

  // 真实公开 B 站封面/头像经真实 gateway.js 缓存与二进制路由端到端验证（隔离 runtime + 本地 Mock 后端，不登录、无 Cookie、不录制）。
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('主播管理')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '主播管理'")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('添加直播间')).click()")
  await cdp.waitFor("document.querySelector('[role=dialog]') !== null")
  await cdp.evaluate(`(() => {
    const input = document.querySelector('[role=dialog] input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '1')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.evaluate("document.querySelector('[role=dialog] button[type=submit]').click()")
  await cdp.waitFor("document.querySelector('[data-room-id=\"1\"]') !== null", 10_000)
  let imageRoom = null
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const snapshot = await cdp.evaluate("fetch('/api/snapshot').then((r) => r.json()).then((s) => s.rooms.find((room) => room.roomId === 1) || null)")
    if (snapshot && snapshot.coverStatus === 'ok' && snapshot.avatarStatus === 'ok' && snapshot.coverUrl && snapshot.avatarUrl) { imageRoom = snapshot; break }
    if (snapshot && (snapshot.coverStatus === 'error' || snapshot.avatarStatus === 'error')) throw new Error(`Public room image fetch failed: ${JSON.stringify({ coverStatus: snapshot.coverStatus, avatarStatus: snapshot.avatarStatus })}`)
    await sleep(250)
  }
  assert.ok(imageRoom, 'public room 1 cover/avatar should be cached through real gateway within 30s')
  assert.ok(['last', 'live'].includes(imageRoom.coverSource), `unexpected coverSource ${imageRoom.coverSource}`)
  assert.notEqual(imageRoom.coverUrl, imageRoom.avatarUrl)
  await cdp.waitFor("(document.querySelector('[data-room-id=\"1\"] .room-cover img')?.naturalWidth || 0) > 100 && (document.querySelector('[data-room-id=\"1\"] .room-card__avatar-wrap img')?.naturalWidth || 0) > 10", 10_000)
  const imageFetch = await cdp.evaluate(`(async () => {
    const get = async (path) => {
      const response = await fetch(path)
      const buffer = await response.arrayBuffer()
      const digest = await crypto.subtle.digest('SHA-256', buffer)
      return {
        status: response.status, ok: response.ok, type: response.headers.get('content-type'),
        bytes: buffer.byteLength, etag: response.headers.get('etag'),
        cacheControl: response.headers.get('cache-control'), nosniff: response.headers.get('x-content-type-options'),
        sha256: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''),
      }
    }
    return {
      cover: await get(${JSON.stringify(imageRoom.coverUrl)}),
      avatar: await get(${JSON.stringify(imageRoom.avatarUrl)}),
      coverAgain: await get(${JSON.stringify(imageRoom.coverUrl)}),
    }
  })()`)
  for (const item of [imageFetch.cover, imageFetch.avatar]) {
    assert.equal(item.status, 200)
    assert.equal(item.type, 'image/jpeg')
    assert.ok(item.bytes > 10_000, `image too small: ${item.bytes}`)
    assert.equal(item.nosniff, 'nosniff')
    assert.match(item.cacheControl, /private/)
    assert.ok(item.etag && item.etag.startsWith('"'))
  }
  assert.notEqual(imageFetch.cover.sha256, imageFetch.avatar.sha256)
  assert.equal(imageFetch.cover.sha256, imageFetch.coverAgain.sha256)
  const noCookie = await fetch(`${gateway.ready.origin}/api/rooms/1/cover`)
  assert.ok([401, 403].includes(noCookie.status), `unauthenticated image request should be rejected, got ${noCookie.status}`)
  await cdp.screenshot('real-gateway-real-cover-room1.png')
  record('real-gateway-public-image-cache', '真实 gateway 通过公开 B 站接口获取房间 1 的封面与头像（无登录/无 Cookie），独立缓存并经需认证的二进制路由返回；封面/头像 SHA-256 不同，响应含 image/jpeg、nosniff、private 缓存与 ETag。', { imageRoom: { coverUrl: imageRoom.coverUrl, avatarUrl: imageRoom.avatarUrl, coverSource: imageRoom.coverSource, coverStatus: imageRoom.coverStatus, avatarStatus: imageRoom.avatarStatus }, imageFetch, unauthorizedStatus: noCookie.status })

  // 通过真实 UI 移除房间 1，验证图片缓存同步清理与 404。
  await cdp.evaluate(`document.querySelector('[data-room-id="1"] [aria-label^="更多操作"]').click()`)
  await cdp.waitFor("document.querySelector('[data-room-id=\"1\"] .room-card__menu') !== null")
  await cdp.evaluate("[...document.querySelectorAll('[data-room-id=\"1\"] .room-card__menu button')].find((b) => b.textContent.includes('移除主播')).click()")
  await cdp.waitFor("document.querySelector('[role=alertdialog]') !== null")
  await cdp.evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent.includes('确认移除')).click()")
  await cdp.waitFor("document.querySelector('[data-room-id=\"1\"]') === null", 10_000)
  const afterRemoveStatus = await cdp.evaluate(`fetch(${JSON.stringify(imageRoom.coverUrl)}, { cache: 'no-store' }).then((r) => r.status)`)
  assert.equal(afterRemoveStatus, 404)
  const cacheNames = await readdir(join(runtimeDir, 'image-cache')).catch(() => [])
  assert.equal(cacheNames.filter((name) => name.startsWith('cover-1-') || name.startsWith('avatar-1-')).length, 0)
  record('real-gateway-image-remove-cleanup', '移除主播后真实 gateway 返回封面路由 404，隔离 runtime 图片缓存中该房间封面/头像文件已删除。', { afterRemoveStatus, cacheFiles: cacheNames })

  // 其余页面真实空态/状态渲染检查。
  for (const [label, heading] of [['录制管理', '录制管理'], ['自动封装', '自动封装'], ['媒体管理', '媒体管理'], ['数据统计', '数据统计'], ['运行日志', '运行日志'], ['关于', '关于']]) {
    if (label === '关于') await cdp.evaluate("document.querySelector('.sidebar__about').click()")
    else await cdp.evaluate(`[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`)
    await cdp.waitFor(`document.querySelector('h1')?.textContent === ${JSON.stringify(heading)}`)
    const bodyText = await cdp.evaluate('document.body.textContent')
    assert.ok(!bodyText.includes('[object Object]'), `${heading} should not leak [object Object]`)
  }
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('媒体管理')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '媒体管理'")
  await cdp.screenshot('real-gateway-media-dark.png')
  const diagnostics = await cdp.evaluate(`(() => ({
    cards: document.querySelectorAll('.room-card').length,
    theme: document.documentElement.dataset.theme,
    navCount: document.querySelectorAll('.nav-item').length,
    version: document.querySelector('.sidebar__about')?.textContent ?? '',
  }))()`)
  assert.equal(diagnostics.navCount, 7)
  record('real-gateway-pages-load', '真实网关空数据下录制/自动封装/媒体/统计/日志/关于页面均正常渲染，无 [object Object] 或脚本异常。', { diagnostics })

  assert.deepEqual(consoleErrors, [])
  record('real-gateway-runtime-console', '真实网关 UI 全过程无 console.error 或未捕获异常。')
} catch (error) {
  checks.push({ name: 'real-gateway-ui-suite', status: 'FAIL', detail: error.stack || String(error) })
  console.error(error)
  if (cdp) {
    try { await cdp.screenshot('real-gateway-ui-failure.png') } catch { /* preserve original failure */ }
  }
} finally {
  cdp?.close()
  await stopTree(chrome)
  await stopGateway(gateway?.child)
  if (mock) await mock.stop()
  const result = {
    status: checks.some((check) => check.status === 'FAIL') ? 'FAIL' : 'PASS',
    scope: 'built-ui-through-real-gateway-process-and-real-sqlite-with-local-mock-backend',
    realBilibiliVerified: false,
    startedAt,
    finishedAt: new Date().toISOString(),
    restartInfo,
    artifactDir,
    runtimeDir,
    checks,
    consoleErrors,
  }
  await mkdir(artifactDir, { recursive: true })
  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`)
  console.log(`Evidence: ${resultPath}`)
  if (result.status !== 'PASS') process.exitCode = 1
}