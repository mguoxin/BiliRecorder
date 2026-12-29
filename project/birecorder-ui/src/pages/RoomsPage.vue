<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import KpiStrip from '../components/KpiStrip.vue'
import PageHeader from '../components/PageHeader.vue'
import RoomDetailDialog from '../components/RoomDetailDialog.vue'
import RoomFormDialog from '../components/RoomFormDialog.vue'
import RoomImage from '../components/RoomImage.vue'
import StatusBadge from '../components/StatusBadge.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { useApp } from '../composables/useApp'
import { isMockMode } from '../api'
import type { Room } from '../types'
import { formatBytes, formatDuration, formatNumber } from '../utils/format'

const {
  rooms,
  recordings,
  remuxJobs,
  remuxCounts,
  status,
  diskUsage,
  recordingCount,
  monitoringCount,
  liveCount,
  loading,
  busyKey,
  toggleMonitoring,
  toggleMockLive,
  recordingCommand,
  createRoom,
  updateRoom,
  removeRoom,
} = useApp()

const view = ref<'cards' | 'table'>('cards')
const search = ref('')
const statusFilter = ref<'all' | 'live' | 'recording' | 'offline' | 'attention'>('all')
const formOpen = ref(false)
const editingRoom = ref<Room | null>(null)
const detailRoomId = ref('')
const menuRoomId = ref('')
const pendingConfirm = ref<{ kind: 'stop' | 'delete'; room: Room } | null>(null)
const removedRoom = ref<{ anchor: string; roomId: number } | null>(null)

function closeMenus(): void {
  menuRoomId.value = ''
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeMenus()
}
function onAddRoomRequest(): void {
  openAdd()
}
onMounted(() => {
  window.addEventListener('click', closeMenus)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('birecorder:add-room', onAddRoomRequest)
  const query = window.location.hash.split('?')[1] ?? ''
  const params = new URLSearchParams(query)
  const filter = params.get('filter')
  if (filter === 'live' || filter === 'recording' || filter === 'offline') statusFilter.value = filter
  if (params.get('add') === '1') openAdd()
})
onBeforeUnmount(() => {
  window.removeEventListener('click', closeMenus)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('birecorder:add-room', onAddRoomRequest)
})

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
      (statusFilter.value === 'recording'
        ? room.recording
        : statusFilter.value === 'attention'
          ? room.liveStatus === 'unknown' || room.coverStatus === 'error' || room.coverStatus === 'stale' || room.avatarStatus === 'error'
          : room.liveStatus === statusFilter.value)
    return matchesSearch && matchesStatus
  })
})

const selectedRoom = computed(() => rooms.value.find((room) => room.id === detailRoomId.value) ?? null)
const totalViewers = computed(() => rooms.value.reduce((sum, room) => sum + room.viewers, 0))
const activeJobs = computed(() => remuxJobs.value.filter((job) => ['Pending', 'Running', 'Verifying', 'RetryPending'].includes(job.state)).length)
const failedJobs = computed(() => remuxCounts.value.Failed ?? remuxJobs.value.filter((job) => job.state === 'Failed').length)
const completedRecordings = computed(() => recordings.value.filter((item) => item.status === 'completed').length)
const overviewItems = computed(() => [
  { label: '正在直播', value: String(liveCount.value), hint: `${formatNumber(totalViewers.value)} 人观看`, icon: 'signal', tone: 'success' as const },
  { label: '正在录制', value: String(recordingCount.value), hint: '独立核心持续写入', icon: 'record', tone: recordingCount.value ? 'accent' as const : 'default' as const },
  { label: '监控中', value: `${monitoringCount.value} / ${rooms.value.length}`, hint: `${completedRecordings.value} 条已完成录制`, icon: 'activity', tone: 'default' as const },
  { label: '封装队列', value: String(activeJobs.value), hint: failedJobs.value ? `${failedJobs.value} 个失败待处理` : '失败自动保留原件', icon: 'auto', tone: failedJobs.value ? 'warning' as const : 'default' as const },
  { label: '磁盘可用', value: formatBytes(status.value.disk.freeBytes), hint: `已使用 ${diskUsage.value.toFixed(1)}%`, icon: 'library', tone: 'default' as const },
])

const statusFilterOptions = [
  { value: 'all', label: '全部' }, { value: 'live', label: '直播中' }, { value: 'recording', label: '录制中' },
  { value: 'offline', label: '未开播' }, { value: 'attention', label: '需关注' },
] as const

function busyFor(room: Room, action: string): boolean {
  return busyKey.value.startsWith(`${action}-${room.id}`)
}

function openAdd(): void {
  editingRoom.value = null
  formOpen.value = true
}

function openEdit(room: Room): void {
  menuRoomId.value = ''
  detailRoomId.value = ''
  editingRoom.value = room
  formOpen.value = true
}

function openDetail(room: Room): void {
  menuRoomId.value = ''
  detailRoomId.value = room.id
}

function toggleMenu(room: Room): void {
  menuRoomId.value = menuRoomId.value === room.id ? '' : room.id
}

function requestStop(room: Room): void {
  menuRoomId.value = ''
  detailRoomId.value = ''
  pendingConfirm.value = { kind: 'stop', room }
}

function requestRemove(room: Room): void {
  if (room.recording) return
  menuRoomId.value = ''
  detailRoomId.value = ''
  pendingConfirm.value = { kind: 'delete', room }
}

async function confirmPending(): Promise<void> {
  const pending = pendingConfirm.value
  if (!pending) return
  if (pending.kind === 'delete') {
    const success = await removeRoom(pending.room.id)
    if (success) {
      removedRoom.value = { anchor: pending.room.anchor, roomId: pending.room.roomId }
      pendingConfirm.value = null
    }
    return
  }
  const success = await recordingCommand(pending.room, 'stop')
  if (success) pendingConfirm.value = null
}

function submitRoom(draft: Parameters<typeof createRoom>[0]): Promise<boolean> {
  return editingRoom.value ? updateRoom(editingRoom.value.id, draft) : createRoom(draft)
}

function liveLabel(room: Room): string {
  if (room.liveStatus === 'live') return '直播中'
  if (room.liveStatus === 'offline') return '未开播'
  return '直播状态获取失败'
}

function liveTone(room: Room): 'recording' | 'success' | 'neutral' | 'warning' {
  if (room.liveStatus === 'live') return 'success'
  if (room.liveStatus === 'unknown') return 'warning'
  return 'neutral'
}

function recordingLabel(room: Room): string {
  if (room.recording) return `录制中 · ${formatDuration(room.durationSeconds)}`
  return '未录制'
}

function showOfflineCoverLabel(room: Room): boolean {
  return room.liveStatus === 'offline' && room.coverStatus === 'ok' && Boolean(room.coverUrl)
}
</script>

<template>
  <div class="page rooms-page rooms-card-page">
    <PageHeader
      title="主播管理"
      subtitle="封面优先的主播卡片：一眼识别开播、录制与异常状态，录制由独立核心执行。"
      eyebrow="STREAMS & ROOMS"
    >
      <template #actions>
        <button class="btn btn--primary" type="button" @click="openAdd"><AppIcon name="plus" :size="16" />添加直播间</button>
      </template>
    </PageHeader>

    <KpiStrip :items="overviewItems" label="工作台运行概览" />

    <div v-if="removedRoom" class="removed-notice" role="status">
      <AppIcon name="check" :size="15" />
      <span>主播已移除：<strong>{{ removedRoom.anchor }}</strong>（房间 {{ removedRoom.roomId }}）· 录制文件未受影响</span>
      <button class="icon-button" type="button" aria-label="关闭移除提示" @click="removedRoom = null"><AppIcon name="close" :size="14" /></button>
    </div>

    <section class="panel room-toolbar" aria-label="直播间筛选">
      <div class="search-box">
        <AppIcon name="search" :size="16" />
        <input v-model="search" class="search-input" type="search" aria-label="搜索直播间" placeholder="搜索主播、标题或房间号" />
        <kbd>Ctrl K</kbd>
      </div>
      <div class="toolbar-filters">
        <div class="filter-chips" role="group" aria-label="直播状态筛选">
          <button v-for="option in statusFilterOptions" :key="option.value" type="button" class="filter-chip" :class="{ active: statusFilter === option.value }" @click="statusFilter = option.value">{{ option.label }}</button>
        </div>
        <div class="view-switch" aria-label="显示方式">
          <button :class="{ active: view === 'cards' }" type="button" aria-label="卡片视图" title="卡片视图" @click="view = 'cards'"><AppIcon name="grid" :size="15" /></button>
          <button :class="{ active: view === 'table' }" type="button" aria-label="表格视图" title="表格视图" @click="view = 'table'"><AppIcon name="list" :size="16" /></button>
        </div>
      </div>
    </section>

    <div v-if="loading" class="room-skeletons" aria-label="正在载入直播间">
      <div v-for="item in 8" :key="item" class="room-card room-card--skeleton" aria-hidden="true">
        <div class="skeleton room-card__skeleton-cover" />
        <div class="room-card__skeleton-body"><div class="skeleton room-card__skeleton-avatar" /><div class="room-card__skeleton-lines"><div class="skeleton" /><div class="skeleton" /></div></div>
        <div class="skeleton room-card__skeleton-action" />
      </div>
    </div>

    <EmptyState
      v-else-if="!filteredRooms.length"
      :title="rooms.length ? '没有匹配的直播间' : '还没有添加主播'"
      :description="rooms.length ? '调整搜索或筛选条件。' : '输入 B 站房间号即可开始监控；开播后可自动录制。'"
      icon="rooms"
      @action="search = ''; statusFilter = 'all'"
    >
      <template #action>{{ rooms.length ? '清除筛选' : '添加直播间' }}</template>
    </EmptyState>

    <section v-else-if="view === 'cards'" class="room-grid room-grid--cover" aria-label="主播卡片网格" data-testid="room-card-grid">
      <article
        v-for="room in filteredRooms"
        :key="room.id"
        class="room-card room-card--cover"
        :class="{
          'room-card--recording': room.recording,
          'room-card--live': room.liveStatus === 'live',
          'room-card--offline': room.liveStatus === 'offline',
          'room-card--unknown': room.liveStatus === 'unknown',
          'room-card--menu-open': menuRoomId === room.id,
        }"
        :data-room-id="room.roomId"
        :data-live-status="room.liveStatus"
        :data-recording="room.recording ? 'true' : 'false'"
        :data-cover-version="room.coverVersion || ''"
        :data-cover-status="room.coverStatus || ''"
        :data-avatar-status="room.avatarStatus || ''"
        @click="openDetail(room)"
      >
        <div class="room-cover">
          <RoomImage
            kind="cover"
            :src="room.coverUrl"
            :status="room.coverStatus"
            :alt="room.anchor"
          />
          <div class="room-cover__overlays">
            <span v-if="room.liveStatus === 'live'" class="room-cover__badge room-cover__badge--live"><span class="room-cover__live-dot" />直播中</span>
            <span v-else-if="room.liveStatus === 'unknown'" class="room-cover__badge room-cover__badge--unknown"><AppIcon name="warning" :size="11" />状态获取失败</span>
            <span v-if="room.recording" class="recording-strip room-cover__badge room-cover__badge--rec"><span class="recording-strip__pulse" />REC · {{ formatDuration(room.durationSeconds) }}</span>
            <span v-if="showOfflineCoverLabel(room)" class="room-cover__offline-label"><AppIcon name="clock" :size="11" />未开播 · 最近封面</span>
          </div>
        </div>

        <div class="room-card__body">
          <div class="room-card__identity">
            <div class="room-card__avatar-wrap">
              <RoomImage
                kind="avatar"
                :src="room.avatarUrl"
                :status="room.avatarStatus"
                :alt="room.anchor"
                :fallback-text="room.avatarText"
                :fallback-color="room.avatarColor"
              />
            </div>
            <div class="room-card__who">
              <strong class="room-card__anchor" :title="`${room.anchor}${room.title ? ` · ${room.title}` : ''}`">{{ room.anchor }}</strong>
              <div class="room-card__statuses">
                <span class="room-state" :class="`room-state--${liveTone(room)}`">
                  <AppIcon :name="room.liveStatus === 'live' ? 'signal' : room.liveStatus === 'offline' ? 'clock' : 'warning'" :size="12" />{{ liveLabel(room) }}
                </span>
                <span class="room-state" :class="room.recording ? 'room-state--recording' : 'room-state--idle'">
                  <AppIcon :name="room.recording ? 'record' : 'pause'" :size="12" />{{ recordingLabel(room) }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <footer class="room-card__actions">
          <button
            v-if="room.recording"
            class="btn btn--danger room-card__record-btn"
            type="button"
            :disabled="busyFor(room, 'record') || !!busyKey"
            :aria-label="`停止录制 ${room.anchor}`"
            @click.stop="requestStop(room)"
          ><AppIcon name="stop" :size="14" />停止录制</button>
          <button
            v-else
            class="btn btn--primary room-card__record-btn"
            type="button"
            :disabled="room.liveStatus !== 'live' || busyFor(room, 'record') || !!busyKey"
            :title="room.liveStatus === 'live' ? '开始录制当前直播' : room.liveStatus === 'offline' ? '未开播，暂不能录制' : '直播状态获取失败，暂不能录制'"
            :aria-label="`开始录制 ${room.anchor}`"
            @click.stop="recordingCommand(room, 'start')"
          ><AppIcon name="record" :size="14" />开始录制</button>
          <button class="icon-button room-card__action-icon" type="button" :aria-label="`查看 ${room.anchor} 详情`" title="查看详情" @click.stop="openDetail(room)"><AppIcon name="info" :size="16" /></button>
          <button class="icon-button room-card__action-icon" type="button" :aria-label="`编辑 ${room.anchor}`" title="编辑主播" @click.stop="openEdit(room)"><AppIcon name="edit" :size="16" /></button>
          <div class="room-card__menu-wrap" @click.stop>
            <button
              class="icon-button room-card__action-icon"
              type="button"
              :aria-label="`更多操作 ${room.anchor}`"
              aria-haspopup="menu"
              :aria-expanded="menuRoomId === room.id"
              title="更多操作"
              @click.stop="toggleMenu(room)"
            ><AppIcon name="more" :size="17" /></button>
            <div v-if="menuRoomId === room.id" class="room-card__menu" role="menu" :aria-label="`${room.anchor} 更多操作`">
              <button type="button" role="menuitem" @click="openDetail(room)"><AppIcon name="info" :size="15" />查看详情</button>
              <button type="button" role="menuitem" @click="openEdit(room)"><AppIcon name="edit" :size="15" />编辑主播</button>
              <button type="button" role="menuitem" :disabled="!room.recording || !!busyKey" :title="room.recording ? '创建新分段' : '录制中才可分段'" @click="recordingCommand(room, 'split'); closeMenus()"><AppIcon name="segment" :size="15" />分段</button>
              <button v-if="isMockMode" type="button" role="menuitem" :disabled="!!busyKey" @click="toggleMonitoring(room); closeMenus()">
                <AppIcon :name="room.monitoring ? 'pause' : 'play'" :size="15" />{{ room.monitoring ? '停止监控（Mock）' : '开始监控（Mock）' }}
              </button>
              <button v-if="isMockMode" type="button" role="menuitem" :disabled="!!busyKey" @click="toggleMockLive(room); closeMenus()">
                <AppIcon name="signal" :size="15" />{{ room.liveStatus === 'live' ? '模拟下播（Mock）' : '模拟开播（Mock）' }}
              </button>
              <span class="room-card__menu-divider" />
              <button type="button" role="menuitem" class="room-card__menu-danger" :disabled="room.recording || !!busyKey" :title="room.recording ? '请先停止录制再移除主播' : '仅移除监控配置，不删除录制文件'" @click="requestRemove(room)">
                <AppIcon name="trash" :size="15" />移除主播
              </button>
            </div>
          </div>
        </footer>
      </article>
    </section>

    <section v-else class="panel table-panel" aria-label="直播间表格">
      <div class="table-scroll">
        <table class="data-table room-table">
          <thead><tr><th>直播间</th><th>状态</th><th>录制</th><th>监控</th><th>观看人数</th><th>码率</th><th>录制时长</th><th class="align-right">操作</th></tr></thead>
          <tbody>
            <tr v-for="room in filteredRooms" :key="room.id" @click="openDetail(room)">
              <td><div class="table-room"><span class="avatar avatar--small" :style="{ '--avatar-color': room.avatarColor }">{{ room.avatarText }}</span><div><strong>{{ room.anchor }}</strong><span>{{ room.title }}</span></div></div></td>
              <td><StatusBadge :tone="liveTone(room)" dot>{{ liveLabel(room) }}</StatusBadge></td>
              <td><StatusBadge :tone="room.recording ? 'recording' : 'neutral'" dot>{{ room.recording ? '录制中' : '未录制' }}</StatusBadge></td>
              <td>{{ room.monitoring ? '监控中' : '已关闭' }}</td>
              <td>{{ room.liveStatus === 'live' ? formatNumber(room.viewers) : '—' }}</td>
              <td>{{ room.recording ? `${(room.bitrateKbps / 1024).toFixed(2)} Mbps` : '—' }}</td>
              <td class="mono">{{ room.recording ? formatDuration(room.durationSeconds) : '—' }}</td>
              <td class="align-right"><div class="table-actions">
                <button class="icon-button" type="button" :aria-label="`查看 ${room.anchor} 详情`" title="查看详情" @click.stop="openDetail(room)"><AppIcon name="info" :size="16" /></button>
                <button class="icon-button" type="button" :aria-label="`编辑 ${room.anchor}`" title="编辑主播" @click.stop="openEdit(room)"><AppIcon name="edit" :size="16" /></button>
                <button v-if="room.recording" class="icon-button icon-button--danger" type="button" :aria-label="`停止录制 ${room.anchor}`" title="停止录制" @click.stop="requestStop(room)"><AppIcon name="stop" :size="16" /></button>
                <button v-else class="icon-button icon-button--accent" type="button" :aria-label="`开始录制 ${room.anchor}`" title="开始录制" :disabled="room.liveStatus !== 'live'" @click.stop="recordingCommand(room, 'start')"><AppIcon name="record" :size="16" /></button>
              </div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="table-footer"><span>显示 {{ filteredRooms.length }} / {{ rooms.length }} 个直播间</span><span>录制核心独立运行，界面退出不中断录制</span></footer>
    </section>

    <p class="page-note"><AppIcon name="shield" :size="14" />录制由独立核心执行；停止监控前会先保护正在录制的文件，不覆盖或删除原始录播。封面与头像仅用于识别直播间，读取失败不会影响监控与录制。</p>

    <RoomDetailDialog
      :open="!!selectedRoom"
      :room="selectedRoom"
      :busy="!!busyKey"
      :is-mock="isMockMode"
      @close="detailRoomId = ''"
      @edit="openEdit"
      @remove="requestRemove"
      @start-record="recordingCommand($event, 'start')"
      @stop-record="requestStop"
      @split-record="recordingCommand($event, 'split')"
      @toggle-monitor="toggleMonitoring"
    />
    <RoomFormDialog :open="formOpen" :room="editingRoom" :busy="!!busyKey" :submit-handler="submitRoom" @close="formOpen = false" @saved="formOpen = false" />
    <ConfirmDialog
      :open="!!pendingConfirm"
      :title="pendingConfirm?.kind === 'stop' ? '停止当前录制？' : '移除主播？'"
      :message="pendingConfirm?.kind === 'stop' ? '核心会安全收尾当前文件，已写出的数据会保留。' : '仅移除监控配置，不会删除此房间的录制文件。'"
      :detail="pendingConfirm ? `${pendingConfirm.room.anchor} · 房间 ${pendingConfirm.room.roomId}` : ''"
      :confirm-text="pendingConfirm?.kind === 'stop' ? '安全停止' : '确认移除'"
      :busy="!!busyKey"
      @close="pendingConfirm = null"
      @confirm="confirmPending"
    />
  </div>
</template>