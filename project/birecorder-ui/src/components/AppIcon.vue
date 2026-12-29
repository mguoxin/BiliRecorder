<script setup lang="ts">
const props = defineProps<{ name: string; size?: number }>()
const paths: Record<string, string[]> = {
  rooms: ['M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z', 'M8 21h8M12 17v4'],
  history: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5', 'M12 7v5l3 2'],
  library: ['M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z'],
  logs: ['M4 5h16v14H4z', 'M7 9l3 3-3 3M13 15h4'],
  settings: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', 'M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.09A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.57 15 1.7 1.7 0 0 0 3 14H3v-4h.09A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 8.97 4.6 1.7 1.7 0 0 0 10 3V3h4v.09a1.7 1.7 0 0 0 1.06 1.51 1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06a1.7 1.7 0 0 0-.34 1.88A1.7 1.7 0 0 0 21 10h.09v4H21a1.7 1.7 0 0 0-1.6 1Z'],
  sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', 'M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42'],
  moon: ['M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z'],
  system: ['M3 4h18v12H3z', 'M8 21h8M12 16v5'],
  plus: ['M12 5v14M5 12h14'],
  refresh: ['M20 7v5h-5', 'M4 17v-5h5', 'M6.1 8a7 7 0 0 1 11.6-2L20 8M4 16l2.3 2A7 7 0 0 0 18 16'],
  play: ['M8 5l11 7-11 7V5Z'],
  stop: ['M7 7h10v10H7z'],
  segment: ['M6 4v16M18 4v16', 'M9 12h6M9 10l-3 2 3 2M15 10l3 2-3 2'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'M16.2 16.2 21 21'],
  close: ['M6 6l12 12M18 6 6 18'],
  check: ['M5 12l4 4L19 6'],
  warning: ['M12 3 2.8 20h18.4L12 3Z', 'M12 9v4M12 17h.01'],
  trash: ['M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6'],
  edit: ['M4 20h4L19 9l-4-4L4 15v5Z', 'M13.5 6.5l4 4'],
  grid: ['M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
  list: ['M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01'],
  tray: ['M4 4h16v12H4z', 'M8 20h8M12 16v4', 'M9 9h6'],
  shield: ['M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z', 'M8.5 12l2.5 2.5 4.5-5'],
  cloud: ['M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 8.5 4.8 4.8 0 0 0 7 18Z'],
  record: ['M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z', 'M12 2v2M12 20v2M2 12h2M20 12h2'],
  file: ['M6 3h8l4 4v14H6z', 'M14 3v5h5M9 13h6M9 17h6'],
  folder: ['M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z'],
  download: ['M12 3v12M7 10l5 5 5-5', 'M4 20h16'],
  filter: ['M4 5h16l-6 7v6l-4 2v-8L4 5Z'],
  signal: ['M4 18v2M8 14v6M12 10v10M16 6v14M20 2v18'],
  info: ['M12 8h.01M12 11v5', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z'],
  external: ['M14 4h6v6M20 4l-9 9', 'M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6'],
  pause: ['M8 5v14M16 5v14'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 7v5l3 2'],
  minimize: ['M5 12h14'],
  maximize: ['M5 5h14v14H5z'],
  restore: ['M8 8h11v11H8z', 'M5 16V5h11'],
  more: ['M5 12h.01M12 12h.01M19 12h.01'],
  image: ['M4 5h16v14H4z', 'M8 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z', 'M4 16l5-4 4 3 3-2 4 3'],
  offline: ['M3 3l18 18', 'M8.5 8.5A6.5 6.5 0 0 0 6 13c0 7 3 7 3 7h7', 'M12 3a6 6 0 0 1 6 6'],
  dashboard: ['M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'],
  activity: ['M3 12h4l2-7 4 14 2-7h6'],
  auto: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z', 'M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z'],
  automation: ['M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M8 10l2.5 2L8 14M13 14h3'],
  stats: ['M4 20V10M10 20V4M16 20v-7M22 20H2'],
  bell: ['M6 9a6 6 0 0 1 12 0c0 7 3 7 3 7H3s3 0 3-7', 'M10 20a2 2 0 0 0 4 0'],
  backup: ['M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M12 7v6M9 10l3-3 3 3', 'M8 17h8'],
  collapse: ['M4 4h16v16H4z', 'M9 4v16M15 10l-2 2 2 2'],
}
const size = props.size ?? 18
</script>

<template>
  <svg
    class="app-icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-for="(path, index) in paths[name] ?? paths.info" :key="index" :d="path" />
  </svg>
</template>
