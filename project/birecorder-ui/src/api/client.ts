import type {
  ActionResult,
  AppSettings,
  AppSnapshot,
  BirecorderApi,
  LogEntry,
  LogQuery,
  RecordingCommand,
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
          typeof payload === 'object' && payload !== null && 'message' in payload
            ? String(payload.message)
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
}
