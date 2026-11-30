import { inject, type InjectionKey } from 'vue'
import type { useAppState } from './useAppState'

export const appStateKey: InjectionKey<ReturnType<typeof useAppState>> = Symbol('appState')

export function useApp() {
  const state = inject(appStateKey)
  if (!state) throw new Error('useApp 必须在 App.vue 提供的应用状态中使用。')
  return state
}
