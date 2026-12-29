import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, isMockMode } from '../api'
import { defaultSettings, initialStatus } from '../defaults'
import type {
  AppSettings,
  AppSnapshot,
  AppStatus,
  BirecorderApi,
  ConnectionState,
  LogEntry,
  NotificationItem,
  RecordingCommand,
  RemuxJob,
  Room,
  RoomDraft,
} from '../types'
import { useTheme } from './useTheme'

interface ShellState {
  type: 'shell:state'
  available: boolean
  closeToTray: boolean
  minimizeToTray: boolean
  windowState: string
  frameless?: boolean
  maximized?: boolean
  minimized?: boolean
  visible?: boolean
  dpi?: number
}

declare global {
  interface Window {
    __BILIRECORDER_SHELL__?: { available: boolean; version: string; platform: string; dpi: number }
    chrome?: { webview?: { postMessage(message: unknown): void; addEventListener(type: 'message', listener: (event: MessageEvent<ShellState>) => void): void } }
  }
}

export interface ToastMessage {
  id: number
  type: 'success' | 'error' | 'info' | 'warning'
  title: string
  message?: string
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试。'
}

export function useAppState(service: BirecorderApi = api) {
  const { mode: themeMode, setMode } = useTheme()
  const rooms = ref<Room[]>([])
  const recordings = ref<AppSnapshot['recordings']>([])
  const files = ref<AppSnapshot['files']>([])
  const logs = ref<LogEntry[]>([])
  const settings = ref<AppSettings>({ ...defaultSettings })
  const credentials = ref({ configured: false, updatedAt: '', requiresRestart: true })
  const status = ref<AppStatus>({ ...initialStatus })
  const remuxJobs = ref<RemuxJob[]>([])
  const notifications = ref<NotificationItem[]>([])
  const unreadNotifications = ref(0)
  const historyCounts = ref<Record<string, number>>({})
  const remuxCounts = ref<Record<string, number>>({})
  const fileIndexStatus = ref<AppSnapshot['fileIndexStatus']>({})
  const loading = ref(true)
  const refreshing = ref(false)
  const busyKey = ref('')
  const connection = ref<ConnectionState>(isMockMode ? 'mock' : 'reconnecting')
  const connectionError = ref('')
  const retryCountdown = ref(0)
  const retryAttempt = ref(0)
  const toasts = ref<ToastMessage[]>([])
  const lastUpdated = ref('')
  const shellState = ref<ShellState | null>(null)
  const shellAvailable = ref(Boolean(window.__BILIRECORDER_SHELL__?.available && window.chrome?.webview))

  const knownNotificationIds = new Set<string>()
  let retryTimer: number | undefined
  let countdownTimer: number | undefined
  let pollTimer: number | undefined
  let eventRefreshTimer: number | undefined
  let unsubscribeEvents: (() => void) | undefined
  let onVisibilityChange: (() => void) | undefined
  let toastSequence = 0
  let disposed = false

  const recordingCount = computed(() => rooms.value.filter((room) => room.recording).length)
  const monitoringCount = computed(() => rooms.value.filter((room) => room.monitoring).length)
  const liveCount = computed(() => rooms.value.filter((room) => room.liveStatus === 'live').length)
  const diskUsage = computed(() => {
    const { totalBytes, freeBytes } = status.value.disk
    return totalBytes > 0 ? ((totalBytes - freeBytes) / totalBytes) * 100 : 0
  })

  function dismissToast(id: number): void {
    toasts.value = toasts.value.filter((toast) => toast.id !== id)
  }

  function pushToast(
    type: ToastMessage['type'],
    title: string,
    message?: string,
    duration = 4200,
  ): void {
    const id = ++toastSequence
    toasts.value.push({ id, type, title, message })
    if (toasts.value.length > 4) toasts.value.shift()
    window.setTimeout(() => dismissToast(id), duration)
  }

  function clearRetryTimers(): void {
    if (retryTimer !== undefined) window.clearTimeout(retryTimer)
    if (countdownTimer !== undefined) window.clearInterval(countdownTimer)
    retryTimer = undefined
    countdownTimer = undefined
    retryCountdown.value = 0
  }

  function postShellMessage(message: Record<string, unknown>): boolean {
    if (!shellAvailable.value || !window.chrome?.webview) return false
    window.chrome.webview.postMessage(message)
    return true
  }

  function applyShellState(value: ShellState): void {
    if (!value || value.type !== 'shell:state' || value.available !== true ||
        typeof value.closeToTray !== 'boolean' || typeof value.minimizeToTray !== 'boolean') return
    if (!['normal', 'maximized', 'minimized'].includes(value.windowState)) return
    shellState.value = value
    shellAvailable.value = true
    settings.value = { ...settings.value, closeToTray: value.closeToTray, minimizeToTray: value.minimizeToTray }
    status.value = { ...status.value, tray: { ...status.value.tray, available: true, closeToTray: value.closeToTray } }
  }

  function applySnapshot(snapshot: AppSnapshot): void {
    const initialLoad = !lastUpdated.value
    const previousTheme = settings.value.theme
    const incomingNotifications = snapshot.notifications ?? []
    const freshNotifications = incomingNotifications.filter((item) => !item.readAt && !knownNotificationIds.has(item.id))
    for (const item of incomingNotifications) knownNotificationIds.add(item.id)
    rooms.value = snapshot.rooms
    recordings.value = snapshot.recordings
    files.value = snapshot.files
    logs.value = snapshot.logs
    remuxJobs.value = snapshot.remuxJobs ?? []
    notifications.value = incomingNotifications
    unreadNotifications.value = snapshot.unreadNotifications ?? notifications.value.filter((item) => !item.readAt).length
    historyCounts.value = snapshot.historyCounts ?? {}
    remuxCounts.value = snapshot.remuxCounts ?? {}
    fileIndexStatus.value = snapshot.fileIndexStatus ?? {}
    // 本地主题偏好由 useTheme 持久化。首次服务快照不得覆盖它；
    // 后续仅在服务端主题确实变化时同步，避免轮询打断未保存的预览。
    settings.value = initialLoad ? { ...snapshot.settings, theme: themeMode.value } : snapshot.settings
    if (snapshot.credentials) credentials.value = snapshot.credentials
    status.value = snapshot.status
    if (shellState.value) {
      settings.value = { ...settings.value, closeToTray: shellState.value.closeToTray, minimizeToTray: shellState.value.minimizeToTray }
      status.value = { ...status.value, tray: { ...status.value.tray, available: true, closeToTray: shellState.value.closeToTray } }
    }
    lastUpdated.value = new Date().toISOString()
    connection.value = service.mode === 'mock' ? 'mock' : 'connected'
    connectionError.value = ''
    retryAttempt.value = 0
    if (!initialLoad && freshNotifications.length && snapshot.settings.notificationsEnabled !== false) {
      const newest = freshNotifications[0]
      postShellMessage({ type: 'shell:notify', title: newest.title, body: newest.message })
    }
    if (!initialLoad && previousTheme !== snapshot.settings.theme) {
      setMode(snapshot.settings.theme)
    }
  }

  function scheduleRetry(): void {
    if (disposed || service.mode === 'mock' || !settings.value.autoReconnect) {
      connection.value = 'offline'
      return
    }
    if (retryAttempt.value >= settings.value.maxRetries) {
      connection.value = 'offline'
      return
    }
    connection.value = 'reconnecting'
    retryAttempt.value += 1
    retryCountdown.value = settings.value.retryDelaySeconds
    countdownTimer = window.setInterval(() => {
      retryCountdown.value = Math.max(0, retryCountdown.value - 1)
    }, 1000)
    retryTimer = window.setTimeout(() => {
      clearRetryTimers()
      void loadSnapshot(false)
    }, settings.value.retryDelaySeconds * 1000)
  }

  async function loadSnapshot(showFailureToast = true): Promise<boolean> {
    if (disposed) return false
    refreshing.value = true
    if (service.mode !== 'mock') connection.value = 'reconnecting'
    try {
      applySnapshot(await service.getSnapshot())
      return true
    } catch (error) {
      connectionError.value = errorMessage(error)
      if (showFailureToast) pushToast('error', '连接失败', connectionError.value)
      scheduleRetry()
      return false
    } finally {
      refreshing.value = false
      loading.value = false
    }
  }

  async function reconnectNow(): Promise<void> {
    clearRetryTimers()
    retryAttempt.value = 0
    connection.value = service.mode === 'mock' ? 'mock' : 'reconnecting'
    connectionError.value = ''
    loading.value = true
    await loadSnapshot(true)
  }

  async function refreshAfterAction(): Promise<void> {
    try {
      applySnapshot(await service.getSnapshot())
    } catch (error) {
      connectionError.value = errorMessage(error)
      pushToast('warning', '状态刷新失败', connectionError.value)
      scheduleRetry()
    }
  }

  async function perform<T>(
    key: string,
    action: () => Promise<T>,
    successMessage: string,
    apply?: (result: T) => void,
  ): Promise<boolean> {
    if (busyKey.value) return false
    busyKey.value = key
    try {
      const result = await action()
      apply?.(result)
      pushToast('success', successMessage)
      void refreshAfterAction()
      return true
    } catch (error) {
      const message = errorMessage(error)
      pushToast('error', '操作未完成', message, 6000)
      return false
    } finally {
      busyKey.value = ''
    }
  }

  function toggleMonitoring(room: Room): Promise<boolean> {
    return perform(
      `monitor-${room.id}`,
      () => service.setRoomMonitoring(room.id, !room.monitoring),
      room.monitoring ? '已停止监控' : '已开始监控',
      (updated) => {
        rooms.value = rooms.value.map((item) => (item.id === updated.id ? updated : item))
      },
    )
  }

  function recordingCommand(room: Room, command: RecordingCommand['action']): Promise<boolean> {
    const labels = { start: '已开始录制', stop: '已停止录制并安全收尾', split: '已创建新分段' }
    return perform(
      `record-${room.id}`,
      () => service.runRecordingCommand(room.id, { action: command }),
      labels[command],
      (updated) => {
        rooms.value = rooms.value.map((item) => (item.id === updated.id ? updated : item))
      },
    )
  }

  function toggleMockLive(room: Room): Promise<boolean> {
    if (!service.toggleMockLive) return Promise.resolve(false)
    return perform(
      `mock-live-${room.id}`,
      () => service.toggleMockLive!(room.id),
      room.liveStatus === 'live' ? '已模拟下播（Mock）' : '已模拟开播（Mock）',
      (updated) => {
        rooms.value = rooms.value.map((item) => (item.id === updated.id ? updated : item))
      },
    )
  }

  function createRoom(draft: RoomDraft): Promise<boolean> {
    return perform('create-room', () => service.createRoom(draft), '直播间已添加', (room) => {
      rooms.value.unshift(room)
    })
  }

  function updateRoom(id: string, draft: RoomDraft): Promise<boolean> {
    return perform(`edit-${id}`, () => service.updateRoom(id, draft), '直播间信息已更新', (room) => {
      rooms.value = rooms.value.map((item) => (item.id === room.id ? room : item))
    })
  }

  function removeRoom(id: string): Promise<boolean> {
    return perform(`delete-room-${id}`, () => service.removeRoom(id), '直播间已移除；录制文件未受影响', () => {
      rooms.value = rooms.value.filter((room) => room.id !== id)
    })
  }

  function removeFile(id: string): Promise<boolean> {
    return perform(`delete-file-${id}`, () => service.removeFile(id), isMockMode ? '文件记录已移除' : '文件已移入回收站', () => {
      files.value = files.value.filter((file) => file.id !== id)
    })
  }

  function playFile(id: string): Promise<boolean> {
    return perform(`play-file-${id}`, () => service.playFile(id), isMockMode ? 'mock 模式：未启动真实播放器' : '已请求默认播放器打开文件')
  }

  function verifyFile(id: string): Promise<boolean> {
    return perform(`verify-file-${id}`, () => service.verifyFile(id), '完整性校验已完成')
  }

  function repairFile(id: string): Promise<boolean> {
    return perform(`repair-file-${id}`, () => service.repairFile(id), '修复完成，已生成新文件；原始文件保留')
  }

  function openDirectory(path: string): Promise<boolean> {
    return perform('open-directory', () => service.openDirectory(path), isMockMode ? 'mock 模式：未打开真实目录' : '已请求打开目录')
  }

  function saveSettings(next: AppSettings): Promise<boolean> {
    return perform('save-settings', () => service.saveSettings(next), '设置已保存', (saved) => {
      settings.value = saved
      setMode(saved.theme)
      postShellMessage({ type: 'shell:settings', closeToTray: saved.closeToTray, minimizeToTray: saved.minimizeToTray })
    })
  }

  function minimizeWindow(): void {
    postShellMessage({ type: 'shell:minimize' })
  }

  function maximizeWindow(): void {
    if (!postShellMessage({ type: 'shell:toggleMaximize' })) return
  }

  function restoreWindow(): void {
    postShellMessage({ type: 'shell:restore' })
  }

  function closeWindow(): void {
    postShellMessage({ type: 'shell:close' })
  }

  function saveCredential(cookie: string): Promise<boolean> {
    return perform('save-credential', () => service.setCredential(cookie), '凭据已加密保存；重启服务后生效', (saved) => {
      credentials.value = saved
    })
  }

  function clearCredential(): Promise<boolean> {
    return perform('clear-credential', () => service.clearCredential(), '本机凭据已清除；重启服务后生效', (saved) => {
      credentials.value = saved
    })
  }

  function applyTheme(next: AppSettings['theme']): void {
    setMode(next)
    settings.value = { ...settings.value, theme: next }
  }

  function scheduleEventRefresh(): void {
    if (eventRefreshTimer !== undefined) window.clearTimeout(eventRefreshTimer)
    eventRefreshTimer = window.setTimeout(() => {
      eventRefreshTimer = undefined
      if (!disposed && connection.value === 'connected' && document.visibilityState === 'visible') void loadSnapshot(false)
    }, 250)
  }

  function retryJob(id: string): Promise<boolean> {
    return perform(`retry-job-${id}`, () => service.retryJob(id), '已重新排队封装任务')
  }

  function cancelJob(id: string): Promise<boolean> {
    return perform(`cancel-job-${id}`, () => service.cancelJob(id), '封装任务已取消；原始文件保留')
  }

  function createRemuxJob(artifactId: string, container: 'mp4' | 'mkv' = 'mp4'): Promise<boolean> {
    return perform(`remux-${artifactId}`, () => service.createRemuxJob(artifactId, container), '已创建封装任务')
  }

  function markNotificationRead(id: string): void {
    const target = notifications.value.find((item) => item.id === id)
    if (target && !target.readAt) {
      target.readAt = new Date().toISOString()
      unreadNotifications.value = Math.max(0, unreadNotifications.value - 1)
    }
    void service.markNotificationRead(id).catch(() => {})
  }

  function markAllNotificationsRead(): Promise<boolean> {
    return perform('read-all-notifications', () => service.markAllNotificationsRead(), '全部通知已标记为已读')
  }

  function clearNotifications(): Promise<boolean> {
    return perform('clear-notifications', () => service.clearNotifications(), '已清空通知')
  }

  function deleteNotification(id: string): Promise<boolean> {
    return perform(`delete-notification-${id}`, () => service.deleteNotification(id), '通知已删除')
  }

  function backupDatabase(): Promise<boolean> {
    return perform('backup-database', () => service.backupDatabase(), '数据库备份已生成并通过完整性检查', undefined)
  }

  function relinkFile(fileId: string, candidatePath: string): Promise<boolean> {
    return perform(`relink-${fileId}`, () => service.relinkFile(fileId, candidatePath), '文件已重新定位并通过 SHA-256 校验')
  }

  function associateFile(fileId: string, historyId: string): Promise<boolean> {
    return perform(`associate-${fileId}`, () => service.associateFile(fileId, historyId), '孤儿文件已关联到录制记录；原文件未修改')
  }

  function exportDiagnostics(): Promise<boolean> {
    return perform('export-diagnostics', () => service.exportDiagnostics(), '脱敏诊断报告已导出', (result) => {
      pushToast('info', '诊断报告位置', isMockMode ? 'mock 模式仅模拟导出' : result.path, 8000)
    })
  }

  onMounted(() => {
    const onShellMessage = (event: MessageEvent<ShellState>) => applyShellState(event.data)
    const onVisibilityChangeHandler = () => {
      if (document.visibilityState === 'visible' && !disposed && connection.value === 'connected') void loadSnapshot(false)
    }
    onVisibilityChange = onVisibilityChangeHandler
    window.chrome?.webview?.addEventListener('message', onShellMessage)
    document.addEventListener('visibilitychange', onVisibilityChangeHandler)
    postShellMessage({ type: 'shell:ready' })
    void loadSnapshot(!isMockMode)
    if (!isMockMode) {
      unsubscribeEvents = service.subscribeEvents((event) => {
        if (event.type === 'notification.created' && !String(event.data?.title || '')) return
        scheduleEventRefresh()
      })
      pollTimer = window.setInterval(() => {
        if (document.visibilityState !== 'visible') return
        if (connection.value === 'connected') void loadSnapshot(false)
      }, 15_000)
    }
  })

  onBeforeUnmount(() => {
    disposed = true
    clearRetryTimers()
    unsubscribeEvents?.()
    if (eventRefreshTimer !== undefined) window.clearTimeout(eventRefreshTimer)
    if (pollTimer !== undefined) window.clearInterval(pollTimer)
    if (onVisibilityChange) document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  return {
    rooms,
    recordings,
    files,
    logs,
    settings,
    credentials,
    status,
    remuxJobs,
    notifications,
    unreadNotifications,
    historyCounts,
    remuxCounts,
    fileIndexStatus,
    loading,
    refreshing,
    busyKey,
    connection,
    connectionError,
    retryCountdown,
    retryAttempt,
    toasts,
    lastUpdated,
    shellAvailable,
    shellState,
    themeMode,
    recordingCount,
    monitoringCount,
    liveCount,
    diskUsage,
    dismissToast,
    pushToast,
    reconnectNow,
    toggleMonitoring,
    toggleMockLive,
    recordingCommand,
    createRoom,
    updateRoom,
    removeRoom,
    removeFile,
    playFile,
    verifyFile,
    repairFile,
    retryJob,
    cancelJob,
    createRemuxJob,
    markNotificationRead,
    markAllNotificationsRead,
    clearNotifications,
    deleteNotification,
    backupDatabase,
    relinkFile,
    associateFile,
    exportDiagnostics,
    openDirectory,
    saveSettings,
    saveCredential,
    clearCredential,
    applyTheme,
    minimizeWindow,
    maximizeWindow,
    restoreWindow,
    closeWindow,
    postShellMessage,
  }
}
