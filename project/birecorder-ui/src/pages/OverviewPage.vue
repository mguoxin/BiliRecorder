<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import MetricCard from '../components/MetricCard.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import { formatBytes, formatDateTime, relativeTime } from '../utils/format'

const { rooms, recordings, remuxJobs, notifications, historyCounts, remuxCounts, status, recordingCount, liveCount, diskUsage } = useApp()

const activeJobs = computed(() => remuxJobs.value.filter((job) => ['Pending', 'Running', 'Verifying', 'RetryPending'].includes(job.state)))
const completedHistory = computed(() => historyCounts.value.completed ?? recordings.value.filter((item) => item.status === 'completed').length)
const failedJobs = computed(() => remuxCounts.value.Failed ?? remuxJobs.value.filter((job) => job.state === 'Failed').length)
const recentHistory = computed(() => [...recordings.value].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()).slice(0, 5))
const recentJobs = computed(() => [...remuxJobs.value].slice(0, 4))
const recentNotifications = computed(() => notifications.value.slice(0, 4))

function go(page: string): void {
  window.location.hash = `/${page}`
}

function historyTone(value: string): 'recording' | 'success' | 'warning' | 'danger' | 'neutral' {
  return ({ recording: 'recording', completed: 'success', interrupted: 'warning', failed: 'danger' } as const)[value] ?? 'neutral'
}
function historyLabel(value: string): string {
  return ({ recording: '录制中', completed: '已完成', interrupted: '已中断', failed: '失败' } as const)[value] ?? value
}
</script>

<template>
  <div class="page overview-page">
    <PageHeader title="总览" subtitle="录制、封装、通知与存储状态一屏掌握；所有指标均来自本地产品数据库与核心状态。" eyebrow="OVERVIEW">
      <template #actions>
        <button class="btn btn--secondary" type="button" @click="go('monitor')"><AppIcon name="activity" :size="16" />直播监控</button>
        <button class="btn btn--primary" type="button" @click="go('rooms')"><AppIcon name="plus" :size="16" />管理主播</button>
      </template>
    </PageHeader>

    <section class="metrics-grid" aria-label="总览指标">
      <MetricCard label="正在录制" :value="String(recordingCount)" :hint="`${liveCount} 个直播间正在直播`" icon="record" tone="success" />
      <MetricCard label="累计完成录制" :value="String(completedHistory)" :hint="`共 ${recordings.length} 条录制历史`" icon="history" tone="accent" />
      <MetricCard label="封装队列" :value="String(activeJobs.length)" :hint="`${failedJobs} 个失败任务待处理`" icon="auto" :tone="failedJobs ? 'warning' : 'default'" />
      <MetricCard label="磁盘可用" :value="formatBytes(status.disk.freeBytes)" :hint="`已使用 ${diskUsage.toFixed(1)}%`" icon="library" />
    </section>

    <div class="overview-grid">
      <section class="panel section-card">
        <header class="section-card__head"><div><h2>最近录制历史</h2><p>持久化保存的录制会话与终态</p></div><button class="btn btn--ghost" type="button" @click="go('history')">查看全部<AppIcon name="external" :size="14" /></button></header>
        <EmptyState v-if="!recentHistory.length" title="还没有录制历史" description="添加主播并开始录制后，录制会话会自动出现在这里。" icon="history" />
        <ul v-else class="simple-list">
          <li v-for="item in recentHistory" :key="item.id" class="simple-list__row">
            <span class="list-avatar">{{ (item.anchor || '播').slice(0, 1) }}</span>
            <div class="simple-list__main"><strong>{{ item.roomTitle || item.anchor }}</strong><span>{{ formatDateTime(item.startedAt) }} · {{ item.fileName }}</span></div>
            <StatusBadge :tone="historyTone(item.status)" dot>{{ historyLabel(item.status) }}</StatusBadge>
          </li>
        </ul>
      </section>

      <section class="panel section-card">
        <header class="section-card__head"><div><h2>自动封装队列</h2><p>单任务串行，失败保留原件</p></div><button class="btn btn--ghost" type="button" @click="go('autoproc')">任务中心<AppIcon name="external" :size="14" /></button></header>
        <EmptyState v-if="!recentJobs.length" title="暂无封装任务" description="录制会话结束后，满足条件的原始分段会自动进入封装队列。" icon="auto" />
        <ul v-else class="simple-list">
          <li v-for="job in recentJobs" :key="job.id" class="simple-list__row">
            <span class="list-icon"><AppIcon :name="job.type === 'repair' ? 'refresh' : 'auto'" :size="17" /></span>
            <div class="simple-list__main"><strong>{{ job.type === 'repair' ? '媒体修复' : '自动封装' }} · {{ job.outputContainer?.toUpperCase() || 'AUTO' }}</strong><span>{{ relativeTime(job.updatedAt) }} · 第 {{ job.attempt.count }} / {{ job.attempt.max }} 次尝试</span></div>
            <StatusBadge :tone="job.state === 'Completed' ? 'success' : job.state === 'Failed' ? 'danger' : job.state === 'Cancelled' ? 'neutral' : 'warning'" dot>{{ job.state }}</StatusBadge>
          </li>
        </ul>
      </section>

      <section class="panel section-card">
        <header class="section-card__head"><div><h2>主播状态</h2><p>{{ rooms.length }} 个直播间 · {{ liveCount }} 个直播中</p></div><button class="btn btn--ghost" type="button" @click="go('rooms')">主播管理<AppIcon name="external" :size="14" /></button></header>
        <EmptyState v-if="!rooms.length" title="还没有添加主播" description="添加 B 站直播间后，核心会自动检测开播并录制。" icon="rooms" />
        <ul v-else class="simple-list">
          <li v-for="room in rooms.slice(0, 5)" :key="room.id" class="simple-list__row">
            <span class="list-avatar" :style="{ background: room.avatarColor }">{{ room.avatarText }}</span>
            <div class="simple-list__main"><strong>{{ room.anchor }}</strong><span>房间 {{ room.roomId }} · {{ room.title || '暂无标题' }}</span></div>
            <StatusBadge :tone="room.recording ? 'recording' : room.liveStatus === 'live' ? 'success' : 'neutral'" dot>{{ room.recording ? '录制中' : room.liveStatus === 'live' ? '直播中' : '未开播' }}</StatusBadge>
          </li>
        </ul>
      </section>

      <section class="panel section-card">
        <header class="section-card__head"><div><h2>最新通知</h2><p>未读 {{ notifications.filter((item) => !item.readAt).length }} 条</p></div></header>
        <EmptyState v-if="!recentNotifications.length" title="暂无通知" description="录制与自动封装的关键事件会保存在通知中心。" icon="bell" />
        <ul v-else class="simple-list">
          <li v-for="note in recentNotifications" :key="note.id" class="simple-list__row">
            <span class="list-icon" :class="`tone-${note.severity}`"><AppIcon name="bell" :size="16" /></span>
            <div class="simple-list__main"><strong>{{ note.title }}</strong><span>{{ note.message }}</span></div>
            <span class="muted-nowrap">{{ relativeTime(note.createdAt) }}</span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>