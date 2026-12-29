import type { AppSettings, AppStatus } from './types'

export const defaultSettings: AppSettings = {
  theme: 'dark',
  autoRecord: false,
  closeToTray: true,
  minimizeToTray: true,
  defaultQuality: '原画',
  segmentMinutes: 60,
  autoReconnect: true,
  maxRetries: 4,
  retryDelaySeconds: 3,
  storagePath: 'D:\\BiliRecorder\\recordings',
  retainOriginals: true,
  confirmDestructive: true,
  logLevel: 'info',
  autoRemux: true,
  remuxConcurrency: 1,
  remuxStabilityMs: 5000,
  remuxMaxAttempts: 3,
  remuxRetryBaseDelayMs: 2000,
  notificationsEnabled: true,
}

export const initialStatus: AppStatus = {
  version: '2.20.0',
  gateway: {
    connected: false,
    transport: 'mock',
    baseUrl: '/api',
    latencyMs: 0,
    lastHeartbeat: '',
  },
  core: {
    running: false,
    pid: null,
    version: '2.20.0',
    uptimeSeconds: 0,
  },
  tray: { available: false, closeToTray: true },
  recordingCount: 0,
  monitoringCount: 0,
  disk: { totalBytes: 0, freeBytes: 0 },
  startedAt: '',
}
