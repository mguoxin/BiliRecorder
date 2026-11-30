<script setup lang="ts">
import { nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { Room, RoomDraft } from '../types'
import { isMockMode } from '../api'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  open: boolean
  room: Room | null
  busy: boolean
  submitHandler: (draft: RoomDraft) => Promise<boolean>
}>()
const emit = defineEmits<{ close: []; saved: [] }>()
const nameInput = ref<HTMLInputElement | null>(null)
const error = ref('')
const form = reactive<RoomDraft>({ roomId: 0, title: '', anchor: '', autoRecord: false })

watch(
  () => [props.open, props.room],
  async () => {
    if (!props.open) return
    error.value = ''
    form.roomId = props.room?.roomId ?? 0
    form.title = props.room?.title ?? ''
    form.anchor = props.room?.anchor ?? ''
    form.autoRecord = props.room?.autoRecord ?? false
    await nextTick()
    nameInput.value?.focus()
  },
)

async function submit(): Promise<void> {
  error.value = ''
  if (!Number.isInteger(form.roomId) || form.roomId <= 0) {
    error.value = '请输入有效的正整数房间号。'
    return
  }
  if (isMockMode && !form.anchor.trim()) {
    error.value = '请输入主播名称。'
    return
  }
  if (isMockMode && !form.title.trim()) {
    error.value = '请输入直播间标题。'
    return
  }
  const success = await props.submitHandler({ ...form, title: form.title.trim(), anchor: form.anchor.trim() })
  if (success) emit('saved')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open && !props.busy) emit('close')
}
window.addEventListener('keydown', onKeydown)
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="dialog-backdrop" @mousedown.self="!busy && emit('close')">
      <form class="dialog dialog--form" role="dialog" aria-modal="true" aria-labelledby="room-form-title" novalidate @submit.prevent="submit">
        <header class="dialog__header">
          <div>
            <span class="section-eyebrow">ROOM PROFILE</span>
            <h2 id="room-form-title">{{ room ? '编辑直播间' : '添加直播间' }}</h2>
          </div>
          <button class="icon-button" type="button" aria-label="关闭" :disabled="busy" @click="emit('close')">
            <AppIcon name="close" />
          </button>
        </header>
        <p class="dialog__lead">{{ isMockMode ? '只保存展示与监控配置，不会读取账号或 Cookie。' : '输入房间号即可；主播名称和标题由官方核心在连接后提供。' }}</p>
        <label class="field">
          <span>房间号</span>
          <input v-model.number="form.roomId" class="input" type="number" min="1" step="1" placeholder="例如 10001001" />
        </label>
        <template v-if="isMockMode || room">
          <label class="field">
            <span>主播名称</span>
            <input ref="nameInput" v-model="form.anchor" class="input" maxlength="32" placeholder="用于卡片和文件名" :disabled="!isMockMode" />
          </label>
          <label class="field">
            <span>直播间标题</span>
            <input v-model="form.title" class="input" maxlength="80" placeholder="便于识别的直播标题" :disabled="!isMockMode" />
          </label>
        </template>
        <p v-else class="dialog__lead">添加后官方核心会监测房间；开播信息到达前显示“待检测”。</p>
        <label class="switch-row">
          <span>
            <strong>开播后自动录制</strong>
            <small>仅在监控开启时生效</small>
          </span>
          <input v-model="form.autoRecord" class="switch-input" type="checkbox" />
          <span class="switch-control" aria-hidden="true" />
        </label>
        <p v-if="error" class="form-error">{{ error }}</p>
        <footer class="dialog__actions">
          <button class="btn btn--secondary" type="button" :disabled="busy" @click="emit('close')">取消</button>
          <button class="btn btn--primary" type="submit" :disabled="busy">
            {{ busy ? '保存中…' : room ? '保存修改' : '添加直播间' }}
          </button>
        </footer>
      </form>
    </div>
  </Teleport>
</template>
