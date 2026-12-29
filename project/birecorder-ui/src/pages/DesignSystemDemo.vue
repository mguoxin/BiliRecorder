<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import MetricCard from '../components/MetricCard.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'

const dialogOpen = ref(false)
</script>

<template>
  <div class="page design-demo-page">
    <PageHeader title="设计系统演示" subtitle="UI2 v2 共享基础组件与状态检查页；无业务数据依赖。" eyebrow="DESIGN SYSTEM · UI2 V2">
      <template #actions><button class="btn btn--primary" type="button"><AppIcon name="plus" :size="16" />主操作</button><button class="btn btn--secondary" type="button">次操作</button><button class="btn btn--ghost" type="button">幽灵按钮</button><button class="btn btn--danger" type="button">危险操作</button></template>
    </PageHeader>

    <section class="metrics-grid">
      <MetricCard label="默认指标" value="128" hint="辅助说明" icon="dashboard" />
      <MetricCard label="强调指标" value="96.4%" hint="accent tone" icon="activity" tone="accent" />
      <MetricCard label="成功指标" value="42" hint="success tone" icon="check" tone="success" />
      <MetricCard label="警告指标" value="3" hint="warning tone" icon="warning" tone="warning" />
    </section>

    <section class="panel section-card">
      <header class="section-card__head"><div><h2>状态徽标与图标</h2><p>状态始终包含文字，不仅依赖颜色</p></div></header>
      <div class="demo-row">
        <StatusBadge tone="neutral" dot>未开始</StatusBadge>
        <StatusBadge tone="info" dot>信息</StatusBadge>
        <StatusBadge tone="success" dot>已完成</StatusBadge>
        <StatusBadge tone="warning" dot>等待重试</StatusBadge>
        <StatusBadge tone="danger" dot>失败</StatusBadge>
        <StatusBadge tone="recording" dot>录制中</StatusBadge>
      </div>
      <div class="demo-row"><AppIcon v-for="icon in ['dashboard', 'rooms', 'activity', 'record', 'history', 'auto', 'library', 'automation', 'stats', 'logs', 'settings', 'info', 'bell']" :key="icon" :name="icon" :size="20" /></div>
    </section>

    <section class="panel section-card">
      <header class="section-card__head"><div><h2>表单与按钮状态</h2><p>输入、选择、开关、禁用与加载</p></div></header>
      <div class="form-grid">
        <label class="field"><span>文本输入</span><input class="input" type="text" placeholder="请输入内容" /></label>
        <label class="field"><span>错误状态</span><input class="input" type="text" value="无效内容" aria-invalid="true" /><small class="field-error">请输入合法的直播间号。</small></label>
        <label class="field"><span>下拉选择</span><select class="select select--block"><option>原画</option><option>高清</option></select></label>
        <label class="field"><span>禁用输入</span><input class="input" type="text" value="不可编辑" disabled /></label>
      </div>
      <div class="demo-row"><button class="btn btn--secondary" type="button" disabled>禁用按钮</button><button class="btn btn--primary" type="button" disabled><span class="loading-ring loading-ring--sm" />处理中…</button><button class="btn btn--danger" type="button" @click="dialogOpen = true">打开危险确认</button></div>
      <label class="switch-row"><span><strong>开关示例</strong><small>role=switch 原生 checkbox</small></span><input class="switch-input" type="checkbox" checked /><span class="switch-control" aria-hidden="true" /></label>
    </section>

    <EmptyState title="空态示例" description="没有数据时提供清晰说明与最多一个主要操作。" icon="auto"><template #action>主要操作</template></EmptyState>
    <ConfirmDialog :open="dialogOpen" title="确认执行危险操作？" message="危险确认默认焦点位于取消，并明确说明后果。" confirm-text="确认删除" @close="dialogOpen = false" @confirm="dialogOpen = false" />
  </div>
</template>