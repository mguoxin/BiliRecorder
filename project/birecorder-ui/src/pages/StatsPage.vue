<script setup lang="ts">
import { computed } from 'vue'
import KpiStrip from '../components/KpiStrip.vue'
import PageHeader from '../components/PageHeader.vue'
import { useApp } from '../composables/useApp'
import { formatBytes, formatDuration } from '../utils/format'

const { recordings, files, remuxJobs, status, historyCounts, remuxCounts } = useApp()

const totalDuration = computed(() => recordings.value.reduce((sum, item) => sum + item.durationSeconds, 0))
const totalSize = computed(() => files.value.reduce((sum, file) => sum + file.sizeBytes, 0))
const byFormat = computed(() => {
  const map = new Map<string, { count: number; bytes: number }>()
  for (const file of files.value) {
    const key = (file.format || 'other').toUpperCase()
    const row = map.get(key) ?? { count: 0, bytes: 0 }
    row.count += 1
    row.bytes += file.sizeBytes
    map.set(key, row)
  }
  return [...map.entries()].map(([format, row]) => ({ format, ...row })).sort((a, b) => b.bytes - a.bytes)
})
const maxHistory = computed(() => Math.max(1, recordings.value.length))
const maxFormatBytes = computed(() => Math.max(1, ...byFormat.value.map((item) => item.bytes)))
const maxJob = computed(() => Math.max(1, ...jobRows.value.map((item) => item.value)))
const historyRows = computed(() => [
  { label: '已完成', key: 'completed', value: historyCounts.value.completed ?? 0, tone: 'success' },
  { label: '录制中', key: 'recording', value: historyCounts.value.recording ?? 0, tone: 'accent' },
  { label: '已中断', key: 'interrupted', value: historyCounts.value.interrupted ?? 0, tone: 'warning' },
  { label: '失败', key: 'failed', value: historyCounts.value.failed ?? 0, tone: 'danger' },
])
const jobLabels: Record<string, string> = {
  Pending: '排队中', Running: '封装中', Verifying: '校验中', Completed: '已完成', Failed: '失败', RetryPending: '等待重试', Interrupted: '已中断', Cancelled: '已取消',
}
function jobTone(state: string): string {
  if (state === 'Completed') return 'success'
  if (state === 'Failed') return 'danger'
  if (state === 'Running' || state === 'Verifying') return 'accent'
  if (state === 'Cancelled' || state === 'Interrupted') return 'neutral'
  return 'warning'
}
const jobRows = computed(() => Object.entries(remuxCounts.value).map(([state, value]) => ({ state, label: jobLabels[state] ?? state, tone: jobTone(state), value: Number(value) || 0 })).sort((a, b) => b.value - a.value))
const completedJobs = computed(() => Number(remuxCounts.value.Completed ?? 0))
const kpiItems = computed(() => [
  { label: '录制历史', value: String(recordings.value.length), hint: `累计时长 ${formatDuration(totalDuration.value)}`, icon: 'history', tone: 'accent' as const },
  { label: '登记文件', value: String(files.value.length), hint: `合计 ${formatBytes(totalSize.value)}`, icon: 'library', tone: 'default' as const },
  { label: '封装任务', value: String(remuxJobs.value.length), hint: `${completedJobs.value} 个已完成`, icon: 'auto', tone: 'success' as const },
  { label: '磁盘可用', value: formatBytes(status.value.disk.freeBytes), hint: `总容量 ${formatBytes(status.value.disk.totalBytes)}`, icon: 'shield', tone: 'default' as const },
])
</script>

<template>
  <div class="page stats-page">
    <PageHeader title="数据统计" subtitle="基于本地产品数据库的录制、封装与存储聚合；仅展示真实数据，不伪造趋势或估算指标。" eyebrow="STATISTICS" />

    <KpiStrip :items="kpiItems" label="核心统计指标" />

    <div class="stats-grid">
      <section class="panel section-card">
        <header class="section-card__head"><div><h2>录制历史状态分布</h2><p>按规范四状态统计 · 共 {{ recordings.length }} 条</p></div></header>
        <dl class="bar-list chart-bars">
          <div v-for="row in historyRows" :key="row.key" class="bar-row"><dt>{{ row.label }}</dt><dd><div class="bar-track"><span :class="`bar-fill bar-fill--${row.tone}`" :style="{ width: `${(row.value / maxHistory) * 100}%` }" /></div><strong class="mono">{{ row.value }}</strong></dd></div>
        </dl>
      </section>
      <section class="panel section-card">
        <header class="section-card__head"><div><h2>封装任务状态</h2><p>持久化单任务队列 · 共 {{ remuxJobs.length }} 个任务</p></div></header>
        <p v-if="!jobRows.length" class="page-note">暂无封装任务记录。</p>
        <dl v-else class="bar-list chart-bars">
          <div v-for="row in jobRows" :key="row.state" class="bar-row"><dt>{{ row.label }}</dt><dd><div class="bar-track"><span :class="`bar-fill bar-fill--${row.tone}`" :style="{ width: `${(row.value / maxJob) * 100}%` }" /></div><strong class="mono">{{ row.value }}</strong></dd></div>
        </dl>
      </section>
      <section class="panel section-card">
        <header class="section-card__head"><div><h2>存储占用（按容器）</h2><p>仅统计已登记文件 · 合计 {{ formatBytes(totalSize) }}</p></div></header>
        <p v-if="!byFormat.length" class="page-note">还没有登记任何文件。</p>
        <dl v-else class="bar-list chart-bars">
          <div v-for="row in byFormat" :key="row.format" class="bar-row"><dt>{{ row.format }} · {{ row.count }} 个</dt><dd><div class="bar-track"><span class="bar-fill bar-fill--accent" :style="{ width: `${(row.bytes / maxFormatBytes) * 100}%` }" /></div><strong class="mono">{{ formatBytes(row.bytes) }}</strong></dd></div>
        </dl>
      </section>
    </div>
    <p class="page-note">统计口径：录制历史来自产品数据库与录制目录扫描；封装任务来自持久化队列；文件大小来自登记记录。</p>
  </div>
</template>