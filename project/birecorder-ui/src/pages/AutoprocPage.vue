<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import KpiStrip from '../components/KpiStrip.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import { api } from '../api'
import type { RemuxJob } from '../types'
import { formatDateTime, relativeTime } from '../utils/format'

const { remuxJobs, remuxCounts, files, busyKey, retryJob, cancelJob, createRemuxJob, pushToast } = useApp()
const stateFilter = ref<string>('all')
const manualArtifact = ref('')
const selected = ref<RemuxJob | null>(null)
const logLines = ref<string[]>([])
const logLoading = ref(false)

async function createAndReset(): Promise<void> {
  if (!manualArtifact.value) return
  const ok = await createRemuxJob(manualArtifact.value, 'mp4')
  if (ok) manualArtifact.value = ''
}

const visible = computed(() => remuxJobs.value.filter((job) => {
  if (stateFilter.value === 'all') return true
  if (stateFilter.value === 'processing') return job.state === 'Running' || job.state === 'Verifying'
  if (stateFilter.value === 'retry') return job.state === 'RetryPending' || job.state === 'Interrupted'
  return job.state === stateFilter.value
}))
const activeCount = computed(() => remuxJobs.value.filter((job) => ['Pending', 'Running', 'Verifying', 'RetryPending'].includes(job.state)).length)
const failedCount = computed(() => remuxCounts.value.Failed ?? remuxJobs.value.filter((job) => job.state === 'Failed').length)
const completedCount = computed(() => remuxCounts.value.Completed ?? remuxJobs.value.filter((job) => job.state === 'Completed').length)
const pendingCount = computed(() => remuxJobs.value.filter((job) => job.state === 'Pending').length)
const remuxable = computed(() => files.value.filter((file) => file.status === 'complete' && ['flv', 'ts', 'm4v', 'mkv', 'mp4'].includes(file.format ?? '')))

const kpiItems = computed(() => [
  { label: '队列活动', value: String(activeCount.value), hint: `${pendingCount.value} 个排队中`, icon: 'auto', tone: activeCount.value ? 'accent' as const : 'default' as const },
  { label: '已封装修复', value: String(completedCount.value), hint: '独立哈希与解码校验', icon: 'check', tone: 'success' as const },
  { label: '失败', value: String(failedCount.value), hint: failedCount.value ? '原始文件保留，可重试' : '暂无失败任务', icon: 'warning', tone: failedCount.value ? 'warning' as const : 'default' as const },
  { label: '队列总数', value: String(remuxJobs.value.length), hint: '自动封装与媒体修复', icon: 'list', tone: 'default' as const },
])

const filterOptions = computed(() => [
  { value: 'all', label: '全部', count: remuxJobs.value.length },
  { value: 'Pending', label: '待处理', count: pendingCount.value },
  { value: 'processing', label: '处理中', count: remuxJobs.value.filter((job) => job.state === 'Running' || job.state === 'Verifying').length },
  { value: 'retry', label: '等待重试', count: remuxJobs.value.filter((job) => job.state === 'RetryPending' || job.state === 'Interrupted').length },
  { value: 'Completed', label: '成功', count: completedCount.value },
  { value: 'Failed', label: '失败', count: failedCount.value },
])

const stateLabels: Record<string, string> = {
  Pending: '排队中', Running: '封装中', Verifying: '校验中', Completed: '已完成', Failed: '失败', RetryPending: '等待重试', Interrupted: '已中断', Cancelled: '已取消',
}
function stateTone(state: string): 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'recording' {
  if (state === 'Completed') return 'success'
  if (state === 'Failed') return 'danger'
  if (state === 'Running' || state === 'Verifying') return 'recording'
  if (state === 'Cancelled' || state === 'Interrupted') return 'neutral'
  return 'warning'
}
type StepState = 'done' | 'current' | 'error' | 'waiting'
function stageStates(job: RemuxJob): { label: string; state: StepState }[] {
  if (job.state === 'Completed') return [{ label: '排队', state: 'done' }, { label: '封装', state: 'done' }, { label: '校验', state: 'done' }, { label: '完成', state: 'done' }]
  if (job.state === 'Running') return [{ label: '排队', state: 'done' }, { label: '封装', state: 'current' }, { label: '校验', state: 'waiting' }, { label: '完成', state: 'waiting' }]
  if (job.state === 'Verifying') return [{ label: '排队', state: 'done' }, { label: '封装', state: 'done' }, { label: '校验', state: 'current' }, { label: '完成', state: 'waiting' }]
  if (job.state === 'Failed') return [{ label: '排队', state: 'done' }, { label: '封装', state: 'error' }, { label: '校验', state: 'error' }, { label: '完成', state: 'waiting' }]
  if (job.state === 'Cancelled') return [{ label: '排队', state: 'done' }, { label: '已取消', state: 'error' }, { label: '校验', state: 'waiting' }, { label: '完成', state: 'waiting' }]
  return [{ label: '排队', state: 'current' }, { label: '封装', state: 'waiting' }, { label: '校验', state: 'waiting' }, { label: '完成', state: 'waiting' }]
}
function stepClass(state: StepState): string {
  if (state === 'done') return 'step--done'
  if (state === 'current') return 'step--current'
  if (state === 'error') return 'step--error'
  return ''
}
function progressText(job: RemuxJob): string {
  if (typeof job.progress?.percent === 'number') return `${Math.round(job.progress.percent)}%`
  if (job.progress?.phase) return job.progress.phase
  if (job.state === 'RetryPending' && job.attempt.nextAttemptAt) return `下次 ${relativeTime(job.attempt.nextAttemptAt)}`
  return stateLabels[job.state] ?? job.state
}

async function openLog(job: RemuxJob): Promise<void> {
  selected.value = job
  logLoading.value = true
  logLines.value = []
  try {
    const result = await api.getJobLog(job.id)
    logLines.value = result.lines
  } catch (error) {
    pushToast('error', '日志读取失败', error instanceof Error ? error.message : '请稍后重试。')
  } finally {
    logLoading.value = false
  }
}
watch(remuxJobs, (jobs) => {
  if (selected.value) selected.value = jobs.find((job) => job.id === selected.value?.id) ?? selected.value
})
</script>

<template>
  <div class="page autoproc-page">
    <PageHeader title="自动封装" subtitle="无损 Remux 使用持久化单任务队列；原始文件始终保留，所有状态和错误以队列真实状态为准。" eyebrow="AUTO POST-PROCESS" />

    <KpiStrip :items="kpiItems" label="自动封装概览" />

    <section class="panel quick-remux">
      <div class="quick-remux__copy"><span class="quick-remux__icon"><AppIcon name="auto" :size="18" /></span><div><strong>手动创建封装任务</strong><span>选择已完成的原始媒体，生成新的 MP4 并独立校验；不会修改或覆盖原件。</span></div></div>
      <div class="quick-remux__actions">
        <label class="select-wrap select-wrap--wide"><AppIcon name="file" :size="14" /><select v-model="manualArtifact" class="select" aria-label="选择待封装文件" :disabled="!remuxable.length"><option value="" disabled>{{ remuxable.length ? '选择原始录制文件…' : '暂无可封装的已完成媒体文件' }}</option><option v-for="file in remuxable" :key="file.id" :value="file.id">{{ file.name }}（{{ file.roomTitle || '未关联' }}）</option></select></label>
        <button class="btn btn--primary" type="button" :disabled="!manualArtifact || !!busyKey" @click="createAndReset"><AppIcon name="auto" :size="16" />创建封装</button>
      </div>
    </section>

    <section class="panel filter-bar" aria-label="封装任务筛选">
      <div class="filter-chips" role="group" aria-label="封装状态筛选">
        <button v-for="option in filterOptions" :key="option.value" type="button" class="filter-chip" :class="{ active: stateFilter === option.value }" @click="stateFilter = option.value">{{ option.label }}<span class="filter-chip__count">{{ option.count }}</span></button>
      </div>
      <span class="filter-bar__hint"><AppIcon name="shield" :size="14" />输出的 SHA-256 与独立解码校验通过后才会标记成功</span>
    </section>

    <EmptyState v-if="!visible.length" :title="remuxJobs.length ? '当前筛选下没有任务' : '当前没有封装任务'" :description="remuxJobs.length ? '切换状态筛选查看其他任务。' : '自动封装默认开启；录制会话结束后会为符合条件的原始分段自动入队。'" icon="auto" @action="stateFilter = 'all'"><template #action>查看全部</template></EmptyState>

    <section v-else class="panel table-panel">
      <div class="table-scroll">
        <table class="data-table autoproc-table">
          <thead><tr><th>任务</th><th>类型</th><th>真实状态</th><th>处理阶段</th><th>尝试</th><th>输出</th><th>更新时间</th><th>错误 / 重试</th><th class="align-right">操作</th></tr></thead>
          <tbody>
            <tr v-for="job in visible" :key="job.id" :class="{ 'row--failed': job.state === 'Failed', 'row--active': ['Running', 'Verifying'].includes(job.state) }">
              <td><div class="table-room"><span class="list-icon"><AppIcon :name="job.type === 'repair' ? 'refresh' : 'auto'" :size="16" /></span><div class="file-name-cell"><strong class="mono">{{ job.id.slice(0, 8) }}</strong><span>{{ formatDateTime(job.createdAt) }}</span></div></div></td>
              <td><StatusBadge :tone="job.type === 'repair' ? 'info' : 'neutral'">{{ job.type === 'repair' ? '媒体修复' : 'Remux 封装' }}</StatusBadge></td>
              <td><div class="job-state"><StatusBadge :tone="stateTone(job.state)" dot>{{ stateLabels[job.state] ?? job.state }}</StatusBadge><span v-if="job.state === 'Running' || job.state === 'Verifying' || job.state === 'RetryPending'" class="job-state__progress">{{ progressText(job) }}</span></div></td>
              <td><ol class="process-steps" :aria-label="`处理阶段：${stateLabels[job.state] ?? job.state}`"><li v-for="step in stageStates(job)" :key="step.label" :class="stepClass(step.state)"><span class="process-steps__dot" /><span>{{ step.label }}</span></li></ol></td>
              <td class="mono">{{ job.attempt.count }} / {{ job.attempt.max }}</td>
              <td class="mono">{{ job.outputContainer?.toUpperCase() || '—' }}</td>
              <td class="nowrap" :title="formatDateTime(job.updatedAt)">{{ relativeTime(job.updatedAt) }}</td>
              <td class="error-cell" :title="job.error?.message"><span v-if="job.error" class="error-code">{{ job.error.code }}</span><span v-if="job.error">{{ job.error.message }}</span><span v-else class="muted">—</span></td>
              <td class="align-right"><div class="table-actions">
                <button class="icon-button" type="button" aria-label="查看任务日志" title="查看任务日志" @click="openLog(job)"><AppIcon name="list" :size="16" /></button>
                <button v-if="['Failed', 'Cancelled'].includes(job.state)" class="btn btn--secondary btn--sm" type="button" aria-label="重试任务" title="重试失败任务" :disabled="!!busyKey" @click="retryJob(job.id)"><AppIcon name="refresh" :size="14" />重试</button>
                <button v-if="['Pending', 'RetryPending', 'Interrupted'].includes(job.state)" class="btn btn--ghost btn--sm btn--text-danger" type="button" aria-label="取消任务" title="取消任务" :disabled="!!busyKey" @click="cancelJob(job.id)"><AppIcon name="close" :size="14" />取消</button>
              </div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="table-footer"><span>显示 {{ visible.length }} / {{ remuxJobs.length }} 个任务</span><span>队列串行处理 · 输出经 SHA-256、源哈希不变与独立解码校验</span></footer>
    </section>

    <section v-if="selected" class="panel section-card job-log-panel">
      <header class="section-card__head section-card__head--pad"><div><h2>任务日志 · <span class="mono">{{ selected.id.slice(0, 8) }}</span></h2><p>已脱敏；最多显示最近 200 行</p></div><button class="icon-button" type="button" aria-label="关闭日志" @click="selected = null"><AppIcon name="close" :size="16" /></button></header>
      <div v-if="logLoading" class="inline-loading"><span class="loading-ring" />正在读取日志…</div>
      <pre v-else-if="logLines.length" class="log-tail">{{ logLines.join('\n') }}</pre>
      <p v-else class="page-note">暂无日志输出；任务开始执行后会写入脱敏日志。</p>
    </section>
  </div>
</template>