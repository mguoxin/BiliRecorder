<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import MetricCard from '../components/MetricCard.vue'
import PageHeader from '../components/PageHeader.vue'
import RoomFormDialog from '../components/RoomFormDialog.vue'
import StatusBadge from '../components/StatusBadge.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { useApp } from '../composables/useApp'
import { isMockMode } from '../api'
import type { Room } from '../types'
import { formatBytes, formatDuration, formatNumber, relativeTime } from '../utils/format'

const {
  rooms,
  recordingCount,
  monitoringCount,
  liveCount,
  loading,
  busyKey,
  toggleMonitoring,
  recordingCommand,
  createRoom,
  updateRoom,
  removeRoom,
} = useApp()

const view = ref<'cards' | 'table'>('cards')
const search = ref('')
const statusFilter = ref<'all' | 'live' | 'recording' | 'offline'>('all')
const selectedId = ref('')
const formOpen = ref(false)
const editingRoom = ref<Room | null>(null)
const pendingConfirm = ref<{ kind: 'stop' | 'delete'; room: Room } | null>(null)

const filteredRooms = computed(() => {
  const keyword = search.value.trim().toLocaleLowerCase()
  return rooms.value.filter((room) => {
    const matchesSearch =
      !keyword ||
      room.title.toLocaleLowerCase().includes(keyword) ||
      room.anchor.toLocaleLowerCase().includes(keyword) ||
      String(room.roomId).includes(keyword)
    const matchesStatus =
      statusFilter.value === 'all' ||
      (statusFilter.value === 'recording' ? room.recording : room.liveStatus === statusFilter.value)
    return matchesSearch && matchesStatus
  })
})

const selectedRoom = computed(() => rooms.value.find((room) => room.id === selectedId.value) ?? null)
const totalViewers = computed(() => rooms.value.reduce((sum, room) => sum + room.viewers, 0))
const totalSize = computed(() => {
  const active = rooms.value.filter((room) => room.recording)
  return active.reduce((sum, room) => sum + (room.bitrateKbps * 1000 * room.durationSeconds) / 8, 0)
})

function busyFor(room: Room, action: string): boolean {
  return busyKey.value.startsWith(`${action}-${room.id}`)
}

function openAdd(): void {
  editingRoom.value = null
  formOpen.value = true
}

function openEdit(room: Room): void {
  selectedId.value = room.id
  editingRoom.value = room
  formOpen.value = true
}

function requestStop(room: Room): void {
  pendingConfirm.value = { kind: 'stop', room }
}

async function confirmPending(): Promise<void> {
  const pending = pendingConfirm.value
  if (!pending) return
  const success =
    pending.kind === 'stop'
      ? await recordingCommand(pending.room, 'stop')
      : await removeRoom(pending.room.id)
  if (success) {
    if (pending.kind === 'delete' && selectedId.value === pending.room.id) selectedId.value = ''
    pendingConfirm.value = null
  }
}

function submitRoom(draft: Parameters<typeof createRoom>[0]): Promise<boolean> {
  return editingRoom.value ? updateRoom(editingRoom.value.id, draft) : createRoom(draft)
}

function liveLabel(room: Room): string {
  if (room.recording) return '录制中'
  if (room.liveStatus === 'live') return '直播中'
  if (room.liveStatus === 'offline') return '未开播'
  return '待检测'
}

function liveTone(room: Room): 'recording' | 'success' | 'neutral' | 'warning' {
  if (room.recording) return 'recording'
  if (room.liveStatus === 'live') return 'success'
  if (room.liveStatus === 'unknown') return 'warning'
  return 'neutral'
}
</script>

<template>
  <div class="page rooms-page">
    <PageHeader
      title="直播间"
      subtitle="集中查看直播状态、监控与录制进度。所有操作均通过同源 API 或 mock 服务。"
      eyebrow="LIVE ROOMS"
    >
      <template #actions>
        <button class="btn btn--secondary" type="button" @click="openAdd">
          <AppIcon name="plus" :size="16" />添加直播间
        </button>
      </template>
    </PageHeader>

    <section class="metrics-grid" aria-label="直播间概览">
      <MetricCard label="监控中" :value="`${monitoringCount} / ${rooms.length}`" hint="个直播间" icon="signal" tone="accent" />
      <MetricCard label="正在录制" :value="String(recordingCount)" hint="GUI 退出不影响核心" icon="record" tone="success" />
      <MetricCard label="正在直播" :value="String(liveCount)" :hint="`${formatNumber(totalViewers)} 人观看`" icon="rooms" />
      <MetricCard label="当前录制估算" :value="formatBytes(totalSize)" hint="按当前码率与时长" icon="library" />
    </section>

    <section class="panel room-toolbar">
      <div class="search-box">
        <AppIcon name="search" :size="17" />
        <input v-model="search" class="search-input" type="search" aria-label="搜索直播间" placeholder="搜索主播、标题或房间号" />
        <kbd>⌘ K</kbd>
      </div>
      <div class="toolbar-filters">
        <label class="select-wrap">
          <AppIcon name="filter" :size="15" />
          <select v-model="statusFilter" class="select" aria-label="筛选直播状态">
            <option value="all">全部状态</option>
            <option value="live">直播中</option>
            <option value="recording">录制中</option>
            <option value="offline">未开播</option>
          </select>
        </label>
        <div class="view-switch" aria-label="显示方式">
          <button :class="{ active: view === 'cards' }" type="button" aria-label="卡片视图" @click="view = 'cards'"><AppIcon name="grid" :size="16" /></button>
          <button :class="{ active: view === 'table' }" type="button" aria-label="表格视图" @click="view = 'table'"><AppIcon name="list" :size="17" /></button>
        </div>
      </div>
    </section>

    <section v-if="selectedRoom" class="panel selection-bar" aria-label="选中直播间操作">
      <div class="selection-bar__identity">
        <span class="avatar avatar--small" :style="{ '--avatar-color': selectedRoom.avatarColor }">{{ selectedRoom.avatarText }}</span>
        <div>
          <strong>{{ selectedRoom.anchor }}</strong>
          <span>已选择 · {{ selectedRoom.roomId }}</span>
        </div>
      </div>
      <div class="selection-bar__actions">
        <button class="btn btn--ghost" type="button" :disabled="!!busyKey" @click="openEdit(selectedRoom)"><AppIcon name="edit" :size="15" />编辑</button>
        <button v-if="isMockMode" class="btn btn--secondary" type="button" :disabled="busyFor(selectedRoom, 'monitor')" @click="toggleMonitoring(selectedRoom)">
          <AppIcon :name="selectedRoom.monitoring ? 'pause' : 'play'" :size="15" />{{ selectedRoom.monitoring ? '停止监控' : '开始监控' }}
        </button>
        <button v-if="!selectedRoom.recording" class="btn btn--primary" type="button" :disabled="selectedRoom.liveStatus !== 'live' || !!busyKey" @click="recordingCommand(selectedRoom, 'start')">
          <AppIcon name="record" :size="15" />开始录制
        </button>
        <button v-else class="btn btn--danger" type="button" :disabled="!!busyKey" @click="requestStop(selectedRoom)">
          <AppIcon name="stop" :size="15" />停止录制
        </button>
        <button class="btn btn--secondary" type="button" :disabled="!selectedRoom.recording || !!busyKey" @click="recordingCommand(selectedRoom, 'segment')">
          <AppIcon name="segment" :size="15" />分段
        </button>
        <button class="icon-button icon-button--danger" type="button" aria-label="删除直播间" :disabled="selectedRoom.recording || !!busyKey" @click="pendingConfirm = { kind: 'delete', room: selectedRoom }"><AppIcon name="trash" :size="17" /></button>
      </div>
    </section>

    <div v-if="loading" class="room-skeletons" aria-label="正在载入直播间">
      <div v-for="item in 4" :key="item" class="skeleton skeleton--room" />
    </div>

    <EmptyState
      v-else-if="!filteredRooms.length"
      title="没有匹配的直播间"
      description="调整搜索或筛选条件，或添加一个新的直播间。"
      icon="rooms"
      @action="search = ''; statusFilter = 'all'"
    >
      <template #action>清除筛选</template>
    </EmptyState>

    <section v-else-if="view === 'cards'" class="room-grid" aria-label="直播间卡片">
      <article
        v-for="room in filteredRooms"
        :key="room.id"
        class="room-card"
        :class="{ 'room-card--selected': selectedId === room.id, 'room-card--recording': room.recording }"
        tabindex="0"
        @click="selectedId = room.id"
        @keydown.enter="selectedId = room.id"
      >
        <div class="room-card__top">
          <span class="avatar" :style="{ '--avatar-color': room.avatarColor }">{{ room.avatarText }}</span>
          <div class="room-card__identity">
            <div class="room-card__name"><strong>{{ room.anchor }}</strong><StatusBadge :tone="liveTone(room)" dot>{{ liveLabel(room) }}</StatusBadge></div>
            <span class="room-card__room-id">房间号 {{ room.roomId }} · {{ room.lastCheckedAt ? relativeTime(room.lastCheckedAt) : '待检测' }}</span>
          </div>
          <button class="icon-button" type="button" aria-label="编辑直播间" @click.stop="openEdit(room)"><AppIcon name="edit" :size="16" /></button>
        </div>
        <h2>{{ room.title }}</h2>
        <div class="room-card__tags">
          <span><AppIcon name="signal" :size="13" />{{ room.monitoring ? '监控中' : '监控关闭' }}</span>
          <span><AppIcon name="play" :size="12" />{{ room.quality }}</span>
          <span v-if="room.autoRecord" class="tag--accent">自动录制</span>
        </div>
        <div v-if="room.recording" class="recording-strip">
          <span class="recording-strip__pulse" />
          <span>REC</span>
          <strong>{{ formatDuration(room.durationSeconds) }}</strong>
          <div class="recording-strip__bars" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /></div>
        </div>
        <dl class="room-card__metrics">
          <div><dt>码率</dt><dd>{{ room.recording ? `${(room.bitrateKbps / 1024).toFixed(2)} Mbps` : '—' }}</dd></div>
          <div><dt>帧率</dt><dd>{{ room.recording ? `${room.fps.toFixed(1)} fps` : '—' }}</dd></div>
          <div><dt>丢帧</dt><dd>{{ room.recording ? room.droppedFrames : '—' }}</dd></div>
          <div><dt>观看</dt><dd>{{ room.liveStatus === 'live' ? formatNumber(room.viewers) : '—' }}</dd></div>
        </dl>
        <footer class="room-card__actions">
          <button v-if="isMockMode" class="btn btn--ghost" type="button" :disabled="!!busyKey" @click.stop="toggleMonitoring(room)">
            <AppIcon :name="room.monitoring ? 'pause' : 'play'" :size="14" />{{ room.monitoring ? '停止监控' : '开始监控' }}
          </button>
          <button v-if="room.recording" class="btn btn--ghost btn--text-danger" type="button" :disabled="!!busyKey" @click.stop="requestStop(room)"><AppIcon name="stop" :size="14" />停止</button>
          <button v-else class="btn btn--ghost btn--text-accent" type="button" :disabled="room.liveStatus !== 'live' || !!busyKey" @click.stop="recordingCommand(room, 'start')"><AppIcon name="record" :size="14" />录制</button>
          <button class="btn btn--ghost" type="button" :disabled="!room.recording || !!busyKey" @click.stop="recordingCommand(room, 'segment')"><AppIcon name="segment" :size="14" />分段</button>
        </footer>
      </article>
    </section>

    <section v-else class="panel table-panel" aria-label="直播间表格">
      <div class="table-scroll">
        <table class="data-table room-table">
          <thead><tr><th>直播间</th><th>状态</th><th>监控</th><th>观看人数</th><th>码率</th><th>录制时长</th><th class="align-right">操作</th></tr></thead>
          <tbody>
            <tr v-for="room in filteredRooms" :key="room.id" :class="{ 'is-selected': selectedId === room.id }" @click="selectedId = room.id">
              <td><div class="table-room"><span class="avatar avatar--small" :style="{ '--avatar-color': room.avatarColor }">{{ room.avatarText }}</span><div><strong>{{ room.anchor }}</strong><span>{{ room.title }}</span></div></div></td>
              <td><StatusBadge :tone="liveTone(room)" dot>{{ liveLabel(room) }}</StatusBadge></td>
              <td>{{ room.monitoring ? '监控中' : '已关闭' }}</td>
              <td>{{ room.liveStatus === 'live' ? formatNumber(room.viewers) : '—' }}</td>
              <td>{{ room.recording ? `${(room.bitrateKbps / 1024).toFixed(2)} Mbps` : '—' }}</td>
              <td class="mono">{{ room.recording ? formatDuration(room.durationSeconds) : '—' }}</td>
              <td class="align-right"><div class="table-actions"><button class="icon-button" type="button" aria-label="编辑" @click.stop="openEdit(room)"><AppIcon name="edit" :size="16" /></button><button v-if="room.recording" class="icon-button icon-button--danger" type="button" aria-label="停止录制" @click.stop="requestStop(room)"><AppIcon name="stop" :size="16" /></button><button v-else class="icon-button icon-button--accent" type="button" aria-label="开始录制" :disabled="room.liveStatus !== 'live'" @click.stop="recordingCommand(room, 'start')"><AppIcon name="record" :size="16" /></button></div></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <p class="page-note"><AppIcon name="shield" :size="14" />录制由独立核心执行；停止监控前会先保护正在录制的文件。</p>

    <RoomFormDialog :open="formOpen" :room="editingRoom" :busy="!!busyKey" :submit-handler="submitRoom" @close="formOpen = false" @saved="formOpen = false" />
    <ConfirmDialog
      :open="!!pendingConfirm"
      :title="pendingConfirm?.kind === 'stop' ? '停止当前录制？' : '移除直播间？'"
      :message="pendingConfirm?.kind === 'stop' ? '核心会安全收尾当前文件，已写出的数据会保留。' : '仅移除监控配置，不会删除此房间的录制文件。'"
      :detail="pendingConfirm ? `${pendingConfirm.room.anchor} · 房间 ${pendingConfirm.room.roomId}` : ''"
      :confirm-text="pendingConfirm?.kind === 'stop' ? '安全停止' : '确认移除'"
      :busy="!!busyKey"
      @close="pendingConfirm = null"
      @confirm="confirmPending"
    />
  </div>
</template>
