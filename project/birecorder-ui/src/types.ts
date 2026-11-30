export type ThemeMode = 'system' | 'light' | 'dark'
export type ConnectionState = 'mock' | 'connected' | 'reconnecting' | 'offline'
export type LiveStatus = 'live' | 'offline' | 'unknown'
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

export interface RecordingFile {
  id: string
  recordingId: string
  name: string
  path: string
  sizeBytes: number
  modifiedAt: string
  status: FileStatus
  checksumVerified: boolean
  format: 'flv' | 'mp4' | 'ts' | 'xml' | 'json' | 'jpg' | 'png' | null
  roomTitle: string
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
}

export interface RoomDraft {
  roomId: number
  title: string
  anchor: string
  autoRecord: boolean
}

export interface RecordingCommand {
  action: 'start' | 'stop' | 'segment'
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
  repairFile(fileId: string): Promise<MediaRepairResult>
  openDirectory(path: string): Promise<ActionResult>
  saveSettings(settings: AppSettings): Promise<AppSettings>
  setCredential(cookie: string): Promise<{ configured: boolean; updatedAt: string; requiresRestart: boolean }>
  clearCredential(): Promise<{ configured: boolean; updatedAt: string; requiresRestart: boolean }>
}
