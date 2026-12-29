import type {
  ActionResult,
  AppSettings,
  AppSnapshot,
  BirecorderApi,
  LogEntry,
  LogQuery,
  NotificationItem,
  RecordingCommand,
  RemuxJob,
  Room,
  RoomDraft,
} from '../types'

export class ApiError extends Error {
  readonly status?: number
  readonly code: 'NETWORK' | 'TIMEOUT' | 'HTTP' | 'INVALID_RESPONSE'

  constructor(
    message: string,
    code: 'NETWORK' | 'TIMEOUT' | 'HTTP' | 'INVALID_RESPONSE',
    status?: number,
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

function queryString(query?: LogQuery): string {
  if (!query) return ''
  const params = new URLSearchParams()
  if (query.level && query.level !== 'all') params.set('level', query.level)
  if (query.source && query.source !== 'all') params.set('source', query.source)
  if (query.keyword?.trim()) params.set('keyword', query.keyword.trim())
  if (query.limit) params.set('limit', String(query.limit))
  const value = params.toString()
  return value ? `?${value}` : ''
}

export class GatewayApi implements BirecorderApi {
  readonly mode = 'gateway' as const

  constructor(private readonly baseUrl = '/api') {}

  private async request<T>(path: string, init?: RequestInit, timeoutMs = 12_000): Promise<T> {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
          ...init?.headers,
        },
      })
      const contentType = response.headers.get('content-type') ?? ''
      if (!contentType.includes('application/json')) {
        throw new ApiError(
          `网关返回了非 JSON 内容（${response.status}）。请确认 /api 代理或网关服务。`,
          'INVALID_RESPONSE',
          response.status,
        )
      }
      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        throw new ApiError('网关返回了无法解析的 JSON 内容。', 'INVALID_RESPONSE', response.status)
      }
      if (!response.ok) {
        const message =
          typeof payload === 'object' && payload !== null
            ? String(
                ('error' in payload && typeof payload.error === 'object' && payload.error !== null && 'message' in payload.error
                  ? payload.error.message
                  : 'message' in payload ? payload.message : `请求失败（HTTP ${response.status}）`),
              )
            : `请求失败（HTTP ${response.status}）`
        throw new ApiError(message, 'HTTP', response.status)
      }
      return payload as T
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError('网关响应超时，正在等待重连。', 'TIMEOUT')
      }
      throw new ApiError(
        '无法连接本地网关。请确认网关已启动，然后重试。',
        'NETWORK',
      )
    } finally {
      window.clearTimeout(timeout)
    }
  }

  getSnapshot(): Promise<AppSnapshot> {
    return this.request('/snapshot')
  }

  getLogs(query?: LogQuery): Promise<LogEntry[]> {
    return this.request(`/logs${queryString(query)}`)
  }

  setRoomMonitoring(roomId: string, monitoring: boolean): Promise<Room> {
    return this.request(`/rooms/${encodeURIComponent(roomId)}/monitor`, {
      method: 'POST',
      body: JSON.stringify({ monitoring }),
    })
  }

  runRecordingCommand(roomId: string, command: RecordingCommand): Promise<Room> {
    return this.request(`/rooms/${encodeURIComponent(roomId)}/record`, {
      method: 'POST',
      body: JSON.stringify(command),
    })
  }

  createRoom(draft: RoomDraft): Promise<Room> {
    return this.request('/rooms', { method: 'POST', body: JSON.stringify(draft) })
  }

  updateRoom(roomId: string, draft: RoomDraft): Promise<Room> {
    return this.request(`/rooms/${encodeURIComponent(roomId)}`, {
      method: 'PATCH',
      body: JSON.stringify(draft),
    })
  }

  removeRoom(roomId: string): Promise<ActionResult> {
    return this.request(`/rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' })
  }

  removeFile(fileId: string): Promise<ActionResult> {
    return this.request(`/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' })
  }

  playFile(fileId: string): Promise<ActionResult> {
    return this.request(`/files/${encodeURIComponent(fileId)}/play`, { method: 'POST', body: '{}' })
  }

  verifyFile(fileId: string): Promise<import('../types').IntegrityVerificationResult> {
    return this.request(`/files/${encodeURIComponent(fileId)}/verify`, { method: 'POST', body: '{}' }, 300_000)
  }

  repairFile(fileId: string): Promise<import('../types').MediaRepairResult> {
    return this.request(`/files/${encodeURIComponent(fileId)}/repair`, { method: 'POST', body: '{}' }, 240_000)
  }

  openDirectory(path: string): Promise<ActionResult> {
    return this.request('/directories/open', {
      method: 'POST',
      body: JSON.stringify({ path }),
    })
  }

  saveSettings(settings: AppSettings): Promise<AppSettings> {
    return this.request('/settings', { method: 'PUT', body: JSON.stringify(settings) })
  }

  setCredential(cookie: string): Promise<{ configured: boolean; updatedAt: string; requiresRestart: boolean }> {
    return this.request('/credentials', { method: 'PUT', body: JSON.stringify({ cookie }) })
  }

  clearCredential(): Promise<{ configured: boolean; updatedAt: string; requiresRestart: boolean }> {
    return this.request('/credentials', { method: 'DELETE', body: '{}' })
  }

  private async v1<T>(path: string, init?: RequestInit, timeoutMs = 20_000): Promise<T> {
    const payload = await this.request<{ data?: T; error?: { message?: string } }>(`/v1${path}`, init, timeoutMs)
    if (payload && typeof payload === 'object' && 'error' in payload && payload.error) {
      throw new ApiError(payload.error.message || '请求失败。', 'HTTP')
    }
    return payload.data as T
  }

  retryJob(jobId: string): Promise<RemuxJob> {
    return this.v1(`/remux-jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST', body: '{}' })
  }

  cancelJob(jobId: string): Promise<RemuxJob> {
    return this.v1(`/remux-jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', body: '{}' })
  }

  createRemuxJob(sourceArtifactId: string, container?: 'mp4' | 'mkv'): Promise<RemuxJob> {
    return this.v1('/remux-jobs', {
      method: 'POST',
      body: JSON.stringify({ sourceArtifactId, container: container ?? null, requestId: crypto.randomUUID?.() ?? `${Date.now()}` }),
    }, 30_000)
  }

  getJobLog(jobId: string, tail = 200): Promise<{ jobId: string; lines: string[]; truncated: boolean }> {
    return this.v1(`/remux-jobs/${encodeURIComponent(jobId)}/log?tail=${tail}`)
  }

  markNotificationRead(id: string): Promise<NotificationItem> {
    return this.v1(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', body: '{}' })
  }

  markAllNotificationsRead(): Promise<{ ok: boolean; changed: number }> {
    return this.v1('/notifications/read-all', { method: 'POST', body: '{}' })
  }

  clearNotifications(): Promise<{ ok: boolean; changed: number }> {
    return this.v1('/notifications/clear', { method: 'POST', body: '{}' })
  }

  deleteNotification(id: string): Promise<ActionResult> {
    return this.v1(`/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' })
  }

  backupDatabase(): Promise<{ path: string; sizeBytes: number; sha256: string; integrity: string; schemaVersion: number }> {
    return this.v1('/backup/database', { method: 'POST', body: '{}' }, 120_000)
  }

  relinkFile(fileId: string, candidatePath: string): Promise<{ artifact: import('../types').RecordingFile; sha256: string }> {
    return this.v1(`/artifacts/${encodeURIComponent(fileId)}/relink`, { method: 'POST', body: JSON.stringify({ path: candidatePath }) }, 120_000)
  }

  associateFile(fileId: string, historyId: string): Promise<{ artifact: import('../types').RecordingFile; history: import('../types').Recording }> {
    return this.v1(`/artifacts/${encodeURIComponent(fileId)}/associate`, { method: 'POST', body: JSON.stringify({ historyId }) }, 30_000)
  }

  getRecordingDetail(recordingId: string): Promise<import('../types').RecordingDetail> {
    return this.v1(`/recordings/${encodeURIComponent(recordingId)}`)
  }

  exportDiagnostics(): Promise<{ path: string; fileName: string; sizeBytes: number; generatedAt: string; scope: string }> {
    return this.v1('/diagnostics/export', { method: 'POST', body: '{}' }, 60_000)
  }

  subscribeEvents(onEvent: (event: { type: string; data: Record<string, unknown>; at?: string }) => void): () => void {
    if (typeof EventSource === 'undefined') return () => {}
    const source = new EventSource('/api/v1/events', { withCredentials: true })
    const types = ['rooms.updated', 'recording.updated', 'artifact.updated', 'remux.updated', 'notification.created', 'settings.updated', 'snapshot.invalidated']
    const listeners = types.map((type) => {
      const listener = (event: MessageEvent) => {
        try {
          const parsed = JSON.parse(String(event.data)) as { type?: string; data?: Record<string, unknown>; at?: string }
          onEvent({ type: parsed.type || type, data: parsed.data || {}, at: parsed.at })
        } catch { /* ignore malformed event */ }
      }
      source.addEventListener(type, listener as EventListener)
      return { type, listener }
    })
    return () => {
      for (const item of listeners) source.removeEventListener(item.type, item.listener as EventListener)
      source.close()
    }
  }
}
