<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import KpiStrip from '../components/KpiStrip.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import type { RecordingDetail, RecordingStatus } from '../types'
import { compactPath, formatBytes, formatDateTime, formatDuration } from '../utils/format'
import { api, isMockMode } from '../api'

const { rooms, recordings, reconnectNow, openDirectory, pushToast, refreshing, busyKey, recordingCommand } = useApp()
const search = ref('')
const stateFilter = ref<'all' | 'recording' | 'waiting' | 'completed' | 'exception'>('all')
const sort = ref<'newest' | 'largest' | 'longest'>('newest')

onMounted(() => {
  const query = window.location.hash.split('?')[1] ?? ''
  if (new URLSearchParams(query).get('scope') === 'active') stateFilter.value = 'recording'
})

const recordingRooms = computed(() => rooms.value.filter((room) => room.recording))
const waitingRooms = computed(() => rooms.value.filter((room) => room.monitoring && !room.recording && room.liveStatus !== 'live'))
const activeHistory = computed(() => recordings.value.filter((item) => item.status === 'recording'))
const completed = computed(() => recordings.value.filter((item) => item.status === 'completed'))
const exceptions = computed(() => recordings.value.filter((item) => item.status === 'interrupted' || item.status === 'failed'))
const currentSize = computed(() => recordingRooms.value.reduce((sum, room) => sum + (room.bitrateKbps * 1000 * room.durationSeconds) / 8, 0))
const totalDuration = computed(() => completed.value.reduce((sum, item) => sum + item.durationSeconds, 0))

const kpiItems = computed(() => [
  { label: '活动录制', value: String(recordingRooms.value.length), hint: '核心后台持续写入', icon: 'record', tone: recordingRooms.value.length ? 'accent' as const : 'default' as const },
  { label: '等待开播', value: String(waitingRooms.value.length), hint: '监控中但尚未开播', icon: 'clock', tone: 'default' as const },
  { label: '已完成录制', value: String(completed.value.length), hint: `累计时长 ${formatDuration(totalDuration.value)}`, icon: 'check', tone: 'success' as const },
  { label: '异常记录', value: String(exceptions.value.length), hint: exceptions.value.length ? '已中断或失败，原件保留' : '暂无异常记录', icon: 'warning', tone: exceptions.value.length ? 'warning' as const : 'default' as const },
  { label: '活动输出估算', value: formatBytes(currentSize.value), hint: `${activeHistory.value.length} 条 recording 状态`, icon: 'library', tone: 'default' as const },
])

const statusOptions = computed(() => [
  { value: 'all' as const, label: '全部', count: recordings.value.length + recordingRooms.value.length },
  { value: 'recording' as const, label: '录制中', count: recordingRooms.value.length + activeHistory.value.length },
  { value: 'waiting' as const, label: '等待开播', count: waitingRooms.value.length },
  { value: 'completed' as const, label: '已完成', count: completed.value.length },
  { value: 'exception' as const, label: '异常', count: exceptions.value.length },
])

const filteredRooms = computed(() => {
  const keyword = search.value.trim().toLocaleLowerCase()
  return rooms.value.filter((room) => {
    if (!keyword) return true
    return room.anchor.toLocaleLowerCase().includes(keyword) || room.title.toLocaleLowerCase().includes(keyword) || String(room.roomId).includes(keyword)
  })
})
const visibleRecordingRooms = computed(() => filteredRooms.value.filter((room) => room.recording))
const visibleWaitingRooms = computed(() => filteredRooms.value.filter((room) => room.monitoring && !room.recording && room.liveStatus !== 'live'))

const filteredHistory = computed(() => {
  const keyword = search.value.trim().toLocaleLowerCase()
  return recordings.value
    .filter((item) => {
      if (stateFilter.value === 'completed' && item.status !== 'completed') return false
      if (stateFilter.value === 'exception' && item.status !== 'interrupted' && item.status !== 'failed') return false
      if (stateFilter.value === 'recording' && item.status !== 'recording') return false
      if (stateFilter.value === 'waiting') return false
      if (!keyword) return true
      return item.roomTitle.toLocaleLowerCase().includes(keyword) || item.anchor.toLocaleLowerCase().includes(keyword) || item.fileName.toLocaleLowerCase().includes(keyword)
    })
    .sort((a, b) => {
      if (sort.value === 'largest') return b.sizeBytes - a.sizeBytes
      if (sort.value === 'longest') return b.durationSeconds - a.durationSeconds
      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    })
})

function statusLabel(value: RecordingStatus): string {
  return { recording: '录制中', completed: '已完成', interrupted: '已中断', failed: '失败' }[value]
}
function statusTone(value: RecordingStatus): 'recording' | 'success' | 'warning' | 'danger' {
  return ({ recording: 'recording', completed: 'success', interrupted: 'warning', failed: 'danger' } as const)[value]
}

const detail = ref<RecordingDetail | null>(null)
const detailLoading = ref(false)
const detailError = ref('')
const roleLabels: Record<string, string> = {
  original_segment: '原始分段', remux_output: '封装输出', repair_output: '修复输出', sidecar: '附属文件', orphan: '孤儿文件',
}
const jobStateLabels: Record<string, string> = {
  Pending: '排队中', Running: '封装中', Verifying: '校验中', Completed: '已完成', Failed: '失败', RetryPending: '等待重试', Interrupted: '已中断', Cancelled: '已取消',
}
function jobTone(state: string): 'neutral' | 'success' | 'warning' | 'danger' | 'recording' {
  if (state === 'Completed') return 'success'
  if (state === 'Failed') return 'danger'
  if (state === 'Running' || state === 'Verifying') return 'recording'
  return state === 'Cancelled' || state === 'Interrupted' ? 'neutral' : 'warning'
}

async function openDetail(item: (typeof recordings.value)[number]): Promise<void> {
  detailLoading.value = true
  detailError.value = ''
  try {
    detail.value = await api.getRecordingDetail(item.id)
  } catch (error) {
    detail.value = null
    detailError.value = error instanceof Error ? error.message : '无法读取录制详情。'
    pushToast('error', '详情读取失败', detailError.value)
  } finally {
    detailLoading.value = false
  }
}

async function copyPath(path: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(path)
    pushToast('success', '文件路径已复制')
  } catch {
    pushToast('error', '复制失败', '浏览器未授予剪贴板权限。')
  }
}

function goMedia(): void { window.location.hash = '/media' }
function goRooms(): void { window.location.hash = '/rooms' }
</script>

<template>
  <div class="page recordings-page">
    <PageHeader title="录制管理" subtitle="统一查看当前录制任务、等待开播的直播间和历史录制状态；录制核心独立运行，原始文件始终保留。" eyebrow="RECORDINGS">
      <template #actions>
        <button class="btn btn--secondary" type="button" @click="goMedia"><AppIcon name="library" :size="16" />打开媒体管理</button>
        <button class="btn btn--ghost" type="button" :disabled="refreshing" @click="reconnectNow"><AppIcon name="refresh" :size="16" :class="{ spinning: refreshing }" />刷新</button>
      </template>
    </PageHeader>

    <KpiStrip :items="kpiItems" label="录制运行概览" />

    <section class="panel filter-bar recordings-toolbar" aria-label="录制筛选">
      <div class="search-box search-box--grow">
        <AppIcon name="search" :size="16" />
        <input v-model="search" class="search-input" type="search" placeholder="搜索主播、房间或文件名" aria-label="搜索录制任务与历史" />
      </div>
      <div class="filter-chips" role="group" aria-label="录制状态筛选">
        <button v-for="option in statusOptions" :key="option.value" type="button" class="filter-chip" :class="{ active: stateFilter === option.value }" @click="stateFilter = option.value">
          {{ option.label }}<span class="filter-chip__count">{{ option.count }}</span>
        </button>
      </div>
      <label class="select-wrap"><AppIcon name="filter" :size="14" /><select v-model="sort" class="select" aria-label="排序方式"><option value="newest">最新优先</option><option value="largest">文件最大</option><option value="longest">时长最长</option></select></label>
    </section>

    <section v-if="stateFilter === 'all' || stateFilter === 'recording'" class="recording-section">
      <header class="section-heading"><div><h2>当前录制任务</h2><p>按当前码率与时长估算，最终以落盘文件为准</p></div><span class="section-heading__meta">{{ visibleRecordingRooms.length }} 个活动任务</span></header>
      <EmptyState v-if="!visibleRecordingRooms.length" title="当前没有正在录制的任务" description="当监控中的直播间开播并启用自动录制时，任务会自动出现在这里。" icon="record" />
      <section v-else class="panel table-panel active-recordings">
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>主播</th><th>直播间</th><th>状态</th><th>已录制</th><th>码率</th><th>帧率</th><th>丢帧</th><th class="align-right">操作</th></tr></thead>
            <tbody>
              <tr v-for="room in visibleRecordingRooms" :key="room.id">
                <td><div class="table-room"><span class="avatar avatar--small" :style="{ '--avatar-color': room.avatarColor }">{{ room.avatarText }}</span><div><strong>{{ room.anchor }}</strong><span>{{ room.title }}</span></div></div></td>
                <td class="nowrap"><span class="mono">{{ room.roomId }}</span></td>
                <td><StatusBadge tone="recording" dot>录制中</StatusBadge></td>
                <td class="nowrap mono">{{ formatDuration(room.durationSeconds) }}</td>
                <td class="nowrap mono">{{ room.bitrateKbps > 0 ? `${(room.bitrateKbps / 1024).toFixed(2)} Mbps` : '—' }}</td>
                <td class="nowrap mono">{{ room.fps > 0 ? `${room.fps.toFixed(1)} fps` : '—' }}</td>
                <td class="nowrap mono">{{ room.droppedFrames }}</td>
                <td class="align-right"><div class="table-actions"><button class="btn btn--secondary btn--sm" type="button" :disabled="!!busyKey" @click="recordingCommand(room, 'split')"><AppIcon name="segment" :size="14" />分段</button><button class="btn btn--danger btn--sm" type="button" :disabled="!!busyKey" @click="recordingCommand(room, 'stop')"><AppIcon name="stop" :size="14" />停止</button></div></td>
              </tr>
            </tbody>
          </table>
        </div>
        <footer class="table-footer"><span>共 {{ visibleRecordingRooms.length }} 个活动任务</span><span>对勾表示界面已刷新；录制状态由核心实时提供</span></footer>
      </section>
    </section>

    <section v-if="stateFilter === 'waiting' || (stateFilter === 'all' && visibleWaitingRooms.length)" class="recording-section">
      <header class="section-heading"><div><h2>等待开播</h2><p>已开启监控，开播后将按设置自动检测</p></div><span class="section-heading__meta">{{ visibleWaitingRooms.length }} 个直播间</span></header>
      <EmptyState v-if="!visibleWaitingRooms.length" title="没有等待开播的直播间" description="所有监控中的直播间都在直播或录制，或尚未开启监控。" icon="clock" />
      <section v-else class="panel table-panel waiting-rooms">
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>主播</th><th>直播间</th><th>开播状态</th><th>最近检测</th><th>自动录制</th><th class="align-right">入口</th></tr></thead>
            <tbody>
              <tr v-for="room in visibleWaitingRooms" :key="room.id">
                <td><div class="table-room"><span class="avatar avatar--small" :style="{ '--avatar-color': room.avatarColor }">{{ room.avatarText }}</span><div><strong>{{ room.anchor }}</strong><span>{{ room.title }}</span></div></div></td>
                <td class="mono">{{ room.roomId }}</td>
                <td><StatusBadge :tone="room.liveStatus === 'unknown' ? 'warning' : 'neutral'" dot>{{ room.liveStatus === 'offline' ? '未开播' : '待检测' }}</StatusBadge></td>
                <td>{{ room.lastCheckedAt ? formatDateTime(room.lastCheckedAt) : '—' }}</td>
                <td>{{ room.autoRecord ? '自动录制已开启' : '仅监控' }}</td>
                <td class="align-right"><button class="btn btn--ghost btn--sm" type="button" @click="goRooms">管理主播</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </section>

    <section v-if="stateFilter !== 'waiting'" class="recording-section">
      <header class="section-heading"><div><h2>{{ stateFilter === 'recording' ? '录制中的历史分段' : '录制历史' }}</h2><p>{{ stateFilter === 'completed' ? '已完成录制' : stateFilter === 'exception' ? '已中断与失败记录' : '只读展示每次录制的状态、时长和文件，不自动删除或移动' }}</p></div><span class="section-heading__meta">{{ filteredHistory.length }} 条记录</span></header>
      <EmptyState v-if="!filteredHistory.length" title="没有匹配的录制记录" description="调整筛选条件，或先开始一次录制。" icon="history" @action="stateFilter = 'all'; search = ''"><template #action>查看全部</template></EmptyState>
      <section v-else class="panel table-panel">
        <div class="table-scroll">
          <table class="data-table history-table">
            <thead><tr><th>直播间</th><th>开始时间</th><th>结束时间</th><th>状态</th><th>时长</th><th>大小</th><th>文件</th><th class="align-right">详情</th></tr></thead>
            <tbody>
              <tr v-for="item in filteredHistory" :key="item.id">
                <td><div class="table-room"><span class="file-type">{{ item.format.toUpperCase() }}</span><div><strong>{{ item.anchor }}</strong><span>{{ item.roomTitle }}</span></div></div></td>
                <td class="nowrap">{{ formatDateTime(item.startedAt) }}</td>
                <td class="nowrap">{{ item.status === 'recording' ? '进行中' : formatDateTime(item.endedAt) }}</td>
                <td><StatusBadge :tone="statusTone(item.status)" dot>{{ statusLabel(item.status) }}</StatusBadge></td>
                <td class="mono">{{ formatDuration(item.durationSeconds) }}</td>
                <td class="nowrap">{{ item.sizeBytes ? formatBytes(item.sizeBytes) : '—' }}</td>
                <td><div class="file-cell"><span :title="item.path">{{ compactPath(item.fileName || '无落盘文件', 28) }}</span><button class="icon-button" type="button" aria-label="复制文件路径" :disabled="!item.path" @click="copyPath(item.path)"><AppIcon name="file" :size="15" /></button><button class="icon-button" type="button" aria-label="打开所在目录" :disabled="!item.path || !!busyKey" @click="openDirectory(item.path)"><AppIcon name="folder" :size="15" /></button></div></td>
                <td class="align-right"><button class="icon-button" type="button" aria-label="查看录制详情" title="查看关联文件与任务" :disabled="detailLoading" @click="openDetail(item)"><AppIcon name="list" :size="15" /></button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <footer class="table-footer"><span>显示 {{ filteredHistory.length }} / {{ recordings.length }} 条</span><span>已完成时长 {{ formatDuration(totalDuration) }}</span></footer>
      </section>
      <p class="page-note"><AppIcon name="shield" :size="14" />{{ isMockMode ? '中断或失败的文件会保留原始状态，需检查后才能进入后续处理。' : '历史由录制目录扫描生成；未知时长显示 0，状态为推断值，原始文件不会被自动删除。' }}</p>
    </section>

    <section v-if="detailLoading || detail || detailError" class="panel section-card recording-detail-panel">
      <header class="section-card__head section-card__head--pad">
        <div>
          <h2>录制详情 · {{ detail?.recording.anchor || detail?.recording.roomTitle || '' }}</h2>
          <p>{{ detail ? `${formatDateTime(detail.recording.startedAt)} · ${detail.artifacts.length} 个关联文件 · ${detail.jobs.length} 个处理任务` : '正在读取关联文件与任务…' }}</p>
        </div>
        <button class="icon-button" type="button" aria-label="关闭录制详情" @click="detail = null; detailError = ''"><AppIcon name="close" :size="16" /></button>
      </header>
      <div v-if="detailLoading" class="inline-loading"><span class="loading-ring" />正在读取详情…</div>
      <p v-else-if="detailError" class="page-note">{{ detailError }}</p>
      <div v-else-if="detail" class="recording-detail-grid">
        <div>
          <h3>关联文件</h3>
          <EmptyState v-if="!detail.artifacts.length" title="暂无关联文件" description="该录制记录尚无已登记的原始分段或处理产物。" icon="file" />
          <ul v-else class="detail-list">
            <li v-for="artifact in detail.artifacts" :key="artifact.id">
              <div><strong>{{ artifact.name }}</strong><span>{{ roleLabels[artifact.role ?? ''] || artifact.role || '媒体文件' }} · {{ artifact.format?.toUpperCase() || '未知格式' }} · {{ formatBytes(artifact.sizeBytes) }}</span></div>
              <StatusBadge :tone="artifact.integrity?.state === 'verified' ? 'success' : artifact.integrity?.state === 'failed' || artifact.integrity?.state === 'error' ? 'danger' : 'warning'">{{ artifact.integrity?.state === 'verified' ? '已校验' : artifact.integrity?.state === 'failed' || artifact.integrity?.state === 'error' ? '校验异常' : '待校验' }}</StatusBadge>
            </li>
          </ul>
        </div>
        <div>
          <h3>处理任务</h3>
          <EmptyState v-if="!detail.jobs.length" title="暂无处理任务" description="该录制记录尚未创建自动封装或媒体修复任务。" icon="auto" />
          <ul v-else class="detail-list">
            <li v-for="job in detail.jobs" :key="job.id">
              <div><strong class="mono">{{ job.id.slice(0, 8) }}</strong><span>{{ job.type === 'repair' ? '媒体修复' : '无损封装' }} · {{ job.outputContainer?.toUpperCase() || '—' }} · {{ job.error ? `${job.error.code}: ${job.error.message}` : formatDateTime(job.updatedAt) }}</span></div>
              <StatusBadge :tone="jobTone(job.state)">{{ jobStateLabels[job.state] || job.state }}</StatusBadge>
            </li>
          </ul>
        </div>
      </div>
    </section>
    </div>
</template>