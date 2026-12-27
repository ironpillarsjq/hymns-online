<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import UiSelect from '@/components/UiSelect.vue'
import { loadManifest } from '@/jianpu/scoreStore.js'
import { DEFAULT_SITE_CONFIG, loadSiteConfig } from '@/config/siteConfig.js'
import { PRIMARY_THEME_LIST, EXTRA_THEME_LIST } from '@/config/themes.js'
import { useUserPrefs } from '@/config/userPrefs.js'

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
let railReopenBlockedUntil = 0
let railCollapsePoint = null
let manualJumpLockUntil = 0
let jumpHighlightTimer = null

// Morphing right control capsule state & synced layout metrics
const controlCapsuleRef = ref(null)
const sidebarOpen = ref(false)
const consoleLevel = ref('root') // 'root' | 'settings'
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
const hoveredTooltip = ref(null) // { entry, x, y, placement: 'top' | 'bottom' }
let hoverTimer = null

// Intermediate tune selector modal for hymns with multiple tunes
const tunePicker = ref(null) // { entry, variants, targetMode }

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
  resetUserPrefs(siteConfig.value)
}

const isExtraThemeActive = computed(() =>
  EXTRA_THEME_LIST.some((t) => t.id === globalTheme.value)
)

function openSettingsLayer() {
  bookSelectRef.value?.close?.()
  consoleLevel.value = 'settings'
}

function backToConsoleRoot() {
  extraThemeSelectRef.value?.close?.()
  consoleLevel.value = 'root'
}

watch(activeBookId, async () => {
  clearHoverTooltip()
  closeTunePicker()
  railOpen.value = false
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
  } else {
    bookSelectRef.value?.close?.()
    extraThemeSelectRef.value?.close?.()
    panelResetTimer = setTimeout(() => {
      consoleLevel.value = 'root'
    }, 340)
  }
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

function isOutsideInteractiveTarget(target) {
  return target instanceof Element && Boolean(target.closest(OUTSIDE_INTERACTIVE_SELECTOR))
}

function onDocumentPointerDown(e) {
  if (railOpen.value && blockTocRailRef.value && !blockTocRailRef.value.contains(e.target)) {
    railOpen.value = false
  }

  sidebarDismissOrigin = null
  if (!sidebarOpen.value || tunePicker.value) return
  if (e.pointerType === 'mouse' && e.button !== 0) return
  if (controlCapsuleRef.value && controlCapsuleRef.value.contains(e.target)) return
  if (isOutsideInteractiveTarget(e.target)) return

  sidebarDismissOrigin = { x: e.clientX, y: e.clientY }
}

function onDocumentPointerUp(e) {
  const origin = sidebarDismissOrigin
  sidebarDismissOrigin = null
  if (!origin || !sidebarOpen.value || tunePicker.value) return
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

  if (contentEl) {
    const contentRect = contentEl.getBoundingClientRect()
    capsuleRight.value = Math.max(8, Math.round(shellRect.right - contentRect.right))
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
  router.push({
    name: 'score',
    params: { id: song.id },
    query: overrideMode ? { mode: overrideMode } : undefined,
  })
}

function handleEntryClick(entry, overrideMode = null) {
  clearHoverTooltip()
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
    const leftBound = (mainRect ? mainRect.left : 0) + 96
    const rightBound = (mainRect ? mainRect.right : window.innerWidth) - 96
    const centerX = rect.left + rect.width / 2
    const clampedX =
      rightBound > leftBound
        ? Math.max(leftBound, Math.min(rightBound, centerX))
        : centerX
    const showBelow = rect.top < 118

    hoveredTooltip.value = {
      entry,
      x: clampedX,
      y: showBelow ? rect.bottom + 10 : rect.top - 10,
      placement: showBelow ? 'bottom' : 'top',
    }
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

  try {
    const [cfg, man] = await Promise.all([
      loadSiteConfig(import.meta.env.BASE_URL),
      loadManifest(import.meta.env.BASE_URL),
    ])
    siteConfig.value = cfg
    manifest.value = man
    initUserPrefs(cfg)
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
                {
                  'has-block-rail': effectiveLayout === 'grid' && largeGroups.length > 1 && !sidebarOpen,
                  'has-open-panel': sidebarOpen,
                },
              ]"
            >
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

        <!-- Right Floating Outline Rail (pure dashes -> expands smoothly to pure numbers + dashes with zero capsule -> collapses on click) -->
        <nav
          v-if="effectiveLayout === 'grid' && largeGroups.length > 1"
          ref="blockTocRailRef"
          :class="[
            'block-toc-rail',
            { 'is-open': railOpen, 'is-dimmed': sidebarOpen },
          ]"
          aria-label="诗歌区间快捷导航"
          @mouseenter="onRailMouseEnter"
          @mousemove="onRailMouseMove"
          @mouseleave="onRailMouseLeave"
          @click="onRailContainerClick"
        >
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

        <!-- Morphing Right Control Capsule (Closed pill [Fullscreen | ≡] -> Expanded panel extending to bottom) -->
        <aside
          ref="controlCapsuleRef"
          :class="['control-capsule', { open: sidebarOpen }]"
          :style="capsuleDynamicStyle"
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
              <div :class="['console-drill-track', { 'is-level-2': consoleLevel === 'settings' }]">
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
                        aria-label="选择诗歌本"
                      />
                    </div>

                    <!-- High-Frequency Open Mode Switcher -->
                    <div v-if="enabledModes.length > 1" class="sidebar-section">
                      <div class="section-label">打开模式</div>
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

                    <!-- Level 2 Drill-down Entry -->
                    <div class="sidebar-section">
                      <button
                        type="button"
                        class="ui-nav-row"
                        title="展开配色主题、字号、和弦与布局设置"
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
                    </div>
                  </div>
                </div>

                <!-- LEVEL 2: Secondary Display & Preferences Subpage -->
                <div
                  class="console-drill-pane"
                  :aria-hidden="consoleLevel !== 'settings'"
                  :inert="consoleLevel !== 'settings'"
                >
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
                  </div>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </main>

      <!-- Delayed floating tooltip for grid number buttons (title only) -->
      <Transition name="tooltip-fade">
        <div
          v-if="hoveredTooltip"
          class="hover-tooltip"
          :class="`placement-${hoveredTooltip.placement}`"
          :style="{ left: `${hoveredTooltip.x}px`, top: `${hoveredTooltip.y}px` }"
          role="tooltip"
        >
          <div class="tooltip-title">{{ hoveredTooltip.entry.title }}</div>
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
                打开模式：{{ MODE_LABELS[tunePicker.targetMode || defaultOpenMode] }} · 可按数字键选择
              </span>
              <button type="button" class="ui-btn ui-btn-secondary ui-sm" @click="closeTunePicker">
                取消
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

  --toc-tooltip-bg: var(--ui-surface);
  --toc-tooltip-border: var(--ui-tooltip-border);
  --toc-tooltip-text: var(--ui-text-strong);
  --toc-tooltip-shadow: var(--ui-tooltip-shadow);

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

/* ── Right Floating Outline Rail (Pure Dashes & Numbers Only — Zero Capsule Box at Any State) ── */
.block-toc-rail {
  position: fixed;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 30;
  width: 32px;
  max-height: min(72vh, 520px);
  padding: 6px 4px;
  background: transparent;
  border: none;
  box-shadow: none;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  cursor: pointer;
  will-change: width;
  transition:
    width 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.2s ease;
}

.block-toc-rail.is-dimmed {
  opacity: 0;
  pointer-events: none;
}

.rail-panel-list {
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
  width: 112px;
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
  max-width: 88px;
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

/* ── Delayed floating hover tooltip (clean title-only, enlarged readable pill) ── */
.hover-tooltip {
  position: fixed;
  z-index: 60;
  pointer-events: none;
  background: var(--toc-tooltip-bg);
  color: var(--toc-tooltip-text);
  padding: 0.6rem 1.15rem;
  border-radius: 12px;
  border: 1px solid var(--toc-tooltip-border);
  box-shadow: var(--toc-tooltip-shadow);
  max-width: 380px;
  text-align: center;
}

.hover-tooltip.placement-top {
  transform: translate(-50%, -100%);
}

.hover-tooltip.placement-bottom {
  transform: translate(-50%, 0);
}

.tooltip-title {
  font-size: 1.2rem;
  font-weight: 700;
  line-height: 1.35;
  color: var(--toc-tooltip-text);
  white-space: nowrap;
}

.tooltip-fade-enter-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.tooltip-fade-leave-active {
  transition: opacity 0.12s ease;
}

.tooltip-fade-enter-from,
.tooltip-fade-leave-to {
  opacity: 0;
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
</style>
