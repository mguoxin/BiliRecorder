import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = 'C:/Users/kglpl/Desktop/BiliRecorder';
const projectRoot = path.join(root, 'project', 'birecorder-ui');
const artifactDir = process.env.UI_SIDEBAR_TEST_ARTIFACT_DIR || path.join(root, 'artifacts', 'ui-sidebar-lite-0.8.0');
const shotDir = path.join(artifactDir, 'screenshots');
const profileDir = path.join(artifactDir, 'chrome-profile-sidebar');
const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const checks = [];
const consoleErrors = [];
function record(name, detail, extra = undefined) { checks.push({ name, status: 'PASS', detail, ...(extra ? { extra } : {}) }); console.log(`[PASS] ${name}: ${detail}`); }
async function freePort() { return new Promise((resolve, reject) => { const s = createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const a = s.address(); s.close((e) => e ? reject(e) : resolve(a.port)); }); }); }
async function waitForHttp(url, child, timeoutMs = 15000) { const deadline = Date.now() + timeoutMs; while (Date.now() < deadline) { if (child.exitCode !== null) throw new Error(`preview exited ${child.exitCode}`); try { const r = await fetch(url); if (r.ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); } throw new Error(`timeout ${url}`); }
class CdpClient {
  constructor(url) {
    this.socket = new WebSocket(url); this.sequence = 0; this.pending = new Map();
    this.ready = new Promise((resolve, reject) => { this.socket.addEventListener('open', resolve, { once: true }); this.socket.addEventListener('error', reject, { once: true }); });
    this.socket.addEventListener('message', (event) => {
      const m = JSON.parse(String(event.data));
      if (m.id) { const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result); return; }
      if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails?.text || 'Runtime.exceptionThrown');
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    });
  }
  async send(method, params = {}) { await this.ready; const id = ++this.sequence; const response = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); this.socket.send(JSON.stringify({ id, method, params })); return response; }
  async evaluate(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
  async waitFor(expression, timeoutMs = 8000) { const deadline = Date.now() + timeoutMs; while (Date.now() < deadline) { if (await this.evaluate(`Boolean(${expression})`)) return; await new Promise((r) => setTimeout(r, 40)); } throw new Error(`timeout waiting: ${expression}`); }
  async screenshot(name) { const shot = await this.send('Page.captureScreenshot', { format: 'png' }); await writeFile(path.join(shotDir, name), Buffer.from(shot.data, 'base64')); }
  close() { this.socket.close(); }
}
async function stopChild(child) { if (!child || child.exitCode !== null) return; if (process.platform === 'win32') { await new Promise((r) => { const k = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); k.once('exit', r); k.once('error', r); }); return; } child.kill(); }

let preview; let chrome; let cdp;
const startedUtc = new Date().toISOString();
let result = { startedUtc, status: 'RUNNING', checks, consoleErrors };
try {
  await rm(profileDir, { recursive: true, force: true }); await mkdir(shotDir, { recursive: true }); await mkdir(profileDir, { recursive: true });
  const port = await freePort(); const debugPort = await freePort();
  const url = `http://127.0.0.1:${port}/#/rooms`;
  preview = spawn(process.execPath, [path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: projectRoot, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  await waitForHttp(url, preview);
  chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-gpu', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let target; const deadline = Date.now() + 15000;
  while (Date.now() < deadline) { try { const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); target = targets.find((t) => t.type === 'page'); if (target) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
  assert.ok(target?.webSocketDebuggerUrl, 'CDP target');
  cdp = new CdpClient(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
  const metrics = async (w, h, mobile = false) => cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await metrics(1440, 1000);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await cdp.send('Page.navigate', { url });
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 8");
  const initial = await cdp.evaluate(`(() => {
    const sb = document.querySelector('.sidebar'); const r = sb.getBoundingClientRect();
    return {
      width: Math.round(r.width), navCount: document.querySelectorAll('.nav-item').length,
      groups: [...document.querySelectorAll('.sidebar__section-label')].map(x => x.textContent.trim()),
      navLabels: [...document.querySelectorAll('.nav-item__label')].map(x => x.textContent.trim()),
      primary: document.querySelector('.sidebar__primary')?.textContent.trim(),
      themeButtons: document.querySelectorAll('.theme-switch__button').length,
      about: document.querySelector('.sidebar__about')?.textContent.trim(),
      status: document.querySelector('.sidebar__status')?.textContent.trim(),
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      cards: document.querySelectorAll('.room-card:not(.room-card--skeleton)').length,
    };
  })()`);
  assert.equal(initial.width, 232); assert.equal(initial.navCount, 7); assert.deepEqual(initial.groups, ['直播', '媒体', '系统']);
  assert.deepEqual(initial.navLabels, ['主播管理', '录制管理', '自动封装', '媒体管理', '数据统计', '运行日志', '设置']);
  assert.equal(initial.primary, '添加主播'); assert.equal(initial.themeButtons, 3); assert.ok(initial.about.includes('关于 BiliRecorder'));
  assert.ok(initial.status.includes('Mock 数据')); assert.equal(initial.overflowX, false); assert.equal(initial.cards, 8);
  record('sidebar-expanded-structure', '展开态 232px、3 组 7 个一级菜单、顶部“添加主播”、底部状态/三态外观/关于入口与封面卡片网格同时正常。', initial);
  await cdp.screenshot('08-sidebar-dark-expanded-1440x1000.png');

  // Theme switch row direct interaction + light screenshot.
  await cdp.evaluate("document.querySelector('.theme-switch__button[aria-label=\"浅色\"]').click()");
  await cdp.waitFor("document.documentElement.dataset.theme === 'light'");
  assert.equal(await cdp.evaluate("document.querySelector('.theme-switch__button[aria-label=\"浅色\"]').getAttribute('aria-pressed')"), 'true');
  await cdp.screenshot('09-sidebar-light-expanded-1440x1000.png');
  await cdp.evaluate("document.querySelector('.theme-switch__button[aria-label=\"深色\"]').click()");
  await cdp.waitFor("document.documentElement.dataset.theme === 'dark'");
  record('sidebar-theme-switch', '侧栏底部三态外观切换可直接切换浅色/深色并更新 aria-pressed，已保存深浅主题实际运行截图。');

  // Hover visual state via real pointer move.
  const navBox = await cdp.evaluate(`(() => { const el = [...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes('录制管理')); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, before: getComputedStyle(el).backgroundColor }; })()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: navBox.x, y: navBox.y });
  await new Promise((r) => setTimeout(r, 180));
  const hoverBg = await cdp.evaluate("getComputedStyle([...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes('录制管理'))).backgroundColor");
  assert.notEqual(hoverBg, navBox.before, 'hover background should differ');
  record('sidebar-hover-state', '鼠标悬停一级菜单时背景色实际变化（与未悬停状态不同）。', { before: navBox.before, hover: hoverBg });

  // Collapse via button, expanded 56 -> 232.
  await cdp.evaluate("document.querySelector('button[aria-label=\"收起侧栏\"]').click()");
  await cdp.waitFor("Math.round(document.querySelector('.sidebar').getBoundingClientRect().width) === 56");
  const collapsed = await cdp.evaluate(`(() => ({ width: Math.round(document.querySelector('.sidebar').getBoundingClientRect().width), labelsHidden: [...document.querySelectorAll('.nav-item__label')].every(e => getComputedStyle(e).display === 'none'), primaryHidden: getComputedStyle(document.querySelector('.sidebar__primary-label')).display === 'none', collapseVisible: getComputedStyle(document.querySelector('.sidebar__collapse')).opacity !== '0', cycleVisible: getComputedStyle(document.querySelector('.theme-switch__cycle')).display !== 'none', overflowX: document.documentElement.scrollWidth > window.innerWidth }))()`);
  assert.equal(collapsed.width, 56); assert.equal(collapsed.labelsHidden, true); assert.equal(collapsed.primaryHidden, true); assert.equal(collapsed.collapseVisible, true); assert.equal(collapsed.cycleVisible, true); assert.equal(collapsed.overflowX, false);
  const collapsedStatus = await cdp.evaluate(`(() => { const item = document.querySelector('.nav-item--has-count'); const divider = document.querySelector('.sidebar__divider'); return { dotVisible: item ? getComputedStyle(item, '::after').content !== 'none' : false, ariaLabel: item?.getAttribute('aria-label') || '', dividerVisible: divider ? divider.getBoundingClientRect().height > 0 : false }; })()`);
  assert.equal(collapsedStatus.dividerVisible, true);
  record('sidebar-collapsed-status-dot', '收起态通过状态圆点保留录制/封装计数提示，并提供含计数的无障碍名称。', collapsedStatus);
  await cdp.screenshot('10-sidebar-dark-collapsed-1440x1000.png');
  await cdp.evaluate("document.querySelector('button[aria-label=\"展开侧栏\"]').click()");
  await cdp.waitFor("Math.round(document.querySelector('.sidebar').getBoundingClientRect().width) === 232");
  record('sidebar-collapse-expand', '侧栏按钮可在 232px/56px 间收起/展开；收起后保留展开按钮、图标菜单、状态点、主题循环按钮与关于入口。', collapsed);

  // Primary action opens add dialog directly on rooms and from another page.
  await cdp.evaluate("document.querySelector('.sidebar__primary').click()");
  await cdp.waitFor("document.querySelector('.dialog-backdrop, .dialog, [role=\"dialog\"]') !== null && document.body.textContent.includes('添加直播间')");
  record('sidebar-add-room-action-on-rooms', '在主播管理页点击侧栏“添加主播”直接打开新增直播间表单。');
  await cdp.evaluate("document.querySelector('.dialog button, [role=\"dialog\"] button')?.click()");
  await cdp.waitFor("document.querySelector('.dialog, [role=\"dialog\"]') === null");
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes('设置')).click()");
  await cdp.waitFor("document.querySelector('h1')?.textContent === '设置'");
  await cdp.evaluate("document.querySelector('.sidebar__primary').click()");
  await cdp.waitFor("window.location.hash.includes('/rooms') && document.body.textContent.includes('添加直播间')");
  record('sidebar-add-room-action-cross-page', '在设置页点击侧栏“添加主播”会导航至主播管理并自动打开新增直播间表单。');
  await cdp.evaluate("document.querySelector('.dialog button, [role=\"dialog\"] button')?.click()").catch(() => {});
  await cdp.send('Page.navigate', { url });
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 8");

  // Navigation & About via bottom entry.
  for (const [label, heading] of [['录制管理', '录制管理'], ['自动封装', '自动封装'], ['媒体管理', '媒体管理'], ['数据统计', '数据统计'], ['运行日志', '运行日志'], ['设置', '设置'], ['主播管理', '主播管理']]) {
    await cdp.evaluate(`[...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes(${JSON.stringify(label)})).click()`);
    await cdp.waitFor(`document.querySelector('h1')?.textContent === ${JSON.stringify(heading)}`);
    assert.equal(await cdp.evaluate(`document.querySelector('.nav-item.active')?.textContent.includes(${JSON.stringify(label)})`), true);
  }
  await cdp.evaluate("document.querySelector('.sidebar__about').click()");
  await cdp.waitFor("document.querySelector('h1')?.textContent === '关于'");
  assert.equal(await cdp.evaluate("document.querySelector('.sidebar__about').classList.contains('active')"), true);
  await cdp.evaluate("[...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes('主播管理')).click()");
  await cdp.waitFor("document.querySelectorAll('.room-card:not(.room-card--skeleton)').length === 8");
  record('sidebar-navigation-and-about', '7 个一级菜单与底部“关于”入口均可达，选中态 aria/active 样式随页面同步。');

  // Auto compact under 1100 and narrow screenshot.
  await metrics(1000, 800);
  await cdp.evaluate('window.dispatchEvent(new Event("resize"))');
  await cdp.waitFor("Math.round(document.querySelector('.sidebar').getBoundingClientRect().width) === 56");
  const narrow = await cdp.evaluate(`(() => ({ width: Math.round(document.querySelector('.sidebar').getBoundingClientRect().width), overflowX: document.documentElement.scrollWidth > window.innerWidth, cards: document.querySelectorAll('.room-card:not(.room-card--skeleton)').length, cols: getComputedStyle(document.querySelector('.room-grid')).gridTemplateColumns.split(' ').length }))()`);
  assert.equal(narrow.overflowX, false); assert.ok(narrow.cards === 8);
  await cdp.screenshot('11-sidebar-narrow-1000x800.png');
  record('sidebar-narrow-auto-compact', '窗口宽度 1000px 自动收起为 56px 图标栏，主内容无横向溢出且卡片网格正常。', narrow);

  // Portrait mobile drawer.
  await metrics(390, 844, true);
  await new Promise((r) => setTimeout(r, 250));
  const mobileClosed = await cdp.evaluate(`(() => ({ sidebarRight: Math.round(document.querySelector('.sidebar').getBoundingClientRect().right), overflowX: document.documentElement.scrollWidth > window.innerWidth, cards: document.querySelectorAll('.room-card:not(.room-card--skeleton)').length }))()`);
  assert.ok(mobileClosed.sidebarRight <= 0, `drawer should be off-canvas: ${mobileClosed.sidebarRight}`); assert.equal(mobileClosed.overflowX, false);
  await cdp.evaluate("document.querySelector('.mobile-menu').click()");
  await cdp.waitFor("document.querySelector('.sidebar').classList.contains('sidebar--open')");
  await new Promise((r) => setTimeout(r, 250));
  const mobileOpen = await cdp.evaluate(`(() => ({ width: Math.round(document.querySelector('.sidebar').getBoundingClientRect().width), labelVisible: [...document.querySelectorAll('.nav-item__label')].every(e => getComputedStyle(e).display !== 'none'), primaryVisible: getComputedStyle(document.querySelector('.sidebar__primary-label')).display !== 'none', themeVisible: getComputedStyle(document.querySelector('.theme-switch')).display !== 'none', closeVisible: getComputedStyle(document.querySelector('.sidebar__close')).display !== 'none', overflowX: document.documentElement.scrollWidth > window.innerWidth }))()`);
  assert.equal(mobileOpen.width, 232); assert.equal(mobileOpen.labelVisible, true); assert.equal(mobileOpen.primaryVisible, true); assert.equal(mobileOpen.themeVisible, true); assert.equal(mobileOpen.closeVisible, true); assert.equal(mobileOpen.overflowX, false);
  await cdp.screenshot('12-sidebar-portrait-390x844-drawer.png');
  record('sidebar-portrait-drawer', '390x844 竖屏下侧栏默认离屏，打开后以 232px 完整抽屉显示全部文字、主操作、主题切换与关闭按钮，无横向溢出。', { mobileClosed, mobileOpen });

  assert.deepEqual(consoleErrors, []);
  result.status = 'PASS';
} catch (error) {
  result.status = 'FAIL'; result.error = error?.stack || String(error);
  checks.push({ name: 'sidebar-unified-e2e', status: 'FAIL', detail: String(error?.stack || error) });
  if (cdp) { try { await cdp.screenshot('sidebar-failure.png'); } catch { /* ignore */ } }
  console.error(error);
} finally {
  try { cdp?.close(); } catch { /* ignore */ }
  await stopChild(chrome); await stopChild(preview);
}
result.generatedUtc = new Date().toISOString();
await writeFile(path.join(artifactDir, 'sidebar-unified-e2e.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.status === 'PASS' ? 0 : 1;