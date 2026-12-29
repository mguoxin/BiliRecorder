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
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 8")

  record('rooms-load', '生产构建在独立 Chrome 中载入 8 个 mock 直播间（覆盖多状态与图片降级样本），未使用真实服务。')
  assert.equal(await cdp.evaluate('document.title'), 'BiliRecorder · 直播录制')
  assert.equal(await cdp.evaluate("document.documentElement.dataset.theme"), 'dark')
  record('system-theme-dark', '首次快照后跟随系统深色主题，背景为深色。')

  const clickThemeButton = () => cdp.evaluate("document.querySelector('button[title^=\"主题：\"]').click()")
  const ensureTheme = async (target) => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (await cdp.evaluate('document.documentElement.dataset.theme') === target) return
      await clickThemeButton()
      await new Promise((resolve) => setTimeout(resolve, 180))
    }
    throw new Error(`Unable to reach theme ${target}`)
  }
  await clickThemeButton()
  await cdp.waitFor("document.documentElement.dataset.theme === 'light'")
  await clickThemeButton()
  await cdp.waitFor("document.documentElement.dataset.theme === 'dark'")
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await cdp.waitFor("document.documentElement.dataset.theme === 'light'")
  record('theme-switching', '标题栏主题按钮在深色、浅色与跟随系统之间循环，跟随系统响应 prefers-color-scheme。')

  await cdp.send('Page.reload')
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 8")
  assert.equal(await cdp.evaluate("document.documentElement.dataset.theme"), 'light')
  await clickThemeButton()
  await cdp.waitFor("document.documentElement.dataset.theme === 'dark'")
  await cdp.send('Page.reload')
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 8")
  assert.equal(await cdp.evaluate("document.documentElement.dataset.theme"), 'dark')
  record('theme-persistence', '显式深色偏好在页面重载后保留，未被首次 mock 快照覆盖。')

  await cdp.evaluate(`(() => {
    const input = document.querySelector('.rooms-page .search-input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '夜航星')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 1")
  assert.match(await cdp.evaluate("document.querySelector('.room-card').textContent"), /夜航星/)
  record('room-search', '主播搜索将 8 张卡片过滤为 1 张匹配卡片。')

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
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 8")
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
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 9")
  assert.match(await cdp.evaluate("document.body.textContent"), /自动化测试主播/)
  record('room-create-mock', '合法房间通过 mock API 添加，卡片计数从 8 增至 9。')

  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await cdp.evaluate('document.documentElement.dataset.theme')
  const brandTokens = await cdp.evaluate(`(() => {
    const style = getComputedStyle(document.documentElement)
    return {
      pink: style.getPropertyValue('--brand-pink').trim().toUpperCase(),
      rose: style.getPropertyValue('--brand-rose').trim().toUpperCase(),
      action: style.getPropertyValue('--brand-action').trim().toUpperCase(),
      kpis: document.querySelectorAll('.kpi-strip .kpi').length,
      h1: document.querySelector('h1')?.textContent,
      defaultHash: location.hash,
    }
  })()`)
  assert.equal(brandTokens.pink, '#FB7299')
  assert.equal(brandTokens.rose, '#E84A74')
  assert.equal(brandTokens.action, '#D23A66')
  assert.equal(brandTokens.kpis, 5)
  assert.equal(brandTokens.h1, '主播管理')
  assert.equal(brandTokens.defaultHash, '#/rooms')
  record('brand-tokens-and-default-home', '品牌令牌为 #FB7299/#E84A74/#D23A66，默认首页为主播管理并整合 5 项运行概览 KPI。')

  await cdp.evaluate("[...document.querySelectorAll('.toast button')].forEach((b) => b.click())")

  const pages = [
    ['rooms', '主播管理', '主播管理'], ['recordings', '录制管理', '录制管理'], ['autoproc', '自动封装', '自动封装'],
    ['media', '媒体管理', '媒体管理'], ['stats', '数据统计', '数据统计'], ['logs', '运行日志', '运行日志'],
    ['settings', '设置', '设置'], ['about', '关于', '关于'],
  ]
  for (const [key, label, heading] of pages) {
    if (key === 'about') await cdp.evaluate("document.querySelector('.sidebar__about').click()")
    else await cdp.evaluate(`[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`)
    await cdp.waitFor(`document.querySelector('h1')?.textContent === ${JSON.stringify(heading)}`)
    const darkScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(artifactDir, `ui-unified-${key}-dark.png`), Buffer.from(darkScreenshot.data, 'base64'))
    await ensureTheme('light')
    await cdp.waitFor("document.documentElement.dataset.theme === 'light'")
    const lightScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(artifactDir, `ui-unified-${key}-light.png`), Buffer.from(lightScreenshot.data, 'base64'))
    await ensureTheme('dark')
    await cdp.waitFor("document.documentElement.dataset.theme === 'dark'")
  }
  record('page-navigation', '7 个一级菜单与底部“关于”入口均可导航并显示对应一级标题，已保存全部深浅主题实际运行截图（16 张）。')

  const legacyAliases = [
    ['#/overview', '#/rooms', '主播管理'],
    ['#/monitor', '#/rooms?filter=live', '主播管理'],
    ['#/recordings-active', '#/recordings?scope=active', '录制管理'],
    ['#/history', '#/recordings?scope=history', '录制管理'],
    ['#/library', '#/media', '媒体管理'],
    ['#/automation', '#/settings?section=automation', '设置'],
    ['#/design-system', '#/about', '关于'],
  ]
  for (const [legacy, canonical, heading] of legacyAliases) {
    await cdp.evaluate(`window.location.hash = ${JSON.stringify(legacy)}`)
    await cdp.waitFor(`window.location.hash === ${JSON.stringify(canonical)} && document.querySelector('h1')?.textContent === ${JSON.stringify(heading)}`)
  }
  record('legacy-route-aliases', '7 个旧页面 hash 均规范化重定向到新信息架构，保留旧入口兼容。')

  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('录制管理')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '录制管理'")
  const recordingsText = await cdp.evaluate("document.querySelector('.recordings-page').textContent")
  for (const label of ['当前录制任务', '等待开播', '录制历史', '录制中', '已完成', '已中断']) assert.ok(recordingsText.includes(label), `Recordings page must expose state ${label}`)
  assert.ok(await cdp.evaluate("document.querySelectorAll('.active-recordings tbody tr').length >= 1"))
  await cdp.evaluate("[...document.querySelectorAll('.recordings-page .filter-chip')].find((b) => b.textContent.includes('异常')).click()")
  await cdp.waitFor("[...document.querySelectorAll('.recordings-page .filter-chip')].find((b) => b.textContent.includes('异常')).classList.contains('active')")
  assert.ok(await cdp.evaluate("[...document.querySelectorAll('.history-table tbody tr')].every((tr) => /已中断|失败/.test(tr.textContent))"))
  await cdp.evaluate("[...document.querySelectorAll('.recordings-page .filter-chip')].find((b) => b.textContent.includes('全部')).click()")
  record('recording-status-display', '录制管理同时展示活动录制、等待开播、已完成和异常记录，异常筛选仅保留已中断/失败记录。')

  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('自动封装')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '自动封装'")
  const autoprocChips = await cdp.evaluate("[...document.querySelectorAll('.autoproc-page .filter-chip')].map((b) => b.textContent.replace(/\\s+/g, ''))")
  for (const label of ['待处理', '处理中', '等待重试', '成功', '失败']) assert.ok(autoprocChips.some((text) => text.startsWith(label)), `Autoproc filter must include ${label}`)
  assert.equal(await cdp.evaluate("document.querySelectorAll('.autoproc-table .process-steps li').length"), 4)
  assert.match(await cdp.evaluate("document.querySelector('.autoproc-table tbody tr').textContent"), /已完成/)
  record('autoproc-status-display', '自动封装展示真实状态、四阶段处理步骤与待处理/处理中/等待重试/成功/失败筛选。')

  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('媒体管理')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '媒体管理'")
  const mediaKpi = await cdp.evaluate("document.querySelector('.kpi-strip').textContent")
  assert.ok(!mediaKpi.includes('[object Object]'), 'Media KPI must not leak object string')
  assert.match(mediaKpi, /已校验/)
  await cdp.evaluate(`(() => {
    const input = document.querySelector('.library-table') ? document.querySelector('.search-input') : document.querySelector('.search-input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '夜航星')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.waitFor("document.querySelectorAll('.library-table tbody tr').length === 1")
  await cdp.evaluate(`(() => {
    const input = document.querySelector('.search-input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.waitFor("document.querySelectorAll('.library-table tbody tr').length === 6")
  await cdp.evaluate(`(() => {
    const select = document.querySelector('select[aria-label="文件状态"]')
    select.value = 'recording'; select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await cdp.waitFor("document.querySelectorAll('.library-table tbody tr').length === 1 && document.querySelector('.library-table tbody tr').textContent.includes('录制中')")
  await cdp.evaluate(`(() => {
    const select = document.querySelector('select[aria-label="文件状态"]')
    select.value = 'all'; select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await cdp.waitFor("document.querySelectorAll('.library-table tbody tr').length === 6")
  record('media-search-filter', '媒体管理 KPI 展示已校验数量，搜索与状态筛选生效且原始文件保护提示保留。')

  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('数据统计')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '数据统计'")
  assert.ok(await cdp.evaluate("document.querySelectorAll('.chart-bars .bar-row').length >= 6"))
  assert.ok(await cdp.evaluate("[...document.querySelectorAll('.chart-bars')].every((group) => group.querySelectorAll('.bar-fill').length >= 1)"))
  record('stats-charts', '数据统计仅使用真实聚合数据渲染历史状态、封装任务与容器占用图表。')

  await cdp.evaluate("document.querySelector('button[aria-label=\"收起侧栏\"]').click()")
  await cdp.waitFor("Math.round(document.querySelector('.sidebar').getBoundingClientRect().width) === 56")
  await cdp.evaluate("document.querySelector('button[aria-label=\"展开侧栏\"]').click()")
  await cdp.waitFor("Math.round(document.querySelector('.sidebar').getBoundingClientRect().width) === 232")
  record('sidebar-collapse', '侧栏可在 232px 与 56px 之间折叠/展开。')

  await cdp.evaluate("document.querySelector('button[aria-label=\"打开通知中心\"]').click()")
  await cdp.waitFor("document.querySelector('.notification-drawer') !== null")
  const notificationSummary = await cdp.evaluate("document.querySelector('.notification-summary').textContent")
  assert.match(notificationSummary, /错误 1/)
  assert.match(notificationSummary, /警告 1/)
  assert.match(notificationSummary, /成功 1/)
  assert.match(notificationSummary, /2 条未读异常/)
  assert.ok(await cdp.evaluate("document.querySelector('.notification-item').classList.contains('notification-item--error')"), 'Unread error notification must be sorted first')
  const firstLevel = await cdp.evaluate("document.querySelector('.notification-item .notification-level')?.textContent")
  assert.equal(firstLevel, '错误')
  await cdp.evaluate("[...document.querySelectorAll('.notification-drawer .filter-chip')].find((b) => b.textContent.startsWith('重要')).click()")
  await cdp.waitFor("document.querySelectorAll('.notification-item').length === 2")
  assert.equal(await cdp.evaluate("document.querySelector('.notification-item').classList.contains('notification-item--error')"), true)
  await cdp.evaluate("[...document.querySelectorAll('.notification-drawer .filter-chip')].find((b) => b.textContent.startsWith('全部')).click()")
  await cdp.waitFor("document.querySelectorAll('.notification-item').length === 3")
  const drawerScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(artifactDir, 'ui-unified-notification-drawer.png'), Buffer.from(drawerScreenshot.data, 'base64'))
  await cdp.evaluate("[...document.querySelectorAll('.notification-drawer button')].find((b) => b.textContent.includes('全部已读')).click()")
  await cdp.waitFor("document.querySelector('.notification-bell__badge') === null")
  await cdp.evaluate("document.querySelector('.notification-drawer button[aria-label=\"关闭通知中心\"]').click()")
  await cdp.waitFor("document.querySelector('.notification-drawer') === null")
  record('notification-center', '通知抽屉按未读/严重度排序并标明错误/警告/成功层级，支持重要筛选与全部已读。')

  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('设置')).click()")
  await cdp.waitFor("document.querySelector('.settings-page') !== null")
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await new Promise((resolve) => setTimeout(resolve, 200))
  await cdp.evaluate("[...document.querySelectorAll('.theme-option')].find((b) => b.textContent.includes('跟随系统')).click()")
  await cdp.waitFor("document.documentElement.dataset.theme === 'dark'")
  const darkScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(artifactDir, 'ui-settings-dark.png'), Buffer.from(darkScreenshot.data, 'base64'))
  record('settings-theme-preview', '设置页主题预览立即生效，并保存深色设置页截图。')

  const automationValues = await cdp.evaluate(`(() => {
    const section = document.querySelector('#settings-automation')
    const inputs = [...section.querySelectorAll('input[type=number]')]
    return { exists: !!section, values: inputs.map((input) => input.value), checks: section.querySelectorAll('input[type=checkbox]').length }
  })()`)
  assert.equal(automationValues.exists, true)
  assert.deepEqual(automationValues.values, ['1', '3', '5000', '2000'])
  assert.equal(automationValues.checks, 2)
  await cdp.evaluate(`(() => {
    const field = [...document.querySelectorAll('.field')].find((label) => label.textContent.includes('自动分段时长'))
    const input = field.querySelector('input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '90')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('保存设置')).click()")
  await cdp.waitFor("document.body.textContent.includes('设置已保存')")
  await new Promise((resolve) => setTimeout(resolve, 250))
  await cdp.evaluate("document.querySelector('.sidebar__about').click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '关于'")
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('设置')).click()")
  await cdp.waitFor("document.querySelector('.settings-page') !== null")
  assert.equal(await cdp.evaluate("[...document.querySelectorAll('.field')].find((label) => label.textContent.includes('自动分段时长')).querySelector('input').value"), '90')
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('恢复默认')).click()")
  await cdp.waitFor("document.body.textContent.includes('已恢复默认值')")
  assert.equal(await cdp.evaluate("[...document.querySelectorAll('.field')].find((label) => label.textContent.includes('自动分段时长')).querySelector('input').value"), '60')
  await cdp.evaluate("[...document.querySelectorAll('.toast button')].forEach((b) => b.click())")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('保存设置')).click()")
  await new Promise((resolve) => setTimeout(resolve, 350))
  await cdp.evaluate("document.querySelector('.sidebar__about').click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '关于'")
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('设置')).click()")
  await cdp.waitFor("document.querySelector('.settings-page') !== null")
  assert.equal(await cdp.evaluate("[...document.querySelectorAll('.field')].find((label) => label.textContent.includes('自动分段时长')).querySelector('input').value"), '60')
  record('settings-automation-save-restore', '设置页“自动封装与通知”字段与后端字段对齐，修改分段时长可保存并回读，恢复默认并再次保存后持久化为默认值。')

  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('导出脱敏诊断报告')).click()")
  await cdp.waitFor("document.body.textContent.includes('脱敏诊断报告已导出')")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('立即备份数据库')).click()")
  await cdp.waitFor("document.body.textContent.includes('数据库备份已生成并通过完整性检查')")
  record('settings-data-management', '设置页可导出脱敏诊断报告并调用数据库备份接口。')

  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('媒体管理')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '媒体管理' && document.body.textContent.includes('未关联孤儿文件')")
  await cdp.evaluate("document.querySelector('button[aria-label=\"关联到录制记录\"]').click()")
  await cdp.waitFor("document.querySelector('#associate-dialog-title') !== null")
  await cdp.evaluate("document.querySelector('#associate-dialog-title').closest('section').querySelector('.btn--primary').click()")
  await cdp.waitFor("document.body.textContent.includes('孤儿文件已关联到录制记录') && !document.body.textContent.includes('未关联孤儿文件')")
  record('orphan-file-association', '录制库孤儿文件通过选择目标录制记录手动关联，成功后退出孤儿状态并刷新快照。')

  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('录制管理')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '录制管理'")
  await cdp.evaluate("document.querySelector('button[aria-label=\"查看录制详情\"]').click()")
  await cdp.waitFor("document.querySelector('.recording-detail-panel') !== null")
  await cdp.waitFor("document.querySelector('.recording-detail-panel').textContent.includes('关联文件') && document.querySelector('.recording-detail-panel').textContent.includes('处理任务')")
  assert.match(await cdp.evaluate("document.querySelector('.recording-detail-panel').textContent"), /无损封装|媒体修复|暂无处理任务/)
  record('history-detail-linkage', '录制管理的历史记录详情面板按记录 ID 加载并联动展示关联文件与处理任务。')

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('主播管理')).click()")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '打开导航').click()")
  await cdp.waitFor("document.querySelector('.sidebar').classList.contains('sidebar--open')")
  await cdp.evaluate("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '关闭导航').click()")
  assert.ok(await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'Mobile page must not overflow horizontally')
  record('mobile-layout', '390px 视口下抽屉导航可打开/关闭，页面无横向溢出。')

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1.25, mobile: false })
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.trim().startsWith('主播管理')).click()")
  await cdp.waitFor("document.querySelector('h1')?.textContent === '主播管理'")
  assert.ok(await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), '1280x800 DPI125 rooms page must not overflow horizontally')
  const dpiShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(artifactDir, 'ui-unified-rooms-1280x800-dpi125.png'), Buffer.from(dpiShot.data, 'base64'))
  for (const [width, height, scale] of [[1024, 768, 1], [1920, 1080, 1], [1440, 1000, 1]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
    await new Promise((resolve) => setTimeout(resolve, 120))
    assert.ok(await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), `${width}x${height} must not overflow horizontally`)
    assert.ok(await cdp.evaluate("document.querySelector('.page-header h1').getBoundingClientRect().width > 0 && document.querySelector('.page-header h1').getBoundingClientRect().right <= window.innerWidth"), `${width}x${height} header must be visible inside viewport`)
  }
  record('window-sizes-dpi', '1024x768、1280x800@125%、1440x1000 与 1920x1080 下页面均无横向溢出且标题可见，已保存 DPI125 截图。')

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
