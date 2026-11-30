<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue'
import AppIcon from './components/AppIcon.vue'
import brandIcon from './assets/brand/app.svg'
import ToastStack from './components/ToastStack.vue'
import { appStateKey } from './composables/useApp'
import { useAppState } from './composables/useAppState'
import HistoryPage from './pages/HistoryPage.vue'
import LibraryPage from './pages/LibraryPage.vue'
import LogsPage from './pages/LogsPage.vue'
import RoomsPage from './pages/RoomsPage.vue'
import SettingsPage from './pages/SettingsPage.vue'
import { isMockMode } from './api'
import type { ThemeMode } from './types'
import { formatBytes, formatDateTime } from './utils/format'

const state = useAppState()
provide(appStateKey, state)

const {
  rooms,
  recordings,
  status,
  connection,
  connectionError,
  retryCountdown,
  retryAttempt,
  recordingCount,
  monitoringCount,
  refreshing,
  loading,
  toasts,
  themeMode,
  lastUpdated,
  dismissToast,
  reconnectNow,
  applyTheme,
  shellAvailable,
  minimizeWindow,
  closeWindow,
} = state

type PageKey = 'rooms' | 'history' | 'library' | 'logs' | 'settings'
const pages = [
  { key: 'rooms' as const, label: '直播间', icon: 'rooms' },
  { key: 'history' as const, label: '录制历史', icon: 'history' },
  { key: 'library' as const, label: '录制库', icon: 'library' },
  { key: 'logs' as const, label: '运行日志', icon: 'logs' },
  { key: 'settings' as const, label: '设置', icon: 'settings' },
]
const components = { rooms: RoomsPage, history: HistoryPage, library: LibraryPage, logs: LogsPage, settings: SettingsPage }

function pageFromHash(): PageKey {
  const value = window.location.hash.replace(/^#\/?/, '')
  return pages.some((page) => page.key === value) ? (value as PageKey) : 'rooms'
}

const currentPage = ref<PageKey>(pageFromHash())
const mobileNavOpen = ref(false)
const currentPageMeta = computed(() => pages.find((page) => page.key === currentPage.value) ?? pages[0])
const currentComponent = computed(() => components[currentPage.value])

function navigate(page: PageKey): void {
  currentPage.value = page
  window.location.hash = `/${page}`
  mobileNavOpen.value = false
}

function onHashChange(): void {
  currentPage.value = pageFromHash()
}

function onShortcut(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    navigate('rooms')
    window.setTimeout(() => document.querySelector<HTMLInputElement>('.rooms-page .search-input')?.focus(), 50)
  }
}

const connectionText = computed(() => {
  if (connection.value === 'mock') return 'Mock 数据'
  if (connection.value === 'connected') return '网关已连接'
  if (connection.value === 'reconnecting') return '正在重连'
  return '网关离线'
})
const diskPercent = computed(() => {
  const { totalBytes, freeBytes } = status.value.disk
  return totalBytes > 0 ? ((totalBytes - freeBytes) / totalBytes) * 100 : 0
})

onMounted(() => {
  window.addEventListener('hashchange', onHashChange)
  window.addEventListener('keydown', onShortcut)
  if (!window.location.hash) window.history.replaceState(null, '', '#/rooms')
})

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHashChange)
  window.removeEventListener('keydown', onShortcut)
})
</script>

<template>
  <div class="app-shell">
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <div v-if="mobileNavOpen" class="nav-scrim" @click="mobileNavOpen = false" />
    <aside class="sidebar" :class="{ 'sidebar--open': mobileNavOpen }">
      <div class="brand">
        <span class="brand__logo"><img :src="brandIcon" alt="BiliRecorder" /></span>
        <div><strong>BiliRecorder</strong><span>Windows Desktop</span></div>
        <button class="icon-button sidebar__close" type="button" aria-label="关闭导航" @click="mobileNavOpen = false"><AppIcon name="close" /></button>
      </div>

      <div class="sidebar__section-label">工作台</div>
      <nav class="nav-list" aria-label="主导航">
        <button v-for="page in pages" :key="page.key" class="nav-item" :class="{ active: currentPage === page.key }" type="button" :aria-current="currentPage === page.key ? 'page' : undefined" @click="navigate(page.key)">
          <AppIcon :name="page.icon" :size="18" />
          <span>{{ page.label }}</span>
          <span v-if="page.key === 'rooms' && recordingCount" class="nav-count">{{ recordingCount }}</span>
        </button>
      </nav>

      <div class="sidebar__spacer" />
      <section class="tray-card" aria-label="托盘状态">
        <div class="tray-card__top"><span class="tray-card__icon"><AppIcon name="tray" :size="17" /></span><strong>托盘状态</strong><span class="live-dot" :class="{ 'live-dot--muted': !status.tray.available }" /></div>
        <p>{{ status.tray.available ? '后台驻留已启用' : '等待桌面壳接管' }}</p>
        <div class="tray-card__stats"><span><i class="live-dot live-dot--recording" />{{ recordingCount }} 个录制</span><span>{{ monitoringCount }} 个监控</span></div>
      </section>

      <div class="sidebar__theme">
        <span>外观</span>
        <div class="theme-switch" aria-label="主题模式">
          <button v-for="option in [{ value: 'system', icon: 'system', label: '跟随系统' }, { value: 'light', icon: 'sun', label: '浅色' }, { value: 'dark', icon: 'moon', label: '深色' }]" :key="option.value" type="button" :class="{ active: themeMode === option.value }" :aria-label="option.label" :title="option.label" @click="applyTheme(option.value as ThemeMode)"><AppIcon :name="option.icon" :size="15" /></button>
        </div>
      </div>
      <div class="sidebar__version"><span>v{{ status.version }}</span><span>{{ isMockMode ? 'Mock 客户端' : 'Windows 桌面' }}</span></div>
    </aside>

    <div class="workspace">
      <header class="topbar">
        <div class="topbar__left">
          <button class="icon-button mobile-menu" type="button" aria-label="打开导航" @click="mobileNavOpen = true"><AppIcon name="list" /></button>
          <div class="breadcrumb"><span>BiliRecorder</span><span class="breadcrumb__slash">/</span><strong>{{ currentPageMeta.label }}</strong></div>
        </div>
        <div class="topbar__right">
          <span v-if="isMockMode" class="mock-pill"><span />MOCK DATA</span>
          <button class="connection-pill" :class="`connection-pill--${connection}`" type="button" :title="connectionError || '点击重新连接'" @click="reconnectNow">
            <span class="live-dot" :class="`live-dot--${connection}`" />
            {{ connectionText }}
            <AppIcon name="refresh" :size="13" :class="{ spinning: refreshing }" />
          </button>
          <button class="icon-button" type="button" aria-label="刷新数据" :disabled="refreshing" @click="reconnectNow"><AppIcon name="refresh" :size="17" :class="{ spinning: refreshing }" /></button>
          <template v-if="shellAvailable">
            <span class="window-controls" aria-label="窗口控制">
              <button class="icon-button" type="button" aria-label="最小化窗口" @click="minimizeWindow"><AppIcon name="minimize" :size="17" /></button>
              <button class="icon-button" type="button" aria-label="关闭窗口" @click="closeWindow"><AppIcon name="close" :size="17" /></button>
            </span>
          </template>
        </div>
      </header>

      <div v-if="connection === 'reconnecting' || connection === 'offline'" class="connection-banner" :class="`connection-banner--${connection}`" role="status">
        <AppIcon :name="connection === 'offline' ? 'warning' : 'refresh'" :size="18" />
        <div><strong>{{ connection === 'offline' ? '无法连接本地网关' : '正在恢复连接' }}</strong><span>{{ connectionError }}<template v-if="connection === 'reconnecting'"> · 第 {{ retryAttempt }} 次重试，{{ retryCountdown }} 秒后继续</template></span></div>
        <button class="btn btn--secondary" type="button" :disabled="refreshing" @click="reconnectNow">立即重连</button>
      </div>

      <main id="main-content" class="main-content" :aria-busy="loading">
        <div v-if="loading" class="initial-loading"><span class="loading-ring" /><strong>正在载入工作台</strong><span>同步直播间、录制文件与服务状态…</span></div>
        <component :is="currentComponent" v-else @open-library="navigate('library')" />
      </main>

      <footer class="statusbar">
        <div class="statusbar__group"><span class="statusbar__item"><span class="live-dot" :class="status.core.running ? 'live-dot--connected' : 'live-dot--offline'" />Core {{ status.core.running ? '运行中' : '未运行' }}</span><span class="statusbar__item"><AppIcon name="cloud" :size="13" />{{ status.gateway.transport === 'mock' ? '本地模拟服务' : `${status.gateway.latencyMs} ms` }}</span><span class="statusbar__item statusbar__hide-medium"><AppIcon name="tray" :size="13" />{{ status.tray.available ? '托盘可用' : '托盘由壳提供' }}</span></div>
        <div class="statusbar__group"><span class="statusbar__item"><AppIcon name="record" :size="13" />{{ recordingCount }} 个录制中</span><span class="statusbar__item statusbar__hide-small"><AppIcon name="library" :size="13" />剩余 {{ formatBytes(status.disk.freeBytes) }}（{{ (100 - diskPercent).toFixed(0) }}%）</span><span class="statusbar__item statusbar__hide-medium">{{ rooms.length }} 个房间 · {{ recordings.length }} 条历史</span><span class="statusbar__item statusbar__hide-small">更新于 {{ lastUpdated ? formatDateTime(lastUpdated) : '—' }}</span></div>
      </footer>
    </div>
    <ToastStack :toasts="toasts" @dismiss="dismissToast" />
  </div>
</template>
