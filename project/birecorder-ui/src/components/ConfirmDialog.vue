<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  open: boolean
  title: string
  message: string
  detail?: string
  confirmText?: string
  tone?: 'danger' | 'primary'
  busy?: boolean
}>()
const emit = defineEmits<{ close: []; confirm: [] }>()
const cancelButton = ref<HTMLButtonElement | null>(null)

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open && !props.busy) emit('close')
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      await nextTick()
      cancelButton.value?.focus()
    }
  },
)

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
window.addEventListener('keydown', onKeydown)
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="dialog-backdrop" @mousedown.self="!busy && emit('close')">
      <section
        class="dialog dialog--confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
      >
        <span class="dialog__symbol" :class="`dialog__symbol--${tone ?? 'danger'}`">
          <AppIcon :name="tone === 'primary' ? 'info' : 'warning'" :size="24" />
        </span>
        <div class="dialog__heading">
          <h2 id="confirm-dialog-title">{{ title }}</h2>
          <p id="confirm-dialog-message">{{ message }}</p>
        </div>
        <p v-if="detail" class="dialog__detail">{{ detail }}</p>
        <div class="dialog__actions">
          <button ref="cancelButton" class="btn btn--secondary" type="button" :disabled="busy" @click="emit('close')">
            取消
          </button>
          <button
            class="btn"
            :class="tone === 'primary' ? 'btn--primary' : 'btn--danger'"
            type="button"
            :disabled="busy"
            @click="emit('confirm')"
          >
            {{ busy ? '处理中…' : confirmText ?? '确认操作' }}
          </button>
        </div>
      </section>
    </div>
  </Teleport>
</template>
