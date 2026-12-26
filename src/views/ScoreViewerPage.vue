<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import JianpuRenderer from '@/components/JianpuRenderer.vue'
import BitmapRenderer from '@/components/BitmapRenderer.vue'
import PagePreviewBar from '@/components/PagePreviewBar.vue'
import FullscreenButton from '@/components/FullscreenButton.vue'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import {
  loadManifest,
  getSongDsl,
  songHasVector,
  songHasBitmap,
  getSongBitmapUrls,
} from '@/jianpu/scoreStore.js'
import { transposeKey } from '@/jianpu/transpose.js'
import { DEFAULT_SITE_CONFIG, loadSiteConfig, VALID_MODES } from '@/config/siteConfig.js'
import { useUserPrefs } from '@/config/userPrefs.js'

const TUNE_SUFFIX_RE = /[（(](第[一二三四五六七八九十\d]+调|副调|另调)[）)]$/
const CN_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const MODE_LABELS = {
  regular: '常规',
  big: '大字',
  projection: '投影',
}

function getTuneLabel(song, index, total) {
  const m = String(song?.title || '').match(TUNE_SUFFIX_RE)
  if (m) return m[1]
  if (total <= 1) return ''
  return `第${CN_NUMS[index] || index + 1}调`
}

const route = useRoute()
const router = useRouter()
const baseUrl = import.meta.env.BASE_URL
const { userPrefs, initUserPrefs, updateUserPrefs } = useUserPrefs()

const siteConfig = ref(DEFAULT_SITE_CONFIG)
const prefsReady = ref(false)

const loading = ref(true)
const error = ref('')
const manifest = ref(null)
const dsl = ref('')
const bitmapUrls = ref([])
const activeRenderKind = ref('vector') // 'vector' | 'bitmap'

// Pagination & rendered SVG/bitmap pages (1-based currentPage)
const totalPages = ref(1)
const currentPage = ref(1)
const renderedPages = ref([])
const rendererRef = ref(null)
const bitmapRendererRef = ref(null)

// Optional one-off mode override from route query (e.g. list quick-project button)
const queryModeOverride = ref(
  VALID_MODES.includes(String(route.query.mode)) ? String(route.query.mode) : null
)

// Global browser-persisted settings (locked in projection mode; editable on main page)
const enabledModes = computed(() => siteConfig.value.toc.enabledModes)
const mode = computed(() => {
  const candidate = queryModeOverride.value || userPrefs.openMode
  return enabledModes.value.includes(candidate) ? candidate : enabledModes.value[0]
})
const theme = computed(() => userPrefs.theme)
const showChords = computed(() => userPrefs.showChords)
const fontScale = computed(() => userPrefs.fontScale)
const preferredHybridKind = computed(() => userPrefs.preferredFormat)
const bitmapInvertInDark = computed(() => userPrefs.bitmapInvertInDark)

// Song-specific reading helpers (reset per song; unavailable in projection mode)
const transpose = ref(0)
const activeVerse = ref(0)

// Quick song-number jump popup
const jumpOpen = ref(false)
const jumpQuery = ref('')
const jumpInputRef = ref(null)

// Projection PPT-style blackout screen state & reading preview bar
const previewVisible = ref(false)
const endBlackout = ref(false)

let previewHideTimer = null
let wheelDebounceTimer = null
let touchStartX = 0
let touchStartY = 0
let loadSeq = 0

const songId = computed(() => Number(route.params.id))

const currentSong = computed(() => {
  if (!manifest.value) return null
  return manifest.value.songs.find((s) => s.id === songId.value) || null
})

const currentBook = computed(() => {
  if (!manifest.value || !currentSong.value) return null
  return manifest.value.books.find((b) => b.id === currentSong.value.bookId) || null
})

const bookSongs = computed(() => {
  if (!manifest.value || !currentSong.value) return []
  return manifest.value.songs.filter((s) => s.bookId === currentSong.value.bookId)
})

const currentBookIdx = computed(() =>
  bookSongs.value.findIndex((s) => s.id === songId.value)
)

const prevSong = computed(() =>
  currentBookIdx.value > 0 ? bookSongs.value[currentBookIdx.value - 1] : null
)
const nextSong = computed(() =>
  currentBookIdx.value >= 0 && currentBookIdx.value < bookSongs.value.length - 1
    ? bookSongs.value[currentBookIdx.value + 1]
    : null
)

// Sibling tunes sharing the same displayNo in the current book (e.g. 第一调 / 第二调)
const sameNoVariants = computed(() => {
  if (!currentSong.value) return []
  const dno = currentSong.value.displayNo
  const matches = bookSongs.value.filter((s) => s.displayNo === dno)
  if (matches.length <= 1) return matches
  return [...matches].sort((a, b) => {
    const aSuffixed = TUNE_SUFFIX_RE.test(a.title) ? 1 : 0
    const bSuffixed = TUNE_SUFFIX_RE.test(b.title) ? 1 : 0
    if (aSuffixed !== bSuffixed) return aSuffixed - bSuffixed
    return a.id - b.id
  })
})

const jumpMatches = computed(() => {
  const q = jumpQuery.value.trim().toLowerCase()
  if (!q) return []
  const list = bookSongs.value
  const exactNo = list.filter(
    (s) => s.displayNo.toLowerCase() === q || (!s.isShort && String(s.no) === q)
  )
  if (exactNo.length) return exactNo.slice(0, 6)
  return list
    .filter(
      (s) =>
        s.displayNo.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.initial.toLowerCase() === q
    )
    .slice(0, 6)
})

const displayKey = computed(() => {
  if (!currentSong.value?.key) return ''
  return transposeKey(currentSong.value.key, transpose.value)
})

const isProjection = computed(() => mode.value === 'projection')
const currentHasVector = computed(() => songHasVector(currentSong.value))
const currentHasBitmap = computed(() => songHasBitmap(currentSong.value))
const canSwitchFormat = computed(() => currentHasVector.value && currentHasBitmap.value)
const isBitmapView = computed(() => activeRenderKind.value === 'bitmap')

function setMode(nextMode) {
  if (isProjection.value) return
  if (!enabledModes.value.includes(nextMode)) return
  if (mode.value === nextMode) return
  queryModeOverride.value = null
  updateUserPrefs({ openMode: nextMode })
  endBlackout.value = false
  if (nextMode === 'projection') {
    previewVisible.value = false
    transpose.value = 0
    activeVerse.value = 0
  }
}

function setTheme(nextTheme) {
  if (isProjection.value) return
  updateUserPrefs({ theme: nextTheme })
}

function toggleShowChords() {
  if (isProjection.value) return
  updateUserPrefs({ showChords: !showChords.value })
}

function toggleBitmapInvert() {
  if (isProjection.value) return
  updateUserPrefs({ bitmapInvertInDark: !bitmapInvertInDark.value })
}

function resetFontScale() {
  if (isProjection.value) return
  updateUserPrefs({ fontScale: siteConfig.value.viewer.defaultFontScale })
}

async function loadCurrentSong() {
  const seq = ++loadSeq
  loading.value = true
  error.value = ''
  endBlackout.value = false
  try {
    if (!manifest.value) {
      manifest.value = await loadManifest(baseUrl)
    }
    if (seq !== loadSeq) return
    const meta = currentSong.value
    if (!meta) throw new Error(`未找到歌谱 #${songId.value}`)
    document.title = `${meta.displayNo}. ${meta.title} - ${siteConfig.value.siteTitle}`

    const hasVec = songHasVector(meta)
    const hasBmp = songHasBitmap(meta)
    bitmapUrls.value = hasBmp ? getSongBitmapUrls(meta, baseUrl) : []

    let targetKind = 'vector'
    if (hasVec && hasBmp) {
      targetKind = preferredHybridKind.value
    } else if (hasBmp) {
      targetKind = 'bitmap'
    }
    activeRenderKind.value = targetKind

    if (targetKind === 'bitmap') {
      // Strictly on-demand: skip fetching vector JSON bundles for bitmap-only songs
      dsl.value = ''
      currentPage.value = 1
      totalPages.value = Math.max(1, bitmapUrls.value.length)
      renderedPages.value = bitmapUrls.value.map((url, idx) => ({
        kind: 'bitmap',
        url,
        loaded: false,
        pageNum: idx + 1,
      }))
      activeVerse.value = 0
    } else {
      const nextDsl = await getSongDsl(meta.id, meta.bookId, mode.value, baseUrl)
      if (seq !== loadSeq) return
      dsl.value = nextDsl
      currentPage.value = 1
      activeVerse.value = 0
    }
  } catch (e) {
    if (seq !== loadSeq) return
    error.value = e.message || '加载失败'
  } finally {
    if (seq === loadSeq) {
      loading.value = false
    }
  }
}

async function switchRenderKind(kind) {
  if (isProjection.value) return
  if (!canSwitchFormat.value || activeRenderKind.value === kind) return
  updateUserPrefs({ preferredFormat: kind })
  activeRenderKind.value = kind
  currentPage.value = 1
  if (kind === 'vector' && !dsl.value && currentSong.value) {
    await loadCurrentSong()
  } else if (kind === 'bitmap') {
    totalPages.value = Math.max(1, bitmapUrls.value.length)
  }
}

function onBitmapReady(info) {
  renderedPages.value = info.pages || []
  totalPages.value = Math.max(1, info.totalPages || 1)
  if (currentPage.value > totalPages.value) {
    currentPage.value = 1
  }
}

watch(
  () => route.query.mode,
  (qMode) => {
    queryModeOverride.value = VALID_MODES.includes(String(qMode)) ? String(qMode) : null
  }
)

watch([songId, mode], () => {
  if (!prefsReady.value) return
  loadCurrentSong()
})

function onParsed(info) {
  totalPages.value = info.totalPages || 1
  if (currentPage.value > totalPages.value) {
    currentPage.value = 1
  }
}

function onRendered(info) {
  renderedPages.value = info.pages || []
  totalPages.value = info.totalPages || 1
}

function goBack() {
  endBlackout.value = false
  router.push({ name: 'toc' })
}

function goSong(song) {
  if (!song) return
  transpose.value = 0
  endBlackout.value = false
  router.push({
    name: 'score',
    params: { id: song.id },
    query: queryModeOverride.value ? { mode: queryModeOverride.value } : undefined,
  })
}

function goPrevPage() {
  if (isProjection.value && endBlackout.value) {
    endBlackout.value = false
    return
  }
  if (currentPage.value <= 1) {
    if (isProjection.value) goBack()
    return
  }
  currentPage.value--
}

function goNextPage() {
  if (isProjection.value && endBlackout.value) {
    goBack()
    return
  }
  if (currentPage.value >= totalPages.value) {
    if (isProjection.value) {
      endBlackout.value = true
    }
    return
  }
  currentPage.value++
}

function jumpToPage(pageNum) {
  const clamped = Math.max(1, Math.min(totalPages.value, pageNum))
  currentPage.value = clamped
  endBlackout.value = false
  if (!isProjection.value) {
    if (isBitmapView.value) {
      bitmapRendererRef.value?.scrollToPage(clamped)
    } else {
      rendererRef.value?.scrollToPage(clamped)
    }
  }
}

function onPreviewNavigate(pageNum) {
  jumpToPage(pageNum)
  previewVisible.value = false
}

function startPreviewHideTimer() {
  clearTimeout(previewHideTimer)
  previewHideTimer = setTimeout(() => {
    previewVisible.value = false
  }, 600)
}

function cancelPreviewHideTimer() {
  clearTimeout(previewHideTimer)
}

function shiftTranspose(delta) {
  if (isProjection.value) return
  transpose.value = Math.max(-6, Math.min(6, transpose.value + delta))
}

function changeZoom(delta) {
  if (isProjection.value) return
  updateUserPrefs({ fontScale: Number((fontScale.value + delta).toFixed(2)) })
}

function openQuickJump() {
  jumpOpen.value = true
  jumpQuery.value = ''
  nextTick(() => {
    jumpInputRef.value?.focus()
  })
}

function closeQuickJump() {
  jumpOpen.value = false
  jumpQuery.value = ''
}

function submitQuickJump() {
  const q = jumpQuery.value.trim().toLowerCase()
  if (!q) {
    closeQuickJump()
    return
  }
  const matches = jumpMatches.value
  if (!matches.length) {
    closeQuickJump()
    return
  }
  // If an exact song number has multiple tunes, keep the modal open so user picks a tune
  const exactNo = matches.filter(
    (s) => s.displayNo.toLowerCase() === q || (!s.isShort && String(s.no) === q)
  )
  if (exactNo.length > 1) {
    return
  }
  const target = exactNo[0] || matches[0]
  closeQuickJump()
  goSong(target)
}

function selectJumpMatch(song) {
  closeQuickJump()
  goSong(song)
}

function onStageClick(e) {
  if (!isProjection.value || loading.value || error.value) return
  if (e.target.closest('.quick-jump-modal') || e.target.closest('.projection-back-btn')) {
    return
  }
  goNextPage()
}

function onWheelWindow(e) {
  if (!isProjection.value || loading.value) return
  if (e.target.closest('.quick-jump-modal')) {
    return
  }
  e.preventDefault()
  if (wheelDebounceTimer) return

  if (e.deltaY > 0) {
    goNextPage()
  } else if (e.deltaY < 0) {
    goPrevPage()
  }

  wheelDebounceTimer = setTimeout(() => {
    wheelDebounceTimer = null
  }, 280)
}

function onTouchStart(e) {
  if (!isProjection.value) return
  touchStartX = e.touches[0].clientX
  touchStartY = e.touches[0].clientY
}

function onTouchEnd(e) {
  if (!isProjection.value) return
  const dx = e.changedTouches[0].clientX - touchStartX
  const dy = e.changedTouches[0].clientY - touchStartY
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50) {
    if (dx < 0) goNextPage()
    else goPrevPage()
  }
}

function onMouseMove(e) {
  if (isProjection.value) return
  if (window.innerWidth >= 800 && !loading.value && totalPages.value > 1 && e.clientX <= 28) {
    cancelPreviewHideTimer()
    previewVisible.value = true
  }
}

function onKeydown(e) {
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
    if (e.key === 'Escape' && jumpOpen.value) {
      closeQuickJump()
    }
    return
  }

  if (e.key === 'Escape') {
    if (jumpOpen.value) {
      closeQuickJump()
    } else {
      goBack()
    }
    return
  }

  if (isProjection.value) {
    if (
      e.key === 'ArrowRight' ||
      e.key === 'ArrowDown' ||
      e.key === 'PageDown' ||
      e.key === ' ' ||
      e.key === 'Enter'
    ) {
      e.preventDefault()
      goNextPage()
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault()
      goPrevPage()
      return
    }
    // Projection mode is strictly locked: disallow all config shortcuts
    return
  }

  if (e.key === '1') {
    setMode('regular')
  } else if (e.key === '2') {
    setMode('big')
  } else if (e.key === '3') {
    setMode('projection')
  } else if (e.key === '[') {
    shiftTranspose(-1)
  } else if (e.key === ']') {
    shiftTranspose(1)
  } else if (e.key === '0') {
    transpose.value = 0
  } else if (e.key === '-' || e.key === '_') {
    changeZoom(-0.1)
  } else if (e.key === '=' || e.key === '+') {
    changeZoom(0.1)
  } else if (e.key.toLowerCase() === 'c' && currentSong.value?.hasChords) {
    toggleShowChords()
  } else if (e.key.toLowerCase() === 'g') {
    e.preventDefault()
    openQuickJump()
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('wheel', onWheelWindow, { passive: false })
  window.addEventListener('touchstart', onTouchStart, { passive: true })
  window.addEventListener('touchend', onTouchEnd)

  const cfg = await loadSiteConfig(baseUrl)
  siteConfig.value = cfg
  initUserPrefs(cfg)
  prefsReady.value = true
  await loadCurrentSong()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('mousemove', onMouseMove)
  window.removeEventListener('wheel', onWheelWindow)
  window.removeEventListener('touchstart', onTouchStart)
  window.removeEventListener('touchend', onTouchEnd)
  clearTimeout(previewHideTimer)
  clearTimeout(wheelDebounceTimer)
})
</script>

<template>
  <div
    class="score-viewer"
    :class="[`theme-${theme}`, `mode-${mode}`]"
    @click="onStageClick"
  >
    <header
      v-if="!isProjection"
      class="viewer-bar"
      @click.stop
    >
      <div class="bar-left">
        <button class="pill-btn" @click="goBack" title="返回目录 (Esc)">← 目录</button>
        <div v-if="currentSong" class="song-heading">
          <button
            type="button"
            class="badge-no"
            @click="openQuickJump"
            title="点击或按 G 快速跳号"
          >
            {{ currentSong.displayNo }}
          </button>
          <span class="heading-title">{{ currentSong.title }}</span>
          <span v-if="currentBook" class="heading-book">{{ currentBook.shortName }}</span>
        </div>
      </div>

      <div class="bar-controls">
        <div
          v-if="sameNoVariants.length > 1"
          class="seg-group"
          title="切换该诗歌的不同曲调"
        >
          <button
            v-for="(variant, idx) in sameNoVariants"
            :key="variant.id"
            :class="['seg-btn', { active: variant.id === songId }]"
            @click="goSong(variant)"
          >
            {{ getTuneLabel(variant, idx, sameNoVariants.length) }}
          </button>
        </div>

        <div v-if="canSwitchFormat" class="seg-group" title="切换矢量简谱 / 扫描位图">
          <button
            :class="['seg-btn', { active: !isBitmapView }]"
            @click="switchRenderKind('vector')"
          >
            矢量
          </button>
          <button
            :class="['seg-btn', { active: isBitmapView }]"
            @click="switchRenderKind('bitmap')"
          >
            位图
          </button>
        </div>

        <div v-if="isBitmapView" class="seg-group" title="切换阅读 / 全屏投影">
          <button
            :class="['seg-btn', { active: !isProjection }]"
            @click="setMode(enabledModes.includes('regular') ? 'regular' : enabledModes[0])"
          >
            阅读
          </button>
          <button
            v-if="enabledModes.includes('projection')"
            :class="['seg-btn', { active: isProjection }]"
            @click="setMode('projection')"
          >
            投影
          </button>
        </div>

        <div v-else-if="enabledModes.length > 1" class="seg-group" title="快捷键 1 / 2 / 3 切换模式">
          <button
            v-for="m in enabledModes"
            :key="m"
            :class="['seg-btn', { active: mode === m }]"
            @click="setMode(m)"
          >
            {{ MODE_LABELS[m] }}
          </button>
        </div>

        <button
          v-if="!isBitmapView && !isProjection && currentSong?.hasChords"
          :class="['pill-btn', { active: showChords }]"
          @click="toggleShowChords"
          title="切换和弦显示 (C)"
        >
          和弦 {{ showChords ? '开' : '关' }}
        </button>

        <div v-if="!isBitmapView" class="seg-group" title="移调 ([ / ]，按 0 或点击调号复位)">
          <button class="seg-btn" @click="shiftTranspose(-1)">♭</button>
          <span class="seg-val" @click="transpose = 0" title="点击复位原调">
            {{ displayKey ? `1=${displayKey}` : (transpose === 0 ? '原调' : `${transpose > 0 ? '+' : ''}${transpose}`) }}
          </span>
          <button class="seg-btn" @click="shiftTranspose(1)">♯</button>
        </div>

        <div class="seg-group" title="缩放 (- / +，点击百分比复位)">
          <button class="seg-btn" @click="changeZoom(-0.1)">A-</button>
          <span class="seg-val" @click="resetFontScale" title="点击恢复 100%">{{ Math.round(fontScale * 100) }}%</span>
          <button class="seg-btn" @click="changeZoom(0.1)">A+</button>
        </div>

        <button
          v-if="isBitmapView && (theme === 'dark' || theme === 'projection')"
          :class="['pill-btn', { active: bitmapInvertInDark }]"
          @click="toggleBitmapInvert"
          title="深色模式下切换位图智能反色或原图"
        >
          {{ bitmapInvertInDark ? '暗色反色' : '原图显示' }}
        </button>

        <select
          v-if="!isBitmapView && currentSong && currentSong.verses > 1 && !isProjection"
          v-model.number="activeVerse"
          class="verse-select"
          title="高亮指定段歌词"
        >
          <option :value="0">全部段</option>
          <option v-for="v in currentSong.verses" :key="v" :value="v">第 {{ v }} 段</option>
        </select>

        <div class="seg-group">
          <button :class="['seg-btn', { active: theme === 'light' }]" @click="setTheme('light')">白</button>
          <button :class="['seg-btn', { active: theme === 'sepia' }]" @click="setTheme('sepia')">纸</button>
          <button :class="['seg-btn', { active: theme === 'dark' }]" @click="setTheme('dark')">夜</button>
          <button :class="['seg-btn', { active: theme === 'projection' }]" @click="setTheme('projection')">幕</button>
        </div>
      </div>
    </header>

    <!-- Subtle top-left back arrow button in projection mode -->
    <button
      v-if="isProjection && !endBlackout"
      type="button"
      class="projection-back-btn"
      @click.stop="goBack"
      title="返回目录 (Esc)"
      aria-label="返回目录"
    >
      <svg
        class="projection-back-icon"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M19.5 12H5.5" />
        <path d="M11.5 6L5.5 12l6 6" />
      </svg>
    </button>

    <main class="viewer-body" :class="{ 'projection-stage': isProjection }">
      <div v-if="loading" class="state-box">
        <LoadingSpinner>正在加载矢量歌谱...</LoadingSpinner>
      </div>

      <div v-else-if="error" class="state-box">
        <p class="error-text">{{ error }}</p>
        <button class="pill-btn active" @click="goBack">返回目录</button>
      </div>

      <template v-else>
        <BitmapRenderer
          v-if="isBitmapView"
          ref="bitmapRendererRef"
          :pages="bitmapUrls"
          :song-title="currentSong?.title || ''"
          :page-index="isProjection ? currentPage - 1 : -1"
          :font-scale="fontScale"
          :theme="theme"
          :invert-in-dark="bitmapInvertInDark"
          :fit-viewport="isProjection"
          @ready="onBitmapReady"
        />

        <JianpuRenderer
          v-else
          ref="rendererRef"
          :dsl="dsl"
          :song-id="songId"
          :mode="mode"
          :page-index="isProjection ? currentPage - 1 : -1"
          :show-chords="showChords"
          :projection-show-chords="showChords"
          :preset-overrides="siteConfig.renderer.presets"
          :transpose="transpose"
          :font-scale="fontScale"
          :active-verse="activeVerse"
          :theme="theme"
          :fit-viewport="isProjection"
          @parsed="onParsed"
          @rendered="onRendered"
        />

        <footer v-if="!isProjection" class="song-nav-footer">
          <button class="pill-btn" :disabled="!prevSong" @click="goSong(prevSong)">
            ← {{ prevSong ? `${prevSong.displayNo}. ${prevSong.title}` : '已是第一首' }}
          </button>
          <button class="pill-btn" @click="openQuickJump" title="快捷键 G">
            快速跳号
          </button>
          <button class="pill-btn" :disabled="!nextSong" @click="goSong(nextSong)">
            {{ nextSong ? `${nextSong.displayNo}. ${nextSong.title}` : '已是最后一首' }} →
          </button>
        </footer>
      </template>
    </main>

    <!-- Left-edge hover vector thumbnail preview bar (reading modes only) -->
    <PagePreviewBar
      v-if="!isProjection && !loading && !error && totalPages > 1"
      :pages="renderedPages"
      :current-page="currentPage"
      :visible="previewVisible"
      @navigate-to="onPreviewNavigate"
      @mouseleave="startPreviewHideTimer"
      @mouseenter="cancelPreviewHideTimer"
    />

    <!-- Floating fullscreen toggle (reading modes only; removed in immersive projection) -->
    <FullscreenButton v-if="!isProjection" />

    <!-- PPT-style pure black screen after the final slide in projection mode -->
    <div
      v-if="isProjection && endBlackout && !loading && !error"
      class="blackout-screen"
      aria-label="放映结束黑屏，点击返回目录"
    />

    <!-- Quick song-number jump modal -->
    <div v-if="jumpOpen" class="quick-jump-backdrop" @click="closeQuickJump">
      <div class="quick-jump-modal" @click.stop>
        <div class="jump-title">快速跳至当前诗集诗歌</div>
        <input
          ref="jumpInputRef"
          v-model="jumpQuery"
          type="text"
          class="jump-input"
          placeholder="输入编号(如 128、短5)或歌名，按 Enter"
          @keydown.enter="submitQuickJump"
          @keydown.esc="closeQuickJump"
        />
        <div v-if="jumpMatches.length" class="jump-matches">
          <button
            v-for="item in jumpMatches"
            :key="item.id"
            type="button"
            class="jump-match-btn"
            @click="selectJumpMatch(item)"
          >
            <span class="jump-match-no">{{ item.displayNo }}</span>
            <span class="jump-match-title">{{ item.title }}</span>
            <span v-if="item.key" class="jump-match-key">1={{ item.key }} {{ item.time }}</span>
          </button>
        </div>
        <div class="jump-actions">
          <button class="pill-btn" @click="closeQuickJump">取消</button>
          <button class="pill-btn active" @click="submitQuickJump">跳转</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.score-viewer {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #f2f4f8;
  color: #1e2430;
  overflow: hidden;
  position: relative;
}

.score-viewer.theme-sepia {
  background: #efe8da;
  color: #2c241b;
}

.score-viewer.theme-dark {
  background: #0d1017;
  color: #e6ecf5;
}

.score-viewer.theme-projection {
  background: #0e121a;
  color: #e6ecf5;
}

.viewer-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 18px;
  background: rgba(246, 250, 255, 0.72);
  border-bottom: 1px solid rgba(203, 219, 240, 0.75);
  backdrop-filter: blur(18px) saturate(160%);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
  z-index: 25;
  flex-shrink: 0;
  transition: opacity 0.25s ease, transform 0.25s ease, background 0.2s ease;
}

.viewer-bar.floating {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
}

.viewer-bar.hidden {
  opacity: 0;
  transform: translateY(-100%);
  pointer-events: none;
}

.theme-dark .viewer-bar {
  background: rgba(13, 18, 28, 0.72);
  border-bottom-color: rgba(56, 75, 108, 0.5);
}

.theme-projection .viewer-bar {
  background: rgba(10, 13, 20, 0.74);
  border-bottom-color: rgba(255, 209, 102, 0.18);
}

.theme-sepia .viewer-bar {
  background: rgba(244, 237, 224, 0.74);
  border-bottom-color: rgba(210, 192, 162, 0.75);
}

.bar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.song-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 15px;
  min-width: 0;
}

.badge-no {
  border: none;
  background: var(--color-primary);
  color: #ffffff;
  padding: 2px 9px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 600;
  flex-shrink: 0;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}

.badge-no:hover {
  background: var(--color-primary-hover);
}

.theme-projection .badge-no {
  color: #141820;
}

.heading-title {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.heading-book {
  font-size: 11.5px;
  font-weight: 500;
  opacity: 0.65;
  white-space: nowrap;
}

.bar-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.seg-group {
  display: inline-flex;
  align-items: center;
  background: rgba(128, 140, 160, 0.13);
  border-radius: 7px;
  padding: 2px;
  gap: 2px;
}

.seg-btn,
.pill-btn,
.verse-select {
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12.5px;
  cursor: pointer;
  font-family: inherit;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}

.pill-btn {
  border-color: rgba(128, 140, 160, 0.3);
  background: rgba(128, 140, 160, 0.08);
}

.pill-btn:hover:not(:disabled),
.seg-btn:hover {
  background: rgba(128, 140, 160, 0.22);
}

.pill-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.seg-btn.active,
.pill-btn.active {
  background: var(--color-primary);
  color: #ffffff;
  border-color: var(--color-primary);
}

.theme-projection .seg-btn.active,
.theme-projection .pill-btn.active {
  color: #141820;
}

.seg-val {
  font-size: 12px;
  padding: 0 6px;
  min-width: 44px;
  text-align: center;
  cursor: pointer;
  user-select: none;
  font-variant-numeric: tabular-nums;
}

.verse-select {
  border-color: rgba(128, 140, 160, 0.3);
  background: rgba(128, 140, 160, 0.08);
}

.theme-dark .verse-select option,
.theme-projection .verse-select option {
  background: #141820;
  color: #e6ecf5;
}

.viewer-body {
  flex: 1;
  overflow-y: auto;
  padding: 20px 16px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}

.viewer-body.projection-stage {
  height: 100%;
  overflow: hidden;
  padding: 14px 20px;
  justify-content: center;
  cursor: pointer;
  user-select: none;
}

.projection-back-btn {
  position: fixed;
  top: 18px;
  left: 18px;
  z-index: 35;
  width: 42px;
  height: 42px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(255, 255, 255, 0.52);
  color: rgba(100, 116, 139, 0.56);
  backdrop-filter: blur(10px) saturate(140%);
  -webkit-backdrop-filter: blur(10px) saturate(140%);
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    background 0.22s ease,
    border-color 0.22s ease,
    color 0.22s ease,
    box-shadow 0.22s ease,
    transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.projection-back-icon {
  display: block;
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.projection-back-btn:hover {
  background: rgba(255, 255, 255, 0.92);
  border-color: rgba(148, 163, 184, 0.45);
  color: #334155;
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.1);
}

.projection-back-btn:hover .projection-back-icon {
  transform: translateX(-2px);
}

.projection-back-btn:active {
  transform: scale(0.94);
}

.projection-back-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.28);
}

.theme-sepia .projection-back-btn {
  background: rgba(255, 251, 242, 0.48);
  border-color: rgba(158, 138, 110, 0.24);
  color: rgba(122, 104, 82, 0.55);
}

.theme-sepia .projection-back-btn:hover {
  background: rgba(255, 251, 242, 0.92);
  border-color: rgba(142, 118, 86, 0.42);
  color: #4b3b29;
  box-shadow: 0 6px 18px rgba(75, 59, 41, 0.1);
}

.theme-dark .projection-back-btn,
.theme-projection .projection-back-btn {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.11);
  color: rgba(226, 234, 245, 0.42);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18);
}

.theme-dark .projection-back-btn:hover,
.theme-projection .projection-back-btn:hover {
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(255, 255, 255, 0.26);
  color: rgba(248, 250, 252, 0.92);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.32);
}

@media (max-width: 640px) {
  .projection-back-btn {
    top: 12px;
    left: 12px;
    width: 38px;
    height: 38px;
  }
}

.song-nav-footer {
  width: 100%;
  max-width: 960px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding-top: 8px;
  flex-wrap: wrap;
}

.state-box {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.error-text {
  color: var(--color-error);
}

.blackout-screen {
  position: fixed;
  inset: 0;
  z-index: 45;
  background: #000000;
  cursor: pointer;
}

.quick-jump-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(4px);
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.quick-jump-modal {
  width: 100%;
  max-width: 360px;
  background: #ffffff;
  color: #1e2430;
  border-radius: 12px;
  padding: 18px 20px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.28);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.theme-sepia .quick-jump-modal {
  background: #fcf8ef;
  color: #3b2d1f;
  border: 1px solid #dfd2ba;
}

.theme-dark .quick-jump-modal,
.theme-projection .quick-jump-modal {
  background: #1a2130;
  color: #e6ecf5;
  border: 1px solid #2f3b52;
}

.jump-title {
  font-size: 15px;
  font-weight: 600;
}

.jump-input {
  width: 100%;
  padding: 9px 12px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: transparent;
  color: inherit;
  font-size: 14px;
  outline: none;
}

.jump-input:focus {
  border-color: #2b5ea7;
}

.jump-matches {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.jump-match-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid rgba(128, 140, 160, 0.25);
  background: rgba(128, 140, 160, 0.08);
  color: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.14s, border-color 0.14s;
}

.jump-match-btn:hover {
  background: rgba(43, 94, 167, 0.14);
  border-color: #2b5ea7;
}

.jump-match-no {
  font-weight: 700;
  color: #2b5ea7;
  min-width: 28px;
  font-variant-numeric: tabular-nums;
}

.theme-dark .jump-match-no,
.theme-projection .jump-match-no {
  color: #7cb3ff;
}

.jump-match-title {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.jump-match-key {
  font-size: 11.5px;
  opacity: 0.72;
  flex-shrink: 0;
}

.jump-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media print {
  .score-viewer {
    height: auto !important;
    overflow: visible !important;
    background: #ffffff !important;
  }

  .viewer-bar,
  .projection-back-btn,
  .song-nav-footer,
  .blackout-screen,
  .quick-jump-backdrop {
    display: none !important;
  }

  .viewer-body {
    padding: 0 !important;
    overflow: visible !important;
    height: auto !important;
  }
}
</style>
