<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import RoomImage from './RoomImage.vue'
import StatusBadge from './StatusBadge.vue'
import type { Room } from '../types'
import { formatDuration, formatNumber, relativeTime } from '../utils/format'

const props = defineProps<{
  open: boolean
  room: Room | null
  busy: boolean
  isMock: boolean
}>()
const emit = defineEmits<{
  close: []
  edit: [room: Room]
  remove: [room: Room]
  startRecord: [room: Room]
  stopRecord: [room: Room]
  splitRecord: [room: Room]
  toggleMonitor: [room: Room]
}>()
const closeButton = ref<HTMLButtonElement | null>(null)

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open && !props.busy) emit('close')
}
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
window.addEventListener('keydown', onKeydown)

watch(() => props.open, async (open) => {
  if (!open) return
  await nextTick()
  closeButton.value?.focus()
})

const liveText = computed(() => {
  if (!props.room) return ''
  if (props.room.liveStatus === 'live') return '直播中'
  if (props.room.liveStatus === 'offline') return '未开播'
  return '直播状态获取失败'
})
const liveTone = computed(() => {
  if (!props.room) return 'neutral'
  if (props.room.liveStatus === 'live') return 'success'
  if (props.room.liveStatus === 'unknown') return 'warning'
  return 'neutral'
})
const coverStateText = computed(() => describeImage(props.room?.coverStatus, props.room?.coverSource, 'cover'))
const avatarStateText = computed(() => describeImage(props.room?.avatarStatus, null, 'avatar'))
function describeImage(status: Room['coverStatus'], source: Room['coverSource'], kind: 'cover' | 'avatar'): string {
  if (!status) return '尚未同步'
  if (status === 'ok') {
    if (kind === 'cover') return source === 'last' ? '已缓存（最近封面）' : '已缓存（当前直播封面）'
    return '已缓存'
  }
  if (status === 'stale') return '网络暂时中断，显示旧缓存'
  if (status === 'error') return kind === 'cover' ? '加载失败，使用占位图' : '加载失败，使用昵称首字'
  if (status === 'missing') return kind === 'cover' ? '暂无封面，使用占位图' : '暂无头像，使用昵称首字'
  if (status === 'unavailable') return '暂不可用'
  return '加载中'
}
function timeText(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : `${relativeTime(value)} · ${date.toLocaleString('zh-CN', { hour12: false })}`
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open && room" class="dialog-backdrop" @mousedown.self="!busy && emit('close')">
      <section class="dialog dialog--room-detail" role="dialog" aria-modal="true" aria-labelledby="room-detail-title">
        <header class="dialog__header">
          <div class="room-detail__identity">
            <RoomImage
              kind="avatar"
              :src="room.avatarUrl"
              :status="room.avatarStatus"
              :alt="room.anchor"
              :fallback-text="room.avatarText"
              :fallback-color="room.avatarColor"
            />
            <div>
              <span class="section-eyebrow">ROOM DETAILS</span>
              <h2 id="room-detail-title">{{ room.anchor }}</h2>
              <p>房间号 {{ room.roomId }}</p>
            </div>
          </div>
          <button ref="closeButton" class="icon-button" type="button" aria-label="关闭详情" :disabled="busy" @click="emit('close')">
            <AppIcon name="close" />
          </button>
        </header>

        <div class="room-detail__badges">
          <StatusBadge :tone="liveTone" dot>{{ liveText }}</StatusBadge>
          <StatusBadge :tone="room.recording ? 'recording' : 'neutral'" dot>{{ room.recording ? '录制中' : '未录制' }}</StatusBadge>
          <StatusBadge :tone="room.monitoring ? 'success' : 'neutral'">{{ room.monitoring ? '监控中' : '监控关闭' }}</StatusBadge>
        </div>

        <p class="room-detail__title">{{ room.title || '暂无直播间标题' }}</p>

        <dl class="room-detail__grid">
          <div><dt>观看人数</dt><dd>{{ room.liveStatus === 'live' ? formatNumber(room.viewers) : '—' }}</dd></div>
          <div><dt>录制时长</dt><dd>{{ room.recording ? formatDuration(room.durationSeconds) : '—' }}</dd></div>
          <div><dt>码率</dt><dd>{{ room.recording ? `${(room.bitrateKbps / 1024).toFixed(2)} Mbps` : '—' }}</dd></div>
          <div><dt>帧率 / 丢帧</dt><dd>{{ room.recording ? `${room.fps.toFixed(1)} fps / ${room.droppedFrames}` : '—' }}</dd></div>
          <div><dt>清晰度</dt><dd>{{ room.quality || '原画' }}</dd></div>
          <div><dt>自动录制</dt><dd>{{ room.autoRecord ? '已开启' : '未开启' }}</dd></div>
          <div><dt>最近检测</dt><dd>{{ room.lastCheckedAt ? timeText(room.lastCheckedAt) : '待检测' }}</dd></div>
          <div><dt>封面状态</dt><dd>{{ coverStateText }}</dd></div>
          <div><dt>封面更新时间</dt><dd>{{ timeText(room.coverUpdatedAt) }}</dd></div>
          <div><dt>头像状态</dt><dd>{{ avatarStateText }}</dd></div>
          <div class="room-detail__wide"><dt>保存目录</dt><dd class="mono">{{ room.savePath || '—' }}</dd></div>
        </dl>

        <footer class="dialog__actions room-detail__actions">
          <button class="btn btn--secondary" type="button" :disabled="busy" @click="emit('edit', room)"><AppIcon name="edit" :size="15" />编辑主播</button>
          <button v-if="isMock" class="btn btn--secondary" type="button" :disabled="busy" @click="emit('toggleMonitor', room)">
            <AppIcon :name="room.monitoring ? 'pause' : 'play'" :size="15" />{{ room.monitoring ? '停止监控' : '开始监控' }}
          </button>
          <button v-if="room.recording" class="btn btn--secondary" type="button" :disabled="busy" @click="emit('splitRecord', room)"><AppIcon name="segment" :size="15" />分段</button>
          <button v-if="room.recording" class="btn btn--danger" type="button" :disabled="busy" @click="emit('stopRecord', room)"><AppIcon name="stop" :size="15" />停止录制</button>
          <button v-else class="btn btn--primary" type="button" :disabled="room.liveStatus !== 'live' || busy" @click="emit('startRecord', room)"><AppIcon name="record" :size="15" />开始录制</button>
          <button class="btn btn--ghost btn--text-danger" type="button" :disabled="room.recording || busy" :title="room.recording ? '请先停止录制再移除主播' : '移除主播不会删除录制文件'" @click="emit('remove', room)"><AppIcon name="trash" :size="15" />移除主播</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>