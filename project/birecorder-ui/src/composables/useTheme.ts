import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ThemeMode } from '../types'

const themeModes: ThemeMode[] = ['system', 'light', 'dark']
const media = window.matchMedia('(prefers-color-scheme: dark)')

function readStoredMode(): ThemeMode {
  try {
    const stored = window.localStorage.getItem('birecorder.theme')
    return themeModes.includes(stored as ThemeMode) ? (stored as ThemeMode) : 'dark'
  } catch {
    return 'dark'
  }
}

const mode = ref<ThemeMode>(readStoredMode())
const systemDark = ref(media.matches)
const effectiveMode = computed<'light' | 'dark'>(() =>
  mode.value === 'system' ? (systemDark.value ? 'dark' : 'light') : mode.value,
)

function apply(): void {
  document.documentElement.dataset.theme = effectiveMode.value
  document.documentElement.style.colorScheme = effectiveMode.value
  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  themeMeta?.setAttribute('content', effectiveMode.value === 'dark' ? '#071426' : '#EEF4FB')
}

function onSystemThemeChange(event: MediaQueryListEvent): void {
  systemDark.value = event.matches
}

watch(mode, (value) => {
  try {
    window.localStorage.setItem('birecorder.theme', value)
  } catch {
    // 隐私模式禁用存储时仍允许当前会话切换主题。
  }
})

watch(effectiveMode, apply)

export function useTheme() {
  onMounted(() => {
    media.addEventListener('change', onSystemThemeChange)
    apply()
  })

  onBeforeUnmount(() => media.removeEventListener('change', onSystemThemeChange))

  return {
    mode,
    effectiveMode,
    setMode(value: ThemeMode) {
      if (themeModes.includes(value)) mode.value = value
    },
  }
}
