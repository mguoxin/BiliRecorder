<script setup lang="ts">
import { reactive, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import PageHeader from '../components/PageHeader.vue'
import { useApp } from '../composables/useApp'
import type { AppSettings } from '../types'

const { settings, busyKey, saveSettings, pushToast } = useApp()
const form = reactive<AppSettings>({ ...settings.value })

watch(settings, (value) => { Object.assign(form, value) })

async function save(): Promise<void> {
  if (!Number.isInteger(form.remuxMaxAttempts) || (form.remuxMaxAttempts ?? 0) < 1 || (form.remuxMaxAttempts ?? 0) > 10) {
    pushToast('error', '最大尝试次数无效', '请输入 1–10 之间的整数。')
    return
  }
  if (!Number.isInteger(form.remuxStabilityMs) || (form.remuxStabilityMs ?? 0) < 0 || (form.remuxStabilityMs ?? 0) > 600_000) {
    pushToast('error', '稳定性等待时间无效', '请输入 0–600000 毫秒之间的整数。')
    return
  }
  await saveSettings({ ...form })
}
</script>

<template>
  <div class="page automation-page">
    <PageHeader title="自动化" subtitle="自动封装、重试与通知策略；只提供后端真实支持的选项，保留原件不可关闭。" eyebrow="AUTOMATION">
      <template #actions><button class="btn btn--primary" type="button" :disabled="!!busyKey" @click="save"><AppIcon name="check" :size="16" />{{ busyKey === 'save-settings' ? '保存中…' : '保存自动化设置' }}</button></template>
    </PageHeader>

    <section class="panel settings-card">
      <header class="settings-card__header"><span class="settings-card__icon settings-card__icon--accent"><AppIcon name="auto" :size="20" /></span><div><h2>自动封装</h2><p>录制会话结束且原始分段不再被写入后，自动创建无损 Remux 任务。</p></div></header>
      <label class="switch-row"><span><strong>启用自动封装</strong><small>失败保留原始文件并写入通知，不自动删除任何内容</small></span><input v-model="form.autoRemux" class="switch-input" type="checkbox" /><span class="switch-control" aria-hidden="true" /></label>
      <label class="switch-row"><span><strong>启用通知</strong><small>录制开始、结束、封装完成与失败进入通知中心</small></span><input v-model="form.notificationsEnabled" class="switch-input" type="checkbox" /><span class="switch-control" aria-hidden="true" /></label>
      <label class="switch-row switch-row--disabled"><span><strong>保留原始录制文件</strong><small>强制开启；封装、修复与校验都不会覆盖或删除原件</small></span><input class="switch-input" type="checkbox" checked disabled /><span class="switch-control" aria-hidden="true" /></label>
    </section>

    <section class="panel settings-card">
      <header class="settings-card__header"><span class="settings-card__icon"><AppIcon name="refresh" :size="20" /></span><div><h2>队列与重试</h2><p>单 worker 持久化队列；临时错误按退避策略重试。</p></div></header>
      <div class="form-grid">
        <label class="field"><span>并发数（固定单任务）</span><input class="input" type="number" :value="1" disabled /><small>为避免影响录制，当前版本固定串行执行</small></label>
        <label class="field"><span>最大尝试次数</span><input v-model.number="form.remuxMaxAttempts" class="input" type="number" min="1" max="10" step="1" /></label>
        <label class="field"><span>文件稳定等待（毫秒）</span><input v-model.number="form.remuxStabilityMs" class="input" type="number" min="0" max="600000" step="500" /></label>
        <label class="field"><span>重试基础间隔（毫秒）</span><input v-model.number="form.remuxRetryBaseDelayMs" class="input" type="number" min="100" max="60000" step="100" /></label>
      </div>
      <p class="page-note"><AppIcon name="info" :size="14" />ENOSPC（磁盘空间不足）会等待 60 秒再重试并生成 disk_low 通知；达到最大尝试次数后任务标记失败，可手动重试。</p>
    </section>
  </div>
</template>