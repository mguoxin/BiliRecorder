<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import type { Room } from '../types'
import { formatDuration, formatNumber, relativeTime } from '../utils/format'

const { rooms, busyKey, recordingCommand, liveCount } = useApp()
const filter = ref<'all' | 'live' | 'recording' | 'offline'>('all')

const visible = computed(() => rooms.value.filter((room) => {
  if (filter.value === 'all') return true
  if (filter.value === 'recording') return room.recording
  return room.liveStatus === filter.value && !room.recording
}))

function statusLabel(room: Room): string {
  if (room.recording) return '录制中'
  if (room.liveStatus === 'live') return '直播中'
  if (room.liveStatus === 'offline') return '未开播'
  return '待检测'
}
function statusTone(room: Room): 'recording' | 'success' | 'warning' | 'neutral' {
  if (room.recording) return 'recording'
  if (room.liveStatus === 'live') return 'success'
  if (room.liveStatus === 'unknown') return 'warning'
  return 'neutral'
}
</script>

<template>
  <div class="page monitor-page">
    <PageHeader title="直播监控" subtitle="实时查看每个直播间的开播与录制状态；不伪造不可得的码率和观众数据。" eyebrow="LIVE MONITOR">
      <template #actions>
        <div class="segmented" role="tablist" aria-label="监控筛选">
          <button v-for="item in [{ key: 'all', label: '全部' }, { key: 'live', label: '直播中' }, { key: 'recording', label: '录制中' }, { key: 'offline', label: '未开播' }]" :key="item.key" type="button" :class="{ active: filter === item.key }" @click="filter = item.key as typeof filter">{{ item.label }}</button>
        </div>
      </template>
    </PageHeader>

    <section class="monitor-summary panel">
      <div><span class="live-dot live-dot--connected" /><strong>{{ liveCount }}</strong><span>直播中</span></div>
      <div><span class="live-dot live-dot--recording" /><strong>{{ rooms.filter((room) => room.recording).length }}</strong><span>录制中</span></div>
      <div><AppIcon name="rooms" :size="16" /><strong>{{ rooms.length }}</strong><span>监控房间</span></div>
    </section>

    <EmptyState v-if="!visible.length" :title="rooms.length ? '当前筛选没有直播间' : '还没有添加直播间'" :description="rooms.length ? '切换筛选条件查看其他状态。' : '前往主播管理添加 B 站直播间。'" icon="activity" @action="filter = 'all'"><template #action>查看全部</template></EmptyState>

    <section v-else class="monitor-grid" aria-label="直播监控卡片墙">
      <article v-for="room in visible" :key="room.id" class="panel monitor-card" :class="{ 'monitor-card--recording': room.recording }">
        <header class="monitor-card__head">
          <span class="avatar" :style="{ '--avatar-color': room.avatarColor }">{{ room.avatarText }}</span>
          <div><strong>{{ room.anchor }}</strong><span>房间 {{ room.roomId }} · {{ room.lastCheckedAt ? relativeTime(room.lastCheckedAt) : '待检测' }}</span></div>
          <StatusBadge :tone="statusTone(room)" dot>{{ statusLabel(room) }}</StatusBadge>
        </header>
        <h2>{{ room.title || '暂无直播间标题' }}</h2>
        <dl class="monitor-card__meta">
          <div><dt>录制时长</dt><dd>{{ room.recording ? formatDuration(room.durationSeconds) : '—' }}</dd></div>
          <div><dt>观看人数</dt><dd>{{ room.liveStatus === 'live' && room.viewers > 0 ? formatNumber(room.viewers) : '—' }}</dd></div>
          <div><dt>清晰度</dt><dd>{{ room.quality || '默认' }}</dd></div>
          <div><dt>自动录制</dt><dd>{{ room.autoRecord ? '开启' : '关闭' }}</dd></div>
        </dl>
        <footer class="monitor-card__foot">
          <button v-if="room.recording" class="btn btn--danger btn--sm" type="button" :disabled="!!busyKey" @click="recordingCommand(room, 'stop')"><AppIcon name="stop" :size="14" />停止</button>
          <button v-else class="btn btn--primary btn--sm" type="button" :disabled="room.liveStatus !== 'live' || !!busyKey" @click="recordingCommand(room, 'start')"><AppIcon name="record" :size="14" />录制</button>
          <button class="btn btn--secondary btn--sm" type="button" :disabled="!room.recording || !!busyKey" @click="recordingCommand(room, 'split')"><AppIcon name="segment" :size="14" />分段</button>
        </footer>
      </article>
    </section>
  </div>
</template>