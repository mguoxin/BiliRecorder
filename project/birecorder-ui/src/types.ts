export type ThemeMode = 'system' | 'light' | 'dark'
export type ConnectionState = 'mock' | 'connected' | 'reconnecting' | 'offline'
export type LiveStatus = 'live' | 'offline' | 'unknown'
export type RoomImageStatus = 'ok' | 'stale' | 'error' | 'missing' | 'loading' | 'unavailable'
export type RoomImageSource = 'live' | 'last'
export type RecordingStatus = 'recording' | 'completed' | 'interrupted' | 'failed'
export type FileStatus = 'complete' | 'recording' | 'incomplete' | 'missing'
export type LogLevel = 'debug' | 'info' | 'success' | 'warning' | 'error'
export type LogSource = 'core' | 'gateway' | 'recorder' | 'ui'

export interface Room {
  id: string
  roomId: number
  title: string
  anchor: string
  avatarText: string
  avatarColor: string
  liveStatus: LiveStatus
  monitoring: boolean
  recording: boolean
  autoRecord: boolean
  viewers: number
  durationSeconds: number
  bitrateKbps: number
  droppedFrames: number
  fps: number
  lastCheckedAt: string
  quality: string
  savePath: string
  coverUrl?: string | null
  coverStatus?: RoomImageStatus
  coverSource?: RoomImageSource | null
  coverUpdatedAt?: string | null
  coverVersion?: string | null
  avatarUrl?: string | null
  avatarStatus?: RoomImageStatus
  avatarUpdatedAt?: string | null
  avatarVersion?: string | null
}

export interface Recording {
  id: string
  roomId: number
  roomTitle: string
  anchor: string
  startedAt: string
  endedAt?: string
  durationSeconds: number
  sizeBytes: number
  status: RecordingStatus
  format: 'flv' | 'mp4' | 'ts'
  segmentNumber: number
  fileName: string
  path: string
  favorite: boolean
}

export type IntegrityState = 'unverified' | 'verified' | 'failed' | 'error'

export interface FileIntegrity {
  state: IntegrityState
  algorithm: 'sha256'
  value: string | null
  verifiedAt: string | null
  missingAt: string | null
  errorCode: string | null
}

export interface RecordingFile {
  id: string
  recordingId: string
  name: string
  path: string
  sizeBytes: number
  modifiedAt: string
  status: FileStatus
  checksumVerified: boolean
  integrity?: FileIntegrity
  format: 'flv' | 'mp4' | 'mkv' | 'ts' | 'xml' | 'json' | 'jpg' | 'png' | null
  roomTitle: string
  role?: 'original_segment' | 'remux_output' | 'repair_output' | 'sidecar' | 'orphan'
  source?: string
}

export interface LogEntry {
  id: string
  timestamp: string
  level: LogLevel
  source: LogSource
  message: string
}

export interface AppSettings {
  theme: ThemeMode
  autoRecord: boolean
  closeToTray: boolean
  minimizeToTray: boolean
  defaultQuality: string
  segmentMinutes: number
  autoReconnect: boolean
  maxRetries: number
  retryDelaySeconds: number
  storagePath: string
  retainOriginals: boolean
  confirmDestructive: boolean
  logLevel: LogLevel
  autoRemux?: boolean
  remuxConcurrency?: number
  remuxStabilityMs?: number
  remuxMaxAttempts?: number
  remuxRetryBaseDelayMs?: number
  notificationsEnabled?: boolean
}

export interface AppStatus {
  version: string
  gateway: {
    connected: boolean
    transport: 'mock' | 'http'
    baseUrl: string
    latencyMs: number
    lastHeartbeat: string
  }
  core: {
    running: boolean
    pid: number | null
    version: string
    uptimeSeconds: number
  }
  tray: {
    available: boolean
    closeToTray: boolean
  }
  recordingCount: number
  monitoringCount: number
  disk: {
    totalBytes: number
    freeBytes: number
  }
  startedAt: string
}

export interface RemuxJob {
  id: string
  type: 'remux' | 'repair'
  state: 'Pending' | 'Running' | 'Verifying' | 'Completed' | 'Failed' | 'RetryPending' | 'Interrupted' | 'Cancelled'
  sourceArtifactId: string
  historyId: string | null
  outputContainer: string | null
  outputArtifactId: string | null
  progress: { phase?: string; percent?: number | null } | null
  attempt: { count: number; max: number; nextAttemptAt: string | null }
  error: { code: string; message: string; at: string; retryable: boolean } | null
  logAvailable: boolean
  createdAt: string
  startedAt: string | null
  verifiedAt: string | null
  finishedAt: string | null
  updatedAt: string
  version: number
}

export interface NotificationItem {
  id: string
  kind: string
  severity: 'info' | 'success' | 'warning' | 'error'
  title: string
  message: string
  payload: Record<string, unknown> | null
  readAt: string | null
  createdAt: string
  expiresAt: string | null
}

export interface RecordingDetail {
  recording: Recording
  artifacts: RecordingFile[]
  jobs: RemuxJob[]
}

export interface AppSnapshot {
  rooms: Room[]
  recordings: Recording[]
  files: RecordingFile[]
  logs: LogEntry[]
  settings: AppSettings
  credentials?: {
    configured: boolean
    updatedAt: string
    requiresRestart: boolean
  }
  status: AppStatus
  remuxJobs?: RemuxJob[]
  notifications?: NotificationItem[]
  unreadNotifications?: number
  historyCounts?: Record<string, number>
  remuxCounts?: Record<string, number>
  fileIndexStatus?: { scanDurationMs?: number; truncated?: boolean; rejectedLinks?: number; rejectedPaths?: number; statusInferred?: boolean }
}

export interface RoomDraft {
  roomId: number
  title: string
  anchor: string
  autoRecord: boolean
}

export interface RecordingCommand {
  action: 'start' | 'stop' | 'split'
}

export interface IntegrityVerificationResult {
  artifact: {
    id: string
    integrity: FileIntegrity
    checksumVerified: boolean
  }
  contentChanged: boolean
}

export interface ActionResult {
  ok: boolean
}

export interface MediaRepairResult {
  status: 'succeeded'
  outputPath: string
  outputHash: string
  manifestPath: string
}

export interface LogQuery {
  level?: LogLevel | 'all'
  source?: LogSource | 'all'
  keyword?: string
  limit?: number
}

export interface BirecorderApi {
  readonly mode: 'mock' | 'gateway'
  getSnapshot(): Promise<AppSnapshot>
  getLogs(query?: LogQuery): Promise<LogEntry[]>
  setRoomMonitoring(roomId: string, monitoring: boolean): Promise<Room>
  runRecordingCommand(roomId: string, command: RecordingCommand): Promise<Room>
  createRoom(draft: RoomDraft): Promise<Room>
  updateRoom(roomId: string, draft: RoomDraft): Promise<Room>
  removeRoom(roomId: string): Promise<ActionResult>
  removeFile(fileId: string): Promise<ActionResult>
  playFile(fileId: string): Promise<ActionResult>
  verifyFile(fileId: string): Promise<IntegrityVerificationResult>
  repairFile(fileId: string): Promise<MediaRepairResult>
  openDirectory(path: string): Promise<ActionResult>
  saveSettings(settings: AppSettings): Promise<AppSettings>
  setCredential(cookie: string): Promise<{ configured: boolean; updatedAt: string; requiresRestart: boolean }>
  clearCredential(): Promise<{ configured: boolean; updatedAt: string; requiresRestart: boolean }>
  retryJob(jobId: string): Promise<RemuxJob>
  cancelJob(jobId: string): Promise<RemuxJob>
  createRemuxJob(sourceArtifactId: string, container?: 'mp4' | 'mkv'): Promise<RemuxJob>
  getJobLog(jobId: string, tail?: number): Promise<{ jobId: string; lines: string[]; truncated: boolean }>
  markNotificationRead(id: string): Promise<NotificationItem>
  markAllNotificationsRead(): Promise<{ ok: boolean; changed: number }>
  clearNotifications(): Promise<{ ok: boolean; changed: number }>
  deleteNotification(id: string): Promise<ActionResult>
  backupDatabase(): Promise<{ path: string; sizeBytes: number; sha256: string; integrity: string; schemaVersion: number }>
  relinkFile(fileId: string, candidatePath: string): Promise<{ artifact: RecordingFile; sha256: string }>
  associateFile(fileId: string, historyId: string): Promise<{ artifact: RecordingFile; history: Recording }>
  getRecordingDetail(recordingId: string): Promise<RecordingDetail>
  exportDiagnostics(): Promise<{ path: string; fileName: string; sizeBytes: number; generatedAt: string; scope: string }>
  subscribeEvents(onEvent: (event: { type: string; data: Record<string, unknown>; at?: string }) => void): () => void
  /** Mock-only helper used by the isolated UI preview; never present on GatewayApi. */
  toggleMockLive?(roomId: string): Promise<Room>
}
