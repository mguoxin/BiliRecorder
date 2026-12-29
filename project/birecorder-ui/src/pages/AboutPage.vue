<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useApp } from '../composables/useApp'
import { isMockMode } from '../api'
import brandMark from '../assets/brand/about-mark.svg'
import lockupDark from '../assets/brand/lockup-dark.svg'
import lockupLight from '../assets/brand/lockup-light.svg'

const { status, connection, fileIndexStatus } = useApp()
const database = computed(() => (status.value as unknown as { database?: { state?: string; engine?: string; path?: string } }).database ?? null)
const remux = computed(() => (status.value as unknown as { remux?: { workerState?: string; concurrency?: number } }).remux ?? null)
</script>

<template>
  <div class="page about-page">
    <PageHeader title="关于" subtitle="版本、上游基线、品牌规范、开源许可与运行诊断信息。" eyebrow="ABOUT BILIRECORDER" />

    <div class="about-grid">
      <section class="panel section-card about-hero">
        <div class="about-hero__glow" aria-hidden="true" />
        <div class="about-brand">
          <span class="about-brand__mark"><img class="about-logo-img" :src="brandMark" alt="BiliRecorder 03-A 品牌标识" /></span>
          <div class="about-brand__copy">
            <img class="about-brand__lockup about-brand__lockup--dark" :src="lockupDark" alt="BiliRecorder" />
            <img class="about-brand__lockup about-brand__lockup--light" :src="lockupLight" alt="BiliRecorder" />
            <p>Windows 桌面 B 站直播录制工具 · V0.8.3 正式版</p>
            <span class="about-brand__series">官方标志 03-A「视频流帧序列型 · 比例精修」</span>
          </div>
        </div>
        <div class="about-facts">
          <div><span>应用版本</span><strong class="mono">v{{ status.version }}</strong></div>
          <div><span>录制核心</span><strong class="mono">BililiveRecorder v{{ status.core.version }}</strong></div>
          <div><span>核心基线</span><strong class="mono">upstream v2.20.0</strong></div>
          <div><span>连接模式</span><strong>{{ connection === 'mock' ? 'Mock 开发数据' : isMockMode ? 'Mock' : '同源安全网关' }}</strong></div>
        </div>
        <div class="about-badges">
          <StatusBadge :tone="status.core.running ? 'success' : 'neutral'" dot>核心{{ status.core.running ? '运行中' : '未运行' }}</StatusBadge>
          <StatusBadge tone="accent">03-A 品牌视觉</StatusBadge>
          <StatusBadge tone="info">SQLite schema v1</StatusBadge>
          <StatusBadge tone="neutral">GPL-3.0</StatusBadge>
        </div>
        <div class="about-palette" aria-label="品牌色板">
          <span><i style="background: #FB7299" />品牌粉 #FB7299</span>
          <span><i style="background: #E84A74" />玫红 #E84A74</span>
          <span><i style="background: #D23A66" />交互主色 #D23A66</span>
        </div>
      </section>

      <section class="panel section-card">
        <header class="section-card__head section-card__head--pad"><div><h2>运行诊断</h2><p>只展示结构化状态，不包含 Cookie、令牌或秘密</p></div></header>
        <dl class="detail-list detail-list--padded">
          <div><dt>数据库引擎</dt><dd>{{ database?.engine ?? 'sqlite' }} · {{ database?.state ?? 'ready' }}</dd></div>
          <div><dt>封装队列</dt><dd>{{ remux?.workerState ?? 'idle' }} · 并发 {{ remux?.concurrency ?? 1 }}</dd></div>
          <div><dt>最近文件扫描</dt><dd>{{ fileIndexStatus?.scanDurationMs != null ? `${fileIndexStatus.scanDurationMs} ms` : '—' }}</dd></div>
          <div><dt>扫描截断</dt><dd>{{ fileIndexStatus?.truncated ? '是' : '否' }}</dd></div>
          <div><dt>网关延迟</dt><dd>{{ status.gateway.transport === 'mock' ? '模拟' : `${status.gateway.latencyMs} ms` }}</dd></div>
        </dl>
      </section>

      <section class="panel section-card about-license">
        <header class="section-card__head section-card__head--pad"><div><h2>开源许可与修改说明</h2><p>整体按 GPL-3.0 分发</p></div></header>
        <div class="about-text-block">
          <p class="about-text">BiliRecorder 基于 BililiveRecorder（Copyright © 2018-2026 Genteure）构建录制核心，整体按 GPL-3.0 许可证分发。录制核心保持上游 v2.20.0 稳定基线并仅保留 Cookie 运行时隔离与本机录制所需的最小补丁；产品层、SQLite 数据库、自动封装队列与品牌统一界面为独立实现。</p>
          <p class="about-text">FFmpeg 按 LGPL/GPL 许可证随安装包提供，用于无损 Remux、修复与独立解码校验。完整许可证与第三方声明随安装包分发。</p>
          <p class="page-note"><AppIcon name="shield" :size="14" />真实 B 站账号、Cookie 与正式 GitHub 发布不在自动开发验证范围内，需负责人单独授权。</p>
        </div>
      </section>
    </div>
  </div>
</template>