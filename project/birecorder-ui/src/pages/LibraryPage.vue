<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import MetricCard from '../components/MetricCard.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import type { FileStatus } from '../types'
import { compactPath, formatBytes, formatDateTime } from '../utils/format'
import { isMockMode } from '../api'

const { files, status, settings, connection, diskUsage, openDirectory, playFile, repairFile, removeFile, busyKey, pushToast } = useApp()
const search = ref('')
const fileStatus = ref<FileStatus | 'all'>('all')
const sort = ref<'newest' | 'largest'>('newest')
const pendingDelete = ref<(typeof files.value)[number] | null>(null)
const pendingRepair = ref<(typeof files.value)[number] | null>(null)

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
  return file.status === 'complete' && ['flv', 'mp4', 'ts'].includes(file.format ?? '')
}

async function confirmRepair(): Promise<void> {
  if (!pendingRepair.value) return
  if (await repairFile(pendingRepair.value.id)) pendingRepair.value = null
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
    <PageHeader title="录制库" subtitle="检索本地文件、检查完整性并安全打开目录。转换和整理默认保留原件。" eyebrow="RECORDING LIBRARY">
      <template #actions>
        <button class="btn btn--secondary" type="button" :disabled="!!busyKey" @click="openDirectory(settings.storagePath)"><AppIcon name="folder" :size="16" />打开录制目录</button>
      </template>
    </PageHeader>

    <section class="metrics-grid" aria-label="录制库概览">
      <MetricCard label="文件总数" :value="String(files.length)" :hint="`${verified} 个已校验`" icon="file" />
      <MetricCard label="登记总大小" :value="formatBytes(totalSize)" hint="不含未登记文件" icon="library" tone="accent" />
      <MetricCard label="磁盘可用" :value="formatBytes(status.disk.freeBytes)" :hint="`总容量 ${formatBytes(status.disk.totalBytes)}`" icon="shield" tone="success" />
      <MetricCard label="受保护文件" :value="String(protectedFiles)" hint="录制中或不完整，禁止删除" icon="warning" tone="warning" />
    </section>

    <section class="panel storage-card">
      <div class="storage-card__heading"><div><strong>磁盘使用情况</strong><span>{{ formatBytes(status.disk.totalBytes - status.disk.freeBytes) }} / {{ formatBytes(status.disk.totalBytes) }}</span></div><span class="storage-card__percent">{{ diskUsage.toFixed(1) }}%</span></div>
      <div class="progress-track" role="progressbar" :aria-valuenow="Math.round(diskUsage)" aria-valuemin="0" aria-valuemax="100"><span :style="{ width: `${diskUsage}%` }" /></div>
      <p><AppIcon name="shield" :size="14" />磁盘空间由核心持续监控；本原型不会自动清理文件。</p>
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
              <td class="nowrap">{{ file.roomTitle }}</td>
              <td><StatusBadge :tone="statusTone(file.status)" dot>{{ statusLabel(file.status) }}</StatusBadge></td>
              <td class="nowrap">{{ file.sizeBytes ? formatBytes(file.sizeBytes) : '写入中' }}</td>
              <td class="nowrap">{{ formatDateTime(file.modifiedAt) }}</td>
              <td><span class="checksum" :class="{ 'checksum--ok': file.checksumVerified }"><AppIcon :name="file.checksumVerified ? 'check' : 'clock'" :size="14" />{{ file.checksumVerified ? '已校验' : '待校验' }}</span></td>
              <td class="align-right"><div class="table-actions"><button class="icon-button" type="button" aria-label="复制文件路径" @click="copyPath(file.path)"><AppIcon name="file" :size="16" /></button><button class="icon-button" type="button" aria-label="播放文件" :disabled="!canRecycle(file) || !!busyKey" @click="playFile(file.id)"><AppIcon name="play" :size="16" /></button><button class="icon-button" type="button" aria-label="修复或转封装" :disabled="!canRecycle(file) || !!busyKey" @click="pendingRepair = file"><AppIcon name="refresh" :size="16" /></button><button class="icon-button" type="button" aria-label="打开所在目录" :disabled="!!busyKey" @click="openDirectory(file.path)"><AppIcon name="folder" :size="16" /></button><button class="icon-button icon-button--danger" type="button" aria-label="移入回收站" :disabled="!canRecycle(file) || !!busyKey" @click="pendingDelete = file"><AppIcon name="trash" :size="16" /></button></div></td>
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
