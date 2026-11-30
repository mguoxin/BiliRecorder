import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const artifactDir = process.env.UI_TEST_ARTIFACT_DIR || join(projectRoot, '.runtime', 'e2e')
const profileDir = join(artifactDir, 'chrome-profile')
const chromePath = process.env.UI_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const checks = []
const consoleErrors = []

function record(name, detail) {
  checks.push({ name, status: 'PASS', detail })
  console.log(`[PASS] ${name}: ${detail}`)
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
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Vite is still starting.
    }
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
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    }
    return result.result.value
  }

  async waitFor(expression, timeoutMs = 8_000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await this.evaluate(`Boolean(${expression})`)) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error(`Timed out waiting for browser condition: ${expression}`)
  }

  close() {
    this.socket.close()
  }
}

async function stopProcess(child, forceTree = false) {
  if (!child || child.exitCode !== null) return
  if (forceTree && process.platform === 'win32') {
    await new Promise((resolve) => {
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      killer.once('exit', resolve)
      killer.once('error', resolve)
    })
    return
  }
  child.kill()
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 2_000)),
  ])
  if (child.exitCode === null && forceTree) await stopProcess(child, true)
}

let preview
let chrome
let cdp
let pageUrl
let previewLog = ''
const startedUtc = new Date().toISOString()
const startedAt = Date.now()

try {
  assert.ok(existsSync(chromePath), `Chrome not found: ${chromePath}`)
  await rm(profileDir, { recursive: true, force: true })
  await mkdir(artifactDir, { recursive: true })

  const previewPort = await freePort()
  const debugPort = await freePort()
  pageUrl = `http://127.0.0.1:${previewPort}/#/rooms`
  const viteBin = join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js')
  preview = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(previewPort), '--strictPort'], {
    cwd: projectRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  preview.stdout.on('data', (chunk) => { previewLog += chunk.toString() })
  preview.stderr.on('data', (chunk) => { previewLog += chunk.toString() })
  await waitForHttp(pageUrl, preview)

  chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-gpu',
    '--window-size=1440,1000',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true })

  let target
  const debugDeadline = Date.now() + 15_000
  while (Date.now() < debugDeadline) {
    if (chrome.exitCode !== null) throw new Error(`Chrome exited early with code ${chrome.exitCode}`)
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
      target = targets.find((item) => item.type === 'page')
      if (target) break
    } catch {
      // DevTools endpoint is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(target?.webSocketDebuggerUrl, 'Chrome DevTools page target was not available')
  cdp = new CdpClient(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await cdp.send('Page.navigate', { url: pageUrl })
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 4")

  record('rooms-load', '生产构建在独立 Chrome 中载入 4 个 mock 直播间，未使用真实服务。')
  assert.equal(await cdp.evaluate('document.title'), 'BiliRecorder · 直播录制')
  assert.equal(await cdp.evaluate("document.documentElement.dataset.theme"), 'dark')
  record('system-theme-dark', '首次快照后跟随系统深色主题，背景为深色。')

  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '浅色').click()")
  assert.equal(await cdp.evaluate("document.documentElement.dataset.theme"), 'light')
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '深色').click()")
  assert.equal(await cdp.evaluate("document.documentElement.dataset.theme"), 'dark')
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '跟随系统').click()")
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await cdp.waitFor("document.documentElement.dataset.theme === 'light'")
  record('theme-switching', '浅色、深色与跟随系统按钮均改变实际文档主题。')

  await cdp.send('Page.reload')
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 4")
  assert.equal(await cdp.evaluate("document.documentElement.dataset.theme"), 'light')
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '深色').click()")
  await cdp.send('Page.reload')
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 4")
  assert.equal(await cdp.evaluate("document.documentElement.dataset.theme"), 'dark')
  record('theme-persistence', '显式深色偏好在页面重载后保留，未被首次 mock 快照覆盖。')

  await cdp.evaluate(`(() => {
    const input = document.querySelector('.rooms-page .search-input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '夜航星')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 1")
  assert.match(await cdp.evaluate("document.querySelector('.room-card').textContent"), /夜航星/)
  record('room-search', '主播搜索将 4 张卡片过滤为 1 张匹配卡片。')

  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '表格视图').click()")
  await cdp.waitFor("document.querySelectorAll('.room-table tbody tr').length === 1")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '卡片视图').click()")
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 1")
  record('room-view-switch', '卡片与表格视图切换保留搜索结果。')

  await cdp.evaluate(`(() => {
    const input = document.querySelector('.rooms-page .search-input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 4")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('添加直播间')).click()")
  await cdp.waitFor("document.querySelector('[role=dialog]') !== null")
  const dialogScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(artifactDir, 'brand-room-dialog.png'), Buffer.from(dialogScreenshot.data, 'base64'))
  await cdp.evaluate("document.querySelector('[role=dialog] button[type=submit]').click()")
  await cdp.waitFor("document.querySelector('.form-error')?.textContent.includes('正整数')")
  record('room-form-validation', '空房间号被客户端拒绝，未产生新增记录。')
  await cdp.evaluate("[...document.querySelectorAll('[role=dialog] input')].slice(0, 3).forEach((input) => { input.focus(); input.select(); })")
  await cdp.evaluate(`(() => {
    const set = (index, value) => {
      const input = document.querySelectorAll('[role=dialog] input')[index]
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    set(0, '10002001'); set(1, '自动化测试主播'); set(2, '合成 UI 回归直播间')
  })()`)
  await cdp.evaluate("document.querySelector('[role=dialog] button[type=submit]').click()")
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 5")
  assert.match(await cdp.evaluate("document.body.textContent"), /自动化测试主播/)
  record('room-create-mock', '合法房间通过 mock API 添加，卡片计数从 4 增至 5。')

  for (const [key, label, heading] of [['history', '录制历史', '录制历史'], ['library', '录制库', '录制库'], ['logs', '运行日志', '运行日志'], ['settings', '设置', '设置'], ['rooms', '直播间', '直播间']]) {
    await cdp.evaluate(`[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`)
    await cdp.waitFor(`document.querySelector('h1')?.textContent === ${JSON.stringify(heading)}`)
    const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(artifactDir, `brand-${key}.png`), Buffer.from(screenshot.data, 'base64'))
  }
  record('page-navigation', '五个主页面均可通过侧栏导航并显示对应一级标题，已保存全部页面实际运行截图。')

  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('设置')).click()")
  await cdp.waitFor("document.querySelector('.settings-page') !== null")
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await cdp.evaluate("[...document.querySelectorAll('.theme-option')].find((b) => b.textContent.includes('跟随系统')).click()")
  await cdp.waitFor("document.documentElement.dataset.theme === 'dark'")
  const darkScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(artifactDir, 'ui-settings-dark.png'), Buffer.from(darkScreenshot.data, 'base64'))
  record('settings-theme-preview', '设置页主题预览立即生效，并保存深色设置页截图。')

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('直播间')).click()")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '打开导航').click()")
  await cdp.waitFor("document.querySelector('.sidebar').classList.contains('sidebar--open')")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '关闭导航').click()")
  assert.ok(await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'Mobile page must not overflow horizontally')
  record('mobile-layout', '390px 视口下抽屉导航可打开/关闭，页面无横向溢出。')

  const unnamedButtons = await cdp.evaluate(`[...document.querySelectorAll('button')].filter((button) => !button.textContent.trim() && !button.getAttribute('aria-label') && !button.getAttribute('title')).length`)
  assert.equal(unnamedButtons, 0)
  record('button-accessible-names', '当前页面所有图标按钮均具有可访问名称。')
  assert.deepEqual(consoleErrors, [])
  record('runtime-console', '浏览器运行期间未捕获异常或 console.error。')
} catch (error) {
  checks.push({ name: 'e2e-suite', status: 'FAIL', detail: error.stack || String(error) })
  console.error(error)
  if (cdp) {
    try {
      const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
      await writeFile(join(artifactDir, 'ui-e2e-failure.png'), Buffer.from(screenshot.data, 'base64'))
    } catch {
      // Preserve the original test failure.
    }
  }
} finally {
  cdp?.close()
  await stopProcess(chrome, true)
  await stopProcess(preview)
  const result = {
    status: checks.some((check) => check.status === 'FAIL') ? 'FAIL' : 'PASS',
    scope: 'custom-ui-production-build-with-isolated-mock-api',
    productionGatewayVerified: false,
    startedUtc,
    elapsedSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(3)),
    checks,
    consoleErrors,
  }
  await mkdir(artifactDir, { recursive: true })
  const resultPath = process.env.UI_TEST_RESULT || join(artifactDir, 'result.json')
  await writeFile(join(artifactDir, 'preview-server.log'), previewLog)
  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`)
  console.log(`Evidence: ${resultPath}`)
  if (result.status !== 'PASS') process.exitCode = 1
}
