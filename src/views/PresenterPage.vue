<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BitmapRenderer from '@/components/BitmapRenderer.vue'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import { parseScoreByMode } from '@/jianpu/parsers/index.js'
import { renderScoreToSvg } from '@/jianpu/svgRenderer.js'
import {
  loadManifest,
  getSongDsl,
  songHasVector,
  songHasBitmap,
  getSongBitmapUrls,
} from '@/jianpu/scoreStore.js'
import { DEFAULT_SITE_CONFIG, loadSiteConfig } from '@/config/siteConfig.js'
import { useUserPrefs } from '@/config/userPrefs.js'
import { usePresenterChannel } from '@/presenter/presenterChannel.js'

const TUNE_SUFFIX_RE = /[（(](第[一二三四五六七八九十\d]+调|副调|另调)[）)]$/
const CN_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const PRESENTER_SIDE_WIDTH_KEY = 'hymns-online:presenter-side-width'
const DEFAULT_SIDE_WIDTH = 316
const MIN_SIDE_WIDTH = 240
const MAX_SIDE_WIDTH_CAP = 680
const MIN_LIVE_WIDTH = 320
const SPLITTER_WIDTH = 16

const PRESENTER_STRIP_HEIGHT_KEY = 'hymns-online:presenter-strip-height'
const DEFAULT_STRIP_HEIGHT = 112
const MIN_STRIP_HEIGHT = 76
const MAX_STRIP_HEIGHT_CAP = 320
const MIN_MAIN_HEIGHT = 240
const TOP_BAR_HEIGHT = 56

function loadSavedSideWidth() {
  if (typeof window === 'undefined') return DEFAULT_SIDE_WIDTH
  try {
    const raw = localStorage.getItem(PRESENTER_SIDE_WIDTH_KEY)
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= MIN_SIDE_WIDTH) {
      return Math.round(parsed)
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SIDE_WIDTH
}

function saveSideWidth(val) {
  if (typeof window === 'undefined') return
  try {
    if (val === DEFAULT_SIDE_WIDTH) {
      localStorage.removeItem(PRESENTER_SIDE_WIDTH_KEY)
    } else {
      localStorage.setItem(PRESENTER_SIDE_WIDTH_KEY, String(val))
    }
  } catch {
    // ignore storage errors
  }
}

function loadSavedStripHeight() {
  if (typeof window === 'undefined') return DEFAULT_STRIP_HEIGHT
  try {
    const raw = localStorage.getItem(PRESENTER_STRIP_HEIGHT_KEY)
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= MIN_STRIP_HEIGHT) {
      return Math.round(parsed)
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_STRIP_HEIGHT
}

function saveStripHeight(val) {
  if (typeof window === 'undefined') return
  try {
    if (val === DEFAULT_STRIP_HEIGHT) {
      localStorage.removeItem(PRESENTER_STRIP_HEIGHT_KEY)
    } else {
      localStorage.setItem(PRESENTER_STRIP_HEIGHT_KEY, String(val))
    }
  } catch {
    // ignore storage errors
  }
}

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

const { userPrefs, initUserPrefs } = useUserPrefs()
const {
  presenterState,
  isMaster,
  otherMasterActive,
  stageConnected,
  popupBlockedNotice,
  stageNotice,
  multiScreenSupported,
  multiScreenPermission,
  hasSecondaryScreen,
  secondaryScreenLabel,
  nextFrameInfo,
  isManualBlackout,
  canToggleBlackout,
  initMasterChannel,
  claimMasterControl,
  authorizeMultiScreen,
  openStageWindow,
  moveStageToSecondaryScreen,
  closeStageWindow,
  pushSongToStage,
  updatePresenterTotalPages,
  presenterNext,
  presenterPrev,
  presenterJumpToPage,
  presenterGoEndBlackout,
  presenterToggleBlackout,
} = usePresenterChannel()

const siteConfig = ref(DEFAULT_SITE_CONFIG)
const prefsReady = ref(false)
const loading = ref(true)
const error = ref('')
const manifest = ref(null)
const dsl = ref('')
const bitmapUrls = ref([])
const activeRenderKind = ref('vector') // 'vector' | 'bitmap'
const shellRef = ref(null)
const mainRef = ref(null)
const stripRef = ref(null)

// Resizable split-pane width (right side column)
const sideWidth = ref(loadSavedSideWidth())
const isResizing = ref(false)
let resizeStartX = 0
let resizeStartWidth = DEFAULT_SIDE_WIDTH
let activePointerId = null

// Resizable split-pane height (bottom filmstrip)
const stripHeight = ref(loadSavedStripHeight())
const isResizingRow = ref(false)
let resizeStartY = 0
let resizeStartHeight = DEFAULT_STRIP_HEIGHT
let activeRowPointerId = null

const stripDynamicStyle = computed(() => {
  const h = stripHeight.value
  const thumbH = Math.max(32, h - 46)
  const thumbW = Math.round(thumbH * (108 / 66))
  return {
    '--presenter-strip-height': `${h}px`,
    '--thumb-h': `${thumbH}px`,
    '--thumb-w': `${thumbW}px`,
  }
})

// Inline exact song switcher state & auto-dismiss message toast
const jumpOpen = ref(false)
const jumpQuery = ref('')
const jumpInputRef = ref(null)
const exactTuneChoices = ref([])
const toastMessage = ref('')

let loadSeq = 0
let wheelDebounceTimer = null
let toastTimer = null

const songId = computed(() => Number(route.params.id))

const theme = computed(() => userPrefs.theme)
const fontScale = computed(() => userPrefs.fontScale)
const showChords = computed(() => userPrefs.showChords)
const preferredFormat = computed(() => userPrefs.preferredFormat)
const bitmapInvertInDark = computed(() => userPrefs.bitmapInvertInDark)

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

const bookPrefixes = computed(() => {
  const seen = new Set()
  const list = []
  for (const s of bookSongs.value) {
    const m = String(s.displayNo || '').match(/^([^\d\s]+)\d+/)
    if (m && !seen.has(m[1])) {
      seen.add(m[1])
      list.push(m[1])
    }
  }
  return list
})

const sameNoVariants = computed(() => {
  if (!currentSong.value) return []
  const dno = currentSong.value.displayNo
  const matches = bookSongs.value.filter((s) => s.displayNo === dno)
  if (matches.length <= 1) return matches
  return sortSongVariants(matches)
})

function sortSongVariants(list) {
  if (list.length <= 1) return list
  return [...list].sort((a, b) => {
    const aMt = String(a.mt || '').trim().toLowerCase()
    const bMt = String(b.mt || '').trim().toLowerCase()
    if (aMt !== bMt) return aMt.localeCompare(bMt)
    const aSuffixed = TUNE_SUFFIX_RE.test(a.title) ? 1 : 0
    const bSuffixed = TUNE_SUFFIX_RE.test(b.title) ? 1 : 0
    if (aSuffixed !== bSuffixed) return aSuffixed - bSuffixed
    return a.id - b.id
  })
}

const sameNoHasDistinctTitles = computed(() => {
  if (sameNoVariants.value.length <= 1) return false
  const titles = new Set(
    sameNoVariants.value.map((v) => stripTuneSuffix(v.title)).filter(Boolean)
  )
  return titles.size > 1
})

function showToast(msg) {
  toastMessage.value = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastMessage.value = ''
  }, 2400)
}

function findExactSongs(rawInput) {
  const raw = String(rawInput || '').trim()
  if (!raw) return []
  const q = raw.toLowerCase()
  const list = bookSongs.value

  // Strictly match by hymn number ONLY (never by song title, never fuzzy)
  // 1. Pure integer match (normalizes leading zeros like "049" -> 49)
  if (/^\d+$/.test(q)) {
    const num = Number(q)
    const exactDisplay = list.filter((s) => String(s.displayNo || '').toLowerCase() === String(num))
    if (exactDisplay.length) return sortSongVariants(exactDisplay)
    const regularMatches = list.filter((s) => !s.isShort && Number(s.no) === num)
    if (regularMatches.length) return sortSongVariants(regularMatches)
    return []
  }

  // 2. Book-prefix + integer match (e.g. "短1", "短05" -> "短5", "附12")
  const prefixMatch = q.match(/^([^\d\s]+)\s*(\d+)$/)
  if (prefixMatch) {
    const normalized = `${prefixMatch[1]}${Number(prefixMatch[2])}`
    const prefSongs = list.filter((s) => String(s.displayNo || '').toLowerCase() === normalized)
    if (prefSongs.length) return sortSongVariants(prefSongs)
    return []
  }

  return []
}

function buildNotFoundMessage(rawInput) {
  const raw = String(rawInput || '').trim()
  if (!raw) return '请输入诗歌序号'
  const list = bookSongs.value

  if (/^\d+$/.test(raw)) {
    const num = Number(raw)
    const regularNums = list
      .filter((s) => !s.isShort && /^\d+$/.test(String(s.displayNo || '')))
      .map((s) => Number(s.no))
      .filter((n) => Number.isFinite(n))
    if (regularNums.length) {
      const minNo = Math.min(...regularNums)
      const maxNo = Math.max(...regularNums)
      if (num < minNo || num > maxNo) {
        return `超出范围，当前诗歌本序号为 ${minNo} – ${maxNo}`
      }
    }
    return `未找到第 ${num} 首诗歌`
  }

  const prefixMatch = raw.match(/^([^\d\s]+)\s*(\d+)$/)
  if (prefixMatch) {
    const prefix = prefixMatch[1]
    const num = Number(prefixMatch[2])
    const prefixNums = list
      .map((s) => {
        const m = String(s.displayNo || '').match(/^([^\d\s]+)(\d+)$/)
        return m && m[1].toLowerCase() === prefix.toLowerCase() ? Number(m[2]) : null
      })
      .filter((n) => Number.isFinite(n))
    if (prefixNums.length) {
      const minNo = Math.min(...prefixNums)
      const maxNo = Math.max(...prefixNums)
      if (num < minNo || num > maxNo) {
        return `超出范围，「${prefix}」序号为 ${prefix}${minNo} – ${prefix}${maxNo}`
      }
      return `未找到「${prefix}${num}」`
    }
  }

  return '仅支持按诗歌序号跳转'
}

const isBitmapView = computed(() => activeRenderKind.value === 'bitmap')

// Pre-render all vector projection slides once for instant live mirror, next preview & filmstrip
const vectorRendered = computed(() => {
  if (isBitmapView.value || !dsl.value) return { pages: [], totalPages: 0 }
  const ir = parseScoreByMode('projection', dsl.value, { id: songId.value })
  if (!ir) return { pages: [], totalPages: 0 }
  return renderScoreToSvg(ir, {
    mode: 'projection',
    fontScale: fontScale.value,
    showChords: showChords.value,
    transpose: 0,
    pageIndex: -1,
    activeVerse: 0,
    theme: theme.value,
  })
})

const totalPages = computed(() => {
  if (isBitmapView.value) return Math.max(1, bitmapUrls.value.length)
  return Math.max(1, vectorRendered.value.totalPages || 1)
})

const currentSlideSvg = computed(() => {
  if (isBitmapView.value) return ''
  const idx = presenterState.currentPage - 1
  return vectorRendered.value.pages[idx]?.svg || ''
})

const nextSlideSvg = computed(() => {
  if (isBitmapView.value) return ''
  if (nextFrameInfo.value.kind !== 'slide' || !nextFrameInfo.value.pageNum) return ''
  return vectorRendered.value.pages[nextFrameInfo.value.pageNum - 1]?.svg || ''
})

const nextSlideBitmapUrl = computed(() => {
  if (!isBitmapView.value) return ''
  if (nextFrameInfo.value.kind !== 'slide' || !nextFrameInfo.value.pageNum) return ''
  return bitmapUrls.value[nextFrameInfo.value.pageNum - 1] || ''
})

const bitmapFilterClass = computed(() => {
  if (theme.value === 'pink') return 'bmp-filter-pink'
  if (theme.value === 'sepia') return 'bmp-filter-sepia'
  if ((theme.value === 'dark' || theme.value === 'projection') && bitmapInvertInDark.value) {
    return theme.value === 'projection' ? 'bmp-filter-projection' : 'bmp-filter-dark'
  }
  return ''
})

const isEndBlackoutActive = computed(
  () => presenterState.stageView === 'blackout' && presenterState.flowPhase === 'after'
)

async function loadCurrentSong() {
  const seq = ++loadSeq
  loading.value = true
  error.value = ''

  try {
    if (!manifest.value) {
      manifest.value = await loadManifest(baseUrl)
    }
    if (seq !== loadSeq) return
    const meta = currentSong.value
    if (!meta) throw new Error(`未找到歌谱 #${songId.value}`)

    document.title = `${meta.displayNo}. ${meta.title} · 演讲者视图 - ${siteConfig.value.siteTitle}`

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

    const computedPages =
      targetKind === 'bitmap'
        ? Math.max(1, bitmapUrls.value.length)
        : Math.max(1, vectorRendered.value.totalPages || 1)

    // Only push as a fresh song if we switched to a new songId;
    // returning from TOC to the same song preserves current page / blackout / standby!
    if (presenterState.songId !== meta.id) {
      pushSongToStage(
        {
          id: meta.id,
          bookId: meta.bookId,
          displayNo: meta.displayNo,
          title: meta.title,
          bookName: currentBook.value?.name || '',
        },
        computedPages
      )
    } else {
      updatePresenterTotalPages(computedPages)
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

watch(totalPages, (val) => {
  if (!loading.value && presenterState.songId === songId.value) {
    updatePresenterTotalPages(val)
  }
})

watch([songId, preferredFormat], () => {
  if (!prefsReady.value) return
  loadCurrentSong()
})

watch(
  () => [presenterState.stageView, presenterState.flowPhase, presenterState.currentPage],
  () => {
    nextTick(() => {
      const activeEl = stripRef.value?.querySelector('.strip-thumb.is-active')
      activeEl?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    })
  }
)

function goBack() {
  router.push({ name: 'toc' })
}

function goSong(song) {
  if (!song) return
  if (isMaster.value && !stageConnected.value) {
    openStageWindow()
  }
  router.push({ name: 'presenter', params: { id: song.id } })
}

function handleToggleStageWindow() {
  if (stageConnected.value) {
    closeStageWindow()
  } else {
    openStageWindow()
  }
}

function handleLiveClick() {
  if (!isMaster.value || loading.value || error.value) return
  presenterNext()
}

function handleNextPreviewClick() {
  if (!isMaster.value || loading.value || error.value) return
  presenterNext()
}

watch(jumpQuery, () => {
  if (exactTuneChoices.value.length) {
    exactTuneChoices.value = []
  }
})

function toggleQuickJump() {
  if (jumpOpen.value) {
    closeQuickJump()
  } else {
    openQuickJump()
  }
}

function openQuickJump() {
  jumpOpen.value = true
  jumpQuery.value = ''
  exactTuneChoices.value = []
  nextTick(() => {
    jumpInputRef.value?.focus()
  })
}

function closeQuickJump() {
  jumpOpen.value = false
  jumpQuery.value = ''
  exactTuneChoices.value = []
}

function appendKeypadDigit(digit) {
  jumpQuery.value = `${jumpQuery.value}${digit}`
}

function applyKeypadPrefix(prefix) {
  const stripped = jumpQuery.value.trim().replace(/^[^\d\s]+/, '')
  jumpQuery.value = `${prefix}${stripped}`
}

function backspaceKeypad() {
  if (!jumpQuery.value) return
  jumpQuery.value = jumpQuery.value.slice(0, -1)
}

function submitQuickJump() {
  const raw = jumpQuery.value.trim()
  if (!raw) {
    showToast('请输入诗歌序号')
    return
  }
  const matches = findExactSongs(raw)
  if (!matches.length) {
    exactTuneChoices.value = []
    showToast(buildNotFoundMessage(raw))
    return
  }
  if (matches.length > 1) {
    exactTuneChoices.value = matches
    return
  }
  const target = matches[0]
  closeQuickJump()
  goSong(target)
}

function selectJumpMatch(song) {
  closeQuickJump()
  goSong(song)
}

function onWheelLive(e) {
  if (!isMaster.value || loading.value || jumpOpen.value) return
  if (wheelDebounceTimer) return
  if (Math.abs(e.deltaY) < 8) return
  e.preventDefault()
  if (e.deltaY > 0) presenterNext()
  else presenterPrev()
  wheelDebounceTimer = setTimeout(() => {
    wheelDebounceTimer = null
  }, 240)
}

function getMaxSideWidth() {
  const container = mainRef.value
  if (!container) return MAX_SIDE_WIDTH_CAP
  const style = window.getComputedStyle(container)
  const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
  const usableWidth = container.clientWidth - padX
  if (usableWidth <= 0) return MAX_SIDE_WIDTH_CAP
  const maxByLive = usableWidth - MIN_LIVE_WIDTH - SPLITTER_WIDTH
  const maxByRatio = Math.round(usableWidth * 0.56)
  return Math.max(MIN_SIDE_WIDTH, Math.min(MAX_SIDE_WIDTH_CAP, maxByLive, maxByRatio))
}

function clampSideWidth(val) {
  const n = Number(val)
  if (!Number.isFinite(n)) return DEFAULT_SIDE_WIDTH
  return Math.round(Math.max(MIN_SIDE_WIDTH, Math.min(getMaxSideWidth(), n)))
}

function onSplitterPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  e.preventDefault()
  resizeStartX = e.clientX
  resizeStartWidth = sideWidth.value
  isResizing.value = true
  activePointerId = e.pointerId
  e.currentTarget?.setPointerCapture?.(e.pointerId)
}

function onSplitterPointerMove(e) {
  if (!isResizing.value) return
  if (activePointerId !== null && e.pointerId !== activePointerId) return
  const delta = resizeStartX - e.clientX
  sideWidth.value = clampSideWidth(resizeStartWidth + delta)
}

function finishSplitterResize(e) {
  if (!isResizing.value) return
  if (activePointerId !== null && e?.pointerId !== undefined && e.pointerId !== activePointerId) {
    return
  }
  if (activePointerId !== null && e?.currentTarget?.hasPointerCapture?.(activePointerId)) {
    e.currentTarget.releasePointerCapture(activePointerId)
  }
  isResizing.value = false
  activePointerId = null
  saveSideWidth(sideWidth.value)
}

function resetSideWidth() {
  sideWidth.value = clampSideWidth(DEFAULT_SIDE_WIDTH)
  saveSideWidth(sideWidth.value)
}

function onSplitterKeydown(e) {
  if (e.key === 'ArrowLeft') {
    e.preventDefault()
    e.stopPropagation()
    sideWidth.value = clampSideWidth(sideWidth.value + 20)
    saveSideWidth(sideWidth.value)
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    e.stopPropagation()
    sideWidth.value = clampSideWidth(sideWidth.value - 20)
    saveSideWidth(sideWidth.value)
  } else if (e.key === 'Home' || e.key === '0') {
    e.preventDefault()
    e.stopPropagation()
    resetSideWidth()
  }
}

function getMaxStripHeight() {
  const totalH = shellRef.value?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800)
  const maxByMain = totalH - TOP_BAR_HEIGHT - MIN_MAIN_HEIGHT
  const maxByRatio = Math.round(totalH * 0.45)
  return Math.max(MIN_STRIP_HEIGHT, Math.min(MAX_STRIP_HEIGHT_CAP, maxByMain, maxByRatio))
}

function clampStripHeight(val) {
  const n = Number(val)
  if (!Number.isFinite(n)) return DEFAULT_STRIP_HEIGHT
  return Math.round(Math.max(MIN_STRIP_HEIGHT, Math.min(getMaxStripHeight(), n)))
}

function onRowSplitterPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  e.preventDefault()
  resizeStartY = e.clientY
  resizeStartHeight = stripHeight.value
  isResizingRow.value = true
  activeRowPointerId = e.pointerId
  e.currentTarget?.setPointerCapture?.(e.pointerId)
}

function onRowSplitterPointerMove(e) {
  if (!isResizingRow.value) return
  if (activeRowPointerId !== null && e.pointerId !== activeRowPointerId) return
  const delta = resizeStartY - e.clientY
  stripHeight.value = clampStripHeight(resizeStartHeight + delta)
}

function finishRowSplitterResize(e) {
  if (!isResizingRow.value) return
  if (
    activeRowPointerId !== null &&
    e?.pointerId !== undefined &&
    e.pointerId !== activeRowPointerId
  ) {
    return
  }
  if (activeRowPointerId !== null && e?.currentTarget?.hasPointerCapture?.(activeRowPointerId)) {
    e.currentTarget.releasePointerCapture(activeRowPointerId)
  }
  isResizingRow.value = false
  activeRowPointerId = null
  saveStripHeight(stripHeight.value)
}

function resetStripHeight() {
  stripHeight.value = clampStripHeight(DEFAULT_STRIP_HEIGHT)
  saveStripHeight(stripHeight.value)
}

function onRowSplitterKeydown(e) {
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    e.stopPropagation()
    stripHeight.value = clampStripHeight(stripHeight.value + 16)
    saveStripHeight(stripHeight.value)
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    e.stopPropagation()
    stripHeight.value = clampStripHeight(stripHeight.value - 16)
    saveStripHeight(stripHeight.value)
  } else if (e.key === 'Home' || e.key === '0') {
    e.preventDefault()
    e.stopPropagation()
    resetStripHeight()
  }
}

function onWindowResize() {
  sideWidth.value = clampSideWidth(sideWidth.value)
  stripHeight.value = clampStripHeight(stripHeight.value)
}

function onKeydown(e) {
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
    if (e.key === 'Escape' && jumpOpen.value) {
      e.preventDefault()
      closeQuickJump()
    }
    return
  }

  if (e.key === 'Escape') {
    e.preventDefault()
    if (jumpOpen.value) {
      closeQuickJump()
    } else {
      goBack()
    }
    return
  }

  // Keyboard numpad support when inline switcher is active (even if input is blurred)
  if (jumpOpen.value) {
    if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      appendKeypadDigit(e.key)
      return
    }
    if (e.key === 'Backspace') {
      e.preventDefault()
      backspaceKeypad()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      submitQuickJump()
      return
    }
    if (e.key === ' ') {
      e.preventDefault()
      return
    }
  }

  if (e.key.toLowerCase() === 'g') {
    e.preventDefault()
    if (jumpOpen.value) {
      closeQuickJump()
    } else {
      openQuickJump()
    }
    return
  }

  if (!isMaster.value) return

  if (
    e.key === 'ArrowRight' ||
    e.key === 'ArrowDown' ||
    e.key === 'PageDown' ||
    e.key === ' ' ||
    e.key === 'Enter'
  ) {
    e.preventDefault()
    presenterNext()
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
    e.preventDefault()
    presenterPrev()
  } else if (e.key.toLowerCase() === 'b') {
    e.preventDefault()
    presenterToggleBlackout()
  } else if (e.key === 'Home') {
    e.preventDefault()
    presenterJumpToPage(1)
  } else if (e.key === 'End') {
    e.preventDefault()
    presenterJumpToPage(totalPages.value)
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onWindowResize)
  nextTick(() => {
    sideWidth.value = clampSideWidth(sideWidth.value)
    stripHeight.value = clampStripHeight(stripHeight.value)
  })
  initMasterChannel()

  const cfg = await loadSiteConfig(baseUrl)
  siteConfig.value = cfg
  initUserPrefs(cfg)
  prefsReady.value = true
  await loadCurrentSong()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onWindowResize)
  clearTimeout(wheelDebounceTimer)
  clearTimeout(toastTimer)
})
</script>

<template>
  <div
    ref="shellRef"
    class="presenter-shell"
    :class="[
      `theme-${theme}`,
      { 'is-resizing': isResizing, 'is-resizing-row': isResizingRow },
    ]"
  >
    <!-- Top Frosted Presenter Bar -->
    <header class="presenter-bar">
      <div class="bar-left">
        <button
          type="button"
          class="ui-btn-icon ui-sm"
          title="返回目录 (Esc，演示屏保持当前画面)"
          aria-label="返回目录"
          @click="goBack"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.1"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <button
          v-if="currentSong"
          type="button"
          class="song-no-badge"
          title="点击或按 G 按序号切歌"
          @click="toggleQuickJump"
        >
          {{ currentSong.displayNo }}
        </button>

        <div class="song-meta">
          <h1 class="song-title">{{ currentSong?.title || '演讲者视图' }}</h1>
          <span v-if="currentBook" class="song-book">{{ currentBook.name }}</span>
        </div>

        <div
          v-if="sameNoVariants.length > 1"
          class="ui-segmented ui-sm tune-switcher"
          role="group"
          aria-label="切换曲调"
        >
          <button
            v-for="(v, idx) in sameNoVariants"
            :key="v.id"
            type="button"
            :class="['ui-seg-item', { active: v.id === currentSong?.id }]"
            :title="v.title"
            @click="goSong(v)"
          >
            {{ getTuneLabel(v, idx, sameNoVariants.length, sameNoHasDistinctTitles) }}
          </button>
        </div>
      </div>

      <div class="bar-right">
        <!-- Secondary Master Conflict Banner -->
        <div v-if="!isMaster && otherMasterActive" class="master-conflict-pill">
          <span class="status-dot is-warn" />
          <span>已有主控窗口</span>
          <button
            type="button"
            class="ui-btn ui-btn-secondary ui-sm"
            @click="claimMasterControl"
          >
            接管主控
          </button>
        </div>

        <!-- Stage Connection Status & Controls -->
        <template v-else>
          <span
            class="stage-status-chip"
            :class="{ 'is-online': stageConnected }"
            :title="stageConnected ? '演示窗口已连接' : '演示窗口未打开'"
          >
            <span class="status-dot" :class="{ 'is-live': stageConnected }" />
            <span>{{ stageConnected ? '演示屏已连接' : '演示屏未打开' }}</span>
          </span>

          <button
            type="button"
            :class="[
              'ui-btn',
              'ui-sm',
              stageConnected ? 'ui-btn-secondary' : 'ui-btn-primary',
            ]"
            :title="stageConnected ? '关闭演示窗口' : '打开演示窗口（支持双屏自动投放）'"
            @click="handleToggleStageWindow"
          >
            <svg
              v-if="stageConnected"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.1"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
            <svg
              v-else
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="3" width="20" height="14" rx="2" />
              <path d="M8 21h8" />
              <path d="M12 17v4" />
            </svg>
            <span>{{ stageConnected ? '关闭' : '打开演示屏' }}</span>
          </button>

          <button
            v-if="multiScreenSupported && multiScreenPermission === 'prompt'"
            type="button"
            class="ui-btn-icon ui-sm"
            title="授权浏览器读取外接副屏，支持自动投放"
            aria-label="授权副屏自动投放"
            @click="authorizeMultiScreen"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="4" width="14" height="11" rx="1.8" />
              <path d="M6 19h6" />
              <path d="M9 15v4" />
              <path d="M18 8h2a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6" />
            </svg>
          </button>

          <button
            v-else-if="multiScreenSupported && multiScreenPermission === 'granted' && hasSecondaryScreen && stageConnected"
            type="button"
            class="ui-btn-icon ui-sm"
            :title="`移至副屏并尝试全屏（${secondaryScreenLabel || '外接副屏'}）`"
            aria-label="移至副屏并尝试全屏"
            @click="moveStageToSecondaryScreen"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="4" width="14" height="11" rx="1.8" />
              <path d="M6 19h6" />
              <path d="M9 15v4" />
              <path d="M18 8h2a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6" />
            </svg>
          </button>
        </template>
      </div>
    </header>

    <!-- Popup Blocked Subtle Notice -->
    <div v-if="popupBlockedNotice" class="presenter-notice">
      {{ stageNotice || '浏览器拦截了演示窗口弹窗，请在地址栏允许弹窗后再次点击「打开演示屏」。' }}
    </div>

    <!-- Main 2-Column Workspace -->
    <main
      ref="mainRef"
      class="presenter-main"
      :style="{ '--presenter-side-width': `${sideWidth}px` }"
    >
      <!-- Left Primary Column: Live Output Mirror -->
      <section class="presenter-live-col">
        <div
          class="live-stage-frame"
          :class="{
            'is-dark-screen': presenterState.stageView !== 'slide',
            'is-clickable': isMaster && !loading && !error,
          }"
          title="点击或滚轮翻页"
          @click="handleLiveClick"
          @wheel="onWheelLive"
        >
          <div v-if="loading" class="frame-center">
            <LoadingSpinner>正在加载投影歌谱...</LoadingSpinner>
          </div>

          <div v-else-if="error" class="frame-center">
            <p class="frame-err">{{ error }}</p>
            <button type="button" class="ui-btn ui-btn-secondary ui-sm" @click.stop="goBack">
              返回目录
            </button>
          </div>

          <!-- Mirror: Pure Blackout -->
          <div v-else-if="presenterState.stageView !== 'slide'" class="mirror-blackout">
            <span class="mirror-state-tag">纯黑屏（演示屏全黑）</span>
          </div>

          <!-- Mirror: Active Slide -->
          <div v-else class="mirror-slide-wrap">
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
            <div
              v-else-if="currentSlideSvg"
              class="mirror-svg-canvas"
              v-html="currentSlideSvg"
            />
          </div>
        </div>
      </section>

      <!-- Draggable Column Resizer -->
      <div
        class="presenter-splitter"
        :class="{ 'is-active': isResizing }"
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整左右栏宽度"
        :aria-valuemin="MIN_SIDE_WIDTH"
        :aria-valuemax="MAX_SIDE_WIDTH_CAP"
        :aria-valuenow="sideWidth"
        tabindex="0"
        title="左右拖动调整宽度，双击恢复默认"
        @pointerdown="onSplitterPointerDown"
        @pointermove="onSplitterPointerMove"
        @pointerup="finishSplitterResize"
        @pointercancel="finishSplitterResize"
        @dblclick="resetSideWidth"
        @keydown="onSplitterKeydown"
      >
        <span class="splitter-grip" aria-hidden="true" />
      </div>

      <!-- Right Secondary Column: Separate Next Preview & Controls Cards (with integrated numeric jumper) -->
      <aside class="presenter-side-col">
        <!-- Next Frame Preview Card (always visible) -->
        <div class="side-card next-preview-card">
          <div class="card-head">
            <span class="card-title">下一页预览</span>
            <span class="card-meta">{{ nextFrameInfo.label }}</span>
          </div>

          <button
            type="button"
            class="next-preview-box"
            :class="{ 'is-dark-screen': nextFrameInfo.kind !== 'slide' }"
            :disabled="!isMaster || loading || Boolean(error)"
            title="点击切到下一画面"
            @click="handleNextPreviewClick"
          >
            <template v-if="nextFrameInfo.kind === 'slide'">
              <img
                v-if="isBitmapView && nextSlideBitmapUrl"
                :src="nextSlideBitmapUrl"
                :alt="nextFrameInfo.label"
                class="next-bitmap-img"
                :class="bitmapFilterClass"
              />
              <div
                v-else-if="nextSlideSvg"
                class="next-svg-canvas"
                v-html="nextSlideSvg"
              />
            </template>

            <div v-else class="next-special-screen">
              <span>{{ nextFrameInfo.label }}</span>
            </div>
          </button>
        </div>

        <!-- Controls Card (always visible; clicking 切歌 expands integrated numeric jumper below) -->
        <div class="side-card controls-card">
          <div class="transport-row">
            <button
              type="button"
              class="ui-btn ui-btn-secondary transport-btn"
              :disabled="!isMaster || loading"
              title="上一页 (←)"
              @click="presenterPrev"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
              <span>上一页</span>
            </button>

            <button
              type="button"
              class="ui-btn ui-btn-primary transport-btn"
              :disabled="!isMaster || loading"
              title="下一页 (→ / Space)"
              @click="presenterNext"
            >
              <span>下一页</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>

          <div class="screen-action-row">
            <button
              type="button"
              class="ui-btn ui-btn-secondary"
              :class="{ active: isManualBlackout }"
              :disabled="!isMaster || !canToggleBlackout"
              :title="isManualBlackout ? '恢复当前画面 (B)' : '切换纯黑屏 (B)'"
              @click="presenterToggleBlackout"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="14" rx="2" fill="currentColor" fill-opacity="0.18" />
                <path d="M8 20h8" />
              </svg>
              <span>{{ isManualBlackout ? '恢复画面' : '纯黑屏' }}</span>
            </button>

            <button
              type="button"
              class="ui-btn ui-btn-secondary"
              :class="{ active: jumpOpen }"
              title="按序号精确切歌 (G)"
              :aria-expanded="jumpOpen"
              @click="toggleQuickJump"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="4" y1="9" x2="20" y2="9" />
                <line x1="4" y1="15" x2="20" y2="15" />
                <line x1="10" y1="3" x2="8" y2="21" />
                <line x1="16" y1="3" x2="14" y2="21" />
              </svg>
              <span>切歌</span>
            </button>
          </div>

          <!-- Integrated Numeric Song-Number Jumper (expands below 切歌 inside Controls Card) -->
          <Transition name="jumper-expand">
            <div v-if="jumpOpen" class="controls-jumper">
              <form class="switcher-form" @submit.prevent="submitQuickJump">
                <div :class="['ui-field', 'has-leading-icon', { 'has-trailing': Boolean(jumpQuery) }]">
                  <svg class="ui-field-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <line x1="4" y1="9" x2="20" y2="9" />
                    <line x1="4" y1="15" x2="20" y2="15" />
                    <line x1="10" y1="3" x2="8" y2="21" />
                    <line x1="16" y1="3" x2="14" y2="21" />
                  </svg>
                  <input
                    ref="jumpInputRef"
                    v-model="jumpQuery"
                    type="text"
                    inputmode="numeric"
                    class="ui-input jumper-input"
                    placeholder="输入诗歌序号..."
                    aria-label="输入诗歌序号"
                  />
                  <button
                    v-if="jumpQuery"
                    type="button"
                    class="ui-field-clear"
                    aria-label="清空序号"
                    @click="jumpQuery = ''"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                      <path d="M18 6 6 18" />
                      <path d="m6 6 12 12" />
                    </svg>
                  </button>
                </div>
              </form>

              <!-- Exact Multi-Tune Picker (only when an exact hymn number has multiple tunes) -->
              <div v-if="exactTuneChoices.length > 1" class="exact-tune-choices">
                <button
                  v-for="(s, idx) in exactTuneChoices"
                  :key="s.id"
                  type="button"
                  class="exact-tune-item"
                  @click="selectJumpMatch(s)"
                >
                  <span class="exact-tune-no">{{ s.displayNo }}</span>
                  <span class="exact-tune-title">{{ s.title }}</span>
                  <span class="exact-tune-tag">
                    {{ getTuneLabel(s, idx, exactTuneChoices.length, false) }}
                  </span>
                </button>
              </div>

              <!-- Optional Book Prefix Shortcuts (e.g. 短 / 附) -->
              <div v-if="bookPrefixes.length" class="numpad-prefix-row">
                <button
                  v-for="p in bookPrefixes"
                  :key="p"
                  type="button"
                  class="ui-btn ui-btn-secondary ui-sm numpad-prefix-btn"
                  @click="applyKeypadPrefix(p)"
                >
                  {{ p }}
                </button>
              </div>

              <!-- Compact 3x4 Numeric Keypad Jumper -->
              <div class="numpad-grid" role="group" aria-label="数字选歌键盘">
                <button
                  v-for="d in ['1', '2', '3', '4', '5', '6', '7', '8', '9']"
                  :key="d"
                  type="button"
                  class="ui-btn ui-btn-secondary numpad-key"
                  @click="appendKeypadDigit(d)"
                >
                  {{ d }}
                </button>

                <button
                  type="button"
                  class="ui-btn ui-btn-secondary numpad-key numpad-key-fn"
                  title="退格"
                  aria-label="退格"
                  :disabled="!jumpQuery"
                  @click="backspaceKeypad"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" />
                    <line x1="18" y1="9" x2="12" y2="15" />
                    <line x1="12" y1="9" x2="18" y2="15" />
                  </svg>
                </button>

                <button
                  type="button"
                  class="ui-btn ui-btn-secondary numpad-key"
                  @click="appendKeypadDigit('0')"
                >
                  0
                </button>

                <button
                  type="button"
                  class="ui-btn ui-btn-primary numpad-key numpad-key-go"
                  title="按序号跳转 (Enter)"
                  @click="submitQuickJump"
                >
                  跳转
                </button>
              </div>
            </div>
          </Transition>
        </div>
      </aside>
    </main>

    <!-- Draggable Horizontal Row Resizer (between Main Workspace & Bottom Filmstrip) -->
    <div
      class="presenter-h-splitter"
      :class="{ 'is-active': isResizingRow }"
      role="separator"
      aria-orientation="horizontal"
      aria-label="上下拖动调整底部缩略图栏高度"
      :aria-valuemin="MIN_STRIP_HEIGHT"
      :aria-valuemax="MAX_STRIP_HEIGHT_CAP"
      :aria-valuenow="stripHeight"
      tabindex="0"
      title="上下拖动调整高度，双击恢复默认"
      @pointerdown="onRowSplitterPointerDown"
      @pointermove="onRowSplitterPointerMove"
      @pointerup="finishRowSplitterResize"
      @pointercancel="finishRowSplitterResize"
      @dblclick="resetStripHeight"
      @keydown="onRowSplitterKeydown"
    >
      <span class="h-splitter-grip" aria-hidden="true" />
    </div>

    <!-- Bottom All-Pages Filmstrip -->
    <footer class="presenter-strip" :style="stripDynamicStyle">
      <div ref="stripRef" class="strip-scroll">
        <!-- Song Slide Thumbnails -->
        <template v-if="isBitmapView">
          <button
            v-for="(url, idx) in bitmapUrls"
            :key="`bmp-${idx}`"
            type="button"
            class="strip-thumb"
            :class="{
              'is-active':
                presenterState.stageView === 'slide' && presenterState.currentPage === idx + 1,
            }"
            :disabled="!isMaster"
            @click="presenterJumpToPage(idx + 1)"
          >
            <div class="thumb-preview">
              <img
                :src="url"
                :alt="`第 ${idx + 1} 页`"
                loading="lazy"
                class="thumb-bitmap-img"
                :class="bitmapFilterClass"
              />
            </div>
            <span class="thumb-label">{{ idx + 1 }}</span>
          </button>
        </template>

        <template v-else>
          <button
            v-for="(page, idx) in vectorRendered.pages"
            :key="`svg-${idx}`"
            type="button"
            class="strip-thumb"
            :class="{
              'is-active':
                presenterState.stageView === 'slide' && presenterState.currentPage === idx + 1,
            }"
            :disabled="!isMaster"
            @click="presenterJumpToPage(idx + 1)"
          >
            <div class="thumb-preview" v-html="page.svg" />
            <span class="thumb-label">{{ idx + 1 }}</span>
          </button>
        </template>

        <!-- Trailing Flow Tile: End Pure Blackout -->
        <button
          type="button"
          class="strip-thumb is-special"
          :class="{ 'is-active': isEndBlackoutActive }"
          :disabled="!isMaster"
          title="播完纯黑屏"
          @click="presenterGoEndBlackout"
        >
          <div class="thumb-preview is-dark">
            <span class="thumb-special-text">黑屏</span>
          </div>
          <span class="thumb-label">黑屏</span>
        </button>
      </div>
    </footer>

    <!-- Auto-Dismiss Floating Message Toast (no manual close required) -->
    <Transition name="presenter-toast-fade">
      <div
        v-if="toastMessage"
        class="presenter-toast"
        role="status"
        aria-live="polite"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.1"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.5" />
          <line x1="12" y1="8" x2="12" y2="12.5" />
          <circle cx="12" cy="16" r="0.8" fill="currentColor" stroke="none" />
        </svg>
        <span>{{ toastMessage }}</span>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.presenter-shell {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--ui-canvas-bg);
  color: var(--ui-text);
}

.presenter-shell.is-resizing {
  cursor: col-resize;
  user-select: none;
}

.presenter-shell.is-resizing-row {
  cursor: row-resize;
  user-select: none;
}

.presenter-shell.is-resizing .live-stage-frame,
.presenter-shell.is-resizing .presenter-side-col,
.presenter-shell.is-resizing-row .live-stage-frame,
.presenter-shell.is-resizing-row .presenter-side-col,
.presenter-shell.is-resizing-row .presenter-strip {
  pointer-events: none;
}

/* ── Top Bar ── */
.presenter-bar {
  height: 56px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0 1rem;
  background: var(--ui-header-bar-bg);
  border-bottom: 1px solid var(--ui-header-border);
  backdrop-filter: blur(18px) saturate(165%);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  z-index: 10;
}

.bar-left {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-width: 0;
  flex: 1 1 auto;
}

.song-no-badge {
  height: 28px;
  min-width: 34px;
  padding: 0 0.55rem;
  border-radius: var(--ui-radius-sm);
  border: 1px solid var(--ui-accent-soft-border);
  background: var(--ui-accent-soft-bg);
  color: var(--ui-accent);
  font-family: inherit;
  font-size: 0.82rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  flex-shrink: 0;
  transition: background var(--ui-duration-fast) ease, transform 0.12s ease;
}

.song-no-badge:hover {
  background: var(--ui-accent);
  color: var(--ui-accent-contrast);
}

.song-meta {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  min-width: 0;
}

.song-title {
  font-size: 0.96rem;
  font-weight: 700;
  color: var(--ui-text-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.song-book {
  font-size: 0.76rem;
  color: var(--ui-text-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.tune-switcher {
  flex-shrink: 0;
  margin-left: 0.2rem;
}

.bar-right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

.stage-status-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.42rem;
  height: 28px;
  padding: 0 0.65rem;
  border-radius: var(--ui-radius-pill);
  border: 1px solid var(--ui-border);
  background: var(--ui-surface);
  color: var(--ui-text-muted);
  font-size: 0.76rem;
  font-weight: 600;
  white-space: nowrap;
}

.stage-status-chip.is-online {
  border-color: var(--ui-accent-soft-border);
  color: var(--ui-text-strong);
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ui-text-muted);
  opacity: 0.55;
  flex-shrink: 0;
}

.status-dot.is-live {
  background: #22c55e;
  opacity: 1;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.2);
}

.status-dot.is-warn {
  background: #f59e0b;
  opacity: 1;
}

.master-conflict-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.48rem;
  padding: 0.16rem 0.22rem 0.16rem 0.68rem;
  border-radius: var(--ui-radius-pill);
  background: var(--ui-badge-warn-bg);
  color: var(--ui-badge-warn-text);
  font-size: 0.78rem;
  font-weight: 600;
}

.presenter-notice {
  flex-shrink: 0;
  padding: 0.45rem 1rem;
  background: var(--ui-badge-warn-bg);
  color: var(--ui-badge-warn-text);
  font-size: 0.8rem;
  font-weight: 500;
  text-align: center;
  border-bottom: 1px solid var(--ui-border);
}

/* ── Main 2-Column Workspace ── */
.presenter-main {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 16px var(--presenter-side-width, 316px);
  gap: 0;
  padding: 0.85rem 1rem;
}

.presenter-splitter {
  position: relative;
  width: 16px;
  cursor: col-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  user-select: none;
  outline: none;
}

.presenter-splitter::before {
  content: '';
  position: absolute;
  top: 0.4rem;
  bottom: 0.4rem;
  left: 50%;
  width: 1px;
  transform: translateX(-50%);
  background: var(--ui-divider);
  opacity: 0;
  transition: opacity var(--ui-duration-fast) ease, background var(--ui-duration-fast) ease;
}

.presenter-splitter:hover::before,
.presenter-splitter:focus-visible::before,
.presenter-splitter.is-active::before {
  opacity: 1;
}

.presenter-splitter.is-active::before {
  background: var(--ui-accent-soft-border);
}

.splitter-grip {
  position: relative;
  z-index: 1;
  width: 3px;
  height: 44px;
  border-radius: var(--ui-radius-pill);
  background: var(--ui-border-strong);
  opacity: 0.55;
  transition:
    width var(--ui-duration-fast) var(--ui-ease),
    height var(--ui-duration-fast) var(--ui-ease),
    background var(--ui-duration-fast) ease,
    opacity var(--ui-duration-fast) ease,
    box-shadow var(--ui-duration-fast) ease;
}

.presenter-splitter:hover .splitter-grip,
.presenter-splitter:focus-visible .splitter-grip {
  width: 4px;
  height: 58px;
  background: var(--ui-accent);
  opacity: 0.88;
}

.presenter-splitter:focus-visible .splitter-grip,
.presenter-splitter.is-active .splitter-grip {
  width: 4px;
  height: 64px;
  background: var(--ui-accent);
  opacity: 1;
  box-shadow: var(--ui-focus-ring);
}

.presenter-live-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.live-stage-frame {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
  border-radius: var(--ui-radius-lg);
  border: 1px solid var(--ui-card-border);
  background: var(--score-bg);
  box-shadow: var(--ui-card-shadow);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 10px 14px;
  transition: border-color var(--ui-duration-fast) ease;
}

.live-stage-frame.is-clickable {
  cursor: pointer;
}

.live-stage-frame.is-clickable:hover {
  border-color: var(--ui-accent-soft-border);
}

.live-stage-frame.is-dark-screen {
  background: #000000;
  padding: 0;
}

.frame-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  color: var(--ui-text-muted);
}

.frame-err {
  font-size: 0.88rem;
}

.mirror-slide-wrap {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.mirror-svg-canvas {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.mirror-svg-canvas :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
}

.mirror-blackout {
  width: 100%;
  height: 100%;
  background: #000000;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  position: relative;
}

.mirror-state-tag {
  padding: 0.28rem 0.72rem;
  border-radius: var(--ui-radius-pill);
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: rgba(241, 246, 255, 0.65);
  font-size: 0.78rem;
  font-weight: 500;
  letter-spacing: 0.04em;
}

/* ── Right Side Column (Separate Preview & Controls Cards) ── */
.presenter-side-col {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-height: 0;
  overflow-y: auto;
}

.side-card {
  border-radius: var(--ui-radius-lg);
  border: 1px solid var(--ui-card-border);
  background: var(--ui-card-bg);
  box-shadow: var(--ui-card-shadow);
  backdrop-filter: blur(16px) saturate(150%);
  -webkit-backdrop-filter: blur(16px) saturate(150%);
  padding: 0.8rem;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.card-title {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--ui-text-muted);
  letter-spacing: 0.02em;
}

.card-meta {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--ui-accent);
}

.next-preview-box {
  width: 100%;
  aspect-ratio: 16 / 10;
  border-radius: var(--ui-radius-md);
  border: 1px solid var(--ui-border);
  background: var(--score-bg);
  overflow: hidden;
  padding: 6px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    border-color var(--ui-duration-fast) ease,
    transform 0.14s var(--ui-ease);
}

.next-preview-box:hover:not(:disabled) {
  border-color: var(--ui-accent);
  transform: translateY(-1px);
}

.next-preview-box:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.next-preview-box.is-dark-screen {
  background: #000000;
  padding: 0;
}

.next-svg-canvas {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.next-svg-canvas :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
}

.next-bitmap-img,
.thumb-bitmap-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  display: block;
}

.next-special-screen {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  color: rgba(241, 246, 255, 0.58);
  font-size: 0.8rem;
  font-weight: 600;
}

.transport-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}

.transport-btn {
  height: 40px;
}

.screen-action-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}

.screen-action-row .ui-btn {
  min-width: 0;
  height: 38px;
}

/* ── Integrated Numeric Song-Number Jumper inside Controls Card ── */
.controls-jumper {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  padding-top: 0.65rem;
  border-top: 1px solid var(--ui-divider);
}

.jumper-expand-enter-active {
  transition: opacity 0.18s ease, transform 0.2s var(--ui-ease);
}

.jumper-expand-leave-active {
  transition: opacity 0.14s ease, transform 0.14s ease;
}

.jumper-expand-enter-from,
.jumper-expand-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.switcher-form {
  width: 100%;
}

.jumper-input {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.exact-tune-choices {
  display: flex;
  flex-direction: column;
  gap: 0.32rem;
  padding: 0.36rem;
  border-radius: var(--ui-radius-md);
  border: 1px solid var(--ui-accent-soft-border);
  background: var(--ui-accent-soft-bg);
}

.exact-tune-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.42rem 0.55rem;
  border-radius: var(--ui-radius-sm);
  border: 1px solid transparent;
  background: var(--ui-surface-card);
  color: var(--ui-text);
  font-family: inherit;
  font-size: 0.82rem;
  cursor: pointer;
  text-align: left;
  transition: background var(--ui-duration-fast) ease, border-color var(--ui-duration-fast) ease;
}

.exact-tune-item:hover {
  background: var(--ui-surface-hover);
  border-color: var(--ui-accent-soft-border);
}

.exact-tune-no {
  font-weight: 700;
  color: var(--ui-accent);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.exact-tune-title {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.exact-tune-tag {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--ui-text-muted);
  flex-shrink: 0;
}

.numpad-prefix-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.numpad-prefix-btn {
  min-width: 44px;
  font-weight: 600;
}

.numpad-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.42rem;
}

.numpad-key {
  height: 38px;
  font-size: 0.96rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  padding: 0;
}

.numpad-key-fn {
  font-size: 0.84rem;
}

.numpad-key-go {
  font-size: 0.84rem;
  font-weight: 600;
}

/* ── Horizontal Splitter & Bottom Filmstrip ── */
.presenter-h-splitter {
  position: relative;
  z-index: 6;
  height: 12px;
  margin: -6px 0;
  flex-shrink: 0;
  cursor: row-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  user-select: none;
  outline: none;
}

.presenter-h-splitter::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  transform: translateY(-50%);
  background: var(--ui-accent-soft-border);
  opacity: 0;
  transition: opacity var(--ui-duration-fast) ease, background var(--ui-duration-fast) ease;
}

.presenter-h-splitter:hover::before,
.presenter-h-splitter:focus-visible::before,
.presenter-h-splitter.is-active::before {
  opacity: 1;
}

.h-splitter-grip {
  position: relative;
  z-index: 1;
  width: 44px;
  height: 3px;
  border-radius: var(--ui-radius-pill);
  background: var(--ui-border-strong);
  opacity: 0.55;
  transition:
    width var(--ui-duration-fast) var(--ui-ease),
    height var(--ui-duration-fast) var(--ui-ease),
    background var(--ui-duration-fast) ease,
    opacity var(--ui-duration-fast) ease,
    box-shadow var(--ui-duration-fast) ease;
}

.presenter-h-splitter:hover .h-splitter-grip,
.presenter-h-splitter:focus-visible .h-splitter-grip {
  width: 58px;
  height: 4px;
  background: var(--ui-accent);
  opacity: 0.88;
}

.presenter-h-splitter:focus-visible .h-splitter-grip,
.presenter-h-splitter.is-active .h-splitter-grip {
  width: 64px;
  height: 4px;
  background: var(--ui-accent);
  opacity: 1;
  box-shadow: var(--ui-focus-ring);
}

.presenter-strip {
  height: var(--presenter-strip-height, 112px);
  flex-shrink: 0;
  border-top: 1px solid var(--ui-header-border);
  background: var(--ui-header-bar-bg);
  backdrop-filter: blur(18px) saturate(165%);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  display: flex;
  align-items: center;
  padding: 0 1rem;
}

.strip-scroll {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  width: 100%;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 0.4rem 0.1rem;
}

.strip-thumb {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.24rem;
  padding: 3px;
  border-radius: var(--ui-radius-md);
  border: 2px solid transparent;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  font-family: inherit;
  transition:
    border-color var(--ui-duration-fast) ease,
    background var(--ui-duration-fast) ease,
    transform 0.14s var(--ui-ease);
}

.strip-thumb:hover:not(:disabled) {
  background: var(--ui-surface-hover);
  color: var(--ui-text);
  transform: translateY(-1px);
}

.strip-thumb.is-active {
  border-color: var(--ui-accent);
  background: var(--ui-accent-soft-bg);
  color: var(--ui-accent);
}

.strip-thumb:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.thumb-preview {
  width: var(--thumb-w, 108px);
  height: var(--thumb-h, 66px);
  border-radius: 6px;
  border: 1px solid var(--ui-border);
  background: var(--score-bg);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 3px;
}

.thumb-preview :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
}

.thumb-preview.is-dark {
  background: #000000;
  border-color: rgba(255, 255, 255, 0.14);
}

.thumb-special-text {
  font-size: 0.72rem;
  font-weight: 600;
  color: rgba(241, 246, 255, 0.56);
}

.thumb-label {
  font-size: 0.71rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

/* Theme-matched bitmap filters */
.bmp-filter-pink {
  filter: sepia(0.1) hue-rotate(298deg) saturate(1.25) brightness(0.99) contrast(1.02);
}

.bmp-filter-sepia {
  filter: sepia(0.24) brightness(0.97) contrast(1.03);
}

.bmp-filter-dark {
  filter: invert(0.91) hue-rotate(180deg) contrast(1.06);
}

.bmp-filter-projection {
  filter: invert(0.94) hue-rotate(180deg) contrast(1.12);
}

/* ── Auto-Dismiss Floating Message Toast ── */
.presenter-toast {
  position: fixed;
  top: 68px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 60;
  pointer-events: none;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  max-width: min(420px, calc(100vw - 2rem));
  padding: 0.52rem 0.92rem;
  border-radius: var(--ui-radius-pill);
  border: 1px solid var(--ui-border);
  background: var(--ui-card-bg);
  color: var(--ui-badge-warn-text);
  box-shadow: var(--ui-card-shadow);
  backdrop-filter: blur(18px) saturate(165%);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  font-size: 0.82rem;
  font-weight: 600;
  line-height: 1.35;
}

.presenter-toast-fade-enter-active {
  transition: opacity 0.2s ease, transform 0.24s cubic-bezier(0.34, 1.45, 0.64, 1);
}

.presenter-toast-fade-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.presenter-toast-fade-enter-from,
.presenter-toast-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px) scale(0.96);
}

/* ── Responsive Narrow Screens ── */
@media (max-width: 920px) {
  .presenter-main {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(220px, 1fr) auto;
    gap: 0.9rem;
    overflow-y: auto;
  }

  .presenter-splitter {
    display: none;
  }

  .presenter-side-col {
    flex-direction: row;
    overflow: visible;
  }

  .side-card {
    flex: 1 1 0;
  }
}

@media (max-width: 640px) {
  .song-book,
  .stage-status-chip span:last-child {
    display: none;
  }

  .presenter-side-col {
    flex-direction: column;
  }
}
</style>
