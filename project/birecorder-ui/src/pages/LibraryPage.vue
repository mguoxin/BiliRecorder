<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import KpiStrip from '../components/KpiStrip.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import type { FileStatus } from '../types'
import { compactPath, formatBytes, formatDateTime } from '../utils/format'
import { isMockMode } from '../api'

const { files, recordings, status, settings, connection, diskUsage, openDirectory, playFile, verifyFile, repairFile, removeFile, relinkFile, associateFile, busyKey, pushToast } = useApp()
const search = ref('')
const fileStatus = ref<FileStatus | 'all'>('all')
const sort = ref<'newest' | 'largest'>('newest')
const pendingDelete = ref<(typeof files.value)[number] | null>(null)
const pendingRepair = ref<(typeof files.value)[number] | null>(null)
const pendingRelink = ref<(typeof files.value)[number] | null>(null)
const relinkPath = ref('')
const pendingAssociate = ref<(typeof files.value)[number] | null>(null)
const associateHistoryId = ref('')
const associateCandidates = computed(() => recordings.value.filter((item) => item.status !== 'recording'))

const filtered = computed(() => {
  const keyword = search.value.trim().toLocaleLowerCase()
  return files.value
    .filter((file) => !keyword || file.name.toLocaleLowerCase().includes(keyword) || file.roomTitle.toLocaleLowerCase().includes(keyword))
    .filter((file) => fileStatus.value === 'all' || file.status === fileStatus.value)
    .sort((a, b) => sort.value === 'largest' ? b.sizeBytes - a.sizeBytes : new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime())
})

const totalSize = computed(() => files.value.reduce((sum, file) => sum + file.sizeBytes, 0))
const verified = computed(() => files.value.filter((file) => file.checksumVerified).length)
const protectedFiles = computed(() => files.value.filter((file) => file.status !== 'complete').length)
const kpiItems = computed(() => [
  { label: '文件总数', value: String(files.value.length), hint: `${verified.value} 个已校验`, icon: 'file', tone: 'default' as const },
  { label: '登记总大小', value: formatBytes(totalSize.value), hint: '不含未登记文件', icon: 'library', tone: 'accent' as const },
  { label: '磁盘可用', value: formatBytes(status.value.disk.freeBytes), hint: `总容量 ${formatBytes(status.value.disk.totalBytes)}`, icon: 'shield', tone: 'success' as const },
  { label: '受保护文件', value: String(protectedFiles.value), hint: '录制中或不完整，禁止删除', icon: 'warning', tone: protectedFiles.value ? 'warning' as const : 'default' as const },
])

function integrityState(file: (typeof files.value)[number]): 'unverified' | 'verified' | 'failed' | 'error' {
  return file.integrity?.state ?? (file.checksumVerified ? 'verified' : 'unverified')
}
function integrityLabel(file: (typeof files.value)[number]): string {
  const state = integrityState(file)
  if (state === 'verified') return '已校验'
  if (state === 'failed') return '校验失败'
  if (state === 'error') return file.integrity?.errorCode === 'FILE_MISSING' ? '文件缺失' : '校验异常'
  return '待校验'
}
function canVerify(file: (typeof files.value)[number]): boolean {
  return file.status !== 'recording' && file.status !== 'missing' && !!file.format
}

function statusLabel(value: FileStatus): string {
  return { complete: '已完成', recording: '录制中', incomplete: '不完整', missing: '文件缺失' }[value]
}
function statusTone(value: FileStatus): 'success' | 'recording' | 'warning' | 'danger' {
  return ({ complete: 'success', recording: 'recording', incomplete: 'warning', missing: 'danger' } as const)[value]
}

async function confirmDelete(): Promise<void> {
  if (!pendingDelete.value) return
  const success = await removeFile(pendingDelete.value.id)
  if (success) pendingDelete.value = null
}

function canRecycle(file: (typeof files.value)[number]): boolean {
  return file.status === 'complete' && ['flv', 'mp4', 'ts', 'mkv', 'm4v'].includes(file.format ?? '')
}

async function confirmRepair(): Promise<void> {
  if (!pendingRepair.value) return
  if (await repairFile(pendingRepair.value.id)) pendingRepair.value = null
}

function openRelink(file: (typeof files.value)[number]): void {
  pendingRelink.value = file
  relinkPath.value = ''
}

async function confirmRelink(): Promise<void> {
  if (!pendingRelink.value) return
  if (!relinkPath.value.trim()) {
    pushToast('error', '请填写新的文件路径')
    return
  }
  if (await relinkFile(pendingRelink.value.id, relinkPath.value.trim())) {
    pendingRelink.value = null
    relinkPath.value = ''
  }
}

function openAssociate(file: (typeof files.value)[number]): void {
  pendingAssociate.value = file
  associateHistoryId.value = associateCandidates.value[0]?.id ?? ''
}

async function confirmAssociate(): Promise<void> {
  if (!pendingAssociate.value) return
  if (!associateHistoryId.value) {
    pushToast('error', '请选择要关联的录制记录')
    return
  }
  if (await associateFile(pendingAssociate.value.id, associateHistoryId.value)) {
    pendingAssociate.value = null
    associateHistoryId.value = ''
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
    <PageHeader title="媒体管理" subtitle="检索本地录播文件、检查完整性并安全打开目录；转换和整理默认保留原件，仅已完成媒体可移入回收站。" eyebrow="MEDIA LIBRARY">
      <template #actions>
        <button class="btn btn--secondary" type="button" :disabled="!!busyKey" @click="openDirectory(settings.storagePath)"><AppIcon name="folder" :size="16" />打开录制目录</button>
      </template>
    </PageHeader>

    <KpiStrip :items="kpiItems" label="媒体库概览" />

    <section class="panel storage-card storage-card--compact">
      <div class="storage-card__heading"><div><strong>磁盘使用情况</strong><span>{{ formatBytes(status.disk.totalBytes - status.disk.freeBytes) }} / {{ formatBytes(status.disk.totalBytes) }}</span></div><span class="storage-card__percent">{{ diskUsage.toFixed(1) }}%</span></div>
      <div class="progress-track" role="progressbar" :aria-valuenow="Math.round(diskUsage)" aria-valuemin="0" aria-valuemax="100"><span :style="{ width: `${diskUsage}%` }" /></div>
      <p><AppIcon name="shield" :size="14" />磁盘空间由核心持续监控；软件不会自动清理文件，原始录播始终受保护。</p>
    </section>

    <section class="panel filter-bar">
      <div class="search-box search-box--grow"><AppIcon name="search" :size="17" /><input v-model="search" class="search-input" type="search" placeholder="搜索文件名或主播" aria-label="搜索录制文件" /></div>
      <label class="select-wrap"><select v-model="fileStatus" class="select" aria-label="文件状态"><option value="all">全部状态</option><option value="complete">已完成</option><option value="recording">录制中</option><option value="incomplete">不完整</option><option value="missing">文件缺失</option></select></label>
      <label class="select-wrap"><select v-model="sort" class="select" aria-label="文件排序"><option value="newest">最新优先</option><option value="largest">文件最大</option></select></label>
      <span class="filter-result">{{ filtered.length }} 个文件</span>
    </section>

    <EmptyState v-if="!filtered.length" title="没有匹配的文件" description="调整搜索或状态筛选条件。" icon="folder" @action="search = ''; fileStatus = 'all'"><template #action>清除筛选</template></EmptyState>

    <section v-else class="panel table-panel">
      <div class="table-scroll">
        <table class="data-table library-table">
          <thead><tr><th>文件</th><th>所属直播间</th><th>状态</th><th>大小</th><th>修改时间</th><th>完整性</th><th class="align-right">操作</th></tr></thead>
          <tbody>
            <tr v-for="file in filtered" :key="file.id">
              <td><div class="table-room"><span class="file-icon"><AppIcon name="file" :size="19" /></span><div class="file-name-cell"><strong :title="file.name">{{ file.name }}</strong><span :title="file.path">{{ compactPath(file.path, 52) }}</span></div></div></td>
              <td class="nowrap">{{ file.role === 'orphan' ? '未关联孤儿文件' : file.roomTitle }}</td>
              <td><StatusBadge :tone="statusTone(file.status)" dot>{{ statusLabel(file.status) }}</StatusBadge></td>
              <td class="nowrap">{{ file.sizeBytes ? formatBytes(file.sizeBytes) : '写入中' }}</td>
              <td class="nowrap">{{ formatDateTime(file.modifiedAt) }}</td>
              <td><span class="checksum" :class="{ 'checksum--ok': integrityState(file) === 'verified' }"><AppIcon :name="integrityState(file) === 'verified' ? 'check' : integrityState(file) === 'failed' || integrityState(file) === 'error' ? 'warning' : 'clock'" :size="14" />{{ integrityLabel(file) }}</span></td>
              <td class="align-right"><div class="table-actions table-actions--media"><button v-if="file.role === 'orphan'" class="icon-button icon-button--accent" type="button" aria-label="关联到录制记录" title="关联到录制记录" :disabled="!['flv','mp4','mkv','ts','m4v'].includes(file.format ?? '') || !!busyKey" @click="openAssociate(file)"><AppIcon name="history" :size="16" /></button><button class="icon-button" type="button" aria-label="重新定位缺失文件" title="重新定位缺失文件" :disabled="!['missing','failed','error'].includes(integrityState(file)) || !!busyKey" @click="openRelink(file)"><AppIcon name="search" :size="16" /></button><button class="icon-button" type="button" aria-label="复制文件路径" title="复制文件路径" @click="copyPath(file.path)"><AppIcon name="file" :size="16" /></button><button class="icon-button" type="button" aria-label="校验完整性" title="校验完整性" :disabled="!canVerify(file) || !!busyKey" @click="verifyFile(file.id)"><AppIcon name="shield" :size="16" /></button><button class="icon-button icon-button--accent" type="button" aria-label="播放文件" title="播放文件" :disabled="!canRecycle(file) || !!busyKey" @click="playFile(file.id)"><AppIcon name="play" :size="16" /></button><button class="icon-button" type="button" aria-label="修复或转封装" title="修复或转封装" :disabled="!canRecycle(file) || !!busyKey" @click="pendingRepair = file"><AppIcon name="refresh" :size="16" /></button><button class="icon-button" type="button" aria-label="打开所在目录" title="打开所在目录" :disabled="!!busyKey" @click="openDirectory(file.path)"><AppIcon name="folder" :size="16" /></button><button class="icon-button icon-button--danger" type="button" aria-label="移入回收站" title="移入回收站" :disabled="!canRecycle(file) || !!busyKey" @click="pendingDelete = file"><AppIcon name="trash" :size="16" /></button></div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="table-footer"><span>显示 {{ filtered.length }} / {{ files.length }} 个文件</span><span>仅已完成媒体可移入回收站</span></footer>
    </section>
    <p class="page-note"><AppIcon name="shield" :size="14" />{{ isMockMode ? '删除操作需要二次确认；mock 模式只移除会话中的文件登记，不触碰真实磁盘。' : '修复会生成新文件并保留原件；移除操作只发送到 Windows 回收站，不提供永久删除接口。' }}</p>

    <ConfirmDialog
      :open="!!pendingRepair"
      title="修复或转封装这个文件？"
      :message="connection === 'mock' ? 'mock 模式只模拟修复结果，不写入真实磁盘。' : '将使用无损 Remux 生成一个新的 MP4 文件，原始文件保持不变；失败时不会覆盖已有文件。'"
      :detail="pendingRepair?.name"
      confirm-text="开始修复"
      :busy="!!busyKey"
      @close="pendingRepair = null"
      @confirm="confirmRepair"
    />

    <Teleport to="body">
      <div v-if="pendingRelink" class="dialog-backdrop" @mousedown.self="!busyKey && (pendingRelink = null)">
        <section class="dialog dialog--confirm" role="dialog" aria-modal="true" aria-labelledby="relink-dialog-title">
          <div class="dialog__heading">
            <h2 id="relink-dialog-title">重新定位缺失文件</h2>
            <p>选择位于录制根目录内的新文件路径；系统会校验 SHA-256（如已有登记值）并恢复记录，不修改新文件内容。</p>
          </div>
          <label class="field"><span>新文件完整路径</span><input v-model="relinkPath" class="input mono" type="text" spellcheck="false" :placeholder="pendingRelink.path" aria-label="新文件完整路径" @keyup.enter="confirmRelink" /></label>
          <p class="dialog__detail">{{ pendingRelink.name }}</p>
          <div class="dialog__actions">
            <button class="btn btn--secondary" type="button" :disabled="!!busyKey" @click="pendingRelink = null">取消</button>
            <button class="btn btn--primary" type="button" :disabled="!!busyKey" @click="confirmRelink">{{ busyKey ? '正在校验…' : '校验并重新定位' }}</button>
          </div>
        </section>
      </div>
    </Teleport>

    <Teleport to="body">
      <div v-if="pendingAssociate" class="dialog-backdrop" @mousedown.self="!busyKey && (pendingAssociate = null)">
        <section class="dialog dialog--confirm" role="dialog" aria-modal="true" aria-labelledby="associate-dialog-title">
          <div class="dialog__heading">
            <h2 id="associate-dialog-title">关联到录制记录</h2>
            <p>将未关联的孤儿媒体文件登记到一条已结束的录制记录；只更新数据库关联关系，不移动或修改原文件内容。</p>
          </div>
          <label class="field"><span>目标录制记录</span>
            <select v-model="associateHistoryId" class="select" aria-label="目标录制记录" :disabled="!associateCandidates.length">
              <option v-if="!associateCandidates.length" value="">暂无可关联的已结束录制记录</option>
              <option v-for="item in associateCandidates" :key="item.id" :value="item.id">{{ formatDateTime(item.startedAt) }} · {{ item.anchor || item.roomTitle }} · {{ item.fileName || '无文件' }}</option>
            </select>
          </label>
          <p class="dialog__detail">{{ pendingAssociate.name }} · {{ formatBytes(pendingAssociate.sizeBytes) }}</p>
          <div class="dialog__actions">
            <button class="btn btn--secondary" type="button" :disabled="!!busyKey" @click="pendingAssociate = null">取消</button>
            <button class="btn btn--primary" type="button" :disabled="!associateCandidates.length || !!busyKey" @click="confirmAssociate">{{ busyKey ? '正在关联…' : '确认关联' }}</button>
          </div>
        </section>
      </div>
    </Teleport>

    <ConfirmDialog
      :open="!!pendingDelete"
      title="移入回收站？"
      :message="connection === 'mock' ? 'mock 模式只会移除会话中的文件登记，不会触碰真实磁盘。' : '文件将发送到 Windows 回收站，可从回收站恢复；录制中、不完整和附属文件不允许移除。'"
      :detail="pendingDelete?.name"
      confirm-text="移入回收站"
      :busy="!!busyKey"
      @close="pendingDelete = null"
      @confirm="confirmDelete"
    />
  </div>
</template>
