<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import MetricCard from '../components/MetricCard.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import type { RecordingDetail, RecordingStatus } from '../types'
import { compactPath, formatBytes, formatDateTime, formatDuration } from '../utils/format'
import { api, isMockMode } from '../api'

const emit = defineEmits<{ 'open-library': [] }>()
const { recordings, reconnectNow, openDirectory, pushToast, refreshing, busyKey } = useApp()
const search = ref('')
const status = ref<RecordingStatus | 'all'>('all')
const sort = ref<'newest' | 'largest' | 'longest'>('newest')

const filtered = computed(() => {
  const keyword = search.value.trim().toLocaleLowerCase()
  return recordings.value
    .filter((item) => !keyword || item.roomTitle.toLocaleLowerCase().includes(keyword) || item.anchor.toLocaleLowerCase().includes(keyword) || item.fileName.toLocaleLowerCase().includes(keyword))
    .filter((item) => status.value === 'all' || item.status === status.value)
    .sort((a, b) => {
      if (sort.value === 'largest') return b.sizeBytes - a.sizeBytes
      if (sort.value === 'longest') return b.durationSeconds - a.durationSeconds
      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    })
})

const completed = computed(() => recordings.value.filter((item) => item.status === 'completed'))
const totalBytes = computed(() => recordings.value.reduce((sum, item) => sum + item.sizeBytes, 0))
const totalDuration = computed(() => completed.value.reduce((sum, item) => sum + item.durationSeconds, 0))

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
</script>

<template>
  <div class="page">
    <PageHeader title="录制历史" subtitle="只读展示每次录制的状态、时长和文件；不会自动删除或移动任何文件。" eyebrow="RECORDING HISTORY">
      <template #actions>
        <button class="btn btn--secondary" type="button" @click="emit('open-library')"><AppIcon name="library" :size="16" />前往录制库</button>
        <button class="btn btn--ghost" type="button" :disabled="refreshing" @click="reconnectNow"><AppIcon name="refresh" :size="16" />刷新</button>
      </template>
    </PageHeader>

    <section class="metrics-grid metrics-grid--three">
      <MetricCard label="历史记录" :value="String(recordings.length)" hint="包含当前录制分段" icon="history" />
      <MetricCard label="已完成录制" :value="String(completed.length)" :hint="`累计时长 ${formatDuration(totalDuration)}`" icon="clock" tone="success" />
      <MetricCard label="记录总大小" :value="formatBytes(totalBytes)" hint="以文件登记信息为准" icon="library" tone="accent" />
    </section>

    <section class="panel filter-bar">
      <div class="search-box search-box--grow">
        <AppIcon name="search" :size="17" />
        <input v-model="search" class="search-input" type="search" placeholder="搜索主播、房间或文件名" aria-label="搜索录制历史" />
      </div>
      <label class="select-wrap"><select v-model="status" class="select" aria-label="录制状态"><option value="all">全部状态</option><option value="completed">已完成</option><option value="recording">录制中</option><option value="interrupted">已中断</option><option value="failed">失败</option></select></label>
      <label class="select-wrap"><select v-model="sort" class="select" aria-label="排序方式"><option value="newest">最新优先</option><option value="largest">文件最大</option><option value="longest">时长最长</option></select></label>
      <span class="filter-result">{{ filtered.length }} 条记录</span>
    </section>

    <EmptyState v-if="!filtered.length" title="没有匹配的录制记录" description="调整筛选条件，或先开始一次录制。" icon="history" @action="search = ''; status = 'all'"><template #action>清除筛选</template></EmptyState>

    <section v-else class="panel table-panel">
      <div class="table-scroll">
        <table class="data-table history-table">
          <thead><tr><th>直播间</th><th>开始时间</th><th>结束时间</th><th>状态</th><th>时长</th><th>大小</th><th>文件</th><th class="align-right">详情</th></tr></thead>
          <tbody>
            <tr v-for="item in filtered" :key="item.id">
              <td><div class="table-room"><span class="file-type">{{ item.format.toUpperCase() }}</span><div><strong>{{ item.anchor }}</strong><span>{{ item.roomTitle }}</span></div></div></td>
              <td class="nowrap">{{ formatDateTime(item.startedAt) }}</td>
              <td class="nowrap">{{ item.status === 'recording' ? '进行中' : formatDateTime(item.endedAt) }}</td>
              <td><StatusBadge :tone="statusTone(item.status)" dot>{{ statusLabel(item.status) }}</StatusBadge></td>
              <td class="mono">{{ item.status === 'recording' ? formatDuration(item.durationSeconds) : formatDuration(item.durationSeconds) }}</td>
              <td class="nowrap">{{ item.sizeBytes ? formatBytes(item.sizeBytes) : '—' }}</td>
              <td><div class="file-cell"><span :title="item.path">{{ compactPath(item.fileName || '无落盘文件', 28) }}</span><button class="icon-button" type="button" aria-label="复制文件路径" :disabled="!item.path" @click="copyPath(item.path)"><AppIcon name="file" :size="15" /></button><button class="icon-button" type="button" aria-label="打开所在目录" :disabled="!item.path || !!busyKey" @click="openDirectory(item.path)"><AppIcon name="folder" :size="15" /></button></div></td>
              <td class="align-right"><button class="icon-button" type="button" aria-label="查看录制详情" title="查看关联文件与任务" :disabled="detailLoading" @click="openDetail(item)"><AppIcon name="list" :size="15" /></button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="table-footer"><span>显示 {{ filtered.length }} / {{ recordings.length }} 条</span><span>已完成时长 {{ formatDuration(totalDuration) }}</span></footer>
    </section>
    <p class="page-note"><AppIcon name="shield" :size="14" />{{ isMockMode ? '中断或失败的文件会保留原始状态，需检查后才能进入后续处理。' : '历史由录制目录扫描生成；官方 API 不提供完整会话时长，未知时长显示 0，状态为推断值。' }}</p>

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
