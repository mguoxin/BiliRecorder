<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import type { LogLevel, LogSource } from '../types'
import { formatFullDateTime } from '../utils/format'

const { logs, settings, pushToast } = useApp()
const keyword = ref('')
const level = ref<LogLevel | 'all'>('all')
const source = ref<LogSource | 'all'>('all')
const paused = ref(false)
const autoFollow = ref(true)
const displayLogs = ref<(typeof logs.value)[number][]>([])
const logContainer = ref<HTMLDivElement | null>(null)

watch([logs, paused], () => {
  if (!paused.value) displayLogs.value = [...logs.value]
}, { immediate: true })

watch(
  () => displayLogs.value.length,
  async () => {
    if (autoFollow.value && !paused.value) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      logContainer.value?.scrollTo({ top: logContainer.value.scrollHeight, behavior: 'smooth' })
    }
  },
)

const filtered = computed(() => {
  const text = keyword.value.trim().toLocaleLowerCase()
  return displayLogs.value.filter(
    (entry) =>
      (level.value === 'all' || entry.level === level.value) &&
      (source.value === 'all' || entry.source === source.value) &&
      (!text || entry.message.toLocaleLowerCase().includes(text)),
  )
})

const counts = computed(() => ({
  error: logs.value.filter((entry) => entry.level === 'error').length,
  warning: logs.value.filter((entry) => entry.level === 'warning').length,
}))

const sourceLabels: Record<LogSource, string> = { core: 'Core', gateway: '网关', recorder: '录制器', ui: '界面' }
const levelLabels: Record<LogLevel, string> = { debug: '调试', info: '信息', success: '成功', warning: '警告', error: '错误' }

function clearDisplay(): void {
  displayLogs.value = []
  pushToast('info', '已清空当前显示', '服务端日志未被删除。')
}

function sanitize(message: string): string {
  return message.replace(/((?:cookie|token|authorization|password|密码)\s*[=:]\s*)([^\s,;]+)/gi, '$1[已隐藏]')
}

function exportLogs(): void {
  const content = filtered.value
    .map((entry) => `${entry.timestamp} [${entry.level.toUpperCase()}] [${entry.source}] ${sanitize(entry.message)}`)
    .join('\n')
  const blob = new Blob([`# BiliRecorder UI 原型日志导出\n# 已对常见凭证字段做本地脱敏\n${content}\n`], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `birecorder-ui-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`
  anchor.click()
  URL.revokeObjectURL(url)
  pushToast('success', `已导出 ${filtered.value.length} 条日志`)
}
</script>

<template>
  <div class="page logs-page">
    <PageHeader title="运行日志" subtitle="按级别、来源和关键词定位监控、录制与网关事件。颜色仅用于辅助识别。" eyebrow="RUNTIME LOGS">
      <template #actions>
        <button class="btn btn--secondary" type="button" :disabled="!filtered.length" @click="exportLogs"><AppIcon name="download" :size="16" />导出筛选结果</button>
        <button class="btn btn--ghost" type="button" :disabled="!displayLogs.length" @click="clearDisplay"><AppIcon name="trash" :size="16" />清空显示</button>
      </template>
    </PageHeader>

    <section class="log-summary">
      <div><span class="log-summary__dot log-summary__dot--error" /><strong>{{ counts.error }}</strong><span>错误</span></div>
      <div><span class="log-summary__dot log-summary__dot--warning" /><strong>{{ counts.warning }}</strong><span>警告</span></div>
      <div><span class="log-summary__dot log-summary__dot--info" /><strong>{{ logs.length }}</strong><span>全部事件</span></div>
      <div class="log-summary__state"><StatusBadge :tone="paused ? 'warning' : 'success'" dot>{{ paused ? '显示已暂停' : '实时更新' }}</StatusBadge><span>显示上限 500 行</span></div>
    </section>

    <section class="panel filter-bar log-filters">
      <div class="search-box search-box--grow"><AppIcon name="search" :size="17" /><input v-model="keyword" class="search-input" type="search" placeholder="搜索日志内容" aria-label="搜索日志内容" /></div>
      <label class="select-wrap"><select v-model="level" class="select" aria-label="日志级别"><option value="all">全部级别</option><option value="debug">调试</option><option value="info">信息</option><option value="success">成功</option><option value="warning">警告</option><option value="error">错误</option></select></label>
      <label class="select-wrap"><select v-model="source" class="select" aria-label="日志来源"><option value="all">全部来源</option><option value="core">Core</option><option value="gateway">网关</option><option value="recorder">录制器</option><option value="ui">界面</option></select></label>
      <button class="btn" :class="paused ? 'btn--primary' : 'btn--secondary'" type="button" @click="paused = !paused"><AppIcon :name="paused ? 'play' : 'pause'" :size="15" />{{ paused ? '继续更新' : '暂停显示' }}</button>
    </section>

    <section class="panel log-panel">
      <header class="log-panel__header">
        <div><span class="terminal-dot" /><span class="terminal-dot" /><span class="terminal-dot" /><strong>事件流</strong></div>
        <label class="checkbox-label"><input v-model="autoFollow" type="checkbox" />自动跟随</label>
      </header>
      <div ref="logContainer" class="log-stream" tabindex="0" aria-label="运行日志列表">
        <EmptyState v-if="!filtered.length" title="没有匹配的日志" description="调整关键词、级别或来源筛选。" icon="logs" @action="keyword = ''; level = 'all'; source = 'all'"><template #action>清除筛选</template></EmptyState>
        <article v-for="entry in filtered" :key="entry.id" class="log-line" :class="`log-line--${entry.level}`">
          <time>{{ formatFullDateTime(entry.timestamp) }}</time>
          <span class="log-line__level">{{ levelLabels[entry.level] }}</span>
          <span class="log-line__source">{{ sourceLabels[entry.source] }}</span>
          <p>{{ entry.message }}</p>
        </article>
      </div>
      <footer class="log-panel__footer"><span>显示 {{ filtered.length }} / {{ displayLogs.length }} 条</span><span>当前显示级别：{{ levelLabels[settings.logLevel] }} 及以上由网关控制</span></footer>
    </section>
    <p class="page-note"><AppIcon name="shield" :size="14" />“清空显示”不会删除服务端日志；导出时会本地隐藏常见的 Cookie、令牌和密码字段。</p>
  </div>
</template>
