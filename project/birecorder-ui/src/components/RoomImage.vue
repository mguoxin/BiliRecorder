<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import type { RoomImageStatus } from '../types'

const props = withDefaults(defineProps<{
  src?: string | null
  status?: RoomImageStatus
  kind: 'cover' | 'avatar'
  alt: string
  fallbackText?: string
  fallbackColor?: string
}>(), {
  src: null,
  status: 'loading',
  fallbackText: '播',
  fallbackColor: '#D23A66',
})

type LoadState = 'idle' | 'loading' | 'ok' | 'error'
const blobUrl = ref('')
const loadState = ref<LoadState>('idle')
const errorText = ref('')
const imageBroken = ref(false)
const offline = ref(typeof navigator !== 'undefined' && navigator.onLine === false)
const retrying = ref(false)
let controller: AbortController | null = null
let requestSequence = 0

function revoke(): void {
  if (blobUrl.value) {
    URL.revokeObjectURL(blobUrl.value)
    blobUrl.value = ''
  }
}

function resetForSource(): void {
  requestSequence += 1
  controller?.abort()
  controller = null
  retrying.value = false
  imageBroken.value = false
  errorText.value = ''
  if (!props.src) {
    revoke()
    loadState.value = props.status === 'loading' ? 'loading' : 'error'
    errorText.value = props.status === 'missing'
      ? '暂无直播封面'
      : props.status === 'error'
        ? (props.kind === 'cover' ? '封面加载失败' : '头像加载失败')
        : props.kind === 'cover' ? '暂无直播封面' : '头像不可用'
    return
  }
  void loadImage(props.src)
}

async function loadImage(source: string): Promise<void> {
  const sequence = ++requestSequence
  controller?.abort()
  const active = new AbortController()
  controller = active
  // Keep an already loaded blob visible while refreshing so a transient
  // network failure never blanks a usable cached cover/avatar.
  if (!blobUrl.value) loadState.value = 'loading'
  errorText.value = ''
  try {
    const response = await fetch(source, {
      method: 'GET',
      credentials: 'same-origin',
      // Gateway image URLs are versioned (?v=hash), so reusing the browser
      // cache avoids re-downloading and decoding identical images on every
      // page switch; a cover/avatar change always produces a new URL.
      cache: 'force-cache',
      signal: active.signal,
    })
    if (!response.ok) throw Object.assign(new Error(`http-${response.status}`), { code: `HTTP_${response.status}` })
    const contentType = String(response.headers.get('content-type') || '').toLowerCase()
    const blob = await response.blob()
    if (!blob.size) throw Object.assign(new Error('empty'), { code: 'EMPTY_IMAGE' })
    if (contentType && !contentType.startsWith('image/')) throw Object.assign(new Error('content-type'), { code: 'INVALID_CONTENT_TYPE' })
    if (sequence !== requestSequence) return
    const nextUrl = URL.createObjectURL(blob)
    // Validate the decoded image before swapping, so corrupt payloads fall back cleanly.
    await new Promise<void>((resolve, reject) => {
      const probe = new Image()
      probe.onload = () => resolve()
      probe.onerror = () => reject(Object.assign(new Error('decode'), { code: 'DECODE_FAILED' }))
      probe.src = nextUrl
    }).catch((error) => {
      URL.revokeObjectURL(nextUrl)
      throw error
    })
    if (sequence !== requestSequence) {
      URL.revokeObjectURL(nextUrl)
      return
    }
    revoke()
    blobUrl.value = nextUrl
    loadState.value = 'ok'
    imageBroken.value = false
    errorText.value = ''
    offline.value = typeof navigator !== 'undefined' && navigator.onLine === false
  } catch (error) {
    if (active.signal.aborted || sequence !== requestSequence) return
    const code = (error as { code?: string })?.code || ''
    errorText.value = code.startsWith('HTTP_') ? `图片请求失败（${code.slice(5)}）` : '图片加载失败'
    if (blobUrl.value) {
      // Retain the last usable cached image; UI renders a clear stale notice.
      loadState.value = 'ok'
      imageBroken.value = false
    } else {
      loadState.value = 'error'
    }
  } finally {
    if (controller === active) controller = null
    retrying.value = false
  }
}

async function retry(): Promise<void> {
  if (!props.src || retrying.value) return
  retrying.value = true
  await loadImage(props.src)
}

function onImageError(): void {
  imageBroken.value = true
  revoke()
  loadState.value = 'error'
  errorText.value = props.kind === 'cover' ? '封面加载失败' : '头像加载失败'
}

function onOffline(): void {
  offline.value = true
}

function onOnline(): void {
  offline.value = false
  if (props.src && (loadState.value === 'error' || props.status === 'stale')) void loadImage(props.src)
}

onMounted(() => {
  window.addEventListener('offline', onOffline)
  window.addEventListener('online', onOnline)
})
onBeforeUnmount(() => {
  requestSequence += 1
  controller?.abort()
  window.removeEventListener('offline', onOffline)
  window.removeEventListener('online', onOnline)
  revoke()
})

function syncStatusWithoutSource(): void {
  if (props.src) return
  loadState.value = props.status === 'loading' ? 'loading' : 'error'
  errorText.value = props.status === 'missing'
    ? '暂无直播封面'
    : props.status === 'error' || props.status === 'unavailable'
      ? (props.kind === 'cover' ? '封面加载失败' : '头像加载失败')
      : props.kind === 'cover' ? '暂无直播封面' : '头像不可用'
}

watch(() => props.src, resetForSource, { immediate: true })
watch(() => props.status, syncStatusWithoutSource)

const loading = computed(() => loadState.value === 'loading' || (loadState.value === 'idle' && !props.src && props.status === 'loading'))
const failed = computed(() => imageBroken.value || (!blobUrl.value && loadState.value === 'error'))
const showImage = computed(() => Boolean(blobUrl.value) && !imageBroken.value)
const staleNotice = computed(() => {
  if (props.kind !== 'cover' || !showImage.value) return ''
  if (offline.value) return '网络暂时中断 · 显示缓存封面'
  if (props.status === 'stale') return '网络暂时中断 · 显示缓存封面'
  return ''
})
const avatarStale = computed(() => props.kind === 'avatar' && showImage.value && !offline.value && props.status === 'stale')
const placeholderTitle = computed(() => {
  if (props.status === 'missing' || loadState.value === 'error' && !props.src) return '暂无直播封面'
  if (props.status === 'unavailable') return '封面暂不可用'
  return '封面加载失败'
})
const placeholderHint = computed(() => {
  if (props.status === 'missing' || loadState.value === 'error' && !props.src) return '未开播时使用默认占位'
  return props.kind === 'cover' ? '不影响直播监控与录制' : '头像加载失败'
})
const canRetry = computed(() => Boolean(props.src) && failed.value && props.kind === 'cover')
const avatarAlert = computed(() => props.kind === 'avatar' && (imageBroken.value || (!showImage.value && Boolean(props.src)) || props.status === 'error' || props.status === 'stale'))
const visualState = computed(() => {
  if (loading.value) return 'loading'
  if (!showImage.value) return 'error'
  if (offline.value || props.status === 'stale') return 'stale'
  return 'ok'
})
</script>

<template>
  <div
    class="room-image"
    :class="[`room-image--${kind}`, `room-image--${visualState}`]"
    :data-image-kind="kind"
    :data-image-state="visualState"
    :aria-label="kind === 'avatar' ? `${alt} 头像` : `${alt} 直播封面`"
    :title="avatarAlert ? '头像加载失败，已显示昵称首字' : undefined"
  >
    <img
      v-if="showImage"
      class="room-image__img"
      :src="blobUrl"
      :alt="kind === 'avatar' ? `${alt} 头像` : `${alt} 直播间封面`"
      decoding="async"
      draggable="false"
      @error="onImageError"
    />
    <div v-else-if="loading" class="room-image__skeleton" aria-hidden="true">
      <span v-if="kind === 'cover'" class="room-image__loading-text">封面加载中…</span>
    </div>
    <div v-else-if="kind === 'cover'" class="room-image__placeholder">
      <AppIcon :name="status === 'error' || failed ? 'warning' : 'image'" :size="24" />
      <strong>{{ placeholderTitle }}</strong>
      <span>{{ placeholderHint }}</span>
      <button v-if="canRetry" class="room-image__retry" type="button" :disabled="retrying" @click.stop="retry">
        <AppIcon name="refresh" :size="12" :class="{ spinning: retrying }" />{{ retrying ? '重试中' : '重试' }}
      </button>
    </div>
    <div v-else class="room-image__avatar-fallback" :style="{ '--avatar-color': fallbackColor }">
      <span>{{ fallbackText }}</span>
      <em v-if="avatarAlert" class="room-image__avatar-alert" aria-hidden="true"><AppIcon name="warning" :size="10" /></em>
    </div>
    <span v-if="staleNotice" class="room-image__notice"><AppIcon name="offline" :size="12" />{{ staleNotice }}</span>
    <span v-if="avatarStale" class="room-image__notice room-image__notice--avatar" title="头像更新失败，显示缓存头像">缓存</span>
  </div>
</template>