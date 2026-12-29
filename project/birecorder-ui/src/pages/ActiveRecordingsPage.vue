<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import MetricCard from '../components/MetricCard.vue'
import PageHeader from '../components/PageHeader.vue'
import { useApp } from '../composables/useApp'
import { formatDateTime, formatDuration, formatNumber } from '../utils/format'

const { rooms, recordings, busyKey, recordingCommand } = useApp()

function goLibrary(): void {
  window.location.hash = '/library'
}

const recordingRooms = computed(() => rooms.value.filter((room) => room.recording))
const activeHistory = computed(() => recordings.value.filter((item) => item.status === 'recording'))
const currentSize = computed(() => recordingRooms.value.reduce((sum, room) => sum + (room.bitrateKbps * 1000 * room.durationSeconds) / 8, 0))
</script>

<template>
  <div class="page">
    <PageHeader title="录制任务" subtitle="当前录制会话与活动分段；核心持续在后台录制，退出窗口不影响进行中的任务。" eyebrow="ACTIVE RECORDINGS">
      <template #actions>
        <button class="btn btn--secondary" type="button" @click="goLibrary()"><AppIcon name="library" :size="16" />打开录制库</button>
      </template>
    </PageHeader>

    <section class="metrics-grid">
      <MetricCard label="活动录制" :value="String(recordingRooms.length)" hint="独立运行的核心进程" icon="record" tone="success" />
      <MetricCard label="活动历史" :value="String(activeHistory.length)" hint="持久化 recording 状态" icon="history" tone="accent" />
      <MetricCard label="监控房间" :value="String(rooms.length)" hint="由核心统一检测开播" icon="activity" />
      <MetricCard label="累计录制时长" :value="formatDuration(recordingRooms.reduce((sum, room) => sum + room.durationSeconds, 0))" hint="当前会话合计" icon="clock" />
    </section>

    <EmptyState v-if="!recordingRooms.length" title="当前没有正在录制的任务" description="当已添加的直播间开播且启用自动录制时，核心会自动开始录制并显示在这里。" icon="record" />

    <section v-else class="panel table-panel">
      <div class="section-card__head section-card__head--pad"><div><h2>活动录制会话</h2><p>当前输出大小按码率估算，最终以落盘文件为准</p></div></div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>主播</th><th>直播间</th><th>开始时间</th><th>已录制</th><th>码率</th><th>帧率</th><th>丢帧</th><th class="align-right">操作</th></tr></thead>
          <tbody>
            <tr v-for="room in recordingRooms" :key="room.id">
              <td><div class="table-room"><span class="avatar avatar--small" :style="{ '--avatar-color': room.avatarColor }">{{ room.avatarText }}</span><strong>{{ room.anchor }}</strong></div></td>
              <td class="nowrap">{{ room.roomId }}</td>
              <td class="nowrap">{{ room.lastCheckedAt ? formatDateTime(room.lastCheckedAt) : '—' }}</td>
              <td class="nowrap mono">{{ formatDuration(room.durationSeconds) }}</td>
              <td class="nowrap mono">{{ room.bitrateKbps > 0 ? `${(room.bitrateKbps / 1024).toFixed(2)} Mbps` : '—' }}</td>
              <td class="nowrap mono">{{ room.fps > 0 ? `${room.fps.toFixed(1)} fps` : '—' }}</td>
              <td class="nowrap mono">{{ room.droppedFrames }}</td>
              <td class="align-right"><div class="table-actions"><button class="btn btn--secondary btn--sm" type="button" :disabled="!!busyKey" @click="recordingCommand(room, 'split')"><AppIcon name="segment" :size="14" />分段</button><button class="btn btn--danger btn--sm" type="button" :disabled="!!busyKey" @click="recordingCommand(room, 'stop')"><AppIcon name="stop" :size="14" />停止</button></div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="table-footer"><span>共 {{ recordingRooms.length }} 个活动任务</span><span>当前估算输出 {{ formatNumber(currentSize) }} 字节</span></footer>
    </section>
  </div>
</template>