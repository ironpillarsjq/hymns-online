<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import JianpuRenderer from '@/components/JianpuRenderer.vue'
import BitmapRenderer from '@/components/BitmapRenderer.vue'
import PagePreviewBar from '@/components/PagePreviewBar.vue'
import FullscreenButton from '@/components/FullscreenButton.vue'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import UiSelect from '@/components/UiSelect.vue'
import {
  loadManifest,
  getSongDsl,
  songHasVector,
  songHasBitmap,
  getSongBitmapUrls,
} from '@/jianpu/scoreStore.js'
import { transposeKey } from '@/jianpu/transpose.js'
import { DEFAULT_SITE_CONFIG, loadSiteConfig, VALID_MODES } from '@/config/siteConfig.js'
import { PRIMARY_THEME_LIST, EXTRA_THEME_LIST } from '@/config/themes.js'
import { useUserPrefs } from '@/config/userPrefs.js'
import { usePresenterChannel } from '@/presenter/presenterChannel.js'

const TUNE_SUFFIX_RE = /[（(](第[一二三四五六七八九十\d]+调|副调|另调)[）)]$/
const CN_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const MODE_LABELS = {
  regular: '常规',
  big: '大字',
  projection: '投影',
}
const EXTRA_THEME_OPTIONS = EXTRA_THEME_LIST.map((t) => ({
  value: t.id,
  label: t.label,
  triggerLabel: t.label,
  title: t.name,
  swatch: t.swatch,
  swatchBorder: t.swatchBorder,
}))

function stripTuneSuffix(title) {
  return String(title || '').replace(TUNE_SUFFIX_RE, '').trim()
}

function getTuneLabel(song, index, total, isMultiSong = false) {
  const m = String(song?.title || '').match(TUNE_SUFFIX_RE)
  if (m) return m[1]
  if (total <= 1) return ''
  return isMultiSong
    ? `第${CN_NUMS[index] || index + 1}首`
    : `第${CN_NUMS[index] || index + 1}调`
}

const route = useRoute()
const router = useRouter()
const baseUrl = import.meta.env.BASE_URL
const { userPrefs, initUserPrefs, updateUserPrefs } = useUserPrefs()
const {
  presenterSupported,
  isMaster,
  stageConnected,
  initMasterChannel,
  openStageWindow,
  pushSongToStage,
} = usePresenterChannel()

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
const isExtraThemeActive = computed(() =>
  EXTRA_THEME_LIST.some((t) => t.id === theme.value)
)
const showChords = computed(() => userPrefs.showChords)
const fontScale = computed(() => userPrefs.fontScale)
const preferredHybridKind = computed(() => userPrefs.preferredFormat)
const bitmapInvertInDark = computed(() => userPrefs.bitmapInvertInDark)

// Song-specific reading helpers (reset per song; unavailable in projection mode)
const transpose = ref(0)
const activeVerse = ref(0)
const verseOptions = computed(() => {
  const total = currentSong.value?.verses || 0
  if (total <= 1) return []
  const opts = [{ value: 0, label: '全部段' }]
  for (let v = 1; v <= total; v++) {
    opts.push({ value: v, label: `第 ${v} 段` })
  }
  return opts
})

// Quick song-number jump popup
const jumpOpen = ref(false)
const jumpQuery = ref('')
const jumpInputRef = ref(null)

// Projection PPT-style blackout screen, right-click popup & reading preview bar
const previewVisible = ref(false)
const endBlackout = ref(false)
const projectionMenu = ref(null) // { x, y } | null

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

// Sibling tunes or songs sharing the same displayNo in the current book (e.g. 第一调 / 第二调, 33(1)/33(2))
const sameNoVariants = computed(() => {
  if (!currentSong.value) return []
  const dno = currentSong.value.displayNo
  const matches = bookSongs.value.filter((s) => s.displayNo === dno)
  if (matches.length <= 1) return matches
  return [...matches].sort((a, b) => {
    const aMt = String(a.mt || '').trim().toLowerCase()
    const bMt = String(b.mt || '').trim().toLowerCase()
    if (aMt !== bMt) return aMt.localeCompare(bMt)
    const aSuffixed = TUNE_SUFFIX_RE.test(a.title) ? 1 : 0
    const bSuffixed = TUNE_SUFFIX_RE.test(b.title) ? 1 : 0
    if (aSuffixed !== bSuffixed) return aSuffixed - bSuffixed
    return a.id - b.id
  })
})

const sameNoHasDistinctTitles = computed(() => {
  if (sameNoVariants.value.length <= 1) return false
  const titles = new Set(
    sameNoVariants.value.map((v) => stripTuneSuffix(v.title)).filter(Boolean)
  )
  return titles.size > 1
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
  projectionMenu.value = null
  if (nextMode === 'projection') {
    previewVisible.value = false
    transpose.value = 0
    activeVerse.value = 0
    if (
      presenterSupported.value &&
      userPrefs.projectionMode === 'presenter' &&
      currentSong.value
    ) {
      if (isMaster.value) {
        if (!stageConnected.value) {
          openStageWindow()
        }
        pushSongToStage(
          {
            id: currentSong.value.id,
            bookId: currentSong.value.bookId,
            displayNo: currentSong.value.displayNo,
            title: currentSong.value.title,
            bookName: currentBook.value?.name || '',
          },
          1
        )
      }
      router.push({ name: 'presenter', params: { id: currentSong.value.id } })
      return
    }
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
  projectionMenu.value = null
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
      const nextDsl = await getSongDsl(meta.id, meta.bookId, mode.value, baseUrl, {
        autoCache: userPrefs.autoCacheVector,
      })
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
  projectionMenu.value = null
  router.push({ name: 'toc' })
}

function closeProjectionMenu() {
  projectionMenu.value = null
}

function onStageContextMenu(e) {
  if (!isProjection.value) return
  e.preventDefault()
  const menuW = 148
  const menuH = 54
  const margin = 12
  const maxX = Math.max(margin, window.innerWidth - menuW - margin)
  const maxY = Math.max(margin, window.innerHeight - menuH - margin)
  projectionMenu.value = {
    x: Math.max(margin, Math.min(maxX, e.clientX)),
    y: Math.max(margin, Math.min(maxY, e.clientY)),
  }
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
  projectionMenu.value = null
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
  projectionMenu.value = null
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
  if (projectionMenu.value) {
    closeProjectionMenu()
    return
  }
  if (e.target.closest('.quick-jump-modal') || e.target.closest('.projection-context-popup')) {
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
  if (projectionMenu.value) return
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
  if (!isProjection.value || projectionMenu.value) return
  touchStartX = e.touches[0].clientX
  touchStartY = e.touches[0].clientY
}

function onTouchEnd(e) {
  if (!isProjection.value || projectionMenu.value) return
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
    } else if (projectionMenu.value) {
      closeProjectionMenu()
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

  if (e.key === '1' || e.key === '2' || e.key === '3') {
    const idx = Number(e.key) - 1
    if (enabledModes.value[idx]) {
      setMode(enabledModes.value[idx])
    } else if (e.key === '3' && enabledModes.value.includes('projection')) {
      setMode('projection')
    }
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
  initMasterChannel()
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
    @contextmenu="onStageContextMenu"
  >
    <header
      v-if="!isProjection"
      class="viewer-bar"
      @click.stop
    >
      <div class="bar-left">
        <button
          type="button"
          class="ui-btn-icon ui-sm"
          @click="goBack"
          title="返回目录 (Esc)"
          aria-label="返回目录"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
        </button>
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
          class="ui-segmented ui-sm"
          :title="sameNoHasDistinctTitles ? '切换同编号的不同诗歌' : '切换该诗歌的不同曲调'"
        >
          <button
            v-for="(variant, idx) in sameNoVariants"
            :key="variant.id"
            type="button"
            :class="['ui-seg-item', { active: variant.id === songId }]"
            :title="variant.title"
            @click="goSong(variant)"
          >
            {{ getTuneLabel(variant, idx, sameNoVariants.length, sameNoHasDistinctTitles) }}
          </button>
        </div>

        <div v-if="canSwitchFormat" class="ui-segmented ui-sm" title="切换矢量简谱 / 扫描位图">
          <button
            type="button"
            :class="['ui-seg-item', { active: !isBitmapView }]"
            @click="switchRenderKind('vector')"
          >
            矢量
          </button>
          <button
            type="button"
            :class="['ui-seg-item', { active: isBitmapView }]"
            @click="switchRenderKind('bitmap')"
          >
            位图
          </button>
        </div>

        <div v-if="isBitmapView" class="ui-segmented ui-sm" title="切换阅读 / 全屏投影">
          <button
            type="button"
            :class="['ui-seg-item', { active: !isProjection }]"
            @click="setMode(enabledModes.includes('regular') ? 'regular' : enabledModes[0])"
          >
            阅读
          </button>
          <button
            v-if="enabledModes.includes('projection')"
            type="button"
            :class="['ui-seg-item', { active: isProjection }]"
            @click="setMode('projection')"
          >
            投影
          </button>
        </div>

        <div
          v-else-if="enabledModes.length > 1"
          class="ui-segmented ui-sm"
          :title="`快捷键 ${enabledModes.map((_, i) => i + 1).join(' / ')} 切换模式`"
        >
          <button
            v-for="m in enabledModes"
            :key="m"
            type="button"
            :class="['ui-seg-item', { active: mode === m }]"
            @click="setMode(m)"
          >
            {{ MODE_LABELS[m] }}
          </button>
        </div>

        <button
          v-if="!isBitmapView && !isProjection && currentSong?.hasChords"
          type="button"
          :class="['ui-btn', 'ui-btn-secondary', 'ui-sm', { active: showChords }]"
          @click="toggleShowChords"
          title="切换和弦显示 (C)"
        >
          和弦 {{ showChords ? '开' : '关' }}
        </button>

        <div v-if="!isBitmapView" class="ui-segmented ui-sm" title="移调 ([ / ]，按 0 或点击调号复位)">
          <button type="button" class="ui-seg-item" @click="shiftTranspose(-1)">♭</button>
          <button type="button" class="ui-seg-val" @click="transpose = 0" title="点击复位原调">
            {{ displayKey ? `1=${displayKey}` : (transpose === 0 ? '原调' : `${transpose > 0 ? '+' : ''}${transpose}`) }}
          </button>
          <button type="button" class="ui-seg-item" @click="shiftTranspose(1)">♯</button>
        </div>

        <div class="ui-segmented ui-sm" title="缩放 (- / +，点击百分比复位)">
          <button type="button" class="ui-seg-item" @click="changeZoom(-0.1)">A-</button>
          <button type="button" class="ui-seg-val" @click="resetFontScale" title="点击恢复 100%">{{ Math.round(fontScale * 100) }}%</button>
          <button type="button" class="ui-seg-item" @click="changeZoom(0.1)">A+</button>
        </div>

        <button
          v-if="isBitmapView && (theme === 'dark' || theme === 'projection')"
          type="button"
          :class="['ui-btn', 'ui-btn-secondary', 'ui-sm', { active: bitmapInvertInDark }]"
          @click="toggleBitmapInvert"
          title="深色模式下切换位图智能反色或原图"
        >
          {{ bitmapInvertInDark ? '暗色反色' : '原图显示' }}
        </button>

        <UiSelect
          v-if="!isBitmapView && currentSong && currentSong.verses > 1 && !isProjection"
          v-model="activeVerse"
          :options="verseOptions"
          size="sm"
          title="高亮指定段歌词"
          aria-label="高亮指定段歌词"
        />

        <div class="ui-segmented ui-sm">
          <button
            v-for="opt in PRIMARY_THEME_LIST"
            :key="opt.id"
            type="button"
            :class="['ui-seg-item', { active: theme === opt.id }]"
            :title="opt.name"
            @click="setTheme(opt.id)"
          >
            {{ opt.label }}
          </button>
          <UiSelect
            v-if="EXTRA_THEME_OPTIONS.length"
            :model-value="isExtraThemeActive ? theme : ''"
            :options="EXTRA_THEME_OPTIONS"
            variant="segment"
            size="sm"
            hide-menu-header
            aria-label="更多配色主题"
            title="更多配色主题"
            @update:model-value="setTheme"
          >
            <template #placeholder>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="13.5" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
                <circle cx="17.5" cy="10.5" r="1.1" fill="currentColor" stroke="none" />
                <circle cx="8.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
                <circle cx="6.5" cy="12.5" r="1.1" fill="currentColor" stroke="none" />
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
              </svg>
            </template>
          </UiSelect>
        </div>
      </div>
    </header>

    <main class="viewer-body" :class="{ 'projection-stage': isProjection }">
      <div v-if="loading" class="state-box">
        <LoadingSpinner>正在加载矢量歌谱...</LoadingSpinner>
      </div>

      <div v-else-if="error" class="state-box">
        <p class="error-text">{{ error }}</p>
        <button type="button" class="ui-btn ui-btn-primary" @click="goBack">返回目录</button>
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
          <button type="button" class="ui-btn ui-btn-secondary ui-sm" :disabled="!prevSong" @click="goSong(prevSong)">
            ← {{ prevSong ? `${prevSong.displayNo}. ${prevSong.title}` : '已是第一首' }}
          </button>
          <button type="button" class="ui-btn ui-btn-secondary ui-sm" @click="openQuickJump" title="快捷键 G">
            快速跳号
          </button>
          <button type="button" class="ui-btn ui-btn-secondary ui-sm" :disabled="!nextSong" @click="goSong(nextSong)">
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

    <!-- Right-click popup menu in projection mode -->
    <Transition name="proj-menu-fade">
      <div
        v-if="isProjection && projectionMenu"
        class="projection-menu-backdrop"
        @click.stop="closeProjectionMenu"
        @contextmenu.prevent.stop="onStageContextMenu"
      >
        <div
          class="ui-modal projection-context-popup"
          role="dialog"
          aria-label="投影快捷操作"
          :style="{ left: `${projectionMenu.x}px`, top: `${projectionMenu.y}px` }"
          @click.stop
        >
          <button
            type="button"
            class="ui-btn ui-btn-primary projection-menu-btn"
            @click="goBack"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
            <span>返回目录</span>
          </button>
        </div>
      </div>
    </Transition>

    <!-- Quick song-number jump modal -->
    <div v-if="jumpOpen" class="ui-modal-backdrop" @click="closeQuickJump">
      <div class="ui-modal quick-jump-modal" role="dialog" aria-modal="true" aria-label="快速跳号" @click.stop>
        <div class="jump-header">
          <div class="jump-title">快速跳号</div>
          <button type="button" class="ui-btn-icon ui-sm" aria-label="关闭" @click="closeQuickJump">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
        <div class="ui-field has-leading-icon has-trailing">
          <svg class="ui-field-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref="jumpInputRef"
            v-model="jumpQuery"
            type="text"
            class="ui-input"
            placeholder="输入编号(如 128、短5)或歌名，按 Enter"
            @keydown.enter="submitQuickJump"
            @keydown.esc="closeQuickJump"
          />
          <button
            v-if="jumpQuery"
            type="button"
            class="ui-field-clear"
            aria-label="清空"
            @click="jumpQuery = ''"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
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
          <button type="button" class="ui-btn ui-btn-secondary ui-sm" @click="closeQuickJump">取消</button>
          <button type="button" class="ui-btn ui-btn-primary ui-sm" @click="submitQuickJump">跳转</button>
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
  background: var(--color-background);
  color: var(--ui-text);
  overflow: hidden;
  position: relative;
}

.viewer-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 18px;
  background: var(--ui-header-bar-bg);
  border-bottom: 1px solid var(--ui-header-border);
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
  background: var(--ui-accent);
  color: var(--ui-accent-contrast);
  padding: 2px 9px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 600;
  flex-shrink: 0;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}

.badge-no:hover {
  background: var(--ui-accent-hover);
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

.projection-menu-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: transparent;
}

.projection-context-popup {
  position: fixed;
  width: auto;
  min-width: 136px;
  padding: 8px;
  background: var(--ui-select-glass);
  backdrop-filter: blur(18px) saturate(160%);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
  transform-origin: top left;
}

.projection-menu-btn {
  width: 100%;
  padding: 0 0.95rem;
}

.proj-menu-fade-enter-active,
.proj-menu-fade-leave-active {
  transition: opacity 0.14s ease;
}

.proj-menu-fade-enter-active .projection-context-popup,
.proj-menu-fade-leave-active .projection-context-popup {
  transition: transform 0.16s var(--ui-ease), opacity 0.14s ease;
}

.proj-menu-fade-enter-from,
.proj-menu-fade-leave-to {
  opacity: 0;
}

.proj-menu-fade-enter-from .projection-context-popup,
.proj-menu-fade-leave-to .projection-context-popup {
  opacity: 0;
  transform: scale(0.94);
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

.quick-jump-modal {
  max-width: 380px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.jump-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.jump-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--ui-text-strong);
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
  padding: 8px 10px;
  border-radius: var(--ui-radius-md);
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font-size: 13px;
  cursor: pointer;
  transition: background 0.14s, border-color 0.14s;
}

.jump-match-btn:hover {
  background: var(--ui-accent-soft-bg);
  border-color: var(--ui-accent-soft-border);
}

.jump-match-no {
  font-weight: 700;
  color: var(--ui-accent);
  min-width: 28px;
  font-variant-numeric: tabular-nums;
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
  .projection-menu-backdrop,
  .song-nav-footer,
  .blackout-screen,
  .ui-modal-backdrop {
    display: none !important;
  }

  .viewer-body {
    padding: 0 !important;
    overflow: visible !important;
    height: auto !important;
  }
}
</style>
