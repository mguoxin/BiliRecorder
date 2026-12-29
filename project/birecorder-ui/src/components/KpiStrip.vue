<script setup lang="ts">
import AppIcon from './AppIcon.vue'

interface KpiItem {
  label: string
  value: string
  hint?: string
  icon?: string
  tone?: 'default' | 'accent' | 'success' | 'warning' | 'danger' | 'info'
}

defineProps<{ items: KpiItem[]; label?: string }>()
</script>

<template>
  <section class="kpi-strip" :aria-label="label ?? '关键指标'">
    <article v-for="item in items" :key="item.label" class="kpi" :class="`kpi--${item.tone ?? 'default'}`">
      <span v-if="item.icon" class="kpi__icon"><AppIcon :name="item.icon" :size="16" /></span>
      <div class="kpi__body">
        <span class="kpi__label">{{ item.label }}</span>
        <strong class="kpi__value">{{ item.value }}</strong>
        <span v-if="item.hint" class="kpi__hint">{{ item.hint }}</span>
      </div>
    </article>
  </section>
</template>