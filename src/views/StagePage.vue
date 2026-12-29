<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import JianpuRenderer from '@/components/JianpuRenderer.vue'
import BitmapRenderer from '@/components/BitmapRenderer.vue'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import {
  loadManifest,
  getSongDsl,
  songHasVector,
  songHasBitmap,
  getSongBitmapUrls,
} from '@/jianpu/scoreStore.js'
import { DEFAULT_SITE_CONFIG, loadSiteConfig } from '@/config/siteConfig.js'
import { useUserPrefs } from '@/config/userPrefs.js'
import {
  markAsStageWindow,
  usePresenterChannel,
} from '@/presenter/presenterChannel.js'

// Immediately lock this browser window as the controlled Stage window
markAsStageWindow()

const baseUrl = import.meta.env.BASE_URL
const { userPrefs, initUserPrefs } = useUserPrefs()
const {
  presenterState,
  initStageChannel,
  notifyStageFullscreenChange,
  sendStageCommand,
  exitStageWindow,
} = usePresenterChannel()

const siteConfig = ref(DEFAULT_SITE_CONFIG)
const manifest = ref(null)
const loading = ref(false)
const error = ref('')
const dsl = ref('')
const bitmapUrls = ref([])
const activeRenderKind = ref('vector') // 'vector' | 'bitmap'
const isFullscreen = ref(false)
const cursorHidden = ref(false)

let loadSeq = 0
let cursorTimer = null
let wheelDebounceTimer = null
let touchStartX = 0
let touchStartY = 0
let loadedSongKey = ''

const theme = computed(() => userPrefs.theme)
const fontScale = computed(() => userPrefs.fontScale)
const showChords = computed(() => userPrefs.showChords)
const preferredFormat = computed(() => userPrefs.preferredFormat)
const bitmapInvertInDark = computed(() => userPrefs.bitmapInvertInDark)

const currentSong = computed(() => {
  if (!manifest.value || !presenterState.songId) return null
  return manifest.value.songs.find((s) => s.id === presenterState.songId) || null
})

const isBitmapView = computed(() => activeRenderKind.value === 'bitmap')

function isFullscreenActive() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement)
}

function onFullscreenChange() {
  isFullscreen.value = isFullscreenActive()
  notifyStageFullscreenChange(isFullscreen.value)
}

function bumpCursorActivity() {
  cursorHidden.value = false
  clearTimeout(cursorTimer)
  cursorTimer = setTimeout(() => {
    if (
      presenterState.stageView === 'slide' ||
      presenterState.stageView === 'blackout' ||
      isFullscreen.value
    ) {
      cursorHidden.value = true
    }
  }, 2200)
}

function onStageClick(e) {
  if (e.button !== 0) return
  if (loading.value) return
  sendStageCommand('next')
}

function onStageWheel(e) {
  if (loading.value) return
  if (Math.abs(e.deltaY) < 8) return
  e.preventDefault()
  if (wheelDebounceTimer) return
  if (e.deltaY > 0) sendStageCommand('next')
  else sendStageCommand('prev')
  wheelDebounceTimer = setTimeout(() => {
    wheelDebounceTimer = null
  }, 240)
}

function onStageTouchStart(e) {
  touchStartX = e.touches[0].clientX
  touchStartY = e.touches[0].clientY
}

function onStageTouchEnd(e) {
  const dx = e.changedTouches[0].clientX - touchStartX
  const dy = e.changedTouches[0].clientY - touchStartY
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50) {
    if (dx < 0) sendStageCommand('next')
    else sendStageCommand('prev')
  }
}

function onKeydown(e) {
  if (e.key === 'F11') {
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    if (isFullscreenActive()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen
      if (exit) exit.call(document).catch?.(() => {})
    } else {
      exitStageWindow()
    }
    return
  }
  if (
    e.key === 'ArrowRight' ||
    e.key === 'ArrowDown' ||
    e.key === 'PageDown' ||
    e.key === ' ' ||
    e.key === 'Enter'
  ) {
    e.preventDefault()
    sendStageCommand('next')
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
    e.preventDefault()
    sendStageCommand('prev')
  } else if (e.key.toLowerCase() === 'b') {
    e.preventDefault()
    sendStageCommand('blackout')
  } else if (e.key === 'Backspace' || e.key === 'Home' || e.key === 'End') {
    e.preventDefault()
  }
}

async function loadActiveSong(force = false) {
  const targetId = presenterState.songId
  if (!targetId) {
    dsl.value = ''
    bitmapUrls.value = []
    loadedSongKey = ''
    loading.value = false
    error.value = ''
    return
  }

  const nextKey = `${targetId}:${preferredFormat.value}`
  if (!force && nextKey === loadedSongKey && (dsl.value || bitmapUrls.value.length)) {
    return
  }

  const seq = ++loadSeq
  loading.value = true
  error.value = ''

  try {
    if (!manifest.value) {
      manifest.value = await loadManifest(baseUrl)
    }
    if (seq !== loadSeq) return
    const meta = manifest.value.songs.find((s) => s.id === targetId) || null
    if (!meta) throw new Error(`未找到歌谱 #${targetId}`)

    document.title = `${meta.displayNo}. ${meta.title} · 演示屏`

    const hasVec = songHasVector(meta)
    const hasBmp = songHasBitmap(meta)
    bitmapUrls.value = hasBmp ? getSongBitmapUrls(meta, baseUrl) : []

    let targetKind = 'vector'
    if (hasVec && hasBmp) {
      targetKind = preferredFormat.value
    } else if (hasBmp) {
      targetKind = 'bitmap'
    }
    activeRenderKind.value = targetKind

    if (targetKind === 'bitmap') {
      dsl.value = ''
    } else {
      const nextDsl = await getSongDsl(meta.id, meta.bookId, 'projection', baseUrl, {
        autoCache: userPrefs.autoCacheVector,
      })
      if (seq !== loadSeq) return
      dsl.value = nextDsl
    }
    loadedSongKey = nextKey
  } catch (e) {
    if (seq !== loadSeq) return
    error.value = e.message || '加载失败'
  } finally {
    if (seq === loadSeq) {
      loading.value = false
    }
  }
}

watch(
  () => [presenterState.songId, preferredFormat.value],
  () => {
    loadActiveSong()
  }
)

watch(
  () => presenterState.stageView,
  (view) => {
    if (view === 'blackout') {
      document.title = `${siteConfig.value.siteTitle} · 演示屏`
    } else if (currentSong.value) {
      document.title = `${currentSong.value.displayNo}. ${currentSong.value.title} · 演示屏`
    }
    bumpCursorActivity()
  }
)

onMounted(async () => {
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('mousemove', bumpCursorActivity, { passive: true })

  isFullscreen.value = isFullscreenActive()
  bumpCursorActivity()

  const cfg = await loadSiteConfig(baseUrl)
  siteConfig.value = cfg
  initUserPrefs(cfg)
  document.title = `${cfg.siteTitle} · 演示屏`

  // Connect to presenter channel AFTER prefs are initialized so initial sync renders cleanly
  initStageChannel()
  manifest.value = await loadManifest(baseUrl).catch(() => null)
  if (presenterState.songId) {
    await loadActiveSong(true)
  }
})

onBeforeUnmount(() => {
  clearTimeout(cursorTimer)
  clearTimeout(wheelDebounceTimer)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('mousemove', bumpCursorActivity)
})
</script>

<template>
  <div
    class="stage-root"
    :class="[
      `stage-view-${presenterState.stageView}`,
      `theme-${theme}`,
      { 'cursor-hidden': cursorHidden },
    ]"
    @contextmenu.prevent
    @click="onStageClick"
    @wheel="onStageWheel"
    @touchstart.passive="onStageTouchStart"
    @touchend="onStageTouchEnd"
  >
    <!-- 1. Pure Blackout Screen (Idle, Before Page 1, After Last Page, or Manual Blackout) -->
    <div
      v-if="presenterState.stageView !== 'slide'"
      class="stage-blackout"
      aria-label="纯黑屏"
    />

    <!-- 2. Pure Controlled Projection Slide -->
    <main v-else class="stage-slide-canvas">
      <div v-if="loading" class="stage-state">
        <LoadingSpinner />
      </div>

      <div v-else-if="error" class="stage-blackout" />

      <div v-else class="stage-slide-wrap">
        <BitmapRenderer
          v-if="isBitmapView && bitmapUrls.length"
          :pages="bitmapUrls"
          :song-title="currentSong?.title || ''"
          :page-index="Math.max(0, presenterState.currentPage - 1)"
          :font-scale="fontScale"
          :theme="theme"
          :invert-in-dark="bitmapInvertInDark"
          :fit-viewport="true"
        />
        <JianpuRenderer
          v-else-if="dsl"
          :dsl="dsl"
          :song-id="presenterState.songId"
          mode="projection"
          :page-index="Math.max(0, presenterState.currentPage - 1)"
          :show-chords="showChords"
          :projection-show-chords="showChords"
          :transpose="0"
          :font-scale="fontScale"
          :active-verse="0"
          :theme="theme"
          :fit-viewport="true"
        />
      </div>
    </main>
  </div>
</template>

<style scoped>
.stage-root {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  background: #000000;
}

.stage-root.cursor-hidden {
  cursor: none;
}

/* 1. Pure Blackout */
.stage-blackout {
  position: fixed;
  inset: 0;
  background: #000000;
}

/* 2. Pure Controlled Projection Canvas */
.stage-slide-canvas {
  position: fixed;
  inset: 0;
  background: var(--score-bg, #000000);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 14px;
}

.stage-state {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}

.stage-slide-wrap {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
