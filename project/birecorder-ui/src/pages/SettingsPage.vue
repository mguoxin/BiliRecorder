<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import { defaultSettings } from '../defaults'
import { isMockMode } from '../api'
import type { AppSettings, ThemeMode } from '../types'

const {
  settings,
  credentials,
  status,
  connection,
  connectionError,
  busyKey,
  refreshing,
  saveSettings,
  saveCredential,
  clearCredential,
  reconnectNow,
  applyTheme,
  pushToast,
  backupDatabase,
  exportDiagnostics,
} = useApp()
const form = reactive<AppSettings>({ ...defaultSettings, ...settings.value })
const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(settings.value))
const credentialDraft = ref('')
const credentialClearOpen = ref(false)
const themeOptions: { value: ThemeMode; label: string; icon: string }[] = [
  { value: 'system', label: '跟随系统', icon: 'system' },
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
]

watch(settings, (value, previous) => {
  // Theme is previewed immediately from the sidebar/titlebar quick switch and lives in the
  // same reactive settings object. Keep the visible theme card aligned even while other
  // unsaved fields make the form dirty, so unrelated edits never leave a stale active card.
  form.theme = value.theme
  const wasDirty = JSON.stringify(form) !== JSON.stringify(previous)
  if (!wasDirty) Object.assign(form, { ...defaultSettings, ...value })
})

onMounted(async () => {
  const query = window.location.hash.split('?')[1] ?? ''
  if (new URLSearchParams(query).get('section') === 'automation') {
    await nextTick()
    window.setTimeout(() => document.getElementById('settings-automation')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
  }
})

function selectTheme(theme: ThemeMode): void {
  form.theme = theme
  applyTheme(theme)
}

async function save(): Promise<void> {
  if (!Number.isInteger(form.segmentMinutes) || form.segmentMinutes < 1 || form.segmentMinutes > 360) {
    pushToast('error', '分段时长无效', '请输入 1–360 之间的整数。')
    return
  }
  if (!Number.isInteger(form.maxRetries) || form.maxRetries < 0 || form.maxRetries > 20) {
    pushToast('error', '重试次数无效', '请输入 0–20 之间的整数。')
    return
  }
  if (!Number.isInteger(form.retryDelaySeconds) || form.retryDelaySeconds < 1 || form.retryDelaySeconds > 60) {
    pushToast('error', '重试间隔无效', '请输入 1–60 之间的整数。')
    return
  }
  if (!form.storagePath.trim()) {
    pushToast('error', '录制目录不能为空', '请输入本地录制根目录。')
    return
  }
  if (!Number.isInteger(form.remuxMaxAttempts) || (form.remuxMaxAttempts ?? 0) < 1 || (form.remuxMaxAttempts ?? 0) > 10) {
    pushToast('error', '自动封装重试次数无效', '请输入 1–10 之间的整数。')
    return
  }
  if (!Number.isInteger(form.remuxStabilityMs) || (form.remuxStabilityMs ?? 0) < 0 || (form.remuxStabilityMs ?? 0) > 600_000) {
    pushToast('error', '文件稳定等待时间无效', '请输入 0–600000 毫秒之间的整数。')
    return
  }
  if (!Number.isInteger(form.remuxRetryBaseDelayMs) || (form.remuxRetryBaseDelayMs ?? 0) < 100 || (form.remuxRetryBaseDelayMs ?? 0) > 60_000) {
    pushToast('error', '重试基础间隔无效', '请输入 100–60000 毫秒之间的整数。')
    return
  }
  await saveSettings({ ...form, storagePath: form.storagePath.trim() })
}

function resetForm(): void {
  Object.assign(form, defaultSettings)
  applyTheme(defaultSettings.theme)
  pushToast('info', '已恢复默认值', '点击“保存设置”后才会写入服务。')
}

async function saveCookie(): Promise<void> {
  if (!credentialDraft.value.trim()) {
    pushToast('error', 'Cookie 不能为空', '请输入用户明确授权使用的 B 站 Cookie。')
    return
  }
  if (await saveCredential(credentialDraft.value.trim())) credentialDraft.value = ''
}

async function confirmClearCookie(): Promise<void> {
  if (await clearCredential()) credentialClearOpen.value = false
}

function connectionLabel(): string {
  if (connection.value === 'mock') return 'Mock 服务'
  if (connection.value === 'connected') return '网关已连接'
  if (connection.value === 'reconnecting') return '正在重连'
  return '连接离线'
}
</script>

<template>
  <div class="page settings-page">
    <PageHeader title="设置" subtitle="调整外观、录制默认值、自动封装与通知、连接策略和文件保护；所有设置通过网关统一校验。" eyebrow="APPLICATION SETTINGS">
      <template #actions>
        <button class="btn btn--secondary" type="button" @click="resetForm">恢复默认</button>
        <button class="btn btn--primary" type="button" :disabled="!dirty || !!busyKey" @click="save"><AppIcon name="check" :size="16" />{{ busyKey === 'save-settings' ? '保存中…' : '保存设置' }}</button>
      </template>
    </PageHeader>

    <div v-if="connectionError" class="inline-alert inline-alert--danger"><AppIcon name="warning" :size="18" /><div><strong>连接异常</strong><p>{{ connectionError }}</p></div><button class="btn btn--secondary" type="button" @click="reconnectNow">立即重连</button></div>

    <div class="settings-layout">
      <div class="settings-main">
        <section class="panel settings-card">
          <header class="settings-card__header"><span class="settings-card__icon settings-card__icon--accent"><AppIcon name="sun" :size="20" /></span><div><h2>外观</h2><p>颜色、字体与系统主题偏好。</p></div></header>
          <div class="theme-options">
            <button v-for="option in themeOptions" :key="option.value" class="theme-option" :class="{ active: form.theme === option.value }" type="button" @click="selectTheme(option.value)">
              <span class="theme-option__preview" :class="`theme-option__preview--${option.value}`"><i /><i /><i /></span>
              <span><AppIcon :name="option.icon" :size="16" />{{ option.label }}</span>
              <AppIcon v-if="form.theme === option.value" class="theme-option__check" name="check" :size="16" />
            </button>
          </div>
          <div class="settings-card__foot"><span>界面字体</span><strong>Microsoft YaHei UI</strong><span class="token-chip">--accent</span></div>
        </section>

        <section class="panel settings-card">
          <header class="settings-card__header"><span class="settings-card__icon"><AppIcon name="record" :size="20" /></span><div><h2>录制默认值</h2><p>新任务优先使用这些参数，单个直播间可单独调整。</p></div></header>
          <div class="form-grid">
            <label class="field"><span>默认清晰度</span><select v-model="form.defaultQuality" class="select select--block"><option>原画</option><option>超清</option><option>高清</option><option>流畅</option></select></label>
            <label class="field"><span>自动分段时长（分钟）</span><input v-model.number="form.segmentMinutes" class="input" type="number" min="1" max="360" step="1" /></label>
            <label class="field"><span>日志级别</span><select v-model="form.logLevel" class="select select--block"><option value="debug">调试</option><option value="info">信息</option><option value="warning">警告</option><option value="error">错误</option></select></label>
            <label class="field"><span>新直播间自动录制</span><select v-model="form.autoRecord" class="select select--block"><option :value="false">关闭</option><option :value="true">开启</option></select></label>
          </div>
        </section>

        <section id="settings-automation" class="panel settings-card settings-anchor">
          <header class="settings-card__header"><span class="settings-card__icon settings-card__icon--accent"><AppIcon name="auto" :size="20" /></span><div><h2>自动封装与通知</h2><p>录制会话结束且原始分段不再被写入后，自动创建无损 Remux 任务；失败保留原件并进入通知中心。</p></div></header>
          <label class="switch-row"><span><strong>启用自动封装</strong><small>仅处理已稳定且不再写入的文件；原始录播始终保留</small></span><input v-model="form.autoRemux" class="switch-input" type="checkbox" /><span class="switch-control" aria-hidden="true" /></label>
          <label class="switch-row"><span><strong>启用通知</strong><small>录制开始、结束、封装完成与失败进入通知中心</small></span><input v-model="form.notificationsEnabled" class="switch-input" type="checkbox" /><span class="switch-control" aria-hidden="true" /></label>
          <div class="form-grid">
            <label class="field"><span>并发数（固定单任务）</span><input class="input" type="number" :value="1" disabled /><small>为避免影响录制，当前版本固定串行执行</small></label>
            <label class="field"><span>最大尝试次数</span><input v-model.number="form.remuxMaxAttempts" class="input" type="number" min="1" max="10" step="1" /></label>
            <label class="field"><span>文件稳定等待（毫秒）</span><input v-model.number="form.remuxStabilityMs" class="input" type="number" min="0" max="600000" step="500" /></label>
            <label class="field"><span>重试基础间隔（毫秒）</span><input v-model.number="form.remuxRetryBaseDelayMs" class="input" type="number" min="100" max="60000" step="100" /></label>
          </div>
          <p class="page-note"><AppIcon name="info" :size="14" />磁盘空间不足会等待后重试并生成警告通知；达到最大尝试次数后任务标记失败，可在自动封装页手动重试。</p>
        </section>

        <section class="panel settings-card">
          <header class="settings-card__header"><span class="settings-card__icon"><AppIcon name="cloud" :size="20" /></span><div><h2>连接与恢复</h2><p>网络波动时显示重连状态，不把界面错误当作录制失败。</p></div></header>
          <label class="switch-row"><span><strong>自动重连</strong><small>按退避间隔重新获取服务快照</small></span><input v-model="form.autoReconnect" class="switch-input" type="checkbox" /><span class="switch-control" aria-hidden="true" /></label>
          <div class="form-grid">
            <label class="field"><span>最大重试次数</span><input v-model.number="form.maxRetries" class="input" type="number" min="0" max="20" step="1" /></label>
            <label class="field"><span>重试间隔（秒）</span><input v-model.number="form.retryDelaySeconds" class="input" type="number" min="1" max="60" step="1" /></label>
          </div>
          <div class="connection-test"><div><StatusBadge :tone="connection === 'connected' || connection === 'mock' ? 'success' : connection === 'reconnecting' ? 'warning' : 'danger'" dot>{{ connectionLabel() }}</StatusBadge><span class="mono">{{ status.gateway.baseUrl }}</span></div><button class="btn btn--secondary" type="button" :disabled="refreshing" @click="reconnectNow"><AppIcon name="refresh" :size="15" />{{ refreshing ? '检测中…' : '测试连接' }}</button></div>
        </section>

        <section class="panel settings-card">
          <header class="settings-card__header"><span class="settings-card__icon settings-card__icon--success"><AppIcon name="shield" :size="20" /></span><div><h2>B 站账号凭据</h2><p>使用 Windows 当前用户 DPAPI 加密保存；界面和日志不显示已保存内容。</p></div></header>
          <template v-if="!isMockMode">
            <div class="connection-test">
              <div><StatusBadge :tone="credentials.configured ? 'success' : 'neutral'" dot>{{ credentials.configured ? '已配置' : '未配置' }}</StatusBadge><span class="mono">{{ credentials.configured ? '重启服务后生效' : '仅保存在本机' }}</span></div>
              <button v-if="credentials.configured" class="btn btn--secondary" type="button" :disabled="!!busyKey" @click="credentialClearOpen = true">清除凭据</button>
            </div>
            <label class="field" style="margin-top: 12px"><span>Cookie（输入后立即加密）</span><input v-model="credentialDraft" class="input mono" type="password" autocomplete="off" spellcheck="false" placeholder="SESSDATA=…; bili_jct=…" /></label>
            <div class="dialog__actions"><button class="btn btn--primary" type="button" :disabled="!!busyKey || !credentialDraft.trim()" @click="saveCookie"><AppIcon name="shield" :size="16" />{{ busyKey === 'save-credential' ? '加密保存中…' : '加密保存' }}</button></div>
            <p class="page-note"><AppIcon name="info" :size="14" />Cookie 通过本机回环 API 发送，不写入官方 config.json；清除或更换后需重启服务。</p>
          </template>
          <p v-else class="page-note"><AppIcon name="info" :size="14" />mock 模式不接受凭据。</p>
        </section>

        <section class="panel settings-card">
          <header class="settings-card__header"><span class="settings-card__icon settings-card__icon--success"><AppIcon name="shield" :size="20" /></span><div><h2>存储与文件保护</h2><p>默认保留原件；任何删除、移动和转换都必须可追踪。</p></div></header>
          <label class="field"><span>录制根目录</span><input v-model="form.storagePath" class="input mono" type="text" spellcheck="false" :readonly="!isMockMode" /></label>
          <p v-if="!isMockMode" class="page-note"><AppIcon name="shield" :size="14" />录制目录由桌面壳创建；升级和卸载默认保留该目录。</p>
          <div class="connection-test"><div><strong>产品数据库备份</strong><span class="mono">SQLite VACUUM INTO + 完整性检查 + SHA-256</span></div><button class="btn btn--secondary" type="button" :disabled="!!busyKey" @click="backupDatabase"><AppIcon name="backup" :size="15" />{{ busyKey === 'backup-database' ? '正在备份…' : '立即备份数据库' }}</button></div>
          <p class="page-note"><AppIcon name="info" :size="14" />备份保存在数据目录的 backups 子目录；录制文件不在数据库备份中，需另行复制。</p>
          <div class="connection-test"><div><strong>诊断报告导出</strong><span class="mono">仅结构化状态与脱敏消息，不含 Cookie、令牌或录制文件</span></div><button class="btn btn--secondary" type="button" :disabled="!!busyKey" @click="exportDiagnostics"><AppIcon name="file" :size="15" />{{ busyKey === 'export-diagnostics' ? '正在导出…' : '导出脱敏诊断报告' }}</button></div>
          <label class="switch-row"><span><strong>始终保留原始录制文件</strong><small>转封装生成新文件，不覆盖、不截断原件</small></span><input v-model="form.retainOriginals" class="switch-input" type="checkbox" /><span class="switch-control" aria-hidden="true" /></label>
          <label class="switch-row"><span><strong>危险操作二次确认</strong><small>本原型强制开启，不因界面设置而关闭</small></span><input class="switch-input" type="checkbox" checked disabled /><span class="switch-control" aria-hidden="true" /></label>
        </section>

        <section class="panel settings-card">
          <header class="settings-card__header"><span class="settings-card__icon"><AppIcon name="info" :size="20" /></span><div><h2>开源与许可证</h2><p>BiliRecorder 基于 BililiveRecorder，整体按 GPL-3.0 分发。</p></div></header>
          <p class="page-note">BililiveRecorder Copyright © 2018-2026 Genteure。本软件按“现状”提供，不提供任何担保。FFmpeg 按 LGPL/GPL 许可证使用。完整许可证和第三方声明随安装包提供。</p>
        </section>

        <section class="panel settings-card">
          <header class="settings-card__header"><span class="settings-card__icon"><AppIcon name="tray" :size="20" /></span><div><h2>托盘与窗口</h2><p>关闭窗口后服务继续运行，可从托盘恢复或退出。</p></div></header>
          <label class="switch-row"><span><strong>关闭窗口时驻留托盘</strong><small>桌面壳接管生命周期，网页仅展示状态</small></span><input v-model="form.closeToTray" class="switch-input" type="checkbox" /><span class="switch-control" aria-hidden="true" /></label>
          <label class="switch-row"><span><strong>最小化时驻留托盘</strong><small>录制核心与 GUI 进程保持解耦</small></span><input v-model="form.minimizeToTray" class="switch-input" type="checkbox" /><span class="switch-control" aria-hidden="true" /></label>
          <div class="tray-preview"><span class="tray-preview__icon"><AppIcon name="record" :size="20" /></span><div><strong>BiliRecorder</strong><p>{{ status.tray.available ? '托盘可用 · 后台驻留' : '托盘状态由桌面壳提供' }}</p></div><StatusBadge :tone="status.core.running ? 'success' : 'neutral'" dot>{{ status.core.running ? '核心运行中' : '核心未运行' }}</StatusBadge></div>
        </section>
      </div>

      <aside class="settings-aside">
        <section class="panel settings-card settings-card--compact">
          <span class="section-eyebrow">CURRENT SESSION</span>
          <h2>运行环境</h2>
          <dl class="detail-list"><div><dt>应用版本</dt><dd>v{{ status.version }}</dd></div><div><dt>Core</dt><dd>v{{ status.core.version }}</dd></div><div><dt>运行模式</dt><dd>{{ connection === 'mock' ? 'Mock 原型' : '同源网关' }}</dd></div><div><dt>传输方式</dt><dd>{{ status.gateway.transport.toUpperCase() }}</dd></div><div><dt>网关延迟</dt><dd>{{ status.gateway.transport === 'mock' ? '模拟' : `${status.gateway.latencyMs} ms` }}</dd></div></dl>
          <div class="aside-notice"><AppIcon name="info" :size="17" /><p>本页不采集账号、Cookie 或令牌。凭证由安全网关管理。</p></div>
        </section>
        <section class="panel settings-card settings-card--compact">
          <span class="section-eyebrow">DESIGN TOKENS</span>
          <h2>视觉基线</h2>
          <div class="swatch-list"><div v-for="swatch in [{ name: '强调', value: '#D23A66' }, { name: '成功', value: '#1F9D55' }, { name: '深色底', value: '#14161A' }, { name: '危险', value: '#D5433C' }]" :key="swatch.value"><i :style="{ background: swatch.value }" /><span>{{ swatch.name }}</span><code>{{ swatch.value }}</code></div></div>
        </section>
        <section v-if="dirty" class="panel save-reminder"><AppIcon name="info" :size="18" /><div><strong>有未保存的修改</strong><p>主题会立即预览，其他设置保存后生效。</p></div></section>
      </aside>
    </div>

    <ConfirmDialog
      :open="credentialClearOpen"
      title="清除本机 B 站凭据？"
      message="加密凭据文件将被删除；已开始的录制不会被强制停止。重启服务后生效。"
      confirm-text="确认清除"
      :busy="!!busyKey"
      @close="credentialClearOpen = false"
      @confirm="confirmClearCookie"
    />
  </div>
</template>
