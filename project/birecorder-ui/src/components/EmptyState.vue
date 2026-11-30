<script setup lang="ts">
import AppIcon from './AppIcon.vue'

defineProps<{ title: string; description: string; icon?: string }>()
defineEmits<{ action: [] }>()
</script>

<template>
  <div class="empty-state">
    <span class="empty-state__icon"><AppIcon :name="icon ?? 'library'" :size="28" /></span>
    <h3>{{ title }}</h3>
    <p>{{ description }}</p>
    <button v-if="$slots.action" class="btn btn--secondary" type="button" @click="$emit('action')">
      <slot name="action" />
    </button>
    <slot />
  </div>
</template>
