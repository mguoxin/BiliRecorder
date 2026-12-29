import type {
  ActionResult,
  AppSettings,
  AppSnapshot,
  BirecorderApi,
  LogEntry,
  LogLevel,
  LogQuery,
  LogSource,
  MediaRepairResult,
  NotificationItem,
  RecordingCommand,
  RemuxJob,
  Room,
  RoomDraft,
} from '../types'

const delay = (milliseconds = 180) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds))

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const daysAgo = (days: number, hour = 20) => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(hour, 24, 0, 0)
  return date.toISOString()
}

const initialSettings: AppSettings = {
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

const initialRooms: Room[] = [
  {
    id: 'room-night-radio',
    roomId: 10001001,
    title: '深夜电台｜聊聊今天的小事',
    anchor: '夜航星',
    avatarText: '夜',
    avatarColor: '#7C3AED',
    liveStatus: 'live',
    monitoring: true,
    recording: true,
    autoRecord: true,
    viewers: 12846,
    durationSeconds: 3725,
    bitrateKbps: 6284,
    droppedFrames: 3,
    fps: 59.94,
    lastCheckedAt: minutesAgo(0.1),
    quality: '原画 · 1080P',
    savePath: 'D:\\BiliRecorder\\recordings\\夜航星',
    coverUrl: '/mock-assets/cover-night.svg',
    coverStatus: 'ok',
    coverSource: 'live',
    coverUpdatedAt: minutesAgo(0.05),
    coverVersion: 'mock-cover-night-v1',
    avatarUrl: '/mock-assets/avatar-night.svg',
    avatarStatus: 'ok',
    avatarUpdatedAt: minutesAgo(12),
    avatarVersion: 'mock-avatar-night-v1',
  },
  {
    id: 'room-island-art',
    roomId: 10001002,
    title: '一起画一张旅行明信片',
    anchor: '小屿',
    avatarText: '屿',
    avatarColor: '#0E7490',
    liveStatus: 'offline',
    monitoring: true,
    recording: false,
    autoRecord: true,
    viewers: 0,
    durationSeconds: 0,
    bitrateKbps: 0,
    droppedFrames: 0,
    fps: 0,
    lastCheckedAt: minutesAgo(2),
    quality: '原画 · 1080P',
    savePath: 'D:\\BiliRecorder\\recordings\\小屿',
    coverUrl: '/mock-assets/cover-island.svg',
    coverStatus: 'ok',
    coverSource: 'last',
    coverUpdatedAt: minutesAgo(140),
    coverVersion: 'mock-cover-island-v1',
    avatarUrl: '/mock-assets/avatar-island.svg',
    avatarStatus: 'ok',
    avatarUpdatedAt: minutesAgo(30),
    avatarVersion: 'mock-avatar-island-v1',
  },
  {
    id: 'room-asen-game',
    roomId: 10001003,
    title: '周末游戏夜 · 轻松上分',
    anchor: '阿森',
    avatarText: '森',
    avatarColor: '#B45309',
    liveStatus: 'live',
    monitoring: true,
    recording: false,
    autoRecord: false,
    viewers: 5632,
    durationSeconds: 0,
    bitrateKbps: 0,
    droppedFrames: 0,
    fps: 0,
    lastCheckedAt: minutesAgo(0.2),
    quality: '高清 · 1080P',
    savePath: 'D:\\BiliRecorder\\recordings\\阿森',
    coverUrl: '/mock-assets/cover-game.svg',
    coverStatus: 'ok',
    coverSource: 'live',
    coverUpdatedAt: minutesAgo(0.1),
    coverVersion: 'mock-cover-game-v1',
    avatarUrl: '/mock-assets/avatar-asen.svg',
    avatarStatus: 'ok',
    avatarUpdatedAt: minutesAgo(200),
    avatarVersion: 'mock-avatar-asen-v1',
  },
  {
    id: 'room-city-walk',
    roomId: 10001004,
    title: '城市漫游：老街与日落',
    anchor: '慢游日记',
    avatarText: '游',
    avatarColor: '#15803D',
    liveStatus: 'offline',
    monitoring: false,
    recording: false,
    autoRecord: false,
    viewers: 0,
    durationSeconds: 0,
    bitrateKbps: 0,
    droppedFrames: 0,
    fps: 0,
    lastCheckedAt: minutesAgo(18),
    quality: '原画 · 1080P',
    savePath: 'D:\\BiliRecorder\\recordings\\慢游日记',
    coverUrl: '/mock-assets/cover-walk.svg',
    coverStatus: 'ok',
    coverSource: 'last',
    coverUpdatedAt: minutesAgo(320),
    coverVersion: 'mock-cover-walk-v1',
    avatarUrl: '/mock-assets/avatar-city.svg',
    avatarStatus: 'ok',
    avatarUpdatedAt: minutesAgo(500),
    avatarVersion: 'mock-avatar-city-v1',
  },
  {
    id: 'room-cloud-music',
    roomId: 10001005,
    title: '云上现场 · 周末音乐分享',
    anchor: '云上阿澈',
    avatarText: '澈',
    avatarColor: '#334155',
    liveStatus: 'live',
    monitoring: true,
    recording: false,
    autoRecord: true,
    viewers: 2310,
    durationSeconds: 0,
    bitrateKbps: 0,
    droppedFrames: 0,
    fps: 0,
    lastCheckedAt: minutesAgo(0.3),
    quality: '原画 · 1080P',
    savePath: 'D:\\BiliRecorder\\recordings\\云上阿澈',
    coverUrl: '/mock-assets/cover-cloud.svg',
    coverStatus: 'stale',
    coverSource: 'live',
    coverUpdatedAt: minutesAgo(9),
    coverVersion: 'mock-cover-cloud-v1',
    avatarUrl: '/mock-assets/avatar-cloud.svg',
    avatarStatus: 'ok',
    avatarUpdatedAt: minutesAgo(46),
    avatarVersion: 'mock-avatar-cloud-v1',
  },
  {
    id: 'room-probe-failed',
    roomId: 10001006,
    title: '直播间状态暂时无法获取',
    anchor: '待检测主播',
    avatarText: '待',
    avatarColor: '#3F3F46',
    liveStatus: 'unknown',
    monitoring: true,
    recording: false,
    autoRecord: false,
    viewers: 0,
    durationSeconds: 0,
    bitrateKbps: 0,
    droppedFrames: 0,
    fps: 0,
    lastCheckedAt: minutesAgo(35),
    quality: '原画 · 1080P',
    savePath: 'D:\\BiliRecorder\\recordings\\待检测主播',
    coverUrl: null,
    coverStatus: 'missing',
    coverSource: null,
    coverUpdatedAt: null,
    coverVersion: null,
    avatarUrl: '/mock-assets/avatar-probe.svg',
    avatarStatus: 'ok',
    avatarUpdatedAt: minutesAgo(800),
    avatarVersion: 'mock-avatar-probe-v1',
  },
  {
    id: 'room-cover-broken',
    roomId: 10001007,
    title: '封面加载失败示例直播间',
    anchor: '封面测试',
    avatarText: '封',
    avatarColor: '#86198F',
    liveStatus: 'offline',
    monitoring: true,
    recording: false,
    autoRecord: false,
    viewers: 0,
    durationSeconds: 0,
    bitrateKbps: 0,
    droppedFrames: 0,
    fps: 0,
    lastCheckedAt: minutesAgo(3),
    quality: '原画 · 1080P',
    savePath: 'D:\\BiliRecorder\\recordings\\封面测试',
    coverUrl: '/mock-assets/missing-cover.jpg',
    coverStatus: 'error',
    coverSource: 'last',
    coverUpdatedAt: minutesAgo(60),
    coverVersion: null,
    avatarUrl: '/mock-assets/avatar-camera.svg',
    avatarStatus: 'ok',
    avatarUpdatedAt: minutesAgo(90),
    avatarVersion: 'mock-avatar-camera-v1',
  },
  {
    id: 'room-avatar-broken',
    roomId: 10001008,
    title: '头像失败回退示例直播间',
    anchor: '头像测试',
    avatarText: '头',
    avatarColor: '#86198F',
    liveStatus: 'live',
    monitoring: true,
    recording: false,
    autoRecord: true,
    viewers: 915,
    durationSeconds: 0,
    bitrateKbps: 0,
    droppedFrames: 0,
    fps: 0,
    lastCheckedAt: minutesAgo(0.1),
    quality: '原画 · 1080P',
    savePath: 'D:\\BiliRecorder\\recordings\\头像测试',
    coverUrl: '/mock-assets/cover-camera.svg',
    coverStatus: 'ok',
    coverSource: 'live',
    coverUpdatedAt: minutesAgo(0.05),
    coverVersion: 'mock-cover-camera-v1',
    avatarUrl: '/mock-assets/missing-avatar.jpg',
    avatarStatus: 'error',
    avatarUpdatedAt: null,
    avatarVersion: null,
  },
]

const initialRecordings: AppSnapshot['recordings'] = [
  {
    id: 'rec-001',
    roomId: 10001001,
    roomTitle: '深夜电台｜聊聊今天的小事',
    anchor: '夜航星',
    startedAt: minutesAgo(62),
    durationSeconds: 3725,
    sizeBytes: 2_942_512_128,
    status: 'recording',
    format: 'flv',
    segmentNumber: 1,
    fileName: '夜航星_20261128_深夜电台_001.flv',
    path: 'D:\\BiliRecorder\\recordings\\夜航星\\夜航星_20261128_深夜电台_001.flv',
    favorite: false,
  },
  {
    id: 'rec-002',
    roomId: 10001002,
    roomTitle: '一起画一张旅行明信片',
    anchor: '小屿',
    startedAt: daysAgo(1, 19),
    endedAt: daysAgo(1, 21),
    durationSeconds: 7245,
    sizeBytes: 5_604_321_280,
    status: 'completed',
    format: 'mp4',
    segmentNumber: 1,
    fileName: '小屿_20261127_旅行明信片_001.mp4',
    path: 'D:\\BiliRecorder\\recordings\\小屿\\小屿_20261127_旅行明信片_001.mp4',
    favorite: true,
  },
  {
    id: 'rec-003',
    roomId: 10001003,
    roomTitle: '周末游戏夜 · 轻松上分',
    anchor: '阿森',
    startedAt: daysAgo(2, 20),
    endedAt: daysAgo(3, 0),
    durationSeconds: 14392,
    sizeBytes: 11_203_448_832,
    status: 'completed',
    format: 'flv',
    segmentNumber: 2,
    fileName: '阿森_20261126_周末游戏夜_002.flv',
    path: 'D:\\BiliRecorder\\recordings\\阿森\\阿森_20261126_周末游戏夜_002.flv',
    favorite: false,
  },
  {
    id: 'rec-004',
    roomId: 10001004,
    roomTitle: '城市漫游：老街与日落',
    anchor: '慢游日记',
    startedAt: daysAgo(3, 17),
    endedAt: daysAgo(3, 19),
    durationSeconds: 6820,
    sizeBytes: 4_304_998_400,
    status: 'completed',
    format: 'mp4',
    segmentNumber: 1,
    fileName: '慢游日记_20261125_城市漫游_001.mp4',
    path: 'D:\\BiliRecorder\\recordings\\慢游日记\\慢游日记_20261125_城市漫游_001.mp4',
    favorite: false,
  },
  {
    id: 'rec-005',
    roomId: 10001002,
    roomTitle: '一起画一张旅行明信片',
    anchor: '小屿',
    startedAt: daysAgo(5, 20),
    endedAt: daysAgo(5, 22),
    durationSeconds: 7544,
    sizeBytes: 0,
    status: 'interrupted',
    format: 'flv',
    segmentNumber: 1,
    fileName: '小屿_20261123_旅行明信片_001.flv',
    path: 'D:\\BiliRecorder\\recordings\\小屿\\小屿_20261123_旅行明信片_001.flv',
    favorite: false,
  },
]

const initialFiles: AppSnapshot['files'] = initialRecordings.map((recording) => ({
  id: `file-${recording.id}`,
  recordingId: recording.id,
  name: recording.fileName,
  path: recording.path,
  sizeBytes: recording.sizeBytes,
  modifiedAt: recording.startedAt,
  status:
    recording.status === 'recording'
      ? 'recording'
      : recording.status === 'interrupted'
        ? 'incomplete'
        : 'complete',
  checksumVerified: recording.status === 'completed',
  format: recording.format,
  roomTitle: recording.roomTitle,
  role: 'original_segment' as const,
  source: 'mock',
}))
initialFiles.push({
  id: 'file-orphan-001',
  recordingId: '',
  name: '未关联_20261120_片段.flv',
  path: 'D:\\BiliRecorder\\recordings\\未关联_20261120_片段.flv',
  sizeBytes: 1_234_567,
  modifiedAt: daysAgo(7, 20),
  status: 'complete',
  checksumVerified: false,
  format: 'flv',
  roomTitle: '未关联孤儿文件',
  role: 'orphan',
  source: 'index_scan',
})

const initialLogs: LogEntry[] = [
  {
    id: 'log-001',
    timestamp: minutesAgo(0.1),
    level: 'info',
    source: 'recorder',
    message: '夜航星录制中：分段 001，码率 6.28 Mbps，丢帧 3',
  },
  {
    id: 'log-002',
    timestamp: minutesAgo(1),
    level: 'success',
    source: 'gateway',
    message: '同源 API 心跳正常（mock），延迟 12 ms',
  },
  {
    id: 'log-003',
    timestamp: minutesAgo(2),
    level: 'info',
    source: 'core',
    message: '房间 10001002 当前离线，监控继续',
  },
  {
    id: 'log-004',
    timestamp: minutesAgo(4),
    level: 'warning',
    source: 'recorder',
    message: '检测到短暂网络抖动，已自动重连；未中断当前文件',
  },
  {
    id: 'log-005',
    timestamp: minutesAgo(8),
    level: 'success',
    source: 'ui',
    message: '界面状态已与服务快照同步（mock 数据）',
  },
  {
    id: 'log-006',
    timestamp: minutesAgo(16),
    level: 'debug',
    source: 'gateway',
    message: '请求完成：GET /api/rooms，耗时 8 ms',
  },
  {
    id: 'log-007',
    timestamp: minutesAgo(25),
    level: 'info',
    source: 'recorder',
    message: '阿森正在直播，尚未开始录制',
  },
  {
    id: 'log-008',
    timestamp: minutesAgo(42),
    level: 'error',
    source: 'core',
    message: '上一轮流地址已过期，已按重试策略重新获取',
  },
  {
    id: 'log-009',
    timestamp: minutesAgo(58),
    level: 'success',
    source: 'recorder',
    message: '夜航星录制分段 001 已创建，原始文件受保护',
  },
]

function clone<T>(value: T): T {
  return structuredClone(value)
}

export class MockApi implements BirecorderApi {
  readonly mode = 'mock' as const

  private rooms = clone(initialRooms)
  private recordings = clone(initialRecordings)
  private files = clone(initialFiles)
  private logs = clone(initialLogs)
  private settings = clone(initialSettings)
  private logSequence = 100
  private jobs: RemuxJob[] = [{
    id: 'job-001', type: 'remux', state: 'Completed', sourceArtifactId: 'file-001', historyId: 'rec-001',
    outputContainer: 'mp4', outputArtifactId: 'file-002', progress: null,
    attempt: { count: 1, max: 3, nextAttemptAt: null }, error: null, logAvailable: true,
    createdAt: minutesAgo(50), startedAt: minutesAgo(49), verifiedAt: minutesAgo(48), finishedAt: minutesAgo(48),
    updatedAt: minutesAgo(48), version: 3,
  }]
  private notifications: NotificationItem[] = [
    {
      id: 'note-001', kind: 'remux_completed', severity: 'success', title: '自动封装完成',
      message: '录制文件已无损封装为 MP4，原始文件保持不变。', payload: { jobId: 'job-001' },
      readAt: null, createdAt: minutesAgo(48), expiresAt: null,
    },
    {
      id: 'note-002', kind: 'remux_failed', severity: 'error', title: '自动封装失败',
      message: '输出校验未通过，原始文件已保留，可在自动封装页重试。', payload: { jobId: 'job-002' },
      readAt: null, createdAt: minutesAgo(12), expiresAt: null,
    },
    {
      id: 'note-003', kind: 'disk_low', severity: 'warning', title: '磁盘空间偏低',
      message: '当前可用空间低于建议阈值，请及时归档或移动历史录制。', payload: {},
      readAt: null, createdAt: minutesAgo(20), expiresAt: null,
    },
  ]

  private addLog(level: LogLevel, source: LogSource, message: string): void {
    this.logs.unshift({
      id: `log-${++this.logSequence}`,
      timestamp: new Date().toISOString(),
      level,
      source,
      message,
    })
    this.logs = this.logs.slice(0, 500)
  }

  private snapshot(): AppSnapshot {
    const recordingCount = this.rooms.filter((room) => room.recording).length
    const monitoringCount = this.rooms.filter((room) => room.monitoring).length
    const totalBytes = 512 * 1024 ** 3
    const freeBytes = 186 * 1024 ** 3
    return {
      rooms: clone(this.rooms),
      recordings: clone(this.recordings),
      files: clone(this.files),
      logs: clone(this.logs),
      settings: clone(this.settings),
      remuxJobs: clone(this.jobs),
      notifications: clone(this.notifications),
      unreadNotifications: this.notifications.filter((item) => !item.readAt).length,
      historyCounts: {
        all: this.recordings.length,
        recording: this.recordings.filter((item) => item.status === 'recording').length,
        completed: this.recordings.filter((item) => item.status === 'completed').length,
        interrupted: this.recordings.filter((item) => item.status === 'interrupted').length,
        failed: this.recordings.filter((item) => item.status === 'failed').length,
      },
      remuxCounts: this.jobs.reduce<Record<string, number>>((acc, job) => { acc[job.state] = (acc[job.state] ?? 0) + 1; return acc }, {}),
      status: {
        version: '0.8.3',
        gateway: {
          connected: true,
          transport: 'mock',
          baseUrl: 'mock://local',
          latencyMs: 12,
          lastHeartbeat: new Date().toISOString(),
        },
        core: {
          running: true,
          pid: null,
          version: '2.20.0',
          uptimeSeconds: 8637,
        },
        tray: { available: true, closeToTray: this.settings.closeToTray },
        recordingCount,
        monitoringCount,
        disk: { totalBytes, freeBytes },
        startedAt: minutesAgo(144),
      },
    }
  }

  async getSnapshot(): Promise<AppSnapshot> {
    await delay(260)
    return this.snapshot()
  }

  async getLogs(query?: LogQuery): Promise<LogEntry[]> {
    await delay(120)
    const keyword = query?.keyword?.trim().toLocaleLowerCase() ?? ''
    return clone(
      this.logs
        .filter((entry) => !query?.level || query.level === 'all' || entry.level === query.level)
        .filter((entry) => !query?.source || query.source === 'all' || entry.source === query.source)
        .filter((entry) => !keyword || entry.message.toLocaleLowerCase().includes(keyword))
        .slice(0, query?.limit ?? 500),
    )
  }

  private replaceRoom(updated: Room): Room {
    this.rooms = this.rooms.map((room) => (room.id === updated.id ? updated : room))
    return clone(updated)
  }

  async setRoomMonitoring(roomId: string, monitoring: boolean): Promise<Room> {
    await delay()
    const room = this.rooms.find((item) => item.id === roomId)
    if (!room) throw new Error('直播间不存在或已被删除。')
    if (!monitoring && room.recording) throw new Error('请先停止录制，再关闭监控。')
    const updated = { ...room, monitoring, lastCheckedAt: new Date().toISOString() }
    this.addLog('info', 'recorder', `${room.anchor}${monitoring ? '开始监控' : '停止监控'}`)
    return this.replaceRoom(updated)
  }

  async runRecordingCommand(roomId: string, command: RecordingCommand): Promise<Room> {
    await delay(240)
    const room = this.rooms.find((item) => item.id === roomId)
    if (!room) throw new Error('直播间不存在或已被删除。')
    if (command.action !== 'start' && !room.recording) {
      throw new Error('当前直播间没有正在进行的录制。')
    }
    if (command.action === 'start' && room.liveStatus !== 'live') {
      throw new Error('当前直播间未开播，无法开始录制。')
    }

    let updated: Room
    if (command.action === 'start') {
      updated = { ...room, monitoring: true, recording: true, durationSeconds: 0 }
      this.addLog('success', 'recorder', `${room.anchor}开始录制，输出格式 FLV`)
    } else if (command.action === 'stop') {
      updated = { ...room, recording: false }
      const active = this.recordings.find((item) => item.status === 'recording' && item.roomId === room.roomId)
      if (active) {
        active.status = 'completed'
        active.endedAt = new Date().toISOString()
        active.durationSeconds = room.durationSeconds
        active.sizeBytes = Math.max(1, Math.round((room.bitrateKbps * 1000 * room.durationSeconds) / 8))
        const file = this.files.find((item) => item.recordingId === active.id)
        if (file) {
          file.status = 'complete'
          file.checksumVerified = true
          file.sizeBytes = Math.max(1, Math.round((room.bitrateKbps * 1000 * room.durationSeconds) / 8))
        }
      }
      this.addLog('success', 'recorder', `${room.anchor}已停止录制，文件已安全收尾`)
    } else {
      updated = { ...room, durationSeconds: 0 }
      const active = this.recordings.find((item) => item.status === 'recording' && item.roomId === room.roomId)
      if (active) {
        active.status = 'completed'
        active.endedAt = new Date().toISOString()
        active.durationSeconds = room.durationSeconds
        active.sizeBytes = Math.max(1, Math.round((room.bitrateKbps * 1000 * room.durationSeconds) / 8))
        const previousFile = this.files.find((item) => item.recordingId === active.id)
        if (previousFile) {
          previousFile.status = 'complete'
          previousFile.checksumVerified = true
          previousFile.sizeBytes = active.sizeBytes
        }
        const nextSegment = active.segmentNumber + 1
        this.recordings.unshift({
          ...clone(active),
          id: `rec-${Date.now()}`,
          segmentNumber: nextSegment,
          fileName: active.fileName.replace(/_\d{3}\.flv$/, `_${String(nextSegment).padStart(3, '0')}.flv`),
          path: active.path.replace(/_\d{3}\.flv$/, `_${String(nextSegment).padStart(3, '0')}.flv`),
          startedAt: new Date().toISOString(),
          endedAt: undefined,
          durationSeconds: 0,
          sizeBytes: 0,
          status: 'recording',
          favorite: false,
        })
        const next = this.recordings[0]
        this.files.unshift({
          id: `file-${next.id}`,
          recordingId: next.id,
          name: next.fileName,
          path: next.path,
          sizeBytes: 0,
          modifiedAt: next.startedAt,
          status: 'recording',
          checksumVerified: false,
          format: next.format,
          roomTitle: next.roomTitle,
        })
      }
      this.addLog('success', 'recorder', `${room.anchor}已分段，原文件保持不变`)
    }
    return this.replaceRoom(updated)
  }

  async toggleMockLive(roomId: string): Promise<Room> {
    await delay(180)
    const room = this.rooms.find((item) => item.id === roomId)
    if (!room) throw new Error('直播间不存在或已被删除。')
    const becomingLive = room.liveStatus !== 'live'
    const stamp = Date.now()
    const baseCover = (room.coverUrl && !room.coverUrl.includes('missing-') ? room.coverUrl : '/mock-assets/cover-cloud.svg').split('?')[0]
    const updated: Room = becomingLive
      ? {
          ...room,
          liveStatus: 'live',
          recording: false,
          monitoring: true,
          viewers: room.viewers || 1024,
          durationSeconds: 0,
          lastCheckedAt: new Date().toISOString(),
          coverUrl: `${baseCover}?live=${stamp}`,
          coverStatus: 'ok',
          coverSource: 'live',
          coverUpdatedAt: new Date().toISOString(),
          coverVersion: `mock-live-${stamp}`,
        }
      : {
          ...room,
          liveStatus: 'offline',
          recording: false,
          viewers: 0,
          durationSeconds: 0,
          lastCheckedAt: new Date().toISOString(),
          coverStatus: room.coverUrl ? 'ok' : 'missing',
          coverSource: 'last',
          coverUpdatedAt: new Date().toISOString(),
        }
    this.addLog('info', 'recorder', `${room.anchor}${becomingLive ? '模拟开播' : '模拟下播'}（Mock）`)
    return this.replaceRoom(updated)
  }

  async createRoom(draft: RoomDraft): Promise<Room> {
    await delay()
    if (this.rooms.some((room) => room.roomId === draft.roomId)) {
      throw new Error('该房间号已存在。')
    }
    const room: Room = {
      id: `room-${Date.now()}`,
      roomId: draft.roomId,
      title: draft.title.trim(),
      anchor: draft.anchor.trim(),
      avatarText: draft.anchor.trim().slice(0, 1) || '播',
      avatarColor: '#E11D48',
      liveStatus: 'unknown',
      monitoring: true,
      recording: false,
      autoRecord: draft.autoRecord,
      viewers: 0,
      durationSeconds: 0,
      bitrateKbps: 0,
      droppedFrames: 0,
      fps: 0,
      lastCheckedAt: new Date().toISOString(),
      quality: '原画 · 1080P',
      savePath: `${this.settings.storagePath}\\${draft.anchor.trim()}`,
      coverUrl: null,
      coverStatus: 'missing',
      coverSource: null,
      coverUpdatedAt: null,
      coverVersion: null,
      avatarUrl: null,
      avatarStatus: 'missing',
      avatarUpdatedAt: null,
      avatarVersion: null,
    }
    this.rooms.unshift(room)
    this.addLog('success', 'ui', `已添加直播间 ${draft.roomId}（mock）`)
    return clone(room)
  }

  async updateRoom(roomId: string, draft: RoomDraft): Promise<Room> {
    await delay()
    const room = this.rooms.find((item) => item.id === roomId)
    if (!room) throw new Error('直播间不存在或已被删除。')
    if (this.rooms.some((item) => item.id !== roomId && item.roomId === draft.roomId)) {
      throw new Error('该房间号已存在。')
    }
    const updated = {
      ...room,
      roomId: draft.roomId,
      title: draft.title.trim(),
      anchor: draft.anchor.trim(),
      autoRecord: draft.autoRecord,
      avatarText: draft.anchor.trim().slice(0, 1) || '播',
    }
    this.addLog('info', 'ui', `已更新直播间 ${draft.roomId}（mock）`)
    return this.replaceRoom(updated)
  }

  async removeRoom(roomId: string): Promise<ActionResult> {
    await delay()
    const room = this.rooms.find((item) => item.id === roomId)
    if (!room) throw new Error('直播间不存在或已被删除。')
    if (room.recording) throw new Error('正在录制的直播间不能删除，请先停止录制。')
    this.rooms = this.rooms.filter((item) => item.id !== roomId)
    this.addLog('warning', 'ui', `已移除直播间 ${room.roomId}；录制文件未受影响`)
    return { ok: true }
  }

  async removeFile(fileId: string): Promise<ActionResult> {
    await delay()
    const file = this.files.find((item) => item.id === fileId)
    if (!file) throw new Error('文件记录不存在或已被删除。')
    if (file.status !== 'complete' || !file.checksumVerified) {
      throw new Error('仅允许删除已完成且已校验的文件。')
    }
    this.files = this.files.filter((item) => item.id !== fileId)
    this.addLog('warning', 'ui', `已移除 mock 文件记录 ${file.name}；未操作真实磁盘`)
    return { ok: true }
  }

  async playFile(fileId: string): Promise<ActionResult> {
    await delay(120)
    const file = this.files.find((item) => item.id === fileId)
    if (!file) throw new Error('文件记录不存在或已被删除。')
    if (file.status !== 'complete') throw new Error('仅完成的媒体文件可以播放。')
    this.addLog('info', 'ui', `mock 模式请求播放 ${file.name}；未启动真实播放器`)
    return { ok: true }
  }

  async verifyFile(fileId: string): Promise<import('../types').IntegrityVerificationResult> {
    await delay(160)
    const file = this.files.find((item) => item.id === fileId)
    if (!file) throw new Error('文件记录不存在或已被删除。')
    if (file.status === 'recording') throw new Error('文件正在录制写入中，不能校验。')
    file.checksumVerified = true
    file.integrity = {
      state: 'verified', algorithm: 'sha256', value: 'mock-sha256',
      verifiedAt: new Date().toISOString(), missingAt: null, errorCode: null,
    }
    this.addLog('success', 'ui', `mock 模式完成 ${file.name} 的完整性校验`)
    return {
      artifact: { id: file.id, checksumVerified: true, integrity: file.integrity },
      contentChanged: false,
    }
  }

  async repairFile(fileId: string): Promise<MediaRepairResult> {
    await delay(300)
    const file = this.files.find((item) => item.id === fileId)
    if (!file) throw new Error('文件记录不存在或已被删除。')
    if (file.status !== 'complete') throw new Error('仅完成的媒体文件可以修复。')
    this.addLog('success', 'ui', `mock 模式请求修复 ${file.name}；未写入真实磁盘`)
    return { status: 'succeeded', outputPath: `mock://${file.name}.repaired.mp4`, outputHash: '', manifestPath: 'mock://manifest.json' }
  }

  async openDirectory(_path: string): Promise<ActionResult> {
    await delay(120)
    this.addLog('debug', 'ui', 'mock 模式不打开真实目录')
    return { ok: true }
  }

  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    await delay(220)
    this.settings = clone(settings)
    this.addLog('success', 'ui', '设置已保存到 mock 会话')
    return clone(this.settings)
  }

  async setCredential(_cookie: string): Promise<{ configured: boolean; updatedAt: string; requiresRestart: boolean }> {
    throw new Error('mock 模式不接受真实凭据。')
  }

  async clearCredential(): Promise<{ configured: boolean; updatedAt: string; requiresRestart: boolean }> {
    return { configured: false, updatedAt: '', requiresRestart: true }
  }

  async retryJob(jobId: string): Promise<RemuxJob> {
    await delay()
    const job = this.jobs.find((item) => item.id === jobId)
    if (!job || !['Failed', 'Cancelled'].includes(job.state)) throw new Error('仅失败或已取消的任务可重试。')
    job.state = 'RetryPending'
    job.error = null
    job.attempt.nextAttemptAt = new Date().toISOString()
    return clone(job)
  }

  async cancelJob(jobId: string): Promise<RemuxJob> {
    await delay()
    const job = this.jobs.find((item) => item.id === jobId)
    if (!job || !['Pending', 'RetryPending', 'Interrupted'].includes(job.state)) throw new Error('当前状态的任务不能取消。')
    job.state = 'Cancelled'
    job.error = { code: 'USER_CANCELLED', message: '用户已取消任务。', at: new Date().toISOString(), retryable: false }
    return clone(job)
  }

  async createRemuxJob(sourceArtifactId: string, container?: 'mp4' | 'mkv'): Promise<RemuxJob> {
    await delay()
    const now = new Date().toISOString()
    const job: RemuxJob = {
      id: `job-${Date.now()}`, type: 'remux', state: 'Pending', sourceArtifactId, historyId: null,
      outputContainer: container ?? 'mp4', outputArtifactId: null, progress: null,
      attempt: { count: 0, max: 3, nextAttemptAt: null }, error: null, logAvailable: false,
      createdAt: now, startedAt: null, verifiedAt: null, finishedAt: null, updatedAt: now, version: 1,
    }
    this.jobs.unshift(job)
    return clone(job)
  }

  async getJobLog(jobId: string): Promise<{ jobId: string; lines: string[]; truncated: boolean }> {
    await delay(80)
    return { jobId, lines: ['[mock] remux start', '[mock] verification completed'], truncated: false }
  }

  async markNotificationRead(id: string): Promise<NotificationItem> {
    const item = this.notifications.find((note) => note.id === id)
    if (!item) throw new Error('通知不存在。')
    item.readAt = new Date().toISOString()
    return clone(item)
  }

  async markAllNotificationsRead(): Promise<{ ok: boolean; changed: number }> {
    let changed = 0
    for (const item of this.notifications) if (!item.readAt) { item.readAt = new Date().toISOString(); changed += 1 }
    return { ok: true, changed }
  }

  async clearNotifications(): Promise<{ ok: boolean; changed: number }> {
    const changed = this.notifications.length
    this.notifications = []
    return { ok: true, changed }
  }

  async deleteNotification(id: string): Promise<ActionResult> {
    this.notifications = this.notifications.filter((item) => item.id !== id)
    return { ok: true }
  }

  async backupDatabase(): Promise<{ path: string; sizeBytes: number; sha256: string; integrity: string; schemaVersion: number }> {
    await delay(250)
    return { path: 'mock://backups/birecorder.db', sizeBytes: 4096, sha256: 'mock-sha256', integrity: 'ok', schemaVersion: 1 }
  }

  async relinkFile(fileId: string, candidatePath: string): Promise<{ artifact: import('../types').RecordingFile; sha256: string }> {
    await delay(150)
    if (!candidatePath.trim()) throw new Error('请选择新的文件位置。')
    const file = this.files.find((item) => item.id === fileId)
    if (!file) throw new Error('文件不存在或未登记。')
    file.path = candidatePath.trim()
    file.name = candidatePath.trim().split(/[\\/]/).pop() || file.name
    file.status = 'complete'
    file.checksumVerified = true
    file.integrity = { state: 'verified', algorithm: 'sha256', value: 'mock-sha256', verifiedAt: new Date().toISOString(), missingAt: null, errorCode: null }
    return { artifact: file, sha256: 'mock-sha256' }
  }

  async associateFile(fileId: string, historyId: string): Promise<{ artifact: import('../types').RecordingFile; history: import('../types').Recording }> {
    await delay(150)
    const file = this.files.find((item) => item.id === fileId)
    if (!file || file.role !== 'orphan') throw new Error('只有未关联的孤儿媒体文件可以手动关联到录制记录。')
    const history = this.recordings.find((item) => item.id === historyId)
    if (!history) throw new Error('录制记录不存在。')
    if (history.status === 'recording') throw new Error('不能手动关联到仍在录制的会话。')
    file.recordingId = history.id
    file.roomTitle = history.roomTitle
    file.role = 'original_segment'
    file.source = 'manual'
    history.fileName = file.name
    history.path = file.path
    history.sizeBytes = (history.sizeBytes || 0) + file.sizeBytes
    history.segmentNumber = (history.segmentNumber || 1) + 1
    this.addLog('success', 'ui', `孤儿文件 ${file.name} 已手动关联到录制记录 ${history.id}`)
    return { artifact: clone(file), history: clone(history) }
  }

  async getRecordingDetail(recordingId: string): Promise<import('../types').RecordingDetail> {
    await delay(80)
    const recording = this.recordings.find((item) => item.id === recordingId)
    if (!recording) throw new Error('录制记录不存在。')
    return {
      recording: clone(recording),
      artifacts: clone(this.files.filter((item) => item.recordingId === recordingId && item.role !== 'sidecar' && item.role !== 'orphan')),
      jobs: clone(this.jobs.filter((item) => item.historyId === recordingId)),
    }
  }

  async exportDiagnostics(): Promise<{ path: string; fileName: string; sizeBytes: number; generatedAt: string; scope: string }> {
    await delay(120)
    return { path: 'mock://diagnostics/birecorder-diagnostics.json', fileName: 'birecorder-diagnostics.json', sizeBytes: 1024, generatedAt: new Date().toISOString(), scope: '脱敏结构化状态' }
  }

  subscribeEvents(): () => void {
    return () => {}
  }
}
