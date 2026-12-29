<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import type { NotificationItem } from '../types'
import { formatDateTime } from '../utils/format'

const props = defineProps<{ open: boolean; notifications: NotificationItem[] }>()
const emit = defineEmits<{
  close: []
  read: [id: string]
  readAll: []
  clear: []
  remove: [id: string]
}>()
const filter = ref<'all' | 'important' | 'unread'>('all')
watch(() => props.open, (open) => { if (open) filter.value = 'all' })

const unread = computed(() => props.notifications.filter((item) => !item.readAt).length)
const importantUnread = computed(() => props.notifications.filter((item) => !item.readAt && (item.severity === 'error' || item.severity === 'warning')).length)
const severityRank: Record<string, number> = { error: 0, warning: 1, success: 2, info: 3 }
const severityLabel: Record<string, string> = { error: '错误', warning: '警告', success: '成功', info: '信息' }
const iconFor = (severity: string) => severity === 'success' ? 'check' : severity === 'warning' ? 'warning' : severity === 'error' ? 'warning' : 'info'

const counts = computed(() => ({
  error: props.notifications.filter((item) => item.severity === 'error').length,
  warning: props.notifications.filter((item) => item.severity === 'warning').length,
  success: props.notifications.filter((item) => item.severity === 'success').length,
  info: props.notifications.filter((item) => item.severity === 'info').length,
}))

const visible = computed(() => props.notifications
  .filter((item) => {
    if (filter.value === 'important') return item.severity === 'error' || item.severity === 'warning'
    if (filter.value === 'unread') return !item.readAt
    return true
  })
  .sort((a, b) => {
    const unreadA = a.readAt ? 1 : 0
    const unreadB = b.readAt ? 1 : 0
    if (unreadA !== unreadB) return unreadA - unreadB
    const severityA = severityRank[a.severity] ?? 9
    const severityB = severityRank[b.severity] ?? 9
    if (severityA !== severityB) return severityA - severityB
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  }))
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="drawer-backdrop" @mousedown.self="emit('close')">
      <aside class="notification-drawer" role="dialog" aria-modal="true" aria-label="通知中心">
        <header class="notification-drawer__head">
          <div><span class="section-eyebrow">NOTIFICATIONS</span><h2>通知中心 <small v-if="unread">({{ unread }} 条未读)</small></h2></div>
          <button class="icon-button" type="button" aria-label="关闭通知中心" @click="emit('close')"><AppIcon name="close" :size="17" /></button>
        </header>
        <div class="notification-summary" aria-label="通知层级统计">
          <span class="notification-summary__chip notification-summary__chip--error"><i />错误 {{ counts.error }}</span>
          <span class="notification-summary__chip notification-summary__chip--warning"><i />警告 {{ counts.warning }}</span>
          <span class="notification-summary__chip notification-summary__chip--success"><i />成功 {{ counts.success }}</span>
          <span class="notification-summary__chip notification-summary__chip--info"><i />信息 {{ counts.info }}</span>
          <span v-if="importantUnread" class="notification-summary__urgent"><AppIcon name="warning" :size="13" />{{ importantUnread }} 条未读异常</span>
        </div>
        <div class="notification-drawer__actions">
          <div class="filter-chips" role="group" aria-label="通知筛选">
            <button type="button" class="filter-chip" :class="{ active: filter === 'all' }" @click="filter = 'all'">全部 {{ notifications.length }}</button>
            <button type="button" class="filter-chip" :class="{ active: filter === 'important' }" @click="filter = 'important'">重要 {{ counts.error + counts.warning }}</button>
            <button type="button" class="filter-chip" :class="{ active: filter === 'unread' }" @click="filter = 'unread'">未读 {{ unread }}</button>
          </div>
          <div class="notification-drawer__bulk">
            <button class="btn btn--ghost btn--sm" type="button" :disabled="!unread" @click="emit('readAll')">全部已读</button>
            <button class="btn btn--ghost btn--sm" type="button" :disabled="!notifications.length" @click="emit('clear')">清空通知</button>
          </div>
        </div>
        <div class="notification-drawer__body">
          <div v-if="!notifications.length" class="drawer-empty"><AppIcon name="bell" :size="26" /><strong>暂无通知</strong><span>录制开始、结束与自动封装结果会显示在这里。</span></div>
          <div v-else-if="!visible.length" class="drawer-empty"><AppIcon name="bell" :size="26" /><strong>{{ filter === 'unread' ? '没有未读通知' : '没有重要异常通知' }}</strong><span>可切换筛选查看全部通知。</span></div>
          <ul v-else class="notification-list">
            <li v-for="note in visible" :key="note.id" class="notification-item" :class="[{ 'notification-item--unread': !note.readAt }, `notification-item--${note.severity}`]">
              <span class="notification-item__icon"><AppIcon :name="iconFor(note.severity)" :size="16" /></span>
              <button class="notification-item__main" type="button" @click="emit('read', note.id)">
                <strong>{{ note.title }}<span class="notification-level">{{ severityLabel[note.severity] ?? note.severity }}</span><span v-if="!note.readAt" class="unread-tag">未读</span></strong>
                <span>{{ note.message }}</span>
                <time>{{ formatDateTime(note.createdAt) }}</time>
              </button>
              <button class="icon-button notification-item__delete" type="button" aria-label="删除通知" title="删除通知" @click="emit('remove', note.id)"><AppIcon name="close" :size="14" /></button>
            </li>
          </ul>
        </div>
        <footer class="notification-drawer__foot">按“未读优先、严重度优先”排序，避免重要异常被普通通知淹没。</footer>
      </aside>
    </div>
  </Teleport>
</template>