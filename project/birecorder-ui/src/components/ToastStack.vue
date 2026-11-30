<script setup lang="ts">
import type { ToastMessage } from '../composables/useAppState'
import AppIcon from './AppIcon.vue'

defineProps<{ toasts: ToastMessage[] }>()
defineEmits<{ dismiss: [id: number] }>()
</script>

<template>
  <Teleport to="body">
    <div class="toast-stack" aria-live="polite" aria-atomic="false">
      <article v-for="toast in toasts" :key="toast.id" class="toast" :class="`toast--${toast.type}`">
        <span class="toast__icon"><AppIcon :name="toast.type === 'success' ? 'check' : toast.type === 'error' ? 'warning' : 'info'" :size="18" /></span>
        <div class="toast__copy">
          <strong>{{ toast.title }}</strong>
          <p v-if="toast.message">{{ toast.message }}</p>
        </div>
        <button class="icon-button" type="button" aria-label="关闭通知" @click="$emit('dismiss', toast.id)">
          <AppIcon name="close" :size="16" />
        </button>
      </article>
    </div>
  </Teleport>
</template>
