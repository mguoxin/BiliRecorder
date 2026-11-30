<script setup lang="ts">
import AppIcon from './AppIcon.vue'

defineProps<{
  label: string
  value: string
  hint?: string
  icon?: string
  tone?: 'default' | 'accent' | 'success' | 'warning'
}>()
</script>

<template>
  <article class="metric-card" :class="`metric-card--${tone ?? 'default'}`">
    <div class="metric-card__top">
      <span>{{ label }}</span>
      <span v-if="icon" class="metric-card__icon"><AppIcon :name="icon" :size="17" /></span>
    </div>
    <strong class="metric-card__value">{{ value }}</strong>
    <span v-if="hint" class="metric-card__hint">{{ hint }}</span>
  </article>
</template>
