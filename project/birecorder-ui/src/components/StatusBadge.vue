<script setup lang="ts">
defineProps<{
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'recording'
  dot?: boolean
}>()
</script>

<template>
  <span class="status-badge" :class="`status-badge--${tone ?? 'neutral'}`">
    <span v-if="dot" class="status-dot" aria-hidden="true" />
    <slot />
  </span>
</template>
