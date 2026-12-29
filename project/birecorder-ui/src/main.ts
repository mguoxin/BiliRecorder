import { createApp } from 'vue'
import App from './App.vue'
import './styles/tokens.css'
import './styles/main.css'
import './styles/ui2.css'
import './styles/ui-unified.css'
import './styles/rooms-cards.css'
import './styles/sidebar-unified.css'

try {
  const stored = window.localStorage.getItem('birecorder.theme')
  const mode = stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'dark'
  const effective = mode === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode
  document.documentElement.dataset.theme = effective
  document.documentElement.style.colorScheme = effective
} catch {
  document.documentElement.dataset.theme = 'dark'
}

createApp(App).mount('#app')
