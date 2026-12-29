<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import UiSelect from '@/components/UiSelect.vue'
import JianpuRenderer from '@/components/JianpuRenderer.vue'
import BitmapRenderer from '@/components/BitmapRenderer.vue'
import {
  loadManifest,
  evictBundleMemoryCache,
  getSongDsl,
  songHasVector,
  songHasBitmap,
  getSongBitmapUrls,
} from '@/jianpu/scoreStore.js'
import {
  cacheState,
  cancelCacheTask,
  clearAllOfflineCache,
  deleteCachedBook,
  deleteCachedBookBitmaps,
  deleteCachedVectorBundle,
  downloadAndCacheBookBitmaps,
  downloadAndCacheVectorBundle,
  formatCacheBytes,
  getBookBitmapFilenames,
  refreshCacheSummary,
  scheduleInitialProjectionAutoCache,
} from '@/jianpu/offlineCache.js'
import { DEFAULT_SITE_CONFIG, loadSiteConfig } from '@/config/siteConfig.js'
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

const router = useRouter()
const {
  userPrefs,
  isModifiedFromDefault,
  initUserPrefs,
  updateUserPrefs,
  resetUserPrefs,
} = useUserPrefs()
const {
  presenterState,
  presenterSupported,
  presenterUnsupportedReason,
  isMaster,
  otherMasterActive,
  stageConnected,
  popupBlockedNotice,
  stageNotice,
  stageStatusLabel,
  initMasterChannel,
  claimMasterControl,
  openStageWindow,
  closeStageWindow,
  pushSongToStage,
  setStageToBlackout,
} = usePresenterChannel()

const siteConfig = ref(DEFAULT_SITE_CONFIG)
const manifest = ref(null)
const loading = ref(true)
const error = ref('')

const searchInputRef = ref(null)
const bookSelectRef = ref(null)
const extraThemeSelectRef = ref(null)
const tocMainRef = ref(null)
const mainHeaderRef = ref(null)
const mainScrollRef = ref(null)
const mainContentOuterRef = ref(null)
const mainContentRef = ref(null)
const collapsedBarRef = ref(null)
const searchQuery = ref('')

const activeBookId = computed({
  get: () => userPrefs.activeBookId,
  set: (val) => updateUserPrefs({ activeBookId: val }),
})
const layoutMode = computed({
  get: () => userPrefs.layoutMode,
  set: (val) => updateUserPrefs({ layoutMode: val }),
})
const defaultOpenMode = computed({
  get: () => userPrefs.openMode,
  set: (val) => updateUserPrefs({ openMode: val }),
})
const projectionMode = computed({
  get: () => (presenterSupported.value ? userPrefs.projectionMode : 'fullscreen'),
  set: (val) => {
    if (val === 'presenter' && !presenterSupported.value) return
    updateUserPrefs({ projectionMode: val })
  },
})
const isPresenterProjectionMode = computed(
  () =>
    presenterSupported.value &&
    defaultOpenMode.value === 'projection' &&
    projectionMode.value === 'presenter'
)
const showTocPresenterBanner = computed(
  () =>
    !previewActive.value &&
    ((isMaster.value && stageConnected.value) ||
      (!isMaster.value && otherMasterActive.value && isPresenterProjectionMode.value))
)
const globalTheme = computed({
  get: () => userPrefs.theme,
  set: (val) => updateUserPrefs({ theme: val }),
})
const globalFontScale = computed({
  get: () => userPrefs.fontScale,
  set: (val) => updateUserPrefs({ fontScale: val }),
})
const globalShowChords = computed({
  get: () => userPrefs.showChords,
  set: (val) => updateUserPrefs({ showChords: val }),
})
const globalPreferredFormat = computed({
  get: () => userPrefs.preferredFormat,
  set: (val) => updateUserPrefs({ preferredFormat: val }),
})
const globalBitmapInvert = computed({
  get: () => userPrefs.bitmapInvertInDark,
  set: (val) => updateUserPrefs({ bitmapInvertInDark: val }),
})
const globalAutoCacheVector = computed({
  get: () => userPrefs.autoCacheVector,
  set: (val) => updateUserPrefs({ autoCacheVector: val }),
})

const hasHybridBooks = computed(
  () => Boolean(manifest.value?.books?.some((b) => b.format === 'hybrid'))
)
const hasBitmapBooks = computed(
  () =>
    Boolean(
      manifest.value?.books?.some(
        (b) => b.format === 'bitmap' || b.format === 'hybrid'
      )
    )
)

// Active visible 100-block key for quick-jump highlighting & sticky header blur state
const activeBlockKey = ref('')
const highlightedBlockKey = ref('')
const isScrolled = ref(false)
const blockTocRailRef = ref(null)
const railOpen = ref(false)
const railFocused = ref(false)
let railReopenBlockedUntil = 0
let railCollapsePoint = null
let manualJumpLockUntil = 0
let jumpHighlightTimer = null

const isRailExpanded = computed(() => railOpen.value || railFocused.value)

// Morphing right control capsule state & synced layout metrics
const controlCapsuleRef = ref(null)
const sidebarOpen = ref(false)
const consoleLevel = ref('root') // 'root' | 'settings' | 'cache'
const lastSubLevel = ref('settings') // 'settings' | 'cache'
const cacheNotice = ref('')
let cacheNoticeTimer = null
let panelResetTimer = null
let sidebarDismissOrigin = null
const OUTSIDE_INTERACTIVE_SELECTOR =
  '.toc-btn, .toc-list-item, .ui-modal-backdrop, .ui-modal, .ui-select-capsule, button, a, input, select, textarea, [role="button"]'
const capsuleRight = ref(36)
const capsuleClosedTop = ref(13)
const capsuleClosedWidth = ref(86)
const capsuleOpenTop = ref(77)
const capsuleOpenHeight = ref(640)
let layoutObserver = null

const capsuleDynamicStyle = computed(() => ({
  '--capsule-right': `${capsuleRight.value}px`,
  '--capsule-closed-top': `${capsuleClosedTop.value}px`,
  '--capsule-closed-width': `${capsuleClosedWidth.value}px`,
  '--capsule-open-top': `${capsuleOpenTop.value}px`,
  '--capsule-open-height': `${capsuleOpenHeight.value}px`,
}))

// Fullscreen state on main header
const isFullscreen = ref(false)
const fullscreenSupported = ref(true)

const enabledModes = computed(() => siteConfig.value.toc.enabledModes)
const hoverDelayMs = computed(() => siteConfig.value.toc.hoverDelayMs)
const mergeMultiTune = computed(() => siteConfig.value.toc.mergeMultiTune)

// Delayed floating tooltip state for grid number buttons
const hoverTooltipRef = ref(null)
const hoveredTooltip = ref(null) // { entry, x, y, placement: 'top' | 'bottom', arrowX }
let hoverTimer = null

// Intermediate tune selector modal for hymns with multiple tunes
const tunePicker = ref(null) // { entry, variants, targetMode }
// Confirm dialog for resetting display preferences to site defaults
const resetConfirmOpen = ref(false)

// Responsive viewport detector (matches @media (max-width: 720px))
const isMobileViewport = ref(
  typeof window !== 'undefined' ? window.innerWidth <= 720 : false
)
let mobileMediaQuery = null

// Live display settings preview state
const previewActive = ref(false)
const previewSong = ref(null)
const previewSongInput = ref('')
const previewInputRef = ref(null)
const previewInputError = ref('')
const previewLoading = ref(false)
const previewError = ref('')
const previewDsl = ref('')
const previewBitmapUrls = ref([])
const previewRenderKind = ref('vector') // 'vector' | 'bitmap'
const previewCurrentPage = ref(1)
const previewTotalPages = ref(1)
let previewLoadSeq = 0
let previewWheelTimer = null
let previewTouchStartX = 0
let previewTouchStartY = 0

const isPreviewProjection = computed(() => defaultOpenMode.value === 'projection')

const hasPendingPreviewQuery = computed(() => {
  const q = previewSongInput.value.trim().toLowerCase()
  if (!q) return false
  if (!previewSong.value) return true
  return (
    previewSong.value.displayNo.toLowerCase() !== q &&
    String(previewSong.value.no) !== q
  )
})

function stripTuneSuffix(title) {
  return String(title || '').replace(TUNE_SUFFIX_RE, '').trim()
}

function hasDistinctVariantTitles(variants) {
  if (!variants || variants.length <= 1) return false
  const titles = new Set(variants.map((v) => stripTuneSuffix(v.title)).filter(Boolean))
  return titles.size > 1
}

function getTuneLabel(song, index, total) {
  const m = String(song?.title || '').match(TUNE_SUFFIX_RE)
  if (m) return m[1]
  if (total <= 1) return ''
  return `第${CN_NUMS[index] || index + 1}调`
}

function isFullscreenActive() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement)
}

function toggleFullscreen() {
  if (!fullscreenSupported.value) return
  if (isFullscreenActive()) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen
    if (exit) exit.call(document)
  } else {
    const req =
      document.documentElement.requestFullscreen ||
      document.documentElement.webkitRequestFullscreen
    if (req) req.call(document.documentElement)
  }
}

function onFullscreenChange() {
  isFullscreen.value = isFullscreenActive()
}

function changeFontScale(delta) {
  globalFontScale.value = Number((globalFontScale.value + delta).toFixed(2))
}

function resetFontScale() {
  globalFontScale.value = siteConfig.value.viewer.defaultFontScale
}

function handleResetPrefs() {
  if (!isModifiedFromDefault.value) return
  resetConfirmOpen.value = true
}

function closeResetConfirm() {
  resetConfirmOpen.value = false
}

function confirmResetPrefs() {
  resetUserPrefs(siteConfig.value)
  resetConfirmOpen.value = false
}

const isExtraThemeActive = computed(() =>
  EXTRA_THEME_LIST.some((t) => t.id === globalTheme.value)
)

function openSettingsLayer() {
  bookSelectRef.value?.close?.()
  lastSubLevel.value = 'settings'
  consoleLevel.value = 'settings'
}

function openCacheLayer() {
  bookSelectRef.value?.close?.()
  extraThemeSelectRef.value?.close?.()
  lastSubLevel.value = 'cache'
  consoleLevel.value = 'cache'
  refreshCacheSummary()
}

function showCacheNotice(msg) {
  cacheNotice.value = msg
  clearTimeout(cacheNoticeTimer)
  cacheNoticeTimer = setTimeout(() => {
    cacheNotice.value = ''
  }, 3200)
}

const cacheBookTotalBytes = computed(() => cacheState.vectorBytes + cacheState.bitmapBytes)
const hasAnyCache = computed(() => cacheState.totalBytes > 0)

const bookBitmapCounts = computed(() => {
  const map = new Map()
  if (!manifest.value?.books) return map
  for (const b of manifest.value.books) {
    map.set(Number(b.id), getBookBitmapFilenames(manifest.value, b.id).length)
  }
  return map
})

function getBookCacheEntry(bookId) {
  return cacheState.books[String(bookId)] || null
}

function getBookCacheSize(bookId) {
  return getBookCacheEntry(bookId)?.totalBytes || 0
}

function getBookVectorModes(book) {
  if (!book || !book.files || typeof book.files !== 'object') return []
  const cachedModes = Object.keys(getBookCacheEntry(book.id)?.modes || {})
  const ordered = [...enabledModes.value, ...cachedModes]
  const seen = new Set()
  const list = []
  for (const m of ordered) {
    if (!seen.has(m) && book.files[m]) {
      seen.add(m)
      list.push(m)
    }
  }
  return list
}

function isBookModeCached(bookId, mode) {
  return Boolean(getBookCacheEntry(bookId)?.modes?.[mode])
}

function getBookModeBytes(bookId, mode) {
  return getBookCacheEntry(bookId)?.modes?.[mode]?.bytes || 0
}

function isVectorTaskRunning(bookId, mode) {
  return Boolean(cacheState.tasks[`vector:${Number(bookId)}:${mode}`])
}

function getBitmapTask(bookId) {
  return cacheState.tasks[`bitmap:${Number(bookId)}`] || null
}

function getBookTotalBitmapPages(bookId) {
  return bookBitmapCounts.value.get(Number(bookId)) || 0
}

function getBookCachedBitmapPages(bookId) {
  return getBookCacheEntry(bookId)?.bitmapCount || 0
}

async function toggleBookVectorCache(book, mode) {
  if (!book) return
  if (isVectorTaskRunning(book.id, mode)) return
  if (isBookModeCached(book.id, mode)) {
    await deleteCachedVectorBundle(book.id, mode)
    evictBundleMemoryCache(book.id, mode)
    showCacheNotice(`已删除「${book.name}」${MODE_LABELS[mode]}缓存`)
    return
  }
  try {
    await downloadAndCacheVectorBundle(book.id, mode, import.meta.env.BASE_URL, {
      exportedAt: manifest.value?.exportedAt || '',
    })
    showCacheNotice(`已缓存「${book.name}」${MODE_LABELS[mode]}版`)
  } catch (e) {
    showCacheNotice(e?.message || '缓存失败，请检查网络连接')
  }
}

async function handleCacheBookBitmaps(book) {
  if (!book || !manifest.value) return
  if (getBitmapTask(book.id)) {
    cancelCacheTask(`bitmap:${Number(book.id)}`)
    return
  }
  try {
    const res = await downloadAndCacheBookBitmaps(
      manifest.value,
      book.id,
      import.meta.env.BASE_URL
    )
    if (!res) return
    if (res.cancelled) {
      showCacheNotice(`已暂停「${book.name}」位图缓存（已保留 ${res.cached} 页）`)
    } else if (res.failed > 0) {
      showCacheNotice(`「${book.name}」已缓存 ${res.cached}/${res.total} 页，${res.failed} 页失败`)
    } else {
      showCacheNotice(`「${book.name}」全部 ${res.total} 页位图已缓存`)
    }
  } catch (e) {
    showCacheNotice(e?.message || '位图缓存失败')
  }
}

async function handleDeleteBookBitmaps(book) {
  if (!book) return
  await deleteCachedBookBitmaps(book.id)
  showCacheNotice(`已清除「${book.name}」位图缓存`)
}

async function handleDeleteBookCache(book) {
  if (!book) return
  await deleteCachedBook(book.id)
  evictBundleMemoryCache(book.id)
  showCacheNotice(`已删除「${book.name}」全部本地缓存`)
}

async function handleClearAllCache() {
  if (!hasAnyCache.value) return
  await clearAllOfflineCache()
  evictBundleMemoryCache()
  showCacheNotice('已清空全部本地缓存')
}

function openGuidePage() {
  stopPreview()
  bookSelectRef.value?.close?.()
  extraThemeSelectRef.value?.close?.()
  sidebarOpen.value = false
  router.push({ name: 'guide' })
}

function backToConsoleRoot() {
  stopPreview()
  extraThemeSelectRef.value?.close?.()
  consoleLevel.value = 'root'
}

function findPreviewSong(rawQuery) {
  const entries = bookMergedEntries.value
  if (!entries.length) return null
  const q = String(rawQuery || '').trim().toLowerCase()
  if (!q) return null

  const exactDisplay = entries.find((e) => e.displayNo.toLowerCase() === q)
  if (exactDisplay) return exactDisplay.variants[0]

  const exactRegularNo = entries.find((e) => !e.isShort && String(e.no) === q)
  if (exactRegularNo) return exactRegularNo.variants[0]

  const exactAnyNo = entries.find((e) => String(e.no) === q)
  if (exactAnyNo) return exactAnyNo.variants[0]

  const partial = entries.find(
    (e) =>
      e.displayNo.toLowerCase().includes(q) ||
      e.title.toLowerCase().includes(q)
  )
  return partial ? partial.variants[0] : null
}

function pickRandomPreviewSong(excludeId = null) {
  const entries = bookMergedEntries.value
  if (!entries.length) return null
  if (entries.length === 1) return entries[0].variants[0]
  const pool =
    excludeId !== null
      ? entries.filter((e) => e.variants[0]?.id !== excludeId)
      : entries
  const list = pool.length ? pool : entries
  const chosen = list[Math.floor(Math.random() * list.length)]
  return chosen?.variants?.[0] || null
}

async function loadPreviewSong(song) {
  if (!song) return
  const seq = ++previewLoadSeq
  previewSong.value = song
  previewLoading.value = true
  previewError.value = ''
  previewCurrentPage.value = 1
  previewTotalPages.value = 1

  try {
    const baseUrl = import.meta.env.BASE_URL
    const hasVec = songHasVector(song)
    const hasBmp = songHasBitmap(song)
    previewBitmapUrls.value = hasBmp ? getSongBitmapUrls(song, baseUrl) : []

    let targetKind = 'vector'
    if (hasVec && hasBmp) {
      targetKind = globalPreferredFormat.value
    } else if (hasBmp) {
      targetKind = 'bitmap'
    }
    previewRenderKind.value = targetKind

    if (targetKind === 'bitmap') {
      previewDsl.value = ''
      previewTotalPages.value = Math.max(1, previewBitmapUrls.value.length)
    } else {
      const dslText = await getSongDsl(
        song.id,
        song.bookId,
        defaultOpenMode.value,
        baseUrl,
        { autoCache: userPrefs.autoCacheVector }
      )
      if (seq !== previewLoadSeq) return
      previewDsl.value = dslText
    }
  } catch (e) {
    if (seq !== previewLoadSeq) return
    previewError.value = e?.message || '预览歌谱加载失败'
  } finally {
    if (seq === previewLoadSeq) {
      previewLoading.value = false
    }
  }
}

function startPreviewWithSong(song) {
  if (!song) return
  previewInputError.value = ''
  clearHoverTooltip()
  railOpen.value = false
  railFocused.value = false
  bookSelectRef.value?.close?.()
  extraThemeSelectRef.value?.close?.()
  previewInputRef.value?.blur?.()

  previewActive.value = true
  if (isMobileViewport.value) {
    sidebarOpen.value = false
  }
  loadPreviewSong(song)
}

function handlePreviewAction() {
  if (!bookMergedEntries.value.length) {
    previewInputError.value = '当前诗歌本暂无可预览的诗歌'
    return
  }
  const q = previewSongInput.value.trim()
  if (q) {
    const matched = findPreviewSong(q)
    if (!matched) {
      previewInputError.value = `当前诗歌本未找到「${q}」`
      previewInputRef.value?.focus?.()
      return
    }
    startPreviewWithSong(matched)
    return
  }
  const randomSong = pickRandomPreviewSong(previewSong.value?.id ?? null)
  if (randomSong) {
    startPreviewWithSong(randomSong)
  }
}

function triggerRandomPreview() {
  if (!bookMergedEntries.value.length) {
    previewInputError.value = '当前诗歌本暂无可预览的诗歌'
    return
  }
  previewSongInput.value = ''
  previewInputError.value = ''
  const randomSong = pickRandomPreviewSong(previewSong.value?.id ?? null)
  if (randomSong) {
    startPreviewWithSong(randomSong)
  }
}

function stopPreview() {
  previewLoadSeq++
  previewActive.value = false
  previewLoading.value = false
  previewError.value = ''
}

function exitMobilePreviewToSettings() {
  stopPreview()
  lastSubLevel.value = 'settings'
  consoleLevel.value = 'settings'
  sidebarOpen.value = true
}

function onPreviewParsed(info) {
  previewTotalPages.value = Math.max(1, info?.totalPages || 1)
  if (previewCurrentPage.value > previewTotalPages.value) {
    previewCurrentPage.value = 1
  }
}

function onPreviewBitmapReady(info) {
  previewTotalPages.value = Math.max(1, info?.totalPages || 1)
  if (previewCurrentPage.value > previewTotalPages.value) {
    previewCurrentPage.value = 1
  }
}

function previewPrevPage() {
  if (!isPreviewProjection.value || previewTotalPages.value <= 1) return
  previewCurrentPage.value =
    previewCurrentPage.value > 1
      ? previewCurrentPage.value - 1
      : previewTotalPages.value
}

function previewNextPage() {
  if (!isPreviewProjection.value || previewTotalPages.value <= 1) return
  previewCurrentPage.value =
    previewCurrentPage.value < previewTotalPages.value
      ? previewCurrentPage.value + 1
      : 1
}

function onPreviewStageClick(e) {
  if (!isPreviewProjection.value || previewLoading.value || previewError.value) return
  if (e.target.closest('button')) return
  previewNextPage()
}

function onPreviewStageWheel(e) {
  if (!isPreviewProjection.value || previewLoading.value || previewTotalPages.value <= 1) return
  e.preventDefault()
  if (previewWheelTimer) return
  if (e.deltaY > 0) previewNextPage()
  else if (e.deltaY < 0) previewPrevPage()
  previewWheelTimer = setTimeout(() => {
    previewWheelTimer = null
  }, 280)
}

function onPreviewTouchStart(e) {
  if (!isPreviewProjection.value || previewTotalPages.value <= 1) return
  previewTouchStartX = e.touches[0].clientX
  previewTouchStartY = e.touches[0].clientY
}

function onPreviewTouchEnd(e) {
  if (!isPreviewProjection.value || previewTotalPages.value <= 1) return
  const dx = e.changedTouches[0].clientX - previewTouchStartX
  const dy = e.changedTouches[0].clientY - previewTouchStartY
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50) {
    if (dx < 0) previewNextPage()
    else previewPrevPage()
  }
}

function onMobileMediaChange(e) {
  isMobileViewport.value = e.matches
}

watch(activeBookId, async () => {
  stopPreview()
  previewSong.value = null
  previewSongInput.value = ''
  previewInputError.value = ''
  clearHoverTooltip()
  closeTunePicker()
  railOpen.value = false
  railFocused.value = false
  clearJumpHighlight()
  await nextTick()
  if (mainScrollRef.value) mainScrollRef.value.scrollTop = 0
  isScrolled.value = false
  activeBlockKey.value = largeGroups.value[0]?.key || ''
})

watch(sidebarOpen, (open) => {
  clearTimeout(panelResetTimer)
  sidebarDismissOrigin = null
  if (open) {
    railOpen.value = false
    railFocused.value = false
  } else {
    bookSelectRef.value?.close?.()
    extraThemeSelectRef.value?.close?.()
    if (previewActive.value && isMobileViewport.value) {
      return
    }
    if (previewActive.value && !isMobileViewport.value) {
      stopPreview()
    }
    panelResetTimer = setTimeout(() => {
      consoleLevel.value = 'root'
    }, 340)
  }
})

watch(defaultOpenMode, () => {
  if (previewActive.value && previewSong.value) {
    loadPreviewSong(previewSong.value)
  }
})

watch([defaultOpenMode, projectionMode], ([modeVal, projVal], [prevMode, prevProj]) => {
  const wasPresenter = prevMode === 'projection' && prevProj === 'presenter'
  const isNowPresenter = modeVal === 'projection' && projVal === 'presenter'
  if (wasPresenter && !isNowPresenter && isMaster.value && stageConnected.value) {
    setStageToBlackout()
  }
})

watch(globalPreferredFormat, () => {
  if (
    previewActive.value &&
    previewSong.value &&
    songHasVector(previewSong.value) &&
    songHasBitmap(previewSong.value)
  ) {
    loadPreviewSong(previewSong.value)
  }
})

watch(isMobileViewport, (mobile) => {
  if (!previewActive.value) return
  if (mobile) {
    sidebarOpen.value = false
  } else {
    lastSubLevel.value = 'settings'
    consoleLevel.value = 'settings'
    sidebarOpen.value = true
  }
})

watch(isRailExpanded, (open) => {
  if (open) clearHoverTooltip()
})

watch([layoutMode, searchQuery], () => {
  clearHoverTooltip()
})

const activeBook = computed(
  () => manifest.value?.books?.find((b) => b.id === activeBookId.value) || null
)

const bookOptions = computed(() =>
  (manifest.value?.books || []).map((book) => ({
    value: book.id,
    label: formatBookOption(book),
  }))
)

// Merge songs in the active book that share the same displayNo (e.g. 第一调 / 第二调)
const bookMergedEntries = computed(() => {
  if (!manifest.value?.songs) return []
  if (!mergeMultiTune.value) {
    return manifest.value.songs
      .filter((s) => s.bookId === activeBookId.value)
      .map((s) => ({
        key: `${s.bookId}:${s.id}`,
        bookId: s.bookId,
        no: s.no,
        displayNo: s.displayNo,
        isShort: Boolean(s.isShort),
        title: s.title,
        category: s.category || '',
        firstLine: s.firstLine || '',
        variants: [s],
      }))
  }
  const byNo = new Map()
  const ordered = []

  for (const s of manifest.value.songs) {
    if (s.bookId !== activeBookId.value) continue
    let entry = byNo.get(s.displayNo)
    if (!entry) {
      entry = {
        key: `${s.bookId}:${s.displayNo}`,
        bookId: s.bookId,
        no: s.no,
        displayNo: s.displayNo,
        isShort: Boolean(s.isShort),
        title: stripTuneSuffix(s.title),
        category: s.category || '',
        firstLine: s.firstLine || '',
        variants: [],
      }
      byNo.set(s.displayNo, entry)
      ordered.push(entry)
    }
    entry.variants.push(s)
  }

  for (const entry of ordered) {
    if (entry.variants.length > 1) {
      entry.variants.sort((a, b) => {
        const aMt = String(a.mt || '').trim().toLowerCase()
        const bMt = String(b.mt || '').trim().toLowerCase()
        if (aMt !== bMt) return aMt.localeCompare(bMt)
        const aSuffixed = TUNE_SUFFIX_RE.test(a.title) ? 1 : 0
        const bSuffixed = TUNE_SUFFIX_RE.test(b.title) ? 1 : 0
        if (aSuffixed !== bSuffixed) return aSuffixed - bSuffixed
        return a.id - b.id
      })
      entry.hasDistinctTitles = hasDistinctVariantTitles(entry.variants)
      entry.title = entry.hasDistinctTitles
        ? entry.variants.map((v) => v.title).join(' / ')
        : stripTuneSuffix(entry.variants[0].title)
      entry.firstLine = entry.variants[0].firstLine || entry.firstLine
    }
  }

  return ordered
})

function songMatchesQuery(s, q) {
  return (
    s.displayNo.toLowerCase().includes(q) ||
    String(s.no) === q ||
    s.title.toLowerCase().includes(q) ||
    s.initial.toLowerCase() === q ||
    (s.firstLine && s.firstLine.toLowerCase().includes(q))
  )
}

const filteredEntries = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const result = []

  for (const entry of bookMergedEntries.value) {
    if (!q) {
      result.push({ ...entry, matchedVariants: entry.variants })
      continue
    }

    const qMatched = entry.variants.filter((v) => songMatchesQuery(v, q))
    if (qMatched.length) {
      result.push({ ...entry, matchedVariants: qMatched })
    }
  }

  return result
})

const hasActiveFilter = computed(() => Boolean(searchQuery.value.trim()))

const effectiveLayout = computed(() => {
  if (searchQuery.value.trim()) return 'list'
  return layoutMode.value
})

function buildHundredBlocks(entries, keyPrefix, useNumericBuckets) {
  const blocks = []
  if (!entries.length) return blocks

  if (useNumericBuckets) {
    const buckets = new Map()
    for (const entry of entries) {
      const bucketIdx = Math.max(0, Math.floor((Number(entry.no) - 1) / 100))
      if (!buckets.has(bucketIdx)) buckets.set(bucketIdx, [])
      buckets.get(bucketIdx).push(entry)
    }
    const sortedKeys = Array.from(buckets.keys()).sort((a, b) => a - b)
    for (const bucketIdx of sortedKeys) {
      const items = buckets.get(bucketIdx)
      const first = items[0]
      const last = items[items.length - 1]
      blocks.push({
        key: `${keyPrefix}-${bucketIdx}`,
        range: first && last ? `${first.displayNo} – ${last.displayNo}` : '',
        shortRange: first && last ? `${first.displayNo} - ${last.displayNo}` : '',
        count: items.length,
        items,
      })
    }
    return blocks
  }

  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100)
    const first = chunk[0]
    const last = chunk[chunk.length - 1]
    blocks.push({
      key: `${keyPrefix}-${i}`,
      range: first && last ? `${first.displayNo} – ${last.displayNo}` : '',
      shortRange: first && last ? `${first.displayNo} - ${last.displayNo}` : '',
      count: chunk.length,
      items: chunk,
    })
  }
  return blocks
}

// Group merged entries into 100-number blocks (1-100, 101-200, ..., 短1-短42)
const largeGroups = computed(() => {
  const list = filteredEntries.value
  if (!list.length) return []

  const regularEntries = list.filter((e) => !e.isShort)
  const shortEntries = list.filter((e) => e.isShort)
  return [
    ...buildHundredBlocks(regularEntries, 'reg', true),
    ...buildHundredBlocks(shortEntries, 'short', true),
  ]
})

watch(
  largeGroups,
  (groups) => {
    if (!groups.length) {
      activeBlockKey.value = ''
    } else if (!groups.some((g) => g.key === activeBlockKey.value)) {
      activeBlockKey.value = groups[0].key
    }
  },
  { immediate: true }
)

function clearJumpHighlight() {
  if (jumpHighlightTimer) {
    clearTimeout(jumpHighlightTimer)
    jumpHighlightTimer = null
  }
  highlightedBlockKey.value = ''
}

function triggerBlockHighlight(blockKey) {
  clearJumpHighlight()
  highlightedBlockKey.value = blockKey
  jumpHighlightTimer = setTimeout(() => {
    jumpHighlightTimer = null
    highlightedBlockKey.value = ''
  }, 1150)
}

function onRailMouseEnter() {
  if (sidebarOpen.value) return
  if (Date.now() < railReopenBlockedUntil) return
  if (typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches) {
    railCollapsePoint = null
    railOpen.value = true
  }
}

function onRailMouseMove(event) {
  if (railOpen.value || sidebarOpen.value) return
  if (Date.now() < railReopenBlockedUntil) return
  if (typeof window === 'undefined' || !window.matchMedia?.('(hover: hover)').matches) return
  if (railCollapsePoint) {
    const moved = Math.hypot(
      event.clientX - railCollapsePoint.x,
      event.clientY - railCollapsePoint.y
    )
    if (moved < 6) return
    railCollapsePoint = null
  }
  railOpen.value = true
}

function onRailMouseLeave() {
  railCollapsePoint = null
  if (typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches) {
    railOpen.value = false
  }
}

function onRailContainerClick() {
  if (sidebarOpen.value) return
  if (!railOpen.value) {
    railCollapsePoint = null
    railReopenBlockedUntil = 0
    railOpen.value = true
  }
}

function onRailFocusIn(event) {
  if (sidebarOpen.value) return
  if (event.target instanceof Element && event.target.matches(':focus-visible')) {
    railFocused.value = true
  }
}

function onRailFocusOut(event) {
  const next = event.relatedTarget
  if (!next || !blockTocRailRef.value?.contains(next)) {
    railFocused.value = false
  }
}

function isOutsideInteractiveTarget(target) {
  return target instanceof Element && Boolean(target.closest(OUTSIDE_INTERACTIVE_SELECTOR))
}

function onDocumentPointerDown(e) {
  if (
    (railOpen.value || railFocused.value) &&
    blockTocRailRef.value &&
    !blockTocRailRef.value.contains(e.target)
  ) {
    railOpen.value = false
    railFocused.value = false
  }

  sidebarDismissOrigin = null
  if (previewActive.value) return
  if (!sidebarOpen.value || tunePicker.value || resetConfirmOpen.value) return
  if (e.pointerType === 'mouse' && e.button !== 0) return
  if (controlCapsuleRef.value && controlCapsuleRef.value.contains(e.target)) return
  if (isOutsideInteractiveTarget(e.target)) return

  sidebarDismissOrigin = { x: e.clientX, y: e.clientY }
}

function onDocumentPointerUp(e) {
  const origin = sidebarDismissOrigin
  sidebarDismissOrigin = null
  if (previewActive.value) return
  if (!origin || !sidebarOpen.value || tunePicker.value || resetConfirmOpen.value) return
  if (controlCapsuleRef.value && controlCapsuleRef.value.contains(e.target)) return
  if (isOutsideInteractiveTarget(e.target)) return
  if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 8) return

  sidebarOpen.value = false
}

function onDocumentPointerCancel() {
  sidebarDismissOrigin = null
}

function onRailItemClick(blockKey, event) {
  event?.currentTarget?.blur?.()
  railOpen.value = false
  railFocused.value = false
  railReopenBlockedUntil = Date.now() + 340
  railCollapsePoint =
    event && typeof event.clientX === 'number'
      ? { x: event.clientX, y: event.clientY }
      : null
  scrollToBlock(blockKey, { closeSidebar: false })
}

function measureLayoutMetrics() {
  const shellEl = tocMainRef.value
  const contentEl = mainContentRef.value
  if (!shellEl) return

  const shellRect = shellEl.getBoundingClientRect()
  let rightSpace = 36

  if (contentEl) {
    const contentRect = contentEl.getBoundingClientRect()
    rightSpace = Math.max(0, shellRect.right - contentRect.right)
    capsuleRight.value = Math.max(8, Math.round(rightSpace))
  }

  const headerHeight = mainHeaderRef.value?.offsetHeight || 70
  capsuleClosedTop.value = Math.max(6, Math.round((headerHeight - 44) / 2))

  if (collapsedBarRef.value) {
    const measuredClosedW = Math.ceil(collapsedBarRef.value.offsetWidth) + 2
    if (measuredClosedW >= 40) {
      capsuleClosedWidth.value = measuredClosedW
    }
  } else {
    capsuleClosedWidth.value = !fullscreenSupported.value
      ? 46
      : isFullscreen.value
        ? 152
        : 124
  }

  const outerPadTop = mainContentOuterRef.value
    ? parseFloat(window.getComputedStyle(mainContentOuterRef.value).paddingTop) || 0
    : 7
  const openTop = Math.round(headerHeight + outerPadTop)
  capsuleOpenTop.value = openTop

  const bottomInset = shellRect.width <= 640 ? 14 : 20
  capsuleOpenHeight.value = Math.max(
    320,
    Math.round(shellRect.height - openTop - bottomInset)
  )
}

function syncLayoutObservers() {
  if (typeof ResizeObserver === 'undefined') return
  if (!layoutObserver) {
    layoutObserver = new ResizeObserver(() => {
      measureLayoutMetrics()
    })
  }
  layoutObserver.disconnect()
  if (tocMainRef.value) layoutObserver.observe(tocMainRef.value)
  if (mainContentRef.value) layoutObserver.observe(mainContentRef.value)
  if (mainHeaderRef.value) layoutObserver.observe(mainHeaderRef.value)
}

function scrollToBlock(blockKey, { closeSidebar = false } = {}) {
  activeBlockKey.value = blockKey
  clearHoverTooltip()
  railOpen.value = false
  const container = mainScrollRef.value
  if (!container) return
  const target = container.querySelector(`[data-block-key="${blockKey}"]`)
  if (target) {
    manualJumpLockUntil = Date.now() + 700
    const headerEl = mainHeaderRef.value || container.querySelector('.main-header')
    const headerSticky =
      headerEl && window.getComputedStyle(headerEl).position === 'sticky'
    const outerPadTop = mainContentOuterRef.value
      ? parseFloat(window.getComputedStyle(mainContentOuterRef.value).paddingTop) || 0
      : 8
    const topOffset = headerSticky ? headerEl.offsetHeight + outerPadTop : 16
    const containerRect = container.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const targetTop = Math.max(
      0,
      container.scrollTop + (targetRect.top - containerRect.top) - topOffset
    )
    container.scrollTo({ top: targetTop, behavior: 'smooth' })
    triggerBlockHighlight(blockKey)
  }
  if (closeSidebar) {
    sidebarOpen.value = false
  }
}

function onMainScroll() {
  clearHoverTooltip()
  const container = mainScrollRef.value
  if (!container) return
  isScrolled.value = container.scrollTop > 8
  if (effectiveLayout.value !== 'grid') return
  if (Date.now() < manualJumpLockUntil) return
  const blocks = Array.from(container.querySelectorAll('[data-block-key]'))
  if (!blocks.length) return

  const containerTop = container.getBoundingClientRect().top
  const nearBottom =
    container.scrollHeight - (container.scrollTop + container.clientHeight) <= 10

  if (nearBottom) {
    const lastEl = blocks[blocks.length - 1]
    const lastTop = lastEl.getBoundingClientRect().top
    const bottomRowKeys = blocks
      .filter((el) => Math.abs(el.getBoundingClientRect().top - lastTop) <= 12)
      .map((el) => el.getAttribute('data-block-key') || '')
    if (!bottomRowKeys.includes(activeBlockKey.value)) {
      activeBlockKey.value = bottomRowKeys[bottomRowKeys.length - 1] || activeBlockKey.value
    }
    return
  }

  const headerOffset = (mainHeaderRef.value?.offsetHeight || 70) + 48
  let activeRowTop = -Infinity
  let rowKeys = []
  for (const el of blocks) {
    const relTop = el.getBoundingClientRect().top - containerTop
    if (relTop <= headerOffset) {
      if (relTop > activeRowTop + 12) {
        activeRowTop = relTop
        rowKeys = [el.getAttribute('data-block-key') || '']
      } else if (Math.abs(relTop - activeRowTop) <= 12) {
        rowKeys.push(el.getAttribute('data-block-key') || '')
      }
    } else if (rowKeys.length) {
      break
    }
  }

  if (!rowKeys.length) {
    const firstTop = blocks[0].getBoundingClientRect().top
    rowKeys = blocks
      .filter((el) => Math.abs(el.getBoundingClientRect().top - firstTop) <= 12)
      .map((el) => el.getAttribute('data-block-key') || '')
  }

  if (rowKeys.length && !rowKeys.includes(activeBlockKey.value)) {
    activeBlockKey.value = rowKeys[0]
  }
}

function clearFilters() {
  searchQuery.value = ''
}

function formatBookOption(book) {
  if (book.format === 'bitmap') return `${book.name}（位图）`
  if (book.format === 'hybrid') return `${book.name}（混合）`
  return book.name
}

function openSong(song, overrideMode = null) {
  const effMode = overrideMode || defaultOpenMode.value
  if (
    presenterSupported.value &&
    effMode === 'projection' &&
    projectionMode.value === 'presenter'
  ) {
    if (isMaster.value) {
      if (!stageConnected.value) {
        openStageWindow()
      }
      const book = manifest.value?.books?.find((b) => b.id === song.bookId)
      pushSongToStage(
        {
          id: song.id,
          bookId: song.bookId,
          displayNo: song.displayNo,
          title: song.title,
          bookName: book?.name || '',
        },
        1
      )
    }
    router.push({
      name: 'presenter',
      params: { id: song.id },
    })
    return
  }
  router.push({
    name: 'score',
    params: { id: song.id },
    query: overrideMode ? { mode: overrideMode } : undefined,
  })
}

function returnToPresenterControl() {
  if (!presenterState.songId) return
  router.push({
    name: 'presenter',
    params: { id: presenterState.songId },
  })
}

function handleEntryClick(entry, overrideMode = null) {
  clearHoverTooltip()
  railOpen.value = false
  railFocused.value = false
  const candidates =
    entry.matchedVariants && entry.matchedVariants.length > 0
      ? entry.matchedVariants
      : entry.variants

  if (candidates.length === 1) {
    openSong(candidates[0], overrideMode)
    return
  }

  tunePicker.value = {
    entry,
    variants: candidates,
    isMultiSong: hasDistinctVariantTitles(candidates),
    targetMode: overrideMode || null,
  }
}

function chooseTune(variant) {
  if (!tunePicker.value) return
  const targetMode = tunePicker.value.targetMode
  closeTunePicker()
  openSong(variant, targetMode)
}

function closeTunePicker() {
  tunePicker.value = null
}

function clearHoverTooltip() {
  if (hoverTimer) {
    clearTimeout(hoverTimer)
    hoverTimer = null
  }
  hoveredTooltip.value = null
}

function onBtnHoverStart(entry, event) {
  clearHoverTooltip()
  const el = event?.currentTarget
  if (!el) return

  hoverTimer = setTimeout(() => {
    hoverTimer = null
    if (!el.isConnected) return
    const rect = el.getBoundingClientRect()
    const mainRect = mainScrollRef.value?.getBoundingClientRect()
    const centerX = rect.left + rect.width / 2
    const showBelow = rect.top < 118

    hoveredTooltip.value = {
      entry,
      x: centerX,
      y: showBelow ? rect.bottom + 11 : rect.top - 11,
      placement: showBelow ? 'bottom' : 'top',
      arrowX: '50%',
    }

    nextTick(() => {
      const tipEl = hoverTooltipRef.value
      const current = hoveredTooltip.value
      if (!tipEl || !current || current.entry !== entry) return
      const tipWidth = tipEl.offsetWidth
      if (!tipWidth) return
      const halfW = tipWidth / 2
      const leftBound = (mainRect ? mainRect.left : 0) + halfW + 12
      const rightBound = (mainRect ? mainRect.right : window.innerWidth) - halfW - 12
      const clampedX =
        rightBound > leftBound
          ? Math.max(leftBound, Math.min(rightBound, centerX))
          : centerX
      const arrowPx = Math.max(
        20,
        Math.min(tipWidth - 20, halfW + (centerX - clampedX))
      )
      current.x = clampedX
      current.arrowX = `${arrowPx}px`
    })
  }, hoverDelayMs.value)
}

function onBtnHoverEnd() {
  clearHoverTooltip()
}

function onSearchEnter() {
  const list = filteredEntries.value
  if (!list.length) return
  const q = searchQuery.value.trim().toLowerCase()
  const exact =
    list.find((e) => e.displayNo.toLowerCase() === q) ||
    list.find((e) => !e.isShort && String(e.no) === q) ||
    list[0]
  handleEntryClick(exact)
}

function onGlobalKeydown(e) {
  if (resetConfirmOpen.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeResetConfirm()
    }
    return
  }

  if (tunePicker.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeTunePicker()
      return
    }
    const digit = Number(e.key)
    if (digit >= 1 && digit <= tunePicker.value.variants.length) {
      e.preventDefault()
      chooseTune(tunePicker.value.variants[digit - 1])
      return
    }
    return
  }

  if (previewActive.value) {
    const tag = document.activeElement?.tagName
    const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    if (e.key === 'Escape') {
      e.preventDefault()
      if (isMobileViewport.value) {
        exitMobilePreviewToSettings()
      } else {
        stopPreview()
      }
      return
    }
    if (!inField && isPreviewProjection.value) {
      if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown' ||
        e.key === 'PageDown' ||
        e.key === ' '
      ) {
        e.preventDefault()
        previewNextPage()
        return
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault()
        previewPrevPage()
        return
      }
    }
    return
  }

  if (e.key === '/' && document.activeElement !== searchInputRef.value) {
    const tag = document.activeElement?.tagName
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
      e.preventDefault()
      sidebarOpen.value = true
      consoleLevel.value = 'root'
      nextTick(() => {
        searchInputRef.value?.focus()
        searchInputRef.value?.select()
      })
    }
  } else if (e.key === 'Escape') {
    if (searchQuery.value) {
      searchQuery.value = ''
    } else if (sidebarOpen.value && consoleLevel.value !== 'root') {
      consoleLevel.value = 'root'
    } else if (sidebarOpen.value) {
      sidebarOpen.value = false
    } else if (railOpen.value || railFocused.value) {
      railOpen.value = false
      railFocused.value = false
    }
  }
}

watch(
  [loading, effectiveLayout, activeBookId, () => largeGroups.value.length],
  async () => {
    if (loading.value) return
    await nextTick()
    syncLayoutObservers()
    measureLayoutMetrics()
  }
)

watch([isFullscreen, fullscreenSupported], async () => {
  await nextTick()
  measureLayoutMetrics()
})

onMounted(async () => {
  fullscreenSupported.value = !!(
    document.fullscreenEnabled ?? document.webkitFullscreenEnabled
  )
  isFullscreen.value = isFullscreenActive()
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('pointerup', onDocumentPointerUp)
  document.addEventListener('pointercancel', onDocumentPointerCancel)
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('resize', measureLayoutMetrics)
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mobileMediaQuery = window.matchMedia('(max-width: 720px)')
    isMobileViewport.value = mobileMediaQuery.matches
    mobileMediaQuery.addEventListener('change', onMobileMediaChange)
  }

  try {
    const [cfg, man] = await Promise.all([
      loadSiteConfig(import.meta.env.BASE_URL),
      loadManifest(import.meta.env.BASE_URL),
    ])
    siteConfig.value = cfg
    manifest.value = man
    initUserPrefs(cfg)
    if (!presenterSupported.value && userPrefs.projectionMode === 'presenter') {
      updateUserPrefs({ projectionMode: 'fullscreen' })
    }
    initMasterChannel()
    if (
      manifest.value?.books?.length &&
      !manifest.value.books.some((b) => b.id === activeBookId.value)
    ) {
      activeBookId.value = manifest.value.books[0].id
    }
    if (!enabledModes.value.includes(defaultOpenMode.value)) {
      defaultOpenMode.value = enabledModes.value[0]
    }
    document.title = cfg.siteTitle
    refreshCacheSummary()
    scheduleInitialProjectionAutoCache({
      manifest: manifest.value,
      bookId: activeBookId.value,
      baseUrl: import.meta.env.BASE_URL,
      enabled: userPrefs.autoCacheVector,
    })
  } catch (e) {
    error.value = e.message || '无法加载歌谱目录'
  } finally {
    loading.value = false
    await nextTick()
    syncLayoutObservers()
    measureLayoutMetrics()
  }
})

onBeforeUnmount(() => {
  clearHoverTooltip()
  clearJumpHighlight()
  clearTimeout(panelResetTimer)
  clearTimeout(cacheNoticeTimer)
  clearTimeout(previewWheelTimer)
  if (mobileMediaQuery) {
    mobileMediaQuery.removeEventListener('change', onMobileMediaChange)
    mobileMediaQuery = null
  }
  if (layoutObserver) {
    layoutObserver.disconnect()
    layoutObserver = null
  }
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('pointerup', onDocumentPointerUp)
  document.removeEventListener('pointercancel', onDocumentPointerCancel)
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('resize', measureLayoutMetrics)
})
</script>

<template>
  <div :class="['toc-shell', `theme-${globalTheme}`]">
    <div v-if="loading" class="toc-state">
      <LoadingSpinner>加载矢量歌谱目录中...</LoadingSpinner>
    </div>

    <div v-else-if="error" class="toc-state">
      <p class="error-text">{{ error }}</p>
    </div>

    <template v-else-if="manifest">
      <!-- Full-Screen Pure Main Canvas with Sticky Header & Morphing Right Control Capsule -->
      <main
        ref="tocMainRef"
        :class="['toc-main', { 'panel-open': sidebarOpen }]"
      >
        <div
          ref="mainScrollRef"
          class="main-scroll"
          @scroll="onMainScroll"
        >
          <header
            ref="mainHeaderRef"
            :class="['main-header', { 'is-scrolled': isScrolled }]"
          >
            <div class="main-header-inner">
              <div class="main-brand-heading">
                <svg
                  class="main-brand-logo"
                  width="30"
                  height="30"
                  viewBox="0 0 32 32"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M4.5 8.5c3.2-1 7-.6 9.5 1.3v14.2c-2.5-1.5-6.3-1.9-9.5-1V8.5Z"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M23.5 8.5c-3.2-1-7-.6-9.5 1.3v14.2c2.5-1.5 6.3-1.9 9.5-1V8.5Z"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M21.8 19.6V8.8l6-1.5v3.2"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <circle cx="19.6" cy="20" r="2.4" fill="currentColor" />
                </svg>
                <h1 class="main-book-title">
                  {{ activeBook?.name || siteConfig.siteTitle }}
                </h1>
              </div>

              <!-- Reserve footprint on right for the floating top-right capsule -->
              <div class="header-capsule-spacer" aria-hidden="true" />
            </div>
          </header>

          <div ref="mainContentOuterRef" class="main-content-outer">
            <div
              ref="mainContentRef"
              :class="[
                'main-content',
                { 'has-open-panel': sidebarOpen },
              ]"
            >
              <!-- Live Presenter Status Bar (when Stage window is active or another Master exists) -->
              <div v-if="showTocPresenterBanner" class="toc-presenter-banner">
                <template v-if="!isMaster && otherMasterActive">
                  <div class="banner-info">
                    <span class="presenter-dot is-warn" />
                    <span class="banner-text">已有另一主控窗口正在控制演示屏</span>
                  </div>
                  <div class="banner-actions">
                    <button
                      type="button"
                      class="ui-btn ui-btn-secondary ui-sm"
                      @click="claimMasterControl"
                    >
                      切换为此窗口主控
                    </button>
                  </div>
                </template>

                <template v-else>
                  <div class="banner-info">
                    <span class="presenter-dot is-live" />
                    <span class="banner-text">
                      <template v-if="presenterState.songMeta">
                        正在放映 · {{ presenterState.songMeta.displayNo }}. {{ presenterState.songMeta.title }} · {{ stageStatusLabel }}
                      </template>
                      <template v-else>
                        演示屏已连接 · {{ stageStatusLabel }}
                      </template>
                    </span>
                  </div>
                  <div class="banner-actions">
                    <button
                      v-if="presenterState.songId"
                      type="button"
                      class="ui-btn ui-btn-primary ui-sm"
                      @click="returnToPresenterControl"
                    >
                      回到控制
                    </button>
                    <button
                      type="button"
                      class="ui-btn-icon ui-sm"
                      title="关闭演示窗口"
                      aria-label="关闭演示窗口"
                      @click="closeStageWindow"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M18 6 6 18" />
                        <path d="m6 6 12 12" />
                      </svg>
                    </button>
                  </div>
                </template>
              </div>

              <div v-if="filteredEntries.length === 0" class="empty-state">
                <p>未找到匹配的诗歌，请在右侧控制台调整搜索条件。</p>
                <button type="button" class="ui-btn ui-btn-secondary" @click="clearFilters">
                  清空搜索
                </button>
              </div>

              <ul v-else-if="effectiveLayout === 'list'" class="toc-list">
              <li
                v-for="entry in filteredEntries"
                :key="entry.key"
                class="toc-list-item"
                @click="handleEntryClick(entry)"
              >
                <span class="item-no">{{ entry.displayNo }}</span>
                <div class="item-main">
                  <div class="item-title">
                    {{ entry.title }}
                    <span v-if="entry.matchedVariants.length > 1" class="multi-tune-badge">
                      {{
                        entry.hasDistinctTitles
                          ? `${entry.matchedVariants.length}首`
                          : `${entry.matchedVariants.length}个曲调`
                      }}
                    </span>
                  </div>
                  <div v-if="entry.firstLine" class="item-sub">{{ entry.firstLine }}</div>
                </div>
                <div class="item-meta">
                  <span
                    v-if="entry.matchedVariants.some((v) => v.format === 'bitmap')"
                    class="meta-bitmap"
                  >位图</span>
                  <span v-if="entry.matchedVariants.some((v) => v.hasChords)" class="meta-chord">和弦</span>
                  <span v-if="entry.matchedVariants.length === 1 && entry.matchedVariants[0].key" class="meta-key">
                    1={{ entry.matchedVariants[0].key }} {{ entry.matchedVariants[0].time }}
                  </span>
                  <button
                    v-if="enabledModes.includes('projection')"
                    type="button"
                    class="ui-btn ui-btn-secondary ui-sm"
                    title="直接以投影分页模式打开"
                    @click.stop="handleEntryClick(entry, 'projection')"
                  >
                    投影
                  </button>
                </div>
              </li>
            </ul>

            <div
              v-else
              :class="['toc-grid-sections', { 'is-single-block': largeGroups.length === 1 }]"
            >
              <section
                v-for="lg in largeGroups"
                :key="lg.key"
                :data-block-key="lg.key"
                :class="['grid-block', { 'is-jump-target': highlightedBlockKey === lg.key }]"
              >
                <div class="grid-block-heading">
                  <span class="block-range">{{ lg.range }}</span>
                </div>

                <div class="grid-matrix">
                  <button
                    v-for="entry in lg.items"
                    :key="entry.key"
                    type="button"
                    class="toc-btn"
                    :aria-label="`${entry.displayNo} ${entry.title}${entry.variants.length > 1 ? `（${entry.variants.length}${entry.hasDistinctTitles ? '首' : '个曲调'}）` : ''}`"
                    @click="handleEntryClick(entry)"
                    @mouseenter="onBtnHoverStart(entry, $event)"
                    @mouseleave="onBtnHoverEnd"
                    @focus="onBtnHoverStart(entry, $event)"
                    @blur="onBtnHoverEnd"
                  >
                    <span class="btn-no">{{ entry.displayNo }}</span>
                  </button>
                </div>
              </section>
            </div>
            </div>
          </div>
        </div>

        <!-- Right Floating Outline Rail (overlays content with feathered frosted blur veil; never shrinks main layout) -->
        <nav
          v-if="!previewActive && effectiveLayout === 'grid' && largeGroups.length > 1"
          ref="blockTocRailRef"
          :class="[
            'block-toc-rail',
            { 'is-open': isRailExpanded, 'is-dimmed': sidebarOpen },
          ]"
          aria-label="诗歌区间快捷导航"
          @mouseenter="onRailMouseEnter"
          @mousemove="onRailMouseMove"
          @mouseleave="onRailMouseLeave"
          @focusin="onRailFocusIn"
          @focusout="onRailFocusOut"
          @click="onRailContainerClick"
        >
          <div class="rail-blur-veil" aria-hidden="true" />
          <div class="rail-panel-list" role="list">
            <button
              v-for="lg in largeGroups"
              :key="lg.key"
              type="button"
              role="listitem"
              :class="['rail-item', { active: activeBlockKey === lg.key }]"
              :aria-current="activeBlockKey === lg.key ? 'location' : undefined"
              @click.stop="onRailItemClick(lg.key, $event)"
            >
              <span class="rail-item-label">{{ lg.range }}</span>
              <span class="rail-item-bar" aria-hidden="true" />
            </button>
          </div>
        </nav>

        <!-- Live Display Settings Preview Stage (Desktop: full background behind console; Mobile: pure full screen) -->
        <Transition name="preview-stage-fade">
          <section
            v-if="previewActive"
            :class="[
              'settings-preview-stage',
              {
                'is-projection': isPreviewProjection,
                'is-mobile': isMobileViewport,
              },
            ]"
            aria-label="显示设置实时预览"
            @click="onPreviewStageClick"
            @wheel="onPreviewStageWheel"
            @touchstart.passive="onPreviewTouchStart"
            @touchend="onPreviewTouchEnd"
          >
            <div v-if="previewLoading" class="preview-stage-state">
              <LoadingSpinner>正在加载预览歌谱...</LoadingSpinner>
            </div>

            <div v-else-if="previewError" class="preview-stage-state">
              <p class="error-text">{{ previewError }}</p>
              <button
                type="button"
                class="ui-btn ui-btn-secondary ui-sm"
                @click.stop="previewSong && loadPreviewSong(previewSong)"
              >
                重新加载
              </button>
            </div>

            <template v-else-if="previewSong">
              <BitmapRenderer
                v-if="previewRenderKind === 'bitmap'"
                :pages="previewBitmapUrls"
                :song-title="previewSong.title || ''"
                :page-index="isPreviewProjection ? previewCurrentPage - 1 : -1"
                :font-scale="globalFontScale"
                :theme="globalTheme"
                :invert-in-dark="globalBitmapInvert"
                :fit-viewport="isPreviewProjection"
                @ready="onPreviewBitmapReady"
              />

              <JianpuRenderer
                v-else
                :dsl="previewDsl"
                :song-id="previewSong.id"
                :mode="defaultOpenMode"
                :page-index="isPreviewProjection ? previewCurrentPage - 1 : -1"
                :show-chords="globalShowChords"
                :projection-show-chords="globalShowChords"
                :preset-overrides="siteConfig.renderer.presets"
                :transpose="0"
                :font-scale="globalFontScale"
                :active-verse="0"
                :theme="globalTheme"
                :fit-viewport="isPreviewProjection"
                @parsed="onPreviewParsed"
              />
            </template>

            <!-- Mobile-only minimal glass corner exit button to return directly to Display Settings -->
            <button
              v-if="isMobileViewport"
              type="button"
              class="ui-btn-icon is-glass is-round mobile-preview-exit-btn"
              title="退出预览并返回显示设置"
              aria-label="退出预览并返回显示设置"
              @click.stop="exitMobilePreviewToSettings"
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </section>
        </Transition>

        <!-- Morphing Right Control Capsule (Closed pill [Fullscreen | ≡] -> Expanded panel extending to bottom) -->
        <aside
          ref="controlCapsuleRef"
          :class="[
            'control-capsule',
            {
              open: sidebarOpen,
              'is-preview-hidden': previewActive && isMobileViewport,
            },
          ]"
          :style="capsuleDynamicStyle"
          :aria-hidden="previewActive && isMobileViewport"
          :inert="previewActive && isMobileViewport"
          aria-label="控制台"
        >
          <!-- Collapsed Top-Right Pill Bar -->
          <div
            ref="collapsedBarRef"
            class="capsule-collapsed-bar"
            :aria-hidden="sidebarOpen"
            :inert="sidebarOpen"
          >
            <button
              v-if="fullscreenSupported"
              type="button"
              :class="['ui-btn-icon', 'capsule-ctrl-btn', { active: isFullscreen }]"
              :title="isFullscreen ? '退出全屏 (F11)' : '进入全屏 (F11)'"
              :aria-label="isFullscreen ? '退出全屏' : '进入全屏'"
              @click="toggleFullscreen"
            >
              <svg
                v-if="!isFullscreen"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                <path d="M3 16v3a2 2 0 0 0 2 2h3" />
                <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
              </svg>
              <svg
                v-else
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M8 3v3a2 2 0 0 1-2 2H3" />
                <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
                <path d="M3 16h3a2 2 0 0 1 2 2v3" />
                <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
              </svg>
            </button>

            <button
              type="button"
              class="ui-btn-icon capsule-ctrl-btn"
              aria-label="展开控制台"
              :aria-expanded="sidebarOpen"
              title="展开控制台"
              @click="sidebarOpen = true"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
                <line x1="4" y1="6.5" x2="20" y2="6.5" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="17.5" x2="20" y2="17.5" />
              </svg>
            </button>
          </div>

          <!-- Expanded Control Panel Content (2-Layer Horizontal Slide-In Drill-Down) -->
          <div
            class="capsule-expanded-panel"
            :aria-hidden="!sidebarOpen"
            :inert="!sidebarOpen"
          >
            <div class="console-drill-viewport">
              <div :class="['console-drill-track', { 'is-level-2': consoleLevel !== 'root' }]">
                <!-- LEVEL 1: High-Frequency Primary Console -->
                <div
                  class="console-drill-pane"
                  :aria-hidden="consoleLevel !== 'root'"
                  :inert="consoleLevel !== 'root'"
                >
                  <!-- Brand Header -->
                  <div class="sidebar-brand">
                    <div class="brand-left">
                      <svg
                        class="brand-logo"
                        width="26"
                        height="26"
                        viewBox="0 0 32 32"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M4.5 8.5c3.2-1 7-.6 9.5 1.3v14.2c-2.5-1.5-6.3-1.9-9.5-1V8.5Z"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linejoin="round"
                        />
                        <path
                          d="M23.5 8.5c-3.2-1-7-.6-9.5 1.3v14.2c2.5-1.5 6.3-1.9 9.5-1V8.5Z"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linejoin="round"
                        />
                        <path
                          d="M21.8 19.6V8.8l6-1.5v3.2"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                        <circle cx="19.6" cy="20" r="2.4" fill="currentColor" />
                      </svg>
                      <div class="brand-name">{{ siteConfig.siteTitle }}</div>
                    </div>

                    <div class="sidebar-brand-actions">
                      <button
                        v-if="fullscreenSupported"
                        type="button"
                        :class="['ui-btn-icon', 'ui-sm', { active: isFullscreen }]"
                        :title="isFullscreen ? '退出全屏 (F11)' : '进入全屏 (F11)'"
                        :aria-label="isFullscreen ? '退出全屏' : '进入全屏'"
                        @click="toggleFullscreen"
                      >
                        <svg
                          v-if="!isFullscreen"
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                          <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                          <path d="M3 16v3a2 2 0 0 0 2 2h3" />
                          <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
                        </svg>
                        <svg
                          v-else
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path d="M8 3v3a2 2 0 0 1-2 2H3" />
                          <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
                          <path d="M3 16h3a2 2 0 0 1 2 2v3" />
                          <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
                        </svg>
                      </button>

                      <button
                        type="button"
                        class="ui-btn-icon ui-sm"
                        aria-label="收起控制台"
                        title="收起控制台 (Esc)"
                        @click="sidebarOpen = false"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
                          <path d="M18 6 6 18" />
                          <path d="m6 6 12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <!-- Level 1 Body: Search, Hymnbooks, Open Mode & Settings Entry -->
                  <div class="sidebar-body sidebar-body-root">
                    <!-- Quick Search -->
                    <div class="sidebar-section">
                      <div :class="['ui-field', 'has-leading-icon', { 'has-trailing': Boolean(searchQuery) }]">
                        <svg class="ui-field-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <circle cx="11" cy="11" r="8" />
                          <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                        <input
                          ref="searchInputRef"
                          v-model="searchQuery"
                          type="search"
                          class="ui-input"
                          aria-label="搜索诗歌"
                          @keydown.enter="onSearchEnter"
                        />
                        <button
                          v-if="searchQuery"
                          type="button"
                          class="ui-field-clear"
                          aria-label="清空搜索"
                          @click="searchQuery = ''"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                            <path d="M18 6 6 18" />
                            <path d="m6 6 12 12" />
                          </svg>
                        </button>
                      </div>

                      <div v-if="hasActiveFilter" class="filter-status">
                        <span>匹配 {{ filteredEntries.length }} 首</span>
                        <button type="button" class="ui-btn ui-btn-ghost ui-sm is-accent compact-ghost" @click="clearFilters">
                          清空
                        </button>
                      </div>
                    </div>

                    <!-- Hymnbook Selector -->
                    <div class="sidebar-section">
                      <div class="section-label">诗歌本</div>
                      <UiSelect
                        ref="bookSelectRef"
                        v-model="activeBookId"
                        :options="bookOptions"
                        size="lg"
                        aria-label="选择诗歌本"
                      />
                    </div>

                    <!-- Level 2 Drill-down & Guide Entries -->
                    <div class="sidebar-section">
                      <button
                        type="button"
                        class="ui-nav-row"
                        title="展开配色主题、字号、布局、和弦、打开模式与投影方式设置"
                        @click="openSettingsLayer"
                      >
                        <span class="ui-nav-row-main">
                          <span class="ui-nav-row-icon" aria-hidden="true">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                              <line x1="4" y1="21" x2="4" y2="14" />
                              <line x1="4" y1="10" x2="4" y2="3" />
                              <line x1="12" y1="21" x2="12" y2="12" />
                              <line x1="12" y1="8" x2="12" y2="3" />
                              <line x1="20" y1="21" x2="20" y2="16" />
                              <line x1="20" y1="12" x2="20" y2="3" />
                              <line x1="2" y1="14" x2="6" y2="14" />
                              <line x1="10" y1="8" x2="14" y2="8" />
                              <line x1="18" y1="16" x2="22" y2="16" />
                            </svg>
                          </span>
                          <span class="ui-nav-row-label">显示设置</span>
                        </span>
                        <span class="ui-nav-row-meta">
                          <span class="ui-nav-row-chevron" aria-hidden="true">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                              <path d="m9 18 6-6-6-6" />
                            </svg>
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        class="ui-nav-row"
                        title="管理浏览器本地离线缓存的诗歌本"
                        @click="openCacheLayer"
                      >
                        <span class="ui-nav-row-main">
                          <span class="ui-nav-row-icon" aria-hidden="true">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                              <path d="M12 3v12" />
                              <path d="m7 11 5 5 5-5" />
                              <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                            </svg>
                          </span>
                          <span class="ui-nav-row-label">离线缓存</span>
                        </span>
                        <span class="ui-nav-row-meta">
                          <span class="ui-nav-row-chevron" aria-hidden="true">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                              <path d="m9 18 6-6-6-6" />
                            </svg>
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        class="ui-nav-row"
                        title="查看平台使用方法与联系方式"
                        @click="openGuidePage"
                      >
                        <span class="ui-nav-row-main">
                          <span class="ui-nav-row-icon" aria-hidden="true">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                            </svg>
                          </span>
                          <span class="ui-nav-row-label">使用指南</span>
                        </span>
                        <span class="ui-nav-row-meta">
                          <span class="ui-nav-row-chevron" aria-hidden="true">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                              <path d="m9 18 6-6-6-6" />
                            </svg>
                          </span>
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                <!-- LEVEL 2: Secondary Subpage (Display Settings / Offline Cache) -->
                <div
                  class="console-drill-pane"
                  :aria-hidden="consoleLevel === 'root'"
                  :inert="consoleLevel === 'root'"
                >
                  <template v-if="lastSubLevel === 'settings'">
                  <div class="sidebar-brand sidebar-brand-sub">
                    <button
                      type="button"
                      class="ui-btn ui-btn-ghost ui-sm is-accent sub-back-btn"
                      title="返回上一层 (Esc)"
                      @click="backToConsoleRoot"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                      <span>返回</span>
                    </button>

                    <div class="sub-title">显示设置</div>

                    <div class="sidebar-brand-actions">
                      <button
                        type="button"
                        class="ui-btn-icon ui-sm"
                        :disabled="!isModifiedFromDefault"
                        :title="isModifiedFromDefault ? '恢复默认配置' : '当前已是默认配置'"
                        aria-label="恢复默认配置"
                        @click="handleResetPrefs"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                          <path d="M3 3v5h5" />
                        </svg>
                      </button>

                      <button
                        type="button"
                        class="ui-btn-icon ui-sm"
                        aria-label="收起控制台"
                        title="收起控制台"
                        @click="sidebarOpen = false"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
                          <path d="M18 6 6 18" />
                          <path d="m6 6 12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div class="sidebar-body sidebar-body-sub">
                    <div class="controls-card">
                      <div class="control-block">
                        <div class="control-caption">配色主题</div>
                        <div class="ui-segmented is-block theme-seg">
                          <button
                            v-for="opt in PRIMARY_THEME_LIST"
                            :key="opt.id"
                            type="button"
                            :class="['ui-seg-item', { active: globalTheme === opt.id }]"
                            :title="opt.name"
                            @click="globalTheme = opt.id"
                          >
                            <span
                              class="theme-dot"
                              :style="{ background: opt.swatch, borderColor: opt.swatchBorder }"
                              aria-hidden="true"
                            />
                            <span>{{ opt.label }}</span>
                          </button>

                          <UiSelect
                            v-if="EXTRA_THEME_OPTIONS.length"
                            ref="extraThemeSelectRef"
                            :model-value="isExtraThemeActive ? globalTheme : ''"
                            :options="EXTRA_THEME_OPTIONS"
                            variant="segment"
                            show-trigger-swatch
                            hide-menu-header
                            aria-label="更多配色主题"
                            title="更多配色主题"
                            @update:model-value="(val) => (globalTheme = val)"
                          >
                            <template #placeholder>
                              <svg
                                width="15"
                                height="15"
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

                      <div class="control-block">
                        <div class="control-caption">字号缩放</div>
                        <div class="ui-segmented is-block" title="全局字号缩放，点击百分比复位">
                          <button
                            type="button"
                            class="ui-seg-item zoom-step"
                            :disabled="globalFontScale <= 0.75"
                            aria-label="缩小字号"
                            @click="changeFontScale(-0.1)"
                          >
                            A-
                          </button>
                          <button
                            type="button"
                            class="ui-seg-val"
                            title="点击恢复默认 100%"
                            @click="resetFontScale"
                          >
                            {{ Math.round(globalFontScale * 100) }}%
                          </button>
                          <button
                            type="button"
                            class="ui-seg-item zoom-step"
                            :disabled="globalFontScale >= 1.6"
                            aria-label="放大字号"
                            @click="changeFontScale(0.1)"
                          >
                            A+
                          </button>
                        </div>
                      </div>

                      <div class="control-block">
                        <div class="control-caption">目录布局</div>
                        <div class="ui-segmented is-block">
                          <button
                            type="button"
                            :class="['ui-seg-item', { active: layoutMode === 'grid' }]"
                            @click="layoutMode = 'grid'"
                          >
                            网格
                          </button>
                          <button
                            type="button"
                            :class="['ui-seg-item', { active: layoutMode === 'list' }]"
                            @click="layoutMode = 'list'"
                          >
                            列表
                          </button>
                        </div>
                      </div>

                      <div class="control-block">
                        <div class="control-caption">和弦开关</div>
                        <div class="ui-segmented is-block" title="全局开关歌谱和弦标记">
                          <button
                            type="button"
                            :class="['ui-seg-item', { active: globalShowChords }]"
                            @click="globalShowChords = true"
                          >
                            开启
                          </button>
                          <button
                            type="button"
                            :class="['ui-seg-item', { active: !globalShowChords }]"
                            @click="globalShowChords = false"
                          >
                            关闭
                          </button>
                        </div>
                      </div>

                      <div v-if="enabledModes.length > 1" class="control-block">
                        <div class="control-caption">打开模式</div>
                        <div class="ui-segmented is-block">
                          <button
                            v-for="m in enabledModes"
                            :key="m"
                            type="button"
                            :class="['ui-seg-item', { active: defaultOpenMode === m }]"
                            @click="defaultOpenMode = m"
                          >
                            {{ MODE_LABELS[m] }}
                          </button>
                        </div>
                      </div>

                      <div
                        v-if="enabledModes.includes('projection') && defaultOpenMode === 'projection'"
                        class="control-block"
                      >
                        <div class="control-caption">投影方式</div>
                        <div class="ui-segmented is-block is-equal">
                          <button
                            type="button"
                            :class="['ui-seg-item', { active: projectionMode === 'fullscreen' }]"
                            @click="projectionMode = 'fullscreen'"
                          >
                            全屏
                          </button>
                          <span
                            class="seg-item-wrap"
                            :title="
                              presenterSupported
                                ? '双窗口演讲者控制与受控演示屏'
                                : presenterUnsupportedReason
                            "
                          >
                            <button
                              type="button"
                              :disabled="!presenterSupported"
                              :aria-disabled="!presenterSupported"
                              :class="[
                                'ui-seg-item',
                                { active: presenterSupported && projectionMode === 'presenter' },
                              ]"
                              @click="presenterSupported && (projectionMode = 'presenter')"
                            >
                              演讲者视图
                            </button>
                          </span>
                        </div>
                      </div>

                      <div
                        v-if="enabledModes.includes('projection') && isPresenterProjectionMode"
                        class="control-block"
                      >
                        <template v-if="!isMaster && otherMasterActive">
                          <div class="control-caption-row">
                            <span class="control-caption">演示屏</span>
                            <span class="presenter-status-inline">
                              <span class="presenter-dot is-warn" aria-hidden="true" />
                              <span>已有主控</span>
                            </span>
                          </div>
                          <button
                            type="button"
                            class="ui-btn ui-btn-secondary"
                            @click="claimMasterControl"
                          >
                            接管主控
                          </button>
                        </template>

                        <template v-else>
                          <div class="control-caption">演示屏</div>
                          <div class="ui-segmented is-block is-equal" title="开关受控演示屏窗口">
                            <button
                              type="button"
                              :class="['ui-seg-item', { active: stageConnected }]"
                              @click="!stageConnected && openStageWindow()"
                            >
                              <span
                                v-if="stageConnected"
                                class="presenter-dot is-live"
                                aria-hidden="true"
                              />
                              <span>打开</span>
                            </button>
                            <button
                              type="button"
                              :class="['ui-seg-item', { active: !stageConnected }]"
                              @click="stageConnected && closeStageWindow()"
                            >
                              关闭
                            </button>
                          </div>
                          <p v-if="popupBlockedNotice" class="presenter-popup-warn">
                            {{ stageNotice || '弹窗被拦截，请允许浏览器弹窗后重试' }}
                          </p>
                        </template>
                      </div>

                      <div
                        v-if="hasHybridBooks || (hasBitmapBooks && (globalTheme === 'dark' || globalTheme === 'projection'))"
                        class="control-block"
                      >
                        <div class="control-caption">位图与格式</div>
                        <div class="control-row">
                          <div v-if="hasHybridBooks" class="ui-segmented flex-1">
                            <button
                              type="button"
                              :class="['ui-seg-item', { active: globalPreferredFormat === 'vector' }]"
                              @click="globalPreferredFormat = 'vector'"
                            >
                              矢量
                            </button>
                            <button
                              type="button"
                              :class="['ui-seg-item', { active: globalPreferredFormat === 'bitmap' }]"
                              @click="globalPreferredFormat = 'bitmap'"
                            >
                              位图
                            </button>
                          </div>

                          <button
                            v-if="hasBitmapBooks && (globalTheme === 'dark' || globalTheme === 'projection')"
                            type="button"
                            :class="['ui-btn', 'ui-btn-secondary', { active: globalBitmapInvert }]"
                            title="暗色或投影主题下位图自动反色"
                            @click="globalBitmapInvert = !globalBitmapInvert"
                          >
                            {{ globalBitmapInvert ? '暗色反色' : '位图原色' }}
                          </button>
                        </div>
                      </div>
                    </div>

                    <!-- Live Preview Card (Inline song-number input, never a modal) -->
                    <div class="controls-card preview-card">
                      <div class="preview-card-head">
                        <span class="control-caption">效果预览</span>
                        <span class="preview-mode-chip">{{ MODE_LABELS[defaultOpenMode] }}</span>
                      </div>

                      <div class="preview-input-row">
                        <div :class="['ui-field', 'preview-no-field', { 'has-trailing': Boolean(previewSongInput) }]">
                          <input
                            ref="previewInputRef"
                            v-model="previewSongInput"
                            type="text"
                            class="ui-input"
                            placeholder="指定第几首（留空随机）"
                            aria-label="指定预览第几首诗歌"
                            @input="previewInputError = ''"
                            @keydown.enter.prevent="handlePreviewAction"
                          />
                          <button
                            v-if="previewSongInput"
                            type="button"
                            class="ui-field-clear"
                            aria-label="清空编号"
                            @click="previewSongInput = ''; previewInputError = ''"
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                              <path d="M18 6 6 18" />
                              <path d="m6 6 12 12" />
                            </svg>
                          </button>
                        </div>

                        <button
                          type="button"
                          class="ui-btn ui-btn-secondary preview-shuffle-btn"
                          title="随机换一首预览"
                          aria-label="随机换一首预览"
                          @click="triggerRandomPreview"
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <polyline points="16 3 21 3 21 8" />
                            <line x1="4" y1="20" x2="21" y2="3" />
                            <polyline points="21 16 21 21 16 21" />
                            <line x1="15" y1="15" x2="21" y2="21" />
                            <line x1="4" y1="4" x2="9" y2="9" />
                          </svg>
                        </button>
                      </div>

                      <div v-if="previewInputError" class="preview-error-hint" role="alert">
                        {{ previewInputError }}
                      </div>

                      <div v-if="previewActive && previewSong" class="preview-song-bar">
                        <div class="preview-song-meta">
                          <span class="preview-song-no">{{ previewSong.displayNo }}</span>
                          <span class="preview-song-title" :title="previewSong.title">
                            {{ previewSong.title }}
                          </span>
                        </div>
                        <div
                          v-if="isPreviewProjection && previewTotalPages > 1"
                          class="preview-pager"
                          title="切换预览页"
                        >
                          <button
                            type="button"
                            class="ui-btn-icon ui-sm preview-page-btn"
                            aria-label="上一页"
                            @click="previewPrevPage"
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                              <path d="m15 18-6-6 6-6" />
                            </svg>
                          </button>
                          <span class="preview-page-num">{{ previewCurrentPage }}/{{ previewTotalPages }}</span>
                          <button
                            type="button"
                            class="ui-btn-icon ui-sm preview-page-btn"
                            aria-label="下一页"
                            @click="previewNextPage"
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                              <path d="m9 18 6-6-6-6" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      <div class="preview-actions-row">
                        <template v-if="!previewActive">
                          <button
                            type="button"
                            class="ui-btn ui-btn-primary flex-1"
                            @click="handlePreviewAction"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                            <span>预览</span>
                          </button>
                        </template>

                        <template v-else-if="hasPendingPreviewQuery">
                          <button
                            type="button"
                            class="ui-btn ui-btn-primary flex-1"
                            @click="handlePreviewAction"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                            <span>预览</span>
                          </button>
                          <button
                            type="button"
                            class="ui-btn ui-btn-secondary"
                            @click="stopPreview"
                          >
                            退出
                          </button>
                        </template>

                        <template v-else>
                          <button
                            type="button"
                            class="ui-btn ui-btn-secondary active flex-1"
                            @click="stopPreview"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                              <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
                              <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
                              <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
                              <path d="m2 2 20 20" />
                            </svg>
                            <span>退出预览</span>
                          </button>
                        </template>
                      </div>
                    </div>
                  </div>
                  </template>

                  <!-- LEVEL 2B: Offline Cache Management Subpage -->
                  <template v-else-if="lastSubLevel === 'cache'">
                    <div class="sidebar-brand sidebar-brand-sub">
                      <button
                        type="button"
                        class="ui-btn ui-btn-ghost ui-sm is-accent sub-back-btn"
                        title="返回上一层 (Esc)"
                        @click="backToConsoleRoot"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="m15 18-6-6 6-6" />
                        </svg>
                        <span>返回</span>
                      </button>

                      <div class="sub-title">离线缓存</div>

                      <div class="sidebar-brand-actions">
                        <button
                          type="button"
                          class="ui-btn-icon ui-sm"
                          :disabled="!hasAnyCache"
                          :title="hasAnyCache ? '清空全部本地缓存' : '当前暂无本地缓存'"
                          aria-label="清空全部本地缓存"
                          @click="handleClearAllCache"
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="M3 6h18" />
                            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                          </svg>
                        </button>

                        <button
                          type="button"
                          class="ui-btn-icon ui-sm"
                          aria-label="收起控制台"
                          title="收起控制台"
                          @click="sidebarOpen = false"
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
                            <path d="M18 6 6 18" />
                            <path d="m6 6 12 12" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    <div class="sidebar-body sidebar-body-sub cache-body">
                      <div v-if="!cacheState.supported" class="controls-card">
                        <div class="cache-policy-hint">
                          当前浏览器环境不支持 IndexedDB 本地离线缓存。
                        </div>
                      </div>

                      <template v-else>
                        <!-- Summary & Auto-Cache Policy -->
                        <div class="controls-card">
                          <div class="cache-summary-row">
                            <span class="control-caption">已缓存占用</span>
                            <strong class="cache-total-val">
                              {{ cacheBookTotalBytes > 0 ? formatCacheBytes(cacheBookTotalBytes) : '暂无缓存' }}
                            </strong>
                          </div>

                          <div class="control-block">
                            <div class="control-caption">矢量自动缓存</div>
                            <div class="ui-segmented is-block" title="首次自动缓存当前歌本投影版，其余访问时按播放类型自动缓存">
                              <button
                                type="button"
                                :class="['ui-seg-item', { active: globalAutoCacheVector }]"
                                @click="globalAutoCacheVector = true"
                              >
                                开启
                              </button>
                              <button
                                type="button"
                                :class="['ui-seg-item', { active: !globalAutoCacheVector }]"
                                @click="globalAutoCacheVector = false"
                              >
                                关闭
                              </button>
                            </div>
                          </div>

                          <div class="cache-policy-hint">
                            首次访问默认缓存当前歌本投影版，其余矢量在首次打开时自动缓存；位图仅缓存已浏览页，可下方手动缓存整本。
                          </div>
                        </div>

                        <div v-if="cacheNotice" class="cache-notice" role="status">
                          {{ cacheNotice }}
                        </div>

                        <!-- Per-Book Cache Selection & Deletion -->
                        <div class="cache-book-list">
                          <div
                            v-for="book in manifest?.books || []"
                            :key="book.id"
                            class="controls-card cache-book-card"
                          >
                            <div class="cache-book-head">
                              <div class="cache-book-title-wrap">
                                <span class="cache-book-name">{{ book.name }}</span>
                                <span
                                  v-if="book.format === 'bitmap' || book.format === 'hybrid'"
                                  class="meta-bitmap"
                                >
                                  {{ book.format === 'bitmap' ? '位图' : '混合' }}
                                </span>
                              </div>
                              <div class="cache-book-head-actions">
                                <span class="cache-book-size">
                                  {{ getBookCacheSize(book.id) > 0 ? formatCacheBytes(getBookCacheSize(book.id)) : '未缓存' }}
                                </span>
                                <button
                                  type="button"
                                  class="ui-btn-icon ui-sm"
                                  :disabled="!getBookCacheSize(book.id)"
                                  :title="getBookCacheSize(book.id) ? `删除「${book.name}」缓存` : '暂无缓存可删除'"
                                  :aria-label="`删除${book.name}缓存`"
                                  @click="handleDeleteBookCache(book)"
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <path d="M3 6h18" />
                                    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                                  </svg>
                                </button>
                              </div>
                            </div>

                            <!-- Vector Mode Chips (Click to Cache / Click Again to Delete) -->
                            <div v-if="getBookVectorModes(book).length" class="cache-book-group">
                              <div class="control-caption">矢量版本（点击缓存 / 删除）</div>
                              <div class="cache-mode-chips">
                                <button
                                  v-for="m in getBookVectorModes(book)"
                                  :key="m"
                                  type="button"
                                  :class="[
                                    'ui-btn',
                                    'ui-btn-secondary',
                                    'ui-sm',
                                    'cache-mode-btn',
                                    { active: isBookModeCached(book.id, m) },
                                  ]"
                                  :disabled="isVectorTaskRunning(book.id, m)"
                                  :title="
                                    isBookModeCached(book.id, m)
                                      ? `已缓存 ${formatCacheBytes(getBookModeBytes(book.id, m))}，点击删除`
                                      : `点击缓存「${book.name}」${MODE_LABELS[m]}矢量版`
                                  "
                                  @click="toggleBookVectorCache(book, m)"
                                >
                                  <svg
                                    v-if="isBookModeCached(book.id, m)"
                                    width="13"
                                    height="13"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2.4"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M20 6 9 17l-5-5" />
                                  </svg>
                                  <svg
                                    v-else
                                    width="13"
                                    height="13"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2.1"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M12 4v11" />
                                    <path d="m7 11 5 5 5-5" />
                                    <path d="M4 20h16" />
                                  </svg>
                                  <span>{{ isVectorTaskRunning(book.id, m) ? '缓存中...' : MODE_LABELS[m] }}</span>
                                </button>
                              </div>
                            </div>

                            <!-- Bitmap Section (Explicit User-Initiated Full Download Only) -->
                            <div v-if="getBookTotalBitmapPages(book.id) > 0" class="cache-book-group">
                              <div class="cache-bitmap-head">
                                <span class="control-caption">位图页面</span>
                                <span class="cache-bitmap-count">
                                  {{ getBookCachedBitmapPages(book.id) }} / {{ getBookTotalBitmapPages(book.id) }} 页
                                </span>
                              </div>

                              <div v-if="getBitmapTask(book.id)" class="cache-progress-track">
                                <div
                                  class="cache-progress-fill"
                                  :style="{
                                    width: `${Math.min(
                                      100,
                                      Math.round(
                                        (getBitmapTask(book.id).done /
                                          Math.max(1, getBitmapTask(book.id).total)) *
                                          100
                                      )
                                    )}%`,
                                  }"
                                />
                              </div>

                              <div class="cache-bitmap-actions">
                                <button
                                  type="button"
                                  :class="[
                                    'ui-btn',
                                    'ui-btn-secondary',
                                    'ui-sm',
                                    'flex-1',
                                    {
                                      active:
                                        !getBitmapTask(book.id) &&
                                        getBookCachedBitmapPages(book.id) >= getBookTotalBitmapPages(book.id),
                                    },
                                  ]"
                                  :disabled="
                                    !getBitmapTask(book.id) &&
                                    getBookCachedBitmapPages(book.id) >= getBookTotalBitmapPages(book.id)
                                  "
                                  @click="handleCacheBookBitmaps(book)"
                                >
                                  <template v-if="getBitmapTask(book.id)">
                                    取消 ({{ getBitmapTask(book.id).done }}/{{ getBitmapTask(book.id).total }})
                                  </template>
                                  <template v-else-if="getBookCachedBitmapPages(book.id) >= getBookTotalBitmapPages(book.id)">
                                    全部位图已缓存
                                  </template>
                                  <template v-else>
                                    缓存全部位图
                                  </template>
                                </button>

                                <button
                                  v-if="getBookCachedBitmapPages(book.id) > 0 && !getBitmapTask(book.id)"
                                  type="button"
                                  class="ui-btn ui-btn-ghost ui-sm"
                                  title="仅清除该诗歌本的位图缓存"
                                  @click="handleDeleteBookBitmaps(book)"
                                >
                                  清除位图
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </template>
                    </div>
                  </template>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </main>

      <!-- Delayed floating tooltip for grid number buttons (Frosted Pill) -->
      <Transition name="tooltip-spring" :duration="{ enter: 340, leave: 160 }">
        <div
          v-if="hoveredTooltip && !previewActive"
          ref="hoverTooltipRef"
          class="hover-tooltip"
          :class="`placement-${hoveredTooltip.placement}`"
          :style="{
            left: `${hoveredTooltip.x}px`,
            top: `${hoveredTooltip.y}px`,
            '--tooltip-arrow-x': hoveredTooltip.arrowX,
          }"
          role="tooltip"
        >
          <div class="hover-tooltip-pill">
            <span class="tooltip-dot" aria-hidden="true" />
            <span class="tooltip-title">{{ hoveredTooltip.entry.title }}</span>
          </div>
        </div>
      </Transition>

      <!-- Tune selector modal when clicking a merged hymn with multiple tunes -->
      <Transition name="modal-fade">
        <div
          v-if="tunePicker"
          class="ui-modal-backdrop"
          @click="closeTunePicker"
        >
          <div
            class="ui-modal tune-modal"
            role="dialog"
            aria-modal="true"
            :aria-label="`选择第 ${tunePicker.entry.displayNo} 首${tunePicker.isMultiSong ? '诗歌' : '曲调'}`"
            @click.stop
          >
            <div class="tune-modal-header">
              <div class="tune-modal-heading">
                <span class="tune-no-badge">{{ tunePicker.entry.displayNo }}</span>
                <h2 class="tune-modal-title">
                  {{ tunePicker.isMultiSong ? `第 ${tunePicker.entry.displayNo} 首` : tunePicker.entry.title }}
                </h2>
              </div>
              <button
                type="button"
                class="ui-btn-icon ui-sm"
                aria-label="关闭"
                @click="closeTunePicker"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>

            <p class="tune-modal-desc">
              该编号包含 {{ tunePicker.variants.length }} {{ tunePicker.isMultiSong ? '首诗歌' : '个曲调' }}，请选择要打开的版本：
            </p>

            <div class="tune-options">
              <button
                v-for="(variant, idx) in tunePicker.variants"
                :key="variant.id"
                type="button"
                class="tune-option-btn"
                @click="chooseTune(variant)"
              >
                <span class="tune-kbd">{{ idx + 1 }}</span>
                <div class="tune-option-info">
                  <div class="tune-option-row">
                    <span class="tune-option-label">
                      {{
                        tunePicker.isMultiSong
                          ? variant.title
                          : getTuneLabel(variant, idx, tunePicker.variants.length)
                      }}
                    </span>
                    <span v-if="variant.key" class="tune-option-key">
                      1={{ variant.key }} {{ variant.time }}
                    </span>
                    <span v-if="variant.hasChords" class="tune-option-chord">和弦</span>
                  </div>
                  <div class="tune-option-sub">
                    {{ tunePicker.isMultiSong ? `第 ${idx + 1} 首` : variant.title }}
                    <span v-if="variant.verses"> · 共 {{ variant.verses }} 段</span>
                  </div>
                </div>
                <span class="tune-arrow" aria-hidden="true">→</span>
              </button>
            </div>

            <div class="tune-modal-footer">
              <span class="tune-mode-hint">
                打开模式：{{ MODE_LABELS[tunePicker.targetMode || defaultOpenMode] }}{{ (tunePicker.targetMode || defaultOpenMode) === 'projection' && projectionMode === 'presenter' ? '（演讲者视图）' : '' }} · 可按数字键选择
              </span>
              <button type="button" class="ui-btn ui-btn-secondary ui-sm" @click="closeTunePicker">
                取消
              </button>
            </div>
          </div>
        </div>
      </Transition>

      <!-- Confirm modal for resetting default display settings -->
      <Transition name="modal-fade">
        <div
          v-if="resetConfirmOpen"
          class="ui-modal-backdrop"
          @click="closeResetConfirm"
        >
          <div
            class="ui-modal confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-label="确认恢复默认设置"
            @click.stop
          >
            <div class="confirm-modal-header">
              <h2 class="confirm-modal-title">恢复默认设置</h2>
              <button
                type="button"
                class="ui-btn-icon ui-sm"
                aria-label="关闭"
                @click="closeResetConfirm"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>

            <p class="confirm-modal-desc">
              确定将配色主题、字号缩放、目录布局、和弦开关与投影方式等恢复为默认配置吗？
            </p>

            <div class="confirm-modal-actions">
              <button
                type="button"
                class="ui-btn ui-btn-secondary ui-sm"
                @click="closeResetConfirm"
              >
                取消
              </button>
              <button
                type="button"
                class="ui-btn ui-btn-primary ui-sm"
                @click="confirmResetPrefs"
              >
                确认恢复
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </template>
  </div>
</template>

<style scoped>
/* ── Shell & Unified Theme Mapping (Single Source: ui-tokens.css) ── */
.toc-shell {
  --toc-bg: var(--ui-canvas-bg);
  --toc-text: var(--ui-text);
  --toc-heading: var(--ui-text-strong);
  --toc-muted: var(--ui-text-muted);
  --toc-logo: var(--ui-accent);
  --toc-accent: var(--ui-accent);

  --toc-header-bg: var(--ui-header-bg);
  --toc-header-scrolled-bg: var(--ui-header-scrolled-bg);
  --toc-header-scrolled-border: var(--ui-header-border);
  --toc-header-scrolled-shadow: var(--ui-header-shadow);

  --toc-capsule-bg: var(--ui-capsule-bg);
  --toc-capsule-open-bg: var(--ui-capsule-open-bg);
  --toc-capsule-border: var(--ui-capsule-border);
  --toc-capsule-open-border: var(--ui-capsule-border);
  --toc-capsule-shadow: var(--ui-capsule-shadow);
  --toc-capsule-open-shadow: var(--ui-capsule-open-shadow);

  --toc-rail-bar: var(--ui-rail-bar);
  --toc-rail-bar-hover: var(--ui-rail-bar-hover);
  --toc-rail-bar-active: var(--ui-accent);
  --toc-rail-bar-active-glow: var(--ui-rail-active-glow);
  --toc-rail-veil-bg: var(--ui-rail-veil-bg);
  --toc-rail-item-text: var(--ui-text-muted);
  --toc-rail-item-hover-text: var(--ui-accent);
  --toc-rail-item-active-text: var(--ui-accent);
  --toc-rail-text-halo: var(--ui-rail-text-halo);

  --toc-pill-text: var(--ui-text-strong);
  --toc-pill-hover-bg: var(--ui-surface-hover);
  --toc-pill-hover-text: var(--ui-accent);
  --toc-pill-active-bg: var(--ui-accent-soft-bg);
  --toc-pill-active-border: var(--ui-accent-soft-border);

  --toc-card-bg: var(--ui-card-bg);
  --toc-card-border: var(--ui-card-border);
  --toc-card-shadow: var(--ui-card-shadow);
  --toc-jump-border: var(--ui-jump-border);
  --toc-jump-shadow: var(--ui-jump-shadow);
  --toc-range-text: var(--ui-text-strong);

  --toc-tile-bg: var(--ui-tile-bg);
  --toc-tile-border: var(--ui-tile-border);
  --toc-tile-text: var(--ui-text-strong);
  --toc-tile-hover-bg: var(--ui-tile-hover-bg);
  --toc-tile-hover-border: var(--ui-tile-hover-border);
  --toc-tile-hover-text: var(--ui-tile-hover-text);
  --toc-tile-hover-text-shadow: none;
  --toc-tile-hover-shadow: var(--ui-tile-hover-shadow);

  --toc-list-bg: var(--ui-card-bg);
  --toc-list-hover-bg: var(--ui-surface-hover);
  --toc-list-border: var(--ui-border);
  --toc-item-no-bg: var(--ui-accent-soft-bg);
  --toc-meta-bg: var(--ui-surface-subtle);
  --toc-meta-text: var(--ui-text-muted);
  --toc-chord-bg: var(--ui-badge-chord-bg);
  --toc-chord-text: var(--ui-badge-chord-text);

  --toc-surface: var(--ui-surface);
  --toc-surface-card: var(--ui-surface-card);
  --toc-surface-border: var(--ui-border);
  --toc-divider: var(--ui-divider);

  --toc-tooltip-bg: var(--ui-tooltip-bg);
  --toc-tooltip-border: var(--ui-tooltip-border);
  --toc-tooltip-highlight: var(--ui-tooltip-highlight);
  --toc-tooltip-text: var(--ui-text-strong);
  --toc-tooltip-shadow: var(--ui-tooltip-shadow);
  --toc-tooltip-dot-glow: var(--ui-tooltip-dot-glow);

  --toc-modal-border: var(--ui-modal-border);
  --toc-modal-option-bg: var(--ui-surface-card);
  --toc-modal-option-border: var(--ui-border);
  --toc-modal-option-hover: var(--ui-surface-hover);
  --toc-badge-contrast: var(--ui-accent-contrast);

  width: 100%;
  height: 100%;
  display: flex;
  overflow: hidden;
  background: var(--color-background);
  color: var(--toc-text);
  position: relative;
  transition: background-color 0.25s ease, color 0.25s ease;
}

/* ── Full-Screen Pure Main Canvas ── */
.toc-main {
  --panel-width: 320px;
  --panel-gap: 1.25rem;
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  background: var(--toc-bg);
  transition: background 0.25s ease;
}

/* Translucent Frosted-Glass Sticky Header */
.main-header {
  height: 70px;
  padding: 0 2.25rem 0 2rem;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  background: var(--toc-header-bg);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border-bottom: 1px solid transparent;
  position: sticky;
  top: 0;
  z-index: 25;
  transition: background 0.22s ease, border-color 0.22s ease, box-shadow 0.22s ease;
}

.main-header.is-scrolled {
  background: var(--toc-header-scrolled-bg);
  backdrop-filter: blur(20px) saturate(175%);
  -webkit-backdrop-filter: blur(20px) saturate(175%);
  border-bottom-color: var(--toc-header-scrolled-border);
  box-shadow: var(--toc-header-scrolled-shadow);
}

.main-header-inner {
  width: 100%;
  max-width: 1560px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.header-capsule-spacer {
  width: 96px;
  height: 44px;
  flex-shrink: 0;
  pointer-events: none;
}

.main-brand-heading {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  min-width: 0;
}

.main-brand-logo {
  flex-shrink: 0;
  display: block;
  color: var(--toc-logo);
  transition: color 0.2s ease;
}

.main-book-title {
  font-size: 1.46rem;
  font-weight: 700;
  color: var(--toc-heading);
  letter-spacing: 0.03em;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.capsule-ctrl-btn {
  width: 36px;
  height: 34px;
  color: var(--toc-pill-text);
}

.capsule-ctrl-btn:hover {
  background: var(--toc-pill-hover-bg);
  color: var(--toc-pill-hover-text);
}

.capsule-ctrl-btn.active {
  background: var(--toc-pill-active-bg);
  border-color: var(--toc-pill-active-border);
  color: var(--toc-pill-hover-text);
}

.main-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0;
  scroll-behavior: smooth;
}

.main-content-outer {
  padding: 0.45rem 2.25rem 2.75rem 2rem;
}

.main-content {
  width: 100%;
  max-width: 1560px;
  margin: 0 auto;
  transition: padding-right 0.34s cubic-bezier(0.22, 1, 0.36, 1);
}

.main-content.has-open-panel {
  padding-right: calc(var(--panel-width) + var(--panel-gap));
}

/* ── Right Floating Outline Rail (Overlay + Soft Feathered Frosted Veil — Never Shrinks Main Content) ── */
.block-toc-rail {
  position: fixed;
  right: 8px;
  top: 0;
  bottom: 0;
  margin: auto 0;
  height: fit-content;
  z-index: 30;
  width: 32px;
  max-height: min(72vh, 520px);
  padding: 6px 4px;
  background: transparent;
  border: none;
  box-shadow: none;
  display: flex;
  flex-direction: column;
  overflow: visible;
  cursor: pointer;
  will-change: width;
  transition:
    width 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.2s ease;
}

.rail-blur-veil {
  position: absolute;
  top: -28px;
  bottom: -28px;
  left: -38px;
  right: -8px;
  z-index: 0;
  pointer-events: none;
  background: var(--toc-rail-veil-bg);
  backdrop-filter: blur(7px) saturate(130%);
  -webkit-backdrop-filter: blur(7px) saturate(130%);
  mask-image:
    linear-gradient(to left, #000 0%, #000 68%, rgba(0, 0, 0, 0.5) 84%, transparent 100%),
    linear-gradient(to bottom, transparent 0%, #000 12%, #000 88%, transparent 100%);
  -webkit-mask-image:
    linear-gradient(to left, #000 0%, #000 68%, rgba(0, 0, 0, 0.5) 84%, transparent 100%),
    linear-gradient(to bottom, transparent 0%, #000 12%, #000 88%, transparent 100%);
  mask-composite: intersect;
  -webkit-mask-composite: source-in;
  opacity: 0;
  transition: opacity 0.28s var(--ui-ease);
}

.block-toc-rail.is-open .rail-blur-veil,
.block-toc-rail:has(:focus-visible) .rail-blur-veil {
  opacity: 1;
}

.block-toc-rail.is-dimmed {
  opacity: 0;
  pointer-events: none;
}

.rail-panel-list {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 0;
  min-height: 0;
  overflow: hidden;
  transition: gap 0.3s cubic-bezier(0.22, 1, 0.36, 1);
}

.rail-item {
  width: 100%;
  height: 15px;
  padding: 0 2px;
  border: none;
  background: transparent;
  color: var(--toc-rail-item-text);
  font-size: 0.8rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-shrink: 0;
  overflow: hidden;
  pointer-events: none;
  transition:
    height 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    color 0.16s ease;
}

.rail-item:focus-visible {
  outline: none;
}

.rail-item-label {
  flex: 0 1 auto;
  max-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-align: right;
  line-height: 1.2;
  padding-right: 0;
  text-shadow: var(--toc-rail-text-halo);
  opacity: 0;
  transform: translateX(6px);
  transition:
    max-width 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.12s ease,
    transform 0.2s ease,
    padding-right 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    color 0.16s ease;
}

.rail-item-bar {
  width: 13px;
  height: 3px;
  border-radius: 99px;
  background: var(--toc-rail-bar);
  flex-shrink: 0;
  transition:
    width 0.28s cubic-bezier(0.22, 1, 0.36, 1),
    height 0.24s ease,
    background 0.2s ease,
    box-shadow 0.2s ease;
}

.rail-item.active .rail-item-bar {
  width: 20px;
  height: 3.5px;
  background: var(--toc-rail-bar-active);
  box-shadow: 0 0 8px var(--toc-rail-bar-active-glow);
}

.block-toc-rail.is-open,
.block-toc-rail:has(:focus-visible) {
  width: 126px;
}

.block-toc-rail.is-open .rail-panel-list,
.block-toc-rail:has(:focus-visible) .rail-panel-list {
  gap: 2px;
  overflow-y: auto;
}

.block-toc-rail.is-open .rail-item,
.block-toc-rail:has(:focus-visible) .rail-item {
  height: 27px;
  pointer-events: auto;
}

.block-toc-rail.is-open .rail-item.active,
.block-toc-rail:has(:focus-visible) .rail-item.active {
  color: var(--toc-rail-item-active-text);
  font-weight: 700;
}

.block-toc-rail.is-open .rail-item:hover,
.block-toc-rail.is-open .rail-item:focus-visible,
.block-toc-rail:has(:focus-visible) .rail-item:hover,
.block-toc-rail:has(:focus-visible) .rail-item:focus-visible {
  color: var(--toc-rail-item-hover-text);
}

.block-toc-rail.is-open .rail-item-label,
.block-toc-rail:has(:focus-visible) .rail-item-label {
  max-width: 98px;
  padding-right: 5px;
  opacity: 1;
  transform: translateX(0);
  transition:
    max-width 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.2s ease 0.06s,
    transform 0.26s cubic-bezier(0.22, 1, 0.36, 1) 0.04s,
    padding-right 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    color 0.16s ease;
}

.block-toc-rail.is-open .rail-item:hover .rail-item-label,
.block-toc-rail:has(:focus-visible) .rail-item:hover .rail-item-label {
  transform: translateX(-2px);
}

.block-toc-rail.is-open .rail-item-bar,
.block-toc-rail:has(:focus-visible) .rail-item-bar {
  width: 10px;
  height: 2.5px;
  box-shadow: none;
}

.block-toc-rail.is-open .rail-item:hover .rail-item-bar,
.block-toc-rail:has(:focus-visible) .rail-item:hover .rail-item-bar {
  width: 16px;
  height: 3px;
  background: var(--toc-rail-bar-hover);
}

.block-toc-rail.is-open .rail-item.active .rail-item-bar,
.block-toc-rail:has(:focus-visible) .rail-item.active .rail-item-bar {
  width: 16px;
  height: 3px;
  background: var(--toc-rail-bar-active);
  box-shadow: 0 0 8px var(--toc-rail-bar-active-glow);
}

/* ── Grid Sections (2-Column Elevated Translucent White Cards, Left-to-Right Row Order) ── */
.toc-grid-sections {
  width: 100%;
  max-width: 1560px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.25rem;
  align-items: start;
}

.toc-grid-sections.is-single-block {
  grid-template-columns: minmax(0, 1fr);
}

.grid-block {
  scroll-margin-top: 82px;
  background: var(--toc-card-bg);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid var(--toc-card-border);
  border-radius: 20px;
  padding: 1.15rem 1.25rem 1.3rem;
  box-shadow: var(--toc-card-shadow);
  transition: border-color 0.25s ease, box-shadow 0.25s ease, background 0.25s ease;
}

.grid-block.is-jump-target {
  border-color: var(--toc-jump-border);
  box-shadow: var(--toc-jump-shadow);
}

.grid-block-heading {
  display: flex;
  align-items: center;
  margin-bottom: 0.9rem;
}

.block-range {
  font-size: 1.02rem;
  font-weight: 700;
  color: var(--toc-range-text);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
}

.grid-matrix {
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  gap: 7px;
}

.toc-btn {
  height: 40px;
  padding: 0 3px;
  border-radius: 10px;
  border: 1px solid var(--toc-tile-border);
  background: var(--toc-tile-bg);
  color: var(--toc-tile-text);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease,
    box-shadow 0.14s ease, transform 0.12s ease;
}

.toc-btn:hover,
.toc-btn:focus-visible {
  background: var(--toc-tile-hover-bg);
  border-color: var(--toc-tile-hover-border);
  color: var(--toc-tile-hover-text);
  text-shadow: var(--toc-tile-hover-text-shadow);
  box-shadow: var(--toc-tile-hover-shadow);
  transform: translateY(-1.5px);
  outline: none;
}

.toc-btn:active {
  transform: translateY(0) scale(0.97);
}

.btn-no {
  font-size: 0.88rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
}

/* ── List Layout inside Main Canvas ── */
.toc-list {
  list-style: none;
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.toc-list-item {
  background: var(--toc-list-bg);
  border: 1px solid var(--toc-list-border);
  border-radius: 12px;
  padding: 0.78rem 1.05rem;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.9rem;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s, transform 0.12s;
}

.toc-list-item:hover {
  background: var(--toc-list-hover-bg);
  border-color: var(--toc-accent);
  box-shadow: 0 5px 16px rgba(15, 23, 42, 0.1);
  transform: translateY(-1px);
}

.item-no {
  min-width: 3.1rem;
  padding: 0.2rem 0.5rem;
  border-radius: 7px;
  background: var(--toc-item-no-bg);
  text-align: center;
  font-weight: 700;
  color: var(--toc-accent);
  font-variant-numeric: tabular-nums;
  font-size: 0.92rem;
}

.item-main {
  flex: 1;
  min-width: 0;
}

.item-title {
  font-size: 0.98rem;
  font-weight: 600;
  color: var(--toc-text);
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.multi-tune-badge {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--ui-badge-warn-text);
  background: var(--ui-badge-warn-bg);
  border: 1px solid color-mix(in srgb, var(--ui-badge-warn-text) 28%, transparent);
  padding: 0.06rem 0.42rem;
  border-radius: 99px;
}

.item-sub {
  font-size: 0.8rem;
  color: var(--toc-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
}

.item-meta {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-shrink: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.meta-key,
.meta-chord {
  font-size: 0.76rem;
  padding: 0.16rem 0.5rem;
  border-radius: 5px;
  background: var(--toc-meta-bg);
  color: var(--toc-meta-text);
}

.meta-chord {
  background: var(--toc-chord-bg);
  color: var(--toc-chord-text);
}

/* ── Morphing Right Control Capsule (Closed Pill -> Expanded Card Extending to Bottom) ── */
.control-capsule {
  position: absolute;
  z-index: 35;
  right: var(--capsule-right, 36px);
  top: var(--capsule-closed-top, 13px);
  width: var(--capsule-closed-width, 86px);
  height: 44px;
  border-radius: 13px;
  background: var(--toc-capsule-bg);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border: 1px solid var(--toc-capsule-border);
  box-shadow: var(--toc-capsule-shadow);
  color: var(--toc-text);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  will-change: top, width, height, border-radius;
  transition:
    top 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    height 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    border-radius 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    background 0.24s ease,
    border-color 0.24s ease;
}

.control-capsule.open {
  top: var(--capsule-open-top, 77px);
  width: var(--panel-width);
  height: var(--capsule-open-height, calc(100% - 97px));
  border-radius: 20px;
  background: var(--toc-capsule-open-bg);
  border-color: var(--toc-capsule-open-border);
  box-shadow: var(--toc-capsule-open-shadow);
}

.control-capsule.is-preview-hidden {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

/* ── Live Display Settings Preview Stage ── */
.settings-preview-stage {
  position: absolute;
  inset: 0;
  z-index: 32;
  background: var(--color-background);
  color: var(--toc-text);
  overflow-y: auto;
  padding: 20px 16px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  transition: background-color 0.25s ease, color 0.25s ease;
}

.settings-preview-stage.is-projection {
  overflow: hidden;
  padding: 14px 20px;
  justify-content: center;
  cursor: pointer;
  user-select: none;
}

.settings-preview-stage.is-mobile.is-projection {
  padding: 10px 10px;
}

.preview-stage-state {
  flex: 1;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.mobile-preview-exit-btn {
  position: fixed;
  top: max(12px, env(safe-area-inset-top));
  right: max(12px, env(safe-area-inset-right));
  z-index: 40;
  opacity: 0.78;
}

.mobile-preview-exit-btn:hover,
.mobile-preview-exit-btn:active {
  opacity: 1;
}

.preview-stage-fade-enter-active,
.preview-stage-fade-leave-active {
  transition: opacity 0.22s var(--ui-ease);
}

.preview-stage-fade-enter-from,
.preview-stage-fade-leave-to {
  opacity: 0;
}

/* ── Display Settings Preview Card ── */
.preview-card {
  gap: 0.62rem;
}

.preview-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.preview-mode-chip {
  font-size: 0.71rem;
  font-weight: 600;
  padding: 0.12rem 0.48rem;
  border-radius: var(--ui-radius-pill);
  background: var(--ui-accent-soft-bg);
  border: 1px solid var(--ui-accent-soft-border);
  color: var(--toc-accent);
  line-height: 1.25;
}

.preview-input-row {
  display: flex;
  align-items: center;
  gap: 0.42rem;
}

.preview-no-field {
  flex: 1;
  min-width: 0;
}

.preview-shuffle-btn {
  width: var(--ui-ctrl-h-md);
  padding: 0;
  flex-shrink: 0;
}

.preview-error-hint {
  font-size: 0.74rem;
  line-height: 1.35;
  color: var(--color-error);
  padding: 0 2px;
}

.preview-song-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.45rem;
  padding: 0.36rem 0.5rem;
  border-radius: var(--ui-radius-sm);
  background: var(--ui-surface-subtle);
  border: 1px solid var(--toc-divider);
  min-width: 0;
}

.preview-song-meta {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
  flex: 1;
}

.preview-song-no {
  flex-shrink: 0;
  padding: 0.08rem 0.4rem;
  border-radius: 5px;
  background: var(--ui-accent-soft-bg);
  color: var(--toc-accent);
  font-size: 0.74rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
}

.preview-song-title {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--toc-heading);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.preview-pager {
  display: inline-flex;
  align-items: center;
  gap: 0.12rem;
  flex-shrink: 0;
}

.preview-page-btn {
  width: 22px;
  height: 22px;
  border-radius: 5px;
}

.preview-page-num {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--toc-muted);
  font-variant-numeric: tabular-nums;
  min-width: 26px;
  text-align: center;
}

.preview-actions-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.capsule-collapsed-bar {
  position: absolute;
  top: 0;
  right: 0;
  height: 42px;
  padding: 4px;
  width: max-content;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  opacity: 1;
  visibility: visible;
  transform: scale(1);
  transform-origin: top right;
  transition:
    opacity 0.16s ease 0.14s,
    transform 0.2s cubic-bezier(0.22, 1, 0.36, 1) 0.12s,
    visibility 0s linear 0s;
}

.control-capsule.open .capsule-collapsed-bar {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: scale(0.92);
  transition:
    opacity 0.12s ease,
    transform 0.16s ease,
    visibility 0s linear 0.14s;
}

.capsule-expanded-panel {
  width: var(--panel-width);
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateY(-6px);
  transition:
    opacity 0.12s ease,
    transform 0.16s ease,
    visibility 0s linear 0.14s;
}

.control-capsule.open .capsule-expanded-panel {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: translateY(0);
  transition:
    opacity 0.22s ease 0.12s,
    transform 0.28s cubic-bezier(0.22, 1, 0.36, 1) 0.08s,
    visibility 0s linear 0s;
}

.sidebar-brand {
  height: 54px;
  padding: 0 0.95rem 0 1.15rem;
  border-bottom: 1px solid var(--toc-divider);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-shrink: 0;
}

/* 2-Layer Horizontal Slide-In Drill-Down Track */
.console-drill-viewport {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  position: relative;
}

.console-drill-track {
  display: flex;
  width: 200%;
  height: 100%;
  transform: translateX(0);
  will-change: transform;
  transition: transform 0.32s var(--ui-ease);
}

.console-drill-track.is-level-2 {
  transform: translateX(-50%);
}

.console-drill-pane {
  flex: 0 0 50%;
  width: 50%;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.sidebar-brand-sub {
  padding: 0 0.95rem 0 0.55rem;
}

.sub-back-btn {
  padding: 0 0.5rem 0 0.25rem;
  gap: 0.15rem;
}

.sub-title {
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--toc-heading);
  letter-spacing: 0.02em;
}

.brand-left {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-width: 0;
  color: var(--toc-heading);
}

.brand-logo {
  flex-shrink: 0;
  display: block;
  color: var(--toc-logo);
}

.brand-name {
  font-size: 1.08rem;
  font-weight: 700;
  color: var(--toc-heading);
  letter-spacing: 0.04em;
  line-height: 1.2;
}

.sidebar-brand-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
}

.sidebar-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.95rem 1.05rem 1.05rem;
  display: flex;
  flex-direction: column;
  gap: 1.05rem;
}

.sidebar-body-root {
  gap: 1.15rem;
}

.sidebar-section {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.section-label {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--toc-muted);
  letter-spacing: 0.03em;
}

/* Search status inside Sidebar */
.filter-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.78rem;
  color: var(--toc-muted);
  padding: 0 2px;
}

.compact-ghost {
  height: 24px;
  padding: 0 0.4rem;
  font-size: 0.75rem;
}

/* Global Settings Card inside Capsule */
.controls-card {
  background: var(--toc-surface-card);
  border: 1px solid var(--toc-surface-border);
  border-radius: 13px;
  padding: 0.85rem 0.9rem;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.05);
  display: flex;
  flex-direction: column;
  gap: 0.82rem;
}

.control-block {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.theme-seg :deep(.ui-seg-item) {
  padding: 0 0.38rem;
  gap: 0.24rem;
}

.theme-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1.5px solid transparent;
  flex-shrink: 0;
}

.flex-1 {
  flex: 1;
}

.zoom-step {
  flex: 0 0 54px;
  padding: 0;
}

.control-caption {
  font-size: 0.74rem;
  color: var(--toc-muted);
  font-weight: 500;
}

.control-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

/* ── Offline Cache Level 2 Pane ── */
.cache-body {
  gap: 0.75rem;
}

.cache-summary-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.cache-total-val {
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--toc-heading);
  font-variant-numeric: tabular-nums;
}

.cache-policy-hint {
  font-size: 0.72rem;
  line-height: 1.48;
  color: var(--toc-muted);
}

.cache-notice {
  padding: 0.48rem 0.72rem;
  border-radius: var(--ui-radius-md);
  background: var(--ui-accent-soft-bg);
  border: 1px solid var(--ui-accent-soft-border);
  color: var(--toc-accent);
  font-size: 0.76rem;
  font-weight: 600;
  line-height: 1.35;
}

.cache-book-list {
  display: flex;
  flex-direction: column;
  gap: 0.68rem;
}

.cache-book-card {
  gap: 0.65rem;
  padding: 0.75rem 0.82rem;
}

.cache-book-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.cache-book-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.cache-book-name {
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--toc-heading);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cache-book-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  flex-shrink: 0;
}

.cache-book-size {
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--toc-muted);
  font-variant-numeric: tabular-nums;
}

.cache-book-group {
  display: flex;
  flex-direction: column;
  gap: 0.38rem;
}

.cache-mode-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.cache-mode-btn {
  flex: 1 1 0;
  min-width: 82px;
}

.cache-bitmap-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.cache-bitmap-count {
  font-size: 0.74rem;
  color: var(--toc-muted);
  font-variant-numeric: tabular-nums;
}

.cache-progress-track {
  width: 100%;
  height: 5px;
  border-radius: var(--ui-radius-pill);
  background: var(--ui-surface-subtle);
  overflow: hidden;
}

.cache-progress-fill {
  height: 100%;
  border-radius: var(--ui-radius-pill);
  background: var(--ui-accent);
  transition: width 0.2s ease;
}

.cache-bitmap-actions {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

/* ── Delayed floating hover tooltip (Frosted Pill + Micro Arrow + Spring Motion) ── */
.hover-tooltip {
  position: fixed;
  z-index: 60;
  pointer-events: none;
  max-width: min(360px, calc(100vw - 24px));
}

.hover-tooltip.placement-top {
  transform: translate(-50%, -100%);
}

.hover-tooltip.placement-bottom {
  transform: translate(-50%, 0);
}

.hover-tooltip-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  max-width: 100%;
  padding: 0.44rem 1rem 0.44rem 0.82rem;
  border-radius: var(--ui-radius-pill);
  background: var(--toc-tooltip-bg);
  backdrop-filter: blur(18px) saturate(175%);
  -webkit-backdrop-filter: blur(18px) saturate(175%);
  border: 1px solid var(--toc-tooltip-border);
  box-shadow:
    var(--toc-tooltip-shadow),
    inset 0 1px 0 var(--toc-tooltip-highlight);
  color: var(--toc-tooltip-text);
  will-change: transform, opacity, filter;
}

.hover-tooltip.placement-top .hover-tooltip-pill {
  transform-origin: var(--tooltip-arrow-x, 50%) bottom;
}

.hover-tooltip.placement-bottom .hover-tooltip-pill {
  transform-origin: var(--tooltip-arrow-x, 50%) top;
}

.hover-tooltip-pill::after {
  content: '';
  position: absolute;
  left: var(--tooltip-arrow-x, 50%);
  width: 9px;
  height: 9px;
  background: var(--toc-tooltip-bg);
  backdrop-filter: blur(18px) saturate(175%);
  -webkit-backdrop-filter: blur(18px) saturate(175%);
  pointer-events: none;
}

.hover-tooltip.placement-top .hover-tooltip-pill::after {
  bottom: -4.5px;
  border-right: 1px solid var(--toc-tooltip-border);
  border-bottom: 1px solid var(--toc-tooltip-border);
  border-bottom-right-radius: 2px;
  transform: translateX(-50%) rotate(45deg);
  clip-path: polygon(100% 0, 100% 100%, 0 100%);
}

.hover-tooltip.placement-bottom .hover-tooltip-pill::after {
  top: -4.5px;
  border-top: 1px solid var(--toc-tooltip-border);
  border-left: 1px solid var(--toc-tooltip-border);
  border-top-left-radius: 2px;
  transform: translateX(-50%) rotate(45deg);
  clip-path: polygon(0 0, 100% 0, 0 100%);
}

.tooltip-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--ui-radius-pill);
  background: var(--toc-accent);
  box-shadow: 0 0 8px var(--toc-tooltip-dot-glow);
  flex-shrink: 0;
}

.tooltip-title {
  font-size: 0.92rem;
  font-weight: 600;
  letter-spacing: 0.03em;
  line-height: 1.35;
  color: var(--toc-tooltip-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tooltip-spring-enter-active {
  transition: opacity 0.3s ease;
}

.tooltip-spring-leave-active {
  transition: opacity 0.16s ease;
}

.tooltip-spring-enter-active .hover-tooltip-pill {
  transition:
    opacity 0.2s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1),
    filter 0.22s ease;
}

.tooltip-spring-leave-active .hover-tooltip-pill {
  transition:
    opacity 0.14s ease,
    transform 0.16s cubic-bezier(0.4, 0, 1, 1);
}

.tooltip-spring-enter-from.placement-top .hover-tooltip-pill {
  opacity: 0;
  transform: translateY(8px) scale(0.84);
  filter: blur(3px);
}

.tooltip-spring-enter-from.placement-bottom .hover-tooltip-pill {
  opacity: 0;
  transform: translateY(-8px) scale(0.84);
  filter: blur(3px);
}

.tooltip-spring-leave-to.placement-top .hover-tooltip-pill {
  opacity: 0;
  transform: translateY(5px) scale(0.92);
}

.tooltip-spring-leave-to.placement-bottom .hover-tooltip-pill {
  opacity: 0;
  transform: translateY(-5px) scale(0.92);
}

.tooltip-spring-enter-active .tooltip-dot {
  transition:
    transform 0.32s cubic-bezier(0.34, 1.7, 0.64, 1) 0.06s,
    opacity 0.2s ease 0.05s;
}

.tooltip-spring-enter-from .tooltip-dot {
  opacity: 0;
  transform: scale(0.2);
}

@media (prefers-reduced-motion: reduce) {
  .tooltip-spring-enter-active,
  .tooltip-spring-leave-active,
  .tooltip-spring-enter-active .hover-tooltip-pill,
  .tooltip-spring-leave-active .hover-tooltip-pill,
  .tooltip-spring-enter-active .tooltip-dot {
    transition-duration: 0.01ms !important;
    transition-delay: 0ms !important;
  }
}

/* ── Tune selector modal ── */
.tune-modal {
  max-width: 440px;
  padding: 1.2rem 1.25rem 1.05rem;
}

.tune-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.tune-modal-heading {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-width: 0;
}

.tune-no-badge {
  flex-shrink: 0;
  background: var(--toc-accent);
  color: var(--toc-badge-contrast);
  font-size: 0.85rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  padding: 0.18rem 0.55rem;
  border-radius: 6px;
}

.tune-modal-title {
  font-size: 1.12rem;
  font-weight: 700;
  color: var(--toc-heading);
  line-height: 1.3;
}

.tune-modal-desc {
  margin: 0.65rem 0 0.85rem;
  font-size: 0.86rem;
  color: var(--toc-muted);
}

.tune-options {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.tune-option-btn {
  width: 100%;
  text-align: left;
  background: var(--toc-modal-option-bg);
  border: 1px solid var(--toc-modal-option-border);
  border-radius: 10px;
  padding: 0.75rem 0.9rem;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s, transform 0.12s;
}

.tune-option-btn:hover,
.tune-option-btn:focus-visible {
  background: var(--toc-modal-option-hover);
  border-color: var(--toc-accent);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.14);
  transform: translateY(-1px);
  outline: none;
}

.tune-kbd {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  background: var(--toc-surface);
  border: 1px solid var(--toc-surface-border);
  color: var(--toc-accent);
  font-size: 0.82rem;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}

.tune-option-info {
  flex: 1;
  min-width: 0;
}

.tune-option-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.tune-option-label {
  font-size: 0.98rem;
  font-weight: 700;
  color: var(--toc-text);
}

.tune-option-key {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--toc-accent);
  background: var(--toc-item-no-bg);
  padding: 0.1rem 0.45rem;
  border-radius: 4px;
}

.tune-option-chord {
  font-size: 0.74rem;
  color: var(--toc-chord-text);
  background: var(--toc-chord-bg);
  padding: 0.1rem 0.4rem;
  border-radius: 4px;
}

.tune-option-sub {
  margin-top: 3px;
  font-size: 0.8rem;
  color: var(--toc-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tune-arrow {
  flex-shrink: 0;
  font-size: 1rem;
  color: var(--toc-accent);
  opacity: 0.75;
  transition: transform 0.15s, opacity 0.15s;
}

.tune-option-btn:hover .tune-arrow {
  transform: translateX(3px);
  opacity: 1;
}

.tune-modal-footer {
  margin-top: 0.95rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--toc-modal-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.tune-mode-hint {
  font-size: 0.78rem;
  color: var(--toc-muted);
}

.confirm-modal {
  width: min(380px, calc(100vw - 2rem));
  padding: 1.1rem 1.2rem 1.05rem;
}

.confirm-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.confirm-modal-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--toc-heading);
  line-height: 1.3;
}

.confirm-modal-desc {
  margin: 0.65rem 0 1.05rem;
  font-size: 0.86rem;
  line-height: 1.55;
  color: var(--toc-muted);
}

.confirm-modal-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.55rem;
}

.modal-fade-enter-active,
.modal-fade-leave-active,
.fade-fast-enter-active,
.fade-fast-leave-active {
  transition: opacity 0.18s ease;
}

.modal-fade-enter-from,
.modal-fade-leave-to,
.fade-fast-enter-from,
.fade-fast-leave-to {
  opacity: 0;
}

/* ── Empty / Error / Loading ── */
.empty-state,
.toc-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: 280px;
  color: var(--toc-muted);
  gap: 0.85rem;
  text-align: center;
}

.error-text {
  color: var(--color-error);
  font-size: 1rem;
}

/* ── Responsive Breakpoints ── */
@media (max-width: 1340px) {
  .toc-main {
    --panel-width: 296px;
    --panel-gap: 1rem;
  }

  .toc-main.panel-open .toc-grid-sections {
    gap: 0.95rem;
  }

  .toc-main.panel-open .grid-block {
    padding-left: 0.95rem;
    padding-right: 0.95rem;
  }

  .toc-main.panel-open .grid-matrix {
    column-gap: 5px;
  }

  .toc-main.panel-open .btn-no {
    font-size: 0.82rem;
  }
}

@media (max-width: 1120px) {
  .main-header {
    padding: 0 1.75rem 0 1.5rem;
  }

  .main-content-outer {
    padding: 0.45rem 1.75rem 2.5rem 1.5rem;
  }

  .block-toc-rail {
    right: 4px;
    width: 28px;
  }

  .toc-grid-sections {
    grid-template-columns: minmax(0, 1fr);
    gap: 1.15rem;
  }

  .grid-matrix {
    gap: 8px;
  }

  .toc-btn {
    height: 44px;
  }

  .btn-no {
    font-size: 0.94rem;
  }
}

@media (max-width: 720px) {
  .main-content.has-open-panel {
    padding-right: 0;
  }

  .control-capsule.open {
    width: calc(100% - 2rem);
    right: 1rem;
  }

  .control-capsule.open .capsule-expanded-panel {
    width: 100%;
  }
}

@media (max-width: 640px) {
  .main-header {
    height: 60px;
    padding: 0 1rem;
  }

  .main-book-title {
    font-size: 1.24rem;
  }

  .header-capsule-spacer {
    width: 92px;
  }

  .main-content-outer {
    padding: 0.4rem 1rem 2rem;
  }

  .block-toc-rail {
    right: 2px;
    width: 24px;
    padding: 6px 3px;
  }

  .block-toc-rail.is-open,
  .block-toc-rail:has(:focus-visible) {
    width: 112px;
  }

  .block-toc-rail.is-open .rail-item,
  .block-toc-rail:has(:focus-visible) .rail-item {
    font-size: 0.74rem;
  }

  .block-toc-rail.is-open .rail-item-label,
  .block-toc-rail:has(:focus-visible) .rail-item-label {
    max-width: 88px;
  }

  .rail-item {
    height: 12px;
  }

  .rail-item-bar {
    width: 10px;
  }

  .rail-item.active .rail-item-bar {
    width: 16px;
  }

  .grid-block {
    padding: 1rem 0.9rem 1.1rem;
    border-radius: 16px;
  }

  .grid-matrix {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 7px;
  }

  .toc-btn {
    height: 40px;
  }
}

.meta-bitmap {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 99px;
  background: var(--ui-badge-warn-bg);
  color: var(--ui-badge-warn-text);
  flex-shrink: 0;
}

/* ── Presenter View Sub-mode & TOC Live Status Bar ── */
.seg-item-wrap {
  flex: 1 1 0;
  display: flex;
  min-width: 0;
}

.seg-item-wrap > .ui-seg-item {
  width: 100%;
}

.control-caption-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.45rem;
}

.presenter-status-inline {
  display: inline-flex;
  align-items: center;
  gap: 0.36rem;
  font-size: 0.74rem;
  font-weight: 500;
  color: var(--ui-text-muted);
}

.presenter-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ui-text-muted);
  opacity: 0.55;
  flex-shrink: 0;
}

.presenter-dot.is-live {
  background: #22c55e;
  opacity: 1;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.2);
}

.presenter-dot.is-warn {
  background: #f59e0b;
  opacity: 1;
}

.presenter-popup-warn {
  margin: 0.1rem 0 0;
  font-size: 0.72rem;
  color: var(--ui-badge-warn-text);
  line-height: 1.35;
}

.toc-presenter-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.55rem 0.8rem;
  margin-bottom: 1rem;
  padding: 0.55rem 0.85rem;
  border-radius: var(--ui-radius-lg);
  border: 1px solid var(--ui-accent-soft-border);
  background: var(--ui-card-bg);
  box-shadow: var(--ui-card-shadow);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
}

.banner-info {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  flex: 1 1 220px;
}

.banner-text {
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--ui-text-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.banner-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  flex-shrink: 0;
}
</style>
