<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue'
import AppIcon from './components/AppIcon.vue'
import NotificationDrawer from './components/NotificationDrawer.vue'
import ToastStack from './components/ToastStack.vue'
import brandIcon from './assets/brand/app.svg'
import { appStateKey } from './composables/useApp'
import { useAppState } from './composables/useAppState'
import AboutPage from './pages/AboutPage.vue'
import AutoprocPage from './pages/AutoprocPage.vue'
import LibraryPage from './pages/LibraryPage.vue'
import LogsPage from './pages/LogsPage.vue'
import RecordingManagementPage from './pages/RecordingManagementPage.vue'
import RoomsPage from './pages/RoomsPage.vue'
import SettingsPage from './pages/SettingsPage.vue'
import StatsPage from './pages/StatsPage.vue'
import type { ThemeMode } from './types'

const state = useAppState()
provide(appStateKey, state)
const {
  status, connection, connectionError, retryCountdown, retryAttempt,
  recordingCount, remuxJobs, refreshing, loading, toasts, notifications, unreadNotifications,
  themeMode, dismissToast, reconnectNow, applyTheme, shellAvailable, shellState,
  minimizeWindow, maximizeWindow, closeWindow, postShellMessage,
  markNotificationRead, markAllNotificationsRead, clearNotifications, deleteNotification,
} = state

type PageKey = 'rooms' | 'recordings' | 'autoproc' | 'media' | 'stats' | 'logs' | 'settings' | 'about'
interface NavPage { key: PageKey; label: string; icon: string }
const groups: { label: string; pages: NavPage[] }[] = [
  { label: '直播', pages: [
    { key: 'rooms', label: '主播管理', icon: 'rooms' },
    { key: 'recordings', label: '录制管理', icon: 'record' },
  ] },
  { label: '媒体', pages: [
    { key: 'autoproc', label: '自动封装', icon: 'auto' },
    { key: 'media', label: '媒体管理', icon: 'library' },
    { key: 'stats', label: '数据统计', icon: 'stats' },
  ] },
  { label: '系统', pages: [
    { key: 'logs', label: '运行日志', icon: 'logs' },
    { key: 'settings', label: '设置', icon: 'settings' },
  ] },
]
const pages: NavPage[] = groups.flatMap((group) => group.pages)
const knownPages = new Set<string>([...pages.map((page) => page.key), 'about'])
const themeModes: { value: ThemeMode; label: string; icon: string }[] = [
  { value: 'system', label: '跟随系统', icon: 'system' },
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
]
const components: Record<PageKey, unknown> = {
  rooms: RoomsPage, recordings: RecordingManagementPage, autoproc: AutoprocPage, media: LibraryPage,
  stats: StatsPage, logs: LogsPage, settings: SettingsPage, about: AboutPage,
}
const legacyRoutes: Record<string, { path: string; search?: string }> = {
  overview: { path: 'rooms' },
  monitor: { path: 'rooms', search: 'filter=live' },
  'recordings-active': { path: 'recordings', search: 'scope=active' },
  history: { path: 'recordings', search: 'scope=history' },
  library: { path: 'media' },
  automation: { path: 'settings', search: 'section=automation' },
}

interface ParsedRoute { page: PageKey; query: string; canonicalPath: string }
function parseHash(): ParsedRoute {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [rawPath, query = ''] = raw.split('?')
  const alias = legacyRoutes[rawPath]
  let path = alias?.path ?? (knownPages.has(rawPath) ? rawPath : 'rooms')
  let normalizedQuery = query
  if (alias?.search) normalizedQuery = normalizedQuery ? `${alias.search}&${normalizedQuery}` : alias.search
  if (rawPath === 'design-system') path = 'about'
  const canonicalPath = `${path}${normalizedQuery ? `?${normalizedQuery}` : ''}`
  return { page: path as PageKey, query: normalizedQuery, canonicalPath }
}

const route = ref<ParsedRoute>(parseHash())
const currentPage = computed<PageKey>(() => route.value.page)
const mobileNavOpen = ref(false)
const notifyOpen = ref(false)
const collapsed = ref(readCollapsed())
let compactViewport = window.innerWidth < 1100

function readCollapsed(): boolean {
  try { return window.localStorage.getItem('birecorder.sidebar.collapsed') === 'true' } catch { return false }
}
function toggleCollapsed(): void {
  collapsed.value = !collapsed.value
  try { window.localStorage.setItem('birecorder.sidebar.collapsed', String(collapsed.value)) } catch { /* ignore */ }
}
function syncCompactViewport(): void {
  const compact = window.innerWidth < 1100
  if (compact === compactViewport) return
  compactViewport = compact
  collapsed.value = compact
  try { window.localStorage.setItem('birecorder.sidebar.collapsed', String(compact)) } catch { /* ignore */ }
}
function navigate(page: PageKey): void {
  window.location.hash = `/${page}`
  mobileNavOpen.value = false
}
function openAddRoom(): void {
  mobileNavOpen.value = false
  if (currentPage.value === 'rooms') {
    window.dispatchEvent(new CustomEvent('birecorder:add-room'))
    return
  }
  window.location.hash = '/rooms?add=1'
}
function applyRoute(): void {
  const parsed = parseHash()
  route.value = parsed
  if (window.location.hash !== `#/${parsed.canonicalPath}`) {
    window.history.replaceState(null, '', `#/${parsed.canonicalPath}`)
  }
}
function onShortcut(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    navigate('rooms')
    window.setTimeout(() => document.querySelector<HTMLInputElement>('.rooms-page .search-input')?.focus(), 50)
  }
  if (event.key === 'Escape') notifyOpen.value = false
}

const activeJobCount = computed(() => remuxJobs.value.filter((job) => ['Pending', 'Running', 'Verifying', 'RetryPending'].includes(job.state)).length)
function navBadge(page: NavPage): number {
  if (page.key === 'rooms') return recordingCount.value
  if (page.key === 'autoproc') return activeJobCount.value
  return 0
}
function navAriaLabel(page: NavPage): string {
  const count = navBadge(page)
  if (!count) return page.label
  return `${page.label}，${count} 个${page.key === 'rooms' ? '录制中' : '活跃封装任务'}`
}
const connectionText = computed(() => {
  if (connection.value === 'mock') return 'Mock 数据'
  if (connection.value === 'connected') return '网关已连接'
  if (connection.value === 'reconnecting') return '正在重连'
  return '网关离线'
})
const isWindowMaximized = computed(() => shellState.value?.windowState === 'maximized')
const themeCycle = computed<ThemeMode>(() => themeMode.value === 'dark' ? 'light' : themeMode.value === 'light' ? 'system' : 'dark')
const themeCycleLabel = computed(() => themeCycle.value === 'dark' ? '切换到深色' : themeCycle.value === 'light' ? '切换到浅色' : '切换到跟随系统')
type ResizeEdge = 'left' | 'right' | 'top' | 'bottom' | 'topleft' | 'topright' | 'bottomleft' | 'bottomright'
let lastDragDown = { time: 0, x: 0, y: 0 }

function onTitlebarPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || !shellAvailable.value) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, a, input, select, textarea, [role="button"], .window-controls, .titlebar__right, .sidebar__collapse, .sidebar__close')) return
  const now = performance.now()
  const isDoubleClick = now - lastDragDown.time < 400 && Math.hypot(event.clientX - lastDragDown.x, event.clientY - lastDragDown.y) < 6
  if (isDoubleClick) {
    lastDragDown = { time: 0, x: 0, y: 0 }
    maximizeWindow()
    return
  }
  lastDragDown = { time: now, x: event.clientX, y: event.clientY }
  postShellMessage({ type: 'shell:drag' })
}

function onResizePointerDown(event: PointerEvent, edge: ResizeEdge): void {
  if (event.button !== 0 || !shellAvailable.value || shellState.value?.windowState === 'maximized') return
  event.preventDefault()
  event.stopPropagation()
  postShellMessage({ type: 'shell:resize', edge })
}

onMounted(() => {
  if (compactViewport) collapsed.value = true
  applyRoute()
  window.addEventListener('hashchange', applyRoute)
  window.addEventListener('resize', syncCompactViewport)
  window.addEventListener('keydown', onShortcut)
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', applyRoute)
  window.removeEventListener('resize', syncCompactViewport)
  window.removeEventListener('keydown', onShortcut)
})
</script>

<template>
  <div class="app-shell" :class="{ 'app-shell--collapsed': collapsed, 'app-shell--frameless': shellAvailable }">
    <div v-if="shellAvailable" class="window-resize-zones" aria-hidden="true">
      <span class="resize-zone resize-zone--top" @pointerdown="onResizePointerDown($event, 'top')" />
      <span class="resize-zone resize-zone--bottom" @pointerdown="onResizePointerDown($event, 'bottom')" />
      <span class="resize-zone resize-zone--left" @pointerdown="onResizePointerDown($event, 'left')" />
      <span class="resize-zone resize-zone--right" @pointerdown="onResizePointerDown($event, 'right')" />
      <span class="resize-zone resize-zone--top-left" @pointerdown="onResizePointerDown($event, 'topleft')" />
      <span class="resize-zone resize-zone--top-right" @pointerdown="onResizePointerDown($event, 'topright')" />
      <span class="resize-zone resize-zone--bottom-left" @pointerdown="onResizePointerDown($event, 'bottomleft')" />
      <span class="resize-zone resize-zone--bottom-right" @pointerdown="onResizePointerDown($event, 'bottomright')" />
    </div>
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <div v-if="mobileNavOpen" class="nav-scrim" @click="mobileNavOpen = false" />
    <aside class="sidebar" :class="{ 'sidebar--open': mobileNavOpen, 'sidebar--collapsed': collapsed }" aria-label="侧边导航">
      <div class="brand brand--desktop" @pointerdown="onTitlebarPointerDown">
        <span class="brand__logo"><img :src="brandIcon" alt="BiliRecorder" draggable="false" /></span>
        <div class="brand__text"><strong>BiliRecorder</strong><span>桌面录播工作台</span></div>
        <button class="icon-button sidebar__collapse" type="button" :aria-label="collapsed ? '展开侧栏' : '收起侧栏'" :title="collapsed ? '展开侧栏' : '收起侧栏'" @click="toggleCollapsed"><AppIcon name="collapse" :size="16" /></button>
        <button class="icon-button sidebar__close" type="button" aria-label="关闭导航" @click="mobileNavOpen = false"><AppIcon name="close" :size="16" /></button>
      </div>

      <button class="sidebar__primary" type="button" :title="collapsed ? '添加主播' : undefined" aria-label="添加主播" @click="openAddRoom">
        <AppIcon name="plus" :size="17" />
        <span class="sidebar__primary-label">添加主播</span>
      </button>

      <nav class="nav-groups" aria-label="主导航">
        <section v-for="group in groups" :key="group.label" class="nav-group">
          <div class="sidebar__section-label">{{ group.label }}</div>
          <button
            v-for="page in group.pages"
            :key="page.key"
            class="nav-item"
            :class="{
              active: currentPage === page.key,
              'nav-item--has-count': navBadge(page) > 0,
              'nav-item--recording': page.key === 'rooms' && navBadge(page) > 0,
            }"
            type="button"
            :title="collapsed ? `${navAriaLabel(page)}` : undefined"
            :aria-label="navAriaLabel(page)"
            :aria-current="currentPage === page.key ? 'page' : undefined"
            @click="navigate(page.key)"
          >
            <AppIcon :name="page.icon" :size="17" />
            <span class="nav-item__label">{{ page.label }}</span>
            <span v-if="page.key === 'rooms' && navBadge(page)" class="nav-count nav-count--recording">{{ navBadge(page) }}</span>
            <span v-if="page.key === 'autoproc' && navBadge(page)" class="nav-count">{{ navBadge(page) }}</span>
          </button>
        </section>
      </nav>

      <div class="sidebar__spacer" />
      <span class="sidebar__divider" aria-hidden="true" />
      <button class="sidebar__status" type="button" :title="connectionError || `${connectionText}，点击重新连接`" :aria-label="`${connectionText}，点击重新连接`" @click="reconnectNow">
        <span class="live-dot" :class="`live-dot--${connection}`" />
        <span class="sidebar__status-label">{{ connectionText }}</span>
        <AppIcon name="refresh" :size="12" class="sidebar__status-action" />
      </button>
      <div class="sidebar__theme">
        <span class="sidebar__theme-label">外观</span>
        <div class="theme-switch" role="group" aria-label="外观主题">
          <button v-for="mode in themeModes" :key="mode.value" class="theme-switch__button" :class="{ active: themeMode === mode.value }" type="button" :title="mode.label" :aria-label="mode.label" :aria-pressed="themeMode === mode.value" @click="applyTheme(mode.value)"><AppIcon :name="mode.icon" :size="13" /></button>
        </div>
        <button class="theme-switch__cycle" type="button" :title="themeCycleLabel" :aria-label="themeCycleLabel" @click="applyTheme(themeCycle)"><AppIcon :name="themeMode === 'dark' ? 'moon' : themeMode === 'light' ? 'sun' : 'system'" :size="14" /></button>
      </div>
      <button class="sidebar__about" :class="{ active: currentPage === 'about' }" type="button" :title="`关于 BiliRecorder v${status.version}`" :aria-current="currentPage === 'about' ? 'page' : undefined" @click="navigate('about')">
        <AppIcon class="sidebar__about-icon" name="info" :size="15" />
        <span class="sidebar__about-version">v{{ status.version }}</span>
        <span class="sidebar__about-label">关于 BiliRecorder</span>
      </button>
    </aside>

    <div class="workspace">
      <header class="titlebar" @pointerdown="onTitlebarPointerDown">
        <div class="titlebar__left">
          <button class="icon-button mobile-menu" type="button" aria-label="打开导航" @click="mobileNavOpen = true"><AppIcon name="list" :size="17" /></button>
          <span class="titlebar__brand"><img :src="brandIcon" alt="BiliRecorder" draggable="false" /><strong>BiliRecorder</strong></span>
        </div>
        <div class="titlebar__drag" aria-hidden="true" />
        <div class="titlebar__right">
          <span v-if="connection === 'mock'" class="mock-pill" title="当前为本地模拟数据"><span />MOCK</span>
          <button class="icon-button titlebar__icon" type="button" :aria-label="themeCycleLabel" :title="`主题：${themeMode}（${themeCycleLabel}）`" @click="applyTheme(themeCycle)"><AppIcon :name="themeMode === 'dark' ? 'moon' : themeMode === 'light' ? 'sun' : 'system'" :size="16" /></button>
          <button class="icon-button titlebar__icon notification-bell" type="button" aria-label="打开通知中心" :title="unreadNotifications ? `${unreadNotifications} 条未读通知` : '通知中心'" @click="notifyOpen = true">
            <AppIcon name="bell" :size="17" /><span v-if="unreadNotifications" class="notification-bell__badge">{{ unreadNotifications > 99 ? '99+' : unreadNotifications }}</span>
          </button>
          <button class="icon-button titlebar__icon" type="button" aria-label="刷新数据" title="刷新数据" :disabled="refreshing" @click="reconnectNow"><AppIcon name="refresh" :size="16" :class="{ spinning: refreshing }" /></button>
          <span v-if="shellAvailable" class="window-controls" role="group" aria-label="窗口控制">
            <button class="window-control" data-window-control="minimize" type="button" aria-label="最小化窗口" title="最小化" @click="minimizeWindow"><AppIcon name="minimize" :size="15" /></button>
            <button class="window-control" data-window-control="maximize" type="button" :aria-label="isWindowMaximized ? '还原窗口' : '最大化窗口'" :title="isWindowMaximized ? '还原' : '最大化'" @click="maximizeWindow"><AppIcon :name="isWindowMaximized ? 'restore' : 'maximize'" :size="15" /></button>
            <button class="window-control window-control--close" data-window-control="close" type="button" aria-label="关闭窗口" title="关闭" @click="closeWindow"><AppIcon name="close" :size="15" /></button>
          </span>
        </div>
      </header>

      <div v-if="connection === 'reconnecting' || connection === 'offline'" class="connection-banner" :class="`connection-banner--${connection}`" role="status">
        <AppIcon :name="connection === 'offline' ? 'warning' : 'refresh'" :size="18" />
        <div><strong>{{ connection === 'offline' ? '无法连接本地网关' : '正在恢复连接' }}</strong><span>{{ connectionError }}<template v-if="connection === 'reconnecting'"> · 第 {{ retryAttempt }} 次重试，{{ retryCountdown }} 秒后继续</template></span></div>
        <button class="btn btn--secondary" type="button" :disabled="refreshing" @click="reconnectNow">立即重连</button>
      </div>

      <main id="main-content" class="main-content" :aria-busy="loading">
        <div v-if="loading" class="initial-loading"><span class="loading-ring" /><strong>正在载入工作台</strong><span>同步直播间、录制历史、封装队列与产品数据库状态…</span></div>
        <component :is="components[currentPage]" v-else :key="route.canonicalPath" />
      </main>
    </div>

    <NotificationDrawer :open="notifyOpen" :notifications="notifications" @close="notifyOpen = false" @read="markNotificationRead" @read-all="markAllNotificationsRead" @clear="clearNotifications" @remove="deleteNotification" />
    <ToastStack :toasts="toasts" @dismiss="dismissToast" />
  </div>
</template>

<style scoped>
.sidebar__collapse { margin-left: auto; }
.brand__logo img { display: block; }
.brand__text { min-width: 0; }
.brand__text strong, .brand__text span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.titlebar__brand img { width: 20px; height: 20px; display: block; }
</style>