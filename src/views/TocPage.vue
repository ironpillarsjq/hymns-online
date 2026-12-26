<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import { loadManifest } from '@/jianpu/scoreStore.js'
import { DEFAULT_SITE_CONFIG, loadSiteConfig } from '@/config/siteConfig.js'
import { useUserPrefs } from '@/config/userPrefs.js'

const TUNE_SUFFIX_RE = /[（(](第[一二三四五六七八九十\d]+调|副调|另调)[）)]$/
const CN_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const MODE_LABELS = {
  regular: '常规',
  big: '大字',
  projection: '投影',
}
const THEME_OPTIONS = [
  { id: 'light', label: '白', swatch: '#ffffff', border: '#cbd5e1' },
  { id: 'sepia', label: '纸', swatch: '#f5ebd6', border: '#d6c3a1' },
  { id: 'dark', label: '夜', swatch: '#1a2232', border: '#3b4860' },
  { id: 'projection', label: '幕', swatch: '#0e121a', border: '#ffd166' },
]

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
const tocMainRef = ref(null)
const mainHeaderRef = ref(null)
const mainScrollRef = ref(null)
const mainContentOuterRef = ref(null)
const mainContentRef = ref(null)
const collapsedBarRef = ref(null)
const searchQuery = ref('')
const activeCategory = ref('')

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
const railTouchOpen = ref(false)
let manualJumpLockUntil = 0
let jumpHighlightTimer = null

// Morphing right control capsule state & synced layout metrics
const sidebarOpen = ref(false)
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

watch(activeBookId, async () => {
  activeCategory.value = ''
  clearHoverTooltip()
  closeTunePicker()
  railTouchOpen.value = false
  clearJumpHighlight()
  await nextTick()
  if (mainScrollRef.value) mainScrollRef.value.scrollTop = 0
  isScrolled.value = false
  activeBlockKey.value = largeGroups.value[0]?.key || ''
})

watch([activeCategory, layoutMode, searchQuery], () => {
  clearHoverTooltip()
})

const activeBook = computed(
  () => manifest.value?.books?.find((b) => b.id === activeBookId.value) || null
)

// Count unique merged song numbers per book so e.g. 选本诗歌712 shows 712
const bookUniqueCounts = computed(() => {
  const map = new Map()
  if (!manifest.value?.songs) return map
  if (!mergeMultiTune.value) {
    for (const s of manifest.value.songs) {
      map.set(s.bookId, (map.get(s.bookId) || 0) + 1)
    }
    return map
  }
  const seenByBook = new Map()
  for (const s of manifest.value.songs) {
    let set = seenByBook.get(s.bookId)
    if (!set) {
      set = new Set()
      seenByBook.set(s.bookId, set)
    }
    set.add(s.displayNo)
  }
  for (const [bid, set] of seenByBook.entries()) {
    map.set(bid, set.size)
  }
  return map
})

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
        const aSuffixed = TUNE_SUFFIX_RE.test(a.title) ? 1 : 0
        const bSuffixed = TUNE_SUFFIX_RE.test(b.title) ? 1 : 0
        if (aSuffixed !== bSuffixed) return aSuffixed - bSuffixed
        return a.id - b.id
      })
      entry.title = stripTuneSuffix(entry.variants[0].title)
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
    (s.firstLine && s.firstLine.toLowerCase().includes(q)) ||
    (s.category && s.category.toLowerCase().includes(q))
  )
}

const filteredEntries = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const cat = activeCategory.value
  const result = []

  for (const entry of bookMergedEntries.value) {
    const catMatched = cat
      ? entry.variants.filter((v) => v.category === cat)
      : entry.variants
    if (!catMatched.length) continue

    if (!q) {
      result.push({ ...entry, matchedVariants: catMatched })
      continue
    }

    const qMatched = catMatched.filter((v) => songMatchesQuery(v, q))
    if (qMatched.length) {
      result.push({ ...entry, matchedVariants: qMatched })
    }
  }

  return result
})

const hasActiveFilter = computed(
  () => Boolean(searchQuery.value.trim() || activeCategory.value)
)

const effectiveLayout = computed(() => {
  if (searchQuery.value.trim()) return 'list'
  if (filteredEntries.value.length <= 30 && activeCategory.value) return 'list'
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

  if (activeCategory.value) {
    return buildHundredBlocks(list, 'cat', false)
  }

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

function onRailContainerClick() {
  if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) {
    if (!railTouchOpen.value) {
      railTouchOpen.value = true
    }
  }
}

function onDocumentPointerDown(e) {
  if (!railTouchOpen.value) return
  if (blockTocRailRef.value && !blockTocRailRef.value.contains(e.target)) {
    railTouchOpen.value = false
  }
}

function onRailItemClick(blockKey, event) {
  event?.currentTarget?.blur?.()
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
  railTouchOpen.value = false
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
  activeCategory.value = ''
}

function selectBook(bookId) {
  activeBookId.value = bookId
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
      nextTick(() => {
        searchInputRef.value?.focus()
        searchInputRef.value?.select()
      })
    }
  } else if (e.key === 'Escape') {
    if (searchQuery.value) {
      searchQuery.value = ''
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
  if (layoutObserver) {
    layoutObserver.disconnect()
    layoutObserver = null
  }
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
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
                <p>未找到匹配的诗歌，请在右侧控制台调整搜索或分类条件。</p>
                <button type="button" class="reset-btn" @click="clearFilters">
                  重置筛选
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
                      {{ entry.matchedVariants.length }}个曲调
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
                  <span v-if="entry.category" class="meta-tag">{{ entry.category }}</span>
                  <span v-if="entry.matchedVariants.length === 1 && entry.matchedVariants[0].key" class="meta-key">
                    1={{ entry.matchedVariants[0].key }} {{ entry.matchedVariants[0].time }}
                  </span>
                  <button
                    v-if="enabledModes.includes('projection')"
                    type="button"
                    class="quick-proj-btn"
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
                    :aria-label="`${entry.displayNo} ${entry.title}${entry.variants.length > 1 ? `（${entry.variants.length}个曲调）` : ''}`"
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

        <!-- Right Floating Morphing Outline Capsule (compact indicator bars -> smoothly expands in-place to reveal range titles) -->
        <nav
          v-if="effectiveLayout === 'grid' && largeGroups.length > 1"
          ref="blockTocRailRef"
          :class="[
            'block-toc-rail',
            { 'is-touch-open': railTouchOpen, 'is-dimmed': sidebarOpen },
          ]"
          aria-label="诗歌区间快捷导航"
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
              @click="onRailItemClick(lg.key, $event)"
            >
              <span class="rail-item-label">{{ lg.range }}</span>
              <span class="rail-item-bar" aria-hidden="true" />
            </button>
          </div>
        </nav>

        <!-- Morphing Right Control Capsule (Closed pill [Fullscreen | ≡] -> Expanded panel extending to bottom) -->
        <aside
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
              :class="['header-fs-btn', { active: isFullscreen }]"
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
              class="header-menu-btn"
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

          <!-- Expanded Control Panel Content -->
          <div
            class="capsule-expanded-panel"
            :aria-hidden="!sidebarOpen"
            :inert="!sidebarOpen"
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
                  :class="['sidebar-icon-btn', { active: isFullscreen }]"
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
                  class="sidebar-close-btn"
                  aria-label="收起控制台"
                  title="收起控制台 (Esc)"
                  @click="sidebarOpen = false"
                >
                  ×
                </button>
              </div>
            </div>

            <!-- Unified Scrollable Body (Search, Books, Quick Jump & Global Settings) -->
            <div class="sidebar-body">
              <!-- Search & Category Filter -->
              <div class="sidebar-section">
                <div class="section-label">检索与筛选</div>
                <div class="search-field">
                  <svg class="search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <input
                    ref="searchInputRef"
                    v-model="searchQuery"
                    type="search"
                    class="search-input"
                    placeholder="搜索编号、歌名或首句…"
                    @keydown.enter="onSearchEnter"
                  />
                  <button
                    v-if="searchQuery"
                    type="button"
                    class="search-clear"
                    aria-label="清空搜索"
                    @click="searchQuery = ''"
                  >
                    ×
                  </button>
                  <kbd v-else class="search-kbd" title="按 / 快速聚焦">/</kbd>
                </div>

                <div v-if="activeBook" class="select-wrap">
                  <select v-model="activeCategory" class="cat-select" aria-label="按分类筛选">
                    <option value="">
                      全部分类 ({{ bookUniqueCounts.get(activeBook.id) ?? activeBook.count }})
                    </option>
                    <option v-for="cat in activeBook.categories" :key="cat" :value="cat">
                      {{ cat }}
                    </option>
                  </select>
                </div>

                <div v-if="hasActiveFilter" class="filter-status">
                  <span>匹配 {{ filteredEntries.length }} 首</span>
                  <button type="button" class="filter-reset-link" @click="clearFilters">
                    重置
                  </button>
                </div>
              </div>

              <!-- Hymnbook Selector -->
              <div class="sidebar-section">
                <div class="section-label">诗歌本</div>
                <div class="book-list">
                  <button
                    v-for="book in manifest.books"
                    :key="book.id"
                    type="button"
                    :class="['book-nav-item', { active: book.id === activeBookId }]"
                    @click="selectBook(book.id)"
                  >
                    <span class="book-nav-name">
                      {{ book.name }}
                      <span v-if="book.format === 'bitmap'" class="book-fmt-tag bitmap">位图</span>
                      <span v-else-if="book.format === 'hybrid'" class="book-fmt-tag hybrid">混合</span>
                    </span>
                    <span class="book-nav-count">
                      {{ bookUniqueCounts.get(book.id) ?? book.count }}
                    </span>
                  </button>
                </div>
              </div>

              <!-- Quick 100-Block Jump Pills -->
              <div
                v-if="effectiveLayout === 'grid' && largeGroups.length > 1"
                class="sidebar-section"
              >
                <div class="section-label">快速分区</div>
                <div class="quick-jump-grid">
                  <button
                    v-for="lg in largeGroups"
                    :key="lg.key"
                    type="button"
                    :class="['jump-pill', { active: activeBlockKey === lg.key }]"
                    @click="scrollToBlock(lg.key, { closeSidebar: false })"
                  >
                    {{ lg.shortRange }}
                  </button>
                </div>
              </div>

              <!-- Global Settings Card -->
              <div class="sidebar-section">
                <div class="controls-card">
                  <div class="controls-card-header">
                    <div class="controls-card-title">全局配置</div>
                    <button
                      v-if="isModifiedFromDefault"
                      type="button"
                      class="reset-prefs-btn"
                      title="恢复默认全局配置"
                      @click="handleResetPrefs"
                    >
                      恢复默认
                    </button>
                    <span v-else class="saved-badge" title="配置自动保存在当前浏览器本地">
                      本地保存
                    </span>
                  </div>

                  <div v-if="enabledModes.length > 1" class="control-block">
                    <div class="control-caption">打开模式</div>
                    <div class="segmented-control">
                      <button
                        v-for="m in enabledModes"
                        :key="m"
                        type="button"
                        :class="['seg-btn', { active: defaultOpenMode === m }]"
                        @click="defaultOpenMode = m"
                      >
                        {{ MODE_LABELS[m] }}
                      </button>
                    </div>
                  </div>

                  <div class="control-block">
                    <div class="control-caption">配色主题</div>
                    <div class="segmented-control">
                      <button
                        v-for="opt in THEME_OPTIONS"
                        :key="opt.id"
                        type="button"
                        :class="['seg-btn', 'theme-seg-btn', { active: globalTheme === opt.id }]"
                        @click="globalTheme = opt.id"
                      >
                        <span
                          class="theme-dot"
                          :style="{ background: opt.swatch, borderColor: opt.border }"
                          aria-hidden="true"
                        />
                        <span>{{ opt.label }}</span>
                      </button>
                    </div>
                  </div>

                  <div class="control-block">
                    <div class="control-caption">字号缩放与和弦</div>
                    <div class="control-row">
                      <div class="zoom-control flex-1" title="全局字号缩放，点击百分比复位">
                        <button
                          type="button"
                          class="zoom-step-btn"
                          :disabled="globalFontScale <= 0.75"
                          aria-label="缩小字号"
                          @click="changeFontScale(-0.1)"
                        >
                          A-
                        </button>
                        <button
                          type="button"
                          class="zoom-val-btn"
                          title="点击恢复默认 100%"
                          @click="resetFontScale"
                        >
                          {{ Math.round(globalFontScale * 100) }}%
                        </button>
                        <button
                          type="button"
                          class="zoom-step-btn"
                          :disabled="globalFontScale >= 1.6"
                          aria-label="放大字号"
                          @click="changeFontScale(0.1)"
                        >
                          A+
                        </button>
                      </div>

                      <button
                        type="button"
                        :class="['toggle-pill-btn', { active: globalShowChords }]"
                        title="全局开关歌谱和弦标记"
                        @click="globalShowChords = !globalShowChords"
                      >
                        和弦 {{ globalShowChords ? '开' : '关' }}
                      </button>
                    </div>
                  </div>

                  <div v-if="hasHybridBooks || (hasBitmapBooks && (globalTheme === 'dark' || globalTheme === 'projection'))" class="control-block">
                    <div class="control-caption">位图与格式</div>
                    <div class="control-row">
                      <div v-if="hasHybridBooks" class="segmented-control flex-1">
                        <button
                          type="button"
                          :class="['seg-btn', { active: globalPreferredFormat === 'vector' }]"
                          @click="globalPreferredFormat = 'vector'"
                        >
                          矢量
                        </button>
                        <button
                          type="button"
                          :class="['seg-btn', { active: globalPreferredFormat === 'bitmap' }]"
                          @click="globalPreferredFormat = 'bitmap'"
                        >
                          位图
                        </button>
                      </div>

                      <button
                        v-if="hasBitmapBooks && (globalTheme === 'dark' || globalTheme === 'projection')"
                        type="button"
                        :class="['toggle-pill-btn', { active: globalBitmapInvert }]"
                        title="暗色或投影主题下位图自动反色"
                        @click="globalBitmapInvert = !globalBitmapInvert"
                      >
                        {{ globalBitmapInvert ? '暗色反色' : '位图原色' }}
                      </button>
                    </div>
                  </div>

                  <div class="control-block">
                    <div class="control-caption">目录布局</div>
                    <div class="segmented-control">
                      <button
                        type="button"
                        :class="['seg-btn', { active: layoutMode === 'grid' }]"
                        @click="layoutMode = 'grid'"
                      >
                        网格
                      </button>
                      <button
                        type="button"
                        :class="['seg-btn', { active: layoutMode === 'list' }]"
                        @click="layoutMode = 'list'"
                      >
                        列表
                      </button>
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
          class="tune-modal-backdrop"
          @click="closeTunePicker"
        >
          <div
            class="tune-modal"
            role="dialog"
            aria-modal="true"
            :aria-label="`选择第 ${tunePicker.entry.displayNo} 首曲调`"
            @click.stop
          >
            <div class="tune-modal-header">
              <div class="tune-modal-heading">
                <span class="tune-no-badge">{{ tunePicker.entry.displayNo }}</span>
                <h2 class="tune-modal-title">{{ tunePicker.entry.title }}</h2>
              </div>
              <button
                type="button"
                class="tune-close-btn"
                aria-label="关闭"
                @click="closeTunePicker"
              >
                ×
              </button>
            </div>

            <p class="tune-modal-desc">
              该编号包含 {{ tunePicker.variants.length }} 个曲调，请选择要打开的版本：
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
                      {{ getTuneLabel(variant, idx, tunePicker.variants.length) }}
                    </span>
                    <span v-if="variant.key" class="tune-option-key">
                      1={{ variant.key }} {{ variant.time }}
                    </span>
                    <span v-if="variant.hasChords" class="tune-option-chord">和弦</span>
                  </div>
                  <div class="tune-option-sub">
                    {{ variant.title }}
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
              <button type="button" class="tune-cancel-btn" @click="closeTunePicker">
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
/* ── Shell & Full-Site Theme Variables (白 / 纸 / 夜 / 幕) ── */
.toc-shell {
  --toc-bg:
    radial-gradient(
      ellipse 74% 42% at 22% -6%,
      rgba(147, 197, 253, 0.32) 0%,
      rgba(191, 219, 254, 0.14) 48%,
      rgba(248, 251, 255, 0) 78%
    ),
    radial-gradient(
      ellipse 56% 36% at 86% -2%,
      rgba(186, 230, 253, 0.28) 0%,
      rgba(248, 251, 255, 0) 72%
    ),
    linear-gradient(180deg, #f6faff 0%, #f9fbff 42%, #ffffff 100%);
  --toc-text: #1e293b;
  --toc-heading: #142c52;
  --toc-muted: #64748b;
  --toc-logo: #2b5ea7;
  --toc-accent: #2b5ea7;

  --toc-header-bg: rgba(246, 250, 255, 0.22);
  --toc-header-scrolled-bg: rgba(246, 250, 255, 0.56);
  --toc-header-scrolled-border: rgba(191, 219, 254, 0.55);
  --toc-header-scrolled-shadow: 0 6px 24px rgba(37, 99, 235, 0.06);

  --toc-capsule-bg: rgba(255, 255, 255, 0.78);
  --toc-capsule-open-bg: rgba(255, 255, 255, 0.88);
  --toc-capsule-border: rgba(191, 219, 254, 0.82);
  --toc-capsule-open-border: rgba(208, 226, 248, 0.92);
  --toc-capsule-shadow: 0 4px 16px rgba(37, 99, 235, 0.06);
  --toc-capsule-open-shadow: 0 10px 30px rgba(37, 99, 235, 0.07), 0 2px 6px rgba(15, 23, 42, 0.03);
  --toc-rail-closed-bg: rgba(255, 255, 255, 0.46);
  --toc-rail-closed-border: rgba(191, 219, 254, 0.48);
  --toc-rail-closed-shadow: 0 3px 12px rgba(37, 99, 235, 0.04);
  --toc-rail-bar: rgba(36, 75, 133, 0.24);
  --toc-rail-bar-hover: #60a5fa;
  --toc-rail-bar-active: var(--color-primary);
  --toc-rail-bar-active-glow: rgba(43, 94, 167, 0.32);
  --toc-rail-item-text: #3b4f6e;
  --toc-rail-item-hover-bg: #eff6ff;
  --toc-rail-item-hover-text: #1d4ed8;
  --toc-rail-item-active-bg: #e6f0ff;
  --toc-rail-item-active-text: var(--color-primary);
  --toc-pill-text: #244b85;
  --toc-pill-hover-bg: #eff6ff;
  --toc-pill-hover-text: #1d4ed8;
  --toc-pill-active-bg: #e5f0ff;
  --toc-pill-active-border: #bfd7fb;

  --toc-card-bg: rgba(255, 255, 255, 0.88);
  --toc-card-border: rgba(208, 226, 248, 0.88);
  --toc-card-shadow: 0 10px 30px rgba(37, 99, 235, 0.05), 0 2px 6px rgba(15, 23, 42, 0.02);
  --toc-jump-border: rgba(80, 146, 248, 0.92);
  --toc-jump-shadow: 0 0 0 3px rgba(80, 146, 248, 0.18), 0 12px 34px rgba(37, 99, 235, 0.14);
  --toc-range-text: #17335e;

  --toc-tile-bg: #f8fbff;
  --toc-tile-border: #e3edf9;
  --toc-tile-text: #1e3a66;
  --toc-tile-hover-bg: linear-gradient(135deg, #1e3a66 0%, #17335e 100%);
  --toc-tile-hover-border: #17335e;
  --toc-tile-hover-text: #ffffff;
  --toc-tile-hover-text-shadow: 0 1px 2px rgba(10, 22, 46, 0.24);
  --toc-tile-hover-shadow: 0 7px 18px rgba(23, 51, 94, 0.24);

  --toc-list-bg: rgba(255, 255, 255, 0.9);
  --toc-list-hover-bg: #f8fbff;
  --toc-list-border: #d9e5f5;
  --toc-item-no-bg: #eaf2fd;
  --toc-meta-bg: #eef3fa;
  --toc-meta-text: #48566d;
  --toc-chord-bg: #e7f3ec;
  --toc-chord-text: #1f6b43;
  --toc-proj-bg: #f2f7ff;
  --toc-proj-border: #c6d7f0;
  --toc-proj-hover-text: #ffffff;

  --toc-surface: #ffffff;
  --toc-surface-card: #f8fbff;
  --toc-surface-border: #dbe2ee;
  --toc-surface-subtle: #f1f5f9;
  --toc-divider: rgba(208, 226, 248, 0.72);
  --toc-hover-subtle: #e9eff7;
  --toc-active-soft-bg: #e3edfb;
  --toc-active-soft-border: #9ec0f0;
  --toc-count-bg: #e4eaf3;
  --toc-count-active-bg: #cbddf8;

  --toc-tooltip-bg: #ffffff;
  --toc-tooltip-border: #c5dcfb;
  --toc-tooltip-text: #17335e;
  --toc-tooltip-shadow: 0 12px 28px rgba(59, 130, 246, 0.16);

  --toc-modal-bg: #ffffff;
  --toc-modal-border: #e2e8f0;
  --toc-modal-option-bg: #f8fafd;
  --toc-modal-option-border: #dbe4f2;
  --toc-modal-option-hover: #edf4ff;
  --toc-backdrop: rgba(15, 23, 42, 0.36);
  --toc-badge-contrast: #ffffff;

  width: 100%;
  height: 100%;
  display: flex;
  overflow: hidden;
  background: var(--color-background);
  color: var(--toc-text);
  position: relative;
  transition: background-color 0.25s ease, color 0.25s ease;
}

.toc-shell.theme-sepia {
  --toc-bg:
    radial-gradient(
      ellipse 74% 42% at 22% -6%,
      rgba(222, 192, 142, 0.34) 0%,
      rgba(234, 214, 178, 0.15) 48%,
      rgba(248, 242, 230, 0) 78%
    ),
    radial-gradient(
      ellipse 56% 36% at 86% -2%,
      rgba(228, 204, 162, 0.28) 0%,
      rgba(248, 242, 230, 0) 72%
    ),
    linear-gradient(180deg, #f4ede0 0%, #f7f1e5 45%, #fbf8f1 100%);
  --toc-text: #3b2d1f;
  --toc-heading: #352516;
  --toc-muted: #7c6a57;
  --toc-logo: #9c6a37;
  --toc-accent: #9c6a37;

  --toc-header-bg: rgba(244, 237, 224, 0.24);
  --toc-header-scrolled-bg: rgba(244, 237, 224, 0.62);
  --toc-header-scrolled-border: rgba(206, 186, 152, 0.62);
  --toc-header-scrolled-shadow: 0 6px 24px rgba(102, 72, 34, 0.08);

  --toc-capsule-bg: rgba(255, 251, 243, 0.8);
  --toc-capsule-open-bg: rgba(252, 248, 239, 0.92);
  --toc-capsule-border: rgba(214, 195, 161, 0.85);
  --toc-capsule-open-border: rgba(214, 195, 161, 0.92);
  --toc-capsule-shadow: 0 4px 16px rgba(102, 72, 34, 0.07);
  --toc-capsule-open-shadow: 0 10px 28px rgba(102, 72, 34, 0.1), 0 2px 6px rgba(59, 45, 31, 0.04);
  --toc-rail-closed-bg: rgba(255, 251, 243, 0.5);
  --toc-rail-closed-border: rgba(214, 195, 161, 0.5);
  --toc-rail-closed-shadow: 0 3px 12px rgba(102, 72, 34, 0.05);
  --toc-rail-bar: rgba(120, 88, 52, 0.28);
  --toc-rail-bar-hover: #b07a42;
  --toc-rail-bar-active: #8c5a2b;
  --toc-rail-bar-active-glow: rgba(140, 90, 43, 0.28);
  --toc-rail-item-text: #5c452d;
  --toc-rail-item-hover-bg: #f1e3c8;
  --toc-rail-item-hover-text: #7c4a1d;
  --toc-rail-item-active-bg: #f1e3c8;
  --toc-rail-item-active-text: #7c4a1d;
  --toc-pill-text: #654727;
  --toc-pill-hover-bg: #f3e8d5;
  --toc-pill-hover-text: #835629;
  --toc-pill-active-bg: #ecdcc2;
  --toc-pill-active-border: #d2b68c;

  --toc-card-bg: rgba(255, 252, 245, 0.88);
  --toc-card-border: rgba(224, 210, 184, 0.9);
  --toc-card-shadow: 0 10px 28px rgba(102, 72, 34, 0.06), 0 2px 6px rgba(59, 45, 31, 0.03);
  --toc-jump-border: rgba(176, 122, 66, 0.9);
  --toc-jump-shadow: 0 0 0 3px rgba(176, 122, 66, 0.18), 0 12px 32px rgba(120, 82, 36, 0.14);
  --toc-range-text: #4c3721;

  --toc-tile-bg: #fbf7ee;
  --toc-tile-border: #e6dac3;
  --toc-tile-text: #4a3622;
  --toc-tile-hover-bg: linear-gradient(135deg, #c7935b 0%, #b07a42 100%);
  --toc-tile-hover-border: #b07a42;
  --toc-tile-hover-text: #ffffff;
  --toc-tile-hover-text-shadow: 0 1px 2px rgba(92, 56, 20, 0.16);
  --toc-tile-hover-shadow: 0 7px 18px rgba(176, 122, 66, 0.28);

  --toc-list-bg: rgba(255, 252, 245, 0.92);
  --toc-list-hover-bg: #fbf5e9;
  --toc-list-border: #e2d5bc;
  --toc-item-no-bg: #f0e3cc;
  --toc-meta-bg: #efe6d5;
  --toc-meta-text: #65523d;
  --toc-chord-bg: #e5efe3;
  --toc-chord-text: #2e663f;
  --toc-proj-bg: #f6ecdb;
  --toc-proj-border: #d8c29e;
  --toc-proj-hover-text: #ffffff;

  --toc-surface: #fcf9f2;
  --toc-surface-card: #f6efe1;
  --toc-surface-border: #dfd2ba;
  --toc-surface-subtle: #eae0ce;
  --toc-divider: rgba(212, 195, 165, 0.72);
  --toc-hover-subtle: #e7dcc7;
  --toc-active-soft-bg: #eadcc4;
  --toc-active-soft-border: #cfb48a;
  --toc-count-bg: #e5d9c3;
  --toc-count-active-bg: #dec9a6;

  --toc-tooltip-bg: #fffdf8;
  --toc-tooltip-border: #d8c4a2;
  --toc-tooltip-text: #3b2d1f;
  --toc-tooltip-shadow: 0 12px 28px rgba(92, 64, 32, 0.18);

  --toc-modal-bg: #fcf8ef;
  --toc-modal-border: #dfd2ba;
  --toc-modal-option-bg: #f6efe1;
  --toc-modal-option-border: #e1d4bc;
  --toc-modal-option-hover: #efe3ce;
  --toc-backdrop: rgba(45, 32, 18, 0.36);
  --toc-badge-contrast: #ffffff;
}

.toc-shell.theme-dark {
  --toc-bg:
    radial-gradient(
      ellipse 74% 42% at 22% -6%,
      rgba(59, 130, 246, 0.18) 0%,
      rgba(37, 99, 235, 0.08) 48%,
      rgba(13, 18, 28, 0) 78%
    ),
    radial-gradient(
      ellipse 56% 36% at 86% -2%,
      rgba(56, 189, 248, 0.12) 0%,
      rgba(13, 18, 28, 0) 72%
    ),
    linear-gradient(180deg, #0d121c 0%, #101623 48%, #0b0f18 100%);
  --toc-text: #e6edf7;
  --toc-heading: #f1f6ff;
  --toc-muted: #8fa2bf;
  --toc-logo: #6aa8ff;
  --toc-accent: #6aa8ff;

  --toc-header-bg: rgba(13, 18, 28, 0.24);
  --toc-header-scrolled-bg: rgba(13, 18, 28, 0.58);
  --toc-header-scrolled-border: rgba(96, 165, 250, 0.2);
  --toc-header-scrolled-shadow: 0 8px 26px rgba(0, 0, 0, 0.34);

  --toc-capsule-bg: rgba(22, 31, 48, 0.78);
  --toc-capsule-open-bg: rgba(20, 28, 43, 0.9);
  --toc-capsule-border: rgba(96, 165, 250, 0.26);
  --toc-capsule-open-border: rgba(74, 102, 148, 0.55);
  --toc-capsule-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
  --toc-capsule-open-shadow: 0 14px 36px rgba(0, 0, 0, 0.44);
  --toc-rail-closed-bg: rgba(22, 31, 48, 0.48);
  --toc-rail-closed-border: rgba(96, 165, 250, 0.18);
  --toc-rail-closed-shadow: 0 3px 14px rgba(0, 0, 0, 0.22);
  --toc-rail-bar: rgba(148, 163, 184, 0.34);
  --toc-rail-bar-hover: #60a5fa;
  --toc-rail-bar-active: #60a5fa;
  --toc-rail-bar-active-glow: rgba(96, 165, 250, 0.45);
  --toc-rail-item-text: #cbd5e1;
  --toc-rail-item-hover-bg: rgba(59, 130, 246, 0.18);
  --toc-rail-item-hover-text: #93c5fd;
  --toc-rail-item-active-bg: rgba(59, 130, 246, 0.18);
  --toc-rail-item-active-text: #93c5fd;
  --toc-pill-text: #cbdcf5;
  --toc-pill-hover-bg: rgba(59, 130, 246, 0.18);
  --toc-pill-hover-text: #93c5fd;
  --toc-pill-active-bg: rgba(59, 130, 246, 0.26);
  --toc-pill-active-border: rgba(96, 165, 250, 0.45);

  --toc-card-bg: rgba(20, 27, 41, 0.84);
  --toc-card-border: rgba(58, 78, 112, 0.52);
  --toc-card-shadow: 0 12px 32px rgba(0, 0, 0, 0.32);
  --toc-jump-border: rgba(96, 165, 250, 0.85);
  --toc-jump-shadow: 0 0 0 3px rgba(96, 165, 250, 0.22), 0 14px 36px rgba(0, 0, 0, 0.4);
  --toc-range-text: #dce8fa;

  --toc-tile-bg: #192336;
  --toc-tile-border: #2a3954;
  --toc-tile-text: #d7e4f8;
  --toc-tile-hover-bg: linear-gradient(135deg, #60a1ff 0%, #4488f5 100%);
  --toc-tile-hover-border: #60a1ff;
  --toc-tile-hover-text: #ffffff;
  --toc-tile-hover-text-shadow: 0 1px 2px rgba(15, 23, 42, 0.28);
  --toc-tile-hover-shadow: 0 7px 20px rgba(68, 136, 245, 0.34);

  --toc-list-bg: rgba(20, 27, 41, 0.88);
  --toc-list-hover-bg: #1d283d;
  --toc-list-border: #2a3954;
  --toc-item-no-bg: rgba(59, 130, 246, 0.2);
  --toc-meta-bg: #1e2a40;
  --toc-meta-text: #a9bad4;
  --toc-chord-bg: rgba(34, 197, 94, 0.16);
  --toc-chord-text: #86efac;
  --toc-proj-bg: rgba(59, 130, 246, 0.16);
  --toc-proj-border: rgba(96, 165, 250, 0.35);
  --toc-proj-hover-text: #ffffff;

  --toc-surface: #182133;
  --toc-surface-card: #131b2b;
  --toc-surface-border: #2a3852;
  --toc-surface-subtle: #101624;
  --toc-divider: rgba(58, 78, 112, 0.52);
  --toc-hover-subtle: #1f2b42;
  --toc-active-soft-bg: rgba(59, 130, 246, 0.22);
  --toc-active-soft-border: rgba(96, 165, 250, 0.48);
  --toc-count-bg: #222f46;
  --toc-count-active-bg: rgba(59, 130, 246, 0.32);

  --toc-tooltip-bg: #1b2538;
  --toc-tooltip-border: #3c547d;
  --toc-tooltip-text: #f3f7ff;
  --toc-tooltip-shadow: 0 14px 32px rgba(0, 0, 0, 0.48);

  --toc-modal-bg: #172031;
  --toc-modal-border: #2c3b57;
  --toc-modal-option-bg: #1e293e;
  --toc-modal-option-border: #2f4060;
  --toc-modal-option-hover: #24334d;
  --toc-backdrop: rgba(4, 8, 16, 0.56);
  --toc-badge-contrast: #ffffff;
}

.toc-shell.theme-projection {
  --toc-bg:
    radial-gradient(
      ellipse 74% 42% at 22% -6%,
      rgba(255, 209, 102, 0.11) 0%,
      rgba(245, 190, 72, 0.04) 48%,
      rgba(10, 13, 20, 0) 78%
    ),
    radial-gradient(
      ellipse 56% 36% at 86% -2%,
      rgba(148, 163, 184, 0.1) 0%,
      rgba(10, 13, 20, 0) 72%
    ),
    linear-gradient(180deg, #0a0d14 0%, #0e121a 48%, #080b11 100%);
  --toc-text: #f1f5f9;
  --toc-heading: #fafcff;
  --toc-muted: #94a0b8;
  --toc-logo: #ffd166;
  --toc-accent: #ffd166;

  --toc-header-bg: rgba(10, 13, 20, 0.26);
  --toc-header-scrolled-bg: rgba(10, 13, 20, 0.6);
  --toc-header-scrolled-border: rgba(255, 209, 102, 0.2);
  --toc-header-scrolled-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);

  --toc-capsule-bg: rgba(22, 27, 38, 0.8);
  --toc-capsule-open-bg: rgba(18, 22, 32, 0.92);
  --toc-capsule-border: rgba(255, 209, 102, 0.24);
  --toc-capsule-open-border: rgba(255, 209, 102, 0.26);
  --toc-capsule-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  --toc-capsule-open-shadow: 0 14px 38px rgba(0, 0, 0, 0.52);
  --toc-rail-closed-bg: rgba(22, 27, 38, 0.5);
  --toc-rail-closed-border: rgba(255, 209, 102, 0.18);
  --toc-rail-closed-shadow: 0 3px 14px rgba(0, 0, 0, 0.28);
  --toc-rail-bar: rgba(148, 163, 184, 0.34);
  --toc-rail-bar-hover: #ffd166;
  --toc-rail-bar-active: #ffd166;
  --toc-rail-bar-active-glow: rgba(255, 209, 102, 0.45);
  --toc-rail-item-text: #cbd5e1;
  --toc-rail-item-hover-bg: rgba(255, 209, 102, 0.14);
  --toc-rail-item-hover-text: #ffd166;
  --toc-rail-item-active-bg: rgba(255, 209, 102, 0.14);
  --toc-rail-item-active-text: #ffd166;
  --toc-pill-text: #f3e4bd;
  --toc-pill-hover-bg: rgba(255, 209, 102, 0.14);
  --toc-pill-hover-text: #ffd166;
  --toc-pill-active-bg: rgba(255, 209, 102, 0.22);
  --toc-pill-active-border: rgba(255, 209, 102, 0.45);

  --toc-card-bg: rgba(18, 22, 32, 0.86);
  --toc-card-border: rgba(255, 209, 102, 0.16);
  --toc-card-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
  --toc-jump-border: rgba(255, 209, 102, 0.8);
  --toc-jump-shadow: 0 0 0 3px rgba(255, 209, 102, 0.16), 0 14px 36px rgba(0, 0, 0, 0.5);
  --toc-range-text: #f5e6be;

  --toc-tile-bg: #161b27;
  --toc-tile-border: #262e42;
  --toc-tile-text: #eef2f9;
  --toc-tile-hover-bg: linear-gradient(135deg, #ffd875 0%, #eeb943 100%);
  --toc-tile-hover-border: #ffd166;
  --toc-tile-hover-text: #141820;
  --toc-tile-hover-text-shadow: none;
  --toc-tile-hover-shadow: 0 7px 20px rgba(255, 209, 102, 0.28);

  --toc-list-bg: rgba(18, 22, 32, 0.9);
  --toc-list-hover-bg: #1c2231;
  --toc-list-border: #272f42;
  --toc-item-no-bg: rgba(255, 209, 102, 0.16);
  --toc-meta-bg: #1e2434;
  --toc-meta-text: #b4bfd4;
  --toc-chord-bg: rgba(34, 197, 94, 0.15);
  --toc-chord-text: #86efac;
  --toc-proj-bg: rgba(255, 209, 102, 0.14);
  --toc-proj-border: rgba(255, 209, 102, 0.34);
  --toc-proj-hover-text: #141820;

  --toc-surface: #161b28;
  --toc-surface-card: #111520;
  --toc-surface-border: #293145;
  --toc-surface-subtle: #0d111a;
  --toc-divider: rgba(255, 209, 102, 0.16);
  --toc-hover-subtle: #1d2434;
  --toc-active-soft-bg: rgba(255, 209, 102, 0.16);
  --toc-active-soft-border: rgba(255, 209, 102, 0.42);
  --toc-count-bg: #1f2636;
  --toc-count-active-bg: rgba(255, 209, 102, 0.24);

  --toc-tooltip-bg: #1a202e;
  --toc-tooltip-border: rgba(255, 209, 102, 0.48);
  --toc-tooltip-text: #fff7df;
  --toc-tooltip-shadow: 0 14px 34px rgba(0, 0, 0, 0.58);

  --toc-modal-bg: #161b28;
  --toc-modal-border: #2d364d;
  --toc-modal-option-bg: #1c2231;
  --toc-modal-option-border: #2d374e;
  --toc-modal-option-hover: #242c3f;
  --toc-backdrop: rgba(2, 5, 10, 0.64);
  --toc-badge-contrast: #141820;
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

.header-fs-btn {
  width: 36px;
  height: 34px;
  padding: 0;
  border-radius: 9px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--toc-pill-text);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}

.header-fs-btn:hover {
  background: var(--toc-pill-hover-bg);
  color: var(--toc-pill-hover-text);
}

.header-fs-btn.active {
  background: var(--toc-pill-active-bg);
  border-color: var(--toc-pill-active-border);
  color: var(--toc-pill-hover-text);
}

.header-menu-btn {
  width: 36px;
  height: 34px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--toc-pill-text);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}

.header-menu-btn:hover,
.header-menu-btn.active {
  background: var(--toc-pill-hover-bg);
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

/* ── Right Floating Morphing Outline Capsule (Single Component Expanding In-Place) ── */
.block-toc-rail {
  position: fixed;
  right: 14px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 30;
  width: 34px;
  max-height: min(72vh, 520px);
  padding: 10px 5px;
  border-radius: 13px;
  background: var(--toc-rail-closed-bg);
  backdrop-filter: blur(12px) saturate(150%);
  -webkit-backdrop-filter: blur(12px) saturate(150%);
  border: 1px solid var(--toc-rail-closed-border);
  box-shadow: var(--toc-rail-closed-shadow);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  will-change: width, border-radius;
  transition:
    width 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    padding 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    border-radius 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    background 0.24s ease,
    border-color 0.24s ease,
    box-shadow 0.34s cubic-bezier(0.22, 1, 0.36, 1),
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
  scrollbar-width: thin;
  transition: gap 0.34s cubic-bezier(0.22, 1, 0.36, 1);
}

.rail-item {
  width: 100%;
  height: 13px;
  padding: 0 1px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--toc-rail-item-text);
  font-size: 0.84rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-shrink: 0;
  overflow: hidden;
  transition:
    height 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    padding 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    border-radius 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    background 0.2s ease,
    color 0.16s ease;
}

.rail-item:focus-visible {
  outline: none;
}

.rail-item-label {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-align: left;
  line-height: 1.2;
  padding-right: 0;
  opacity: 0;
  transform: translateX(6px);
  transition:
    opacity 0.12s ease,
    transform 0.18s ease,
    padding-right 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}

.rail-item-bar {
  width: 13px;
  height: 3px;
  border-radius: 99px;
  background: var(--toc-rail-bar);
  flex-shrink: 0;
  transition:
    width 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    height 0.26s ease,
    background 0.2s ease,
    box-shadow 0.2s ease;
}

.rail-item.active .rail-item-bar {
  width: 20px;
  height: 3.5px;
  background: var(--toc-rail-bar-active);
  box-shadow: 0 0 8px var(--toc-rail-bar-active-glow);
}

@media (hover: hover) {
  .block-toc-rail:hover {
    width: 152px;
    padding: 8px 7px;
    border-radius: 16px;
    background: var(--toc-capsule-open-bg);
    backdrop-filter: blur(16px) saturate(160%);
    -webkit-backdrop-filter: blur(16px) saturate(160%);
    border-color: var(--toc-capsule-open-border);
    box-shadow: var(--toc-capsule-open-shadow);
  }

  .block-toc-rail:hover .rail-panel-list {
    gap: 2px;
    overflow-y: auto;
  }

  .block-toc-rail:hover .rail-item {
    height: 32px;
    padding: 0 0.55rem;
    border-radius: 9px;
  }

  .block-toc-rail:hover .rail-item.active {
    background: var(--toc-rail-item-active-bg);
    color: var(--toc-rail-item-active-text);
    font-weight: 700;
  }

  .block-toc-rail:hover .rail-item:hover,
  .block-toc-rail:hover .rail-item:focus-visible {
    background: var(--toc-rail-item-hover-bg);
    color: var(--toc-rail-item-hover-text);
  }

  .block-toc-rail:hover .rail-item-label {
    padding-right: 8px;
    opacity: 1;
    transform: translateX(0);
    transition:
      opacity 0.22s ease 0.08s,
      transform 0.28s cubic-bezier(0.22, 1, 0.36, 1) 0.06s,
      padding-right 0.34s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .block-toc-rail:hover .rail-item-bar {
    width: 8px;
    height: 2.5px;
    box-shadow: none;
  }

  .block-toc-rail:hover .rail-item:hover .rail-item-bar {
    width: 12px;
    background: var(--toc-rail-bar-hover);
  }

  .block-toc-rail:hover .rail-item.active .rail-item-bar {
    width: 14px;
    height: 3px;
    background: var(--toc-rail-bar-active);
    box-shadow: none;
  }
}

@media (hover: none) {
  .block-toc-rail:not(.is-touch-open) .rail-item {
    pointer-events: none;
  }
}

.block-toc-rail.is-touch-open,
.block-toc-rail:has(:focus-visible) {
  width: 152px;
  padding: 8px 7px;
  border-radius: 16px;
  background: var(--toc-capsule-open-bg);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border-color: var(--toc-capsule-open-border);
  box-shadow: var(--toc-capsule-open-shadow);
}

.block-toc-rail.is-touch-open .rail-panel-list,
.block-toc-rail:has(:focus-visible) .rail-panel-list {
  gap: 2px;
  overflow-y: auto;
}

.block-toc-rail.is-touch-open .rail-item,
.block-toc-rail:has(:focus-visible) .rail-item {
  height: 32px;
  padding: 0 0.55rem;
  border-radius: 9px;
}

.block-toc-rail.is-touch-open .rail-item.active,
.block-toc-rail:has(:focus-visible) .rail-item.active {
  background: var(--toc-rail-item-active-bg);
  color: var(--toc-rail-item-active-text);
  font-weight: 700;
}

.block-toc-rail.is-touch-open .rail-item:hover,
.block-toc-rail.is-touch-open .rail-item:focus-visible,
.block-toc-rail:has(:focus-visible) .rail-item:hover,
.block-toc-rail:has(:focus-visible) .rail-item:focus-visible {
  background: var(--toc-rail-item-hover-bg);
  color: var(--toc-rail-item-hover-text);
}

.block-toc-rail.is-touch-open .rail-item-label,
.block-toc-rail:has(:focus-visible) .rail-item-label {
  padding-right: 8px;
  opacity: 1;
  transform: translateX(0);
  transition:
    opacity 0.22s ease 0.08s,
    transform 0.28s cubic-bezier(0.22, 1, 0.36, 1) 0.06s,
    padding-right 0.34s cubic-bezier(0.22, 1, 0.36, 1);
}

.block-toc-rail.is-touch-open .rail-item-bar,
.block-toc-rail:has(:focus-visible) .rail-item-bar {
  width: 8px;
  height: 2.5px;
  box-shadow: none;
}

.block-toc-rail.is-touch-open .rail-item.active .rail-item-bar,
.block-toc-rail:has(:focus-visible) .rail-item.active .rail-item-bar {
  width: 14px;
  height: 3px;
  background: var(--toc-rail-bar-active);
  box-shadow: none;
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
  color: #b45309;
  background: #fef3c7;
  border: 1px solid #fde68a;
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

.meta-tag,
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

.quick-proj-btn {
  border: 1px solid var(--toc-proj-border);
  background: var(--toc-proj-bg);
  color: var(--toc-accent);
  font-size: 0.76rem;
  font-weight: 600;
  padding: 0.2rem 0.55rem;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s;
}

.quick-proj-btn:hover {
  background: var(--toc-accent);
  border-color: var(--toc-accent);
  color: var(--toc-proj-hover-text);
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

.sidebar-icon-btn {
  width: 32px;
  height: 32px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--toc-pill-text);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}

.sidebar-icon-btn:hover {
  background: var(--toc-pill-hover-bg);
  color: var(--toc-pill-hover-text);
}

.sidebar-icon-btn.active {
  background: var(--toc-pill-active-bg);
  border-color: var(--toc-pill-active-border);
  color: var(--toc-pill-hover-text);
}

.sidebar-close-btn {
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--toc-muted);
  font-size: 1.38rem;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s, color 0.15s;
}

.sidebar-close-btn:hover {
  background: var(--toc-hover-subtle);
  color: var(--toc-heading);
}

.sidebar-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.9rem 1.05rem 1.05rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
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

/* Search & Category inside Sidebar */
.search-field {
  position: relative;
  display: flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 11px;
  color: var(--toc-muted);
  pointer-events: none;
}

.search-input {
  width: 100%;
  height: 38px;
  padding: 0 2rem 0 2.05rem;
  border: 1px solid var(--toc-surface-border);
  border-radius: 9px;
  background: var(--toc-surface);
  font-size: 0.86rem;
  color: var(--toc-text);
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.search-input::placeholder {
  color: var(--toc-muted);
}

.search-input:focus {
  border-color: var(--toc-accent);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.14);
}

.search-input::-webkit-search-cancel-button {
  -webkit-appearance: none;
}

.search-clear {
  position: absolute;
  right: 7px;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--toc-muted);
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.search-clear:hover {
  background: var(--toc-hover-subtle);
  color: var(--toc-text);
}

.search-kbd {
  position: absolute;
  right: 8px;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--toc-surface-border);
  background: var(--toc-surface-subtle);
  color: var(--toc-muted);
  font-size: 0.72rem;
  font-family: inherit;
  pointer-events: none;
}

.select-wrap {
  position: relative;
}

.cat-select {
  width: 100%;
  height: 36px;
  padding: 0 0.72rem;
  border: 1px solid var(--toc-surface-border);
  border-radius: 9px;
  background: var(--toc-surface);
  font-size: 0.85rem;
  color: var(--toc-text);
  cursor: pointer;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.cat-select:focus {
  border-color: var(--toc-accent);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.14);
}

.filter-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.78rem;
  color: var(--toc-muted);
  padding: 0 2px;
}

.filter-reset-link {
  border: none;
  background: transparent;
  color: var(--toc-accent);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}

.filter-reset-link:hover {
  text-decoration: underline;
}

/* Book Selector List */
.book-list {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.book-nav-item {
  width: 100%;
  padding: 0.58rem 0.78rem;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--toc-text);
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  text-align: left;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}

.book-nav-item:hover:not(.active) {
  background: var(--toc-hover-subtle);
}

.book-nav-item.active {
  background: var(--toc-active-soft-bg);
  color: var(--toc-accent);
  border-color: var(--toc-active-soft-border);
}

.book-nav-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.book-nav-count {
  flex-shrink: 0;
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 0.1rem 0.48rem;
  border-radius: 99px;
  background: var(--toc-count-bg);
  color: var(--toc-muted);
}

.book-nav-item.active .book-nav-count {
  background: var(--toc-count-active-bg);
  color: var(--toc-accent);
}

/* Quick Jump Pills */
.quick-jump-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.42rem;
}

.jump-pill {
  padding: 0.3rem 0.66rem;
  border-radius: 99px;
  border: 1px solid var(--toc-surface-border);
  background: var(--toc-surface);
  color: var(--toc-muted);
  font-size: 0.78rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: all 0.15s;
}

.jump-pill:hover:not(.active) {
  border-color: var(--toc-accent);
  color: var(--toc-accent);
  background: var(--toc-hover-subtle);
}

.jump-pill.active {
  background: var(--toc-active-soft-bg);
  border-color: var(--toc-active-soft-border);
  color: var(--toc-accent);
}

/* Global Settings Card inside Capsule */
.controls-card {
  background: var(--toc-surface-card);
  border: 1px solid var(--toc-surface-border);
  border-radius: 13px;
  padding: 0.78rem 0.85rem;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.05);
  display: flex;
  flex-direction: column;
  gap: 0.62rem;
}

.controls-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.controls-card-title {
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--toc-heading);
}

.saved-badge {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--toc-chord-text);
  background: var(--toc-chord-bg);
  padding: 0.1rem 0.45rem;
  border-radius: 99px;
}

.reset-prefs-btn {
  border: none;
  background: transparent;
  color: var(--toc-accent);
  font-size: 0.74rem;
  font-weight: 600;
  cursor: pointer;
  padding: 0.1rem 0.25rem;
  border-radius: 4px;
  transition: background 0.15s;
}

.reset-prefs-btn:hover {
  background: var(--toc-active-soft-bg);
}

.control-block {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.theme-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.28rem;
}

.theme-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1.5px solid transparent;
  flex-shrink: 0;
}

.zoom-control {
  display: flex;
  align-items: center;
  padding: 3px;
  border-radius: 9px;
  background: var(--toc-surface-subtle);
  gap: 2px;
}

.zoom-control.flex-1 {
  flex: 1;
}

.zoom-step-btn,
.zoom-val-btn {
  height: 30px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--toc-muted);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.zoom-step-btn {
  width: 34px;
  flex-shrink: 0;
}

.zoom-val-btn {
  flex: 1;
  background: var(--toc-surface);
  color: var(--toc-text);
  font-variant-numeric: tabular-nums;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.zoom-step-btn:hover:not(:disabled) {
  background: var(--toc-hover-subtle);
  color: var(--toc-text);
}

.zoom-step-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.zoom-val-btn:hover {
  color: var(--toc-accent);
}

.toggle-pill-btn {
  height: 36px;
  padding: 0 0.68rem;
  border-radius: 9px;
  border: 1px solid var(--toc-surface-border);
  background: var(--toc-surface);
  color: var(--toc-muted);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}

.toggle-pill-btn:hover {
  border-color: var(--toc-accent);
  color: var(--toc-accent);
  background: var(--toc-hover-subtle);
}

.toggle-pill-btn.active {
  background: var(--toc-active-soft-bg);
  border-color: var(--toc-active-soft-border);
  color: var(--toc-accent);
}

.control-caption {
  font-size: 0.74rem;
  color: var(--toc-muted);
  font-weight: 500;
}

.segmented-control {
  display: flex;
  padding: 3px;
  border-radius: 9px;
  background: var(--toc-surface-subtle);
  gap: 2px;
}

.segmented-control.flex-1 {
  flex: 1;
}

.seg-btn {
  flex: 1;
  height: 30px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--toc-muted);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, box-shadow 0.15s;
}

.seg-btn:hover:not(.active) {
  color: var(--toc-text);
}

.seg-btn.active {
  background: var(--toc-surface);
  color: var(--toc-accent);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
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
.tune-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: var(--toc-backdrop);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.tune-modal {
  width: 100%;
  max-width: 440px;
  background: var(--toc-modal-bg);
  color: var(--toc-text);
  border-radius: 14px;
  padding: 1.2rem 1.25rem 1.05rem;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.28);
  border: 1px solid var(--toc-modal-border);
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

.tune-close-btn {
  flex-shrink: 0;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--toc-muted);
  font-size: 1.35rem;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s, color 0.15s;
}

.tune-close-btn:hover {
  background: var(--toc-hover-subtle);
  color: var(--toc-text);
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

.tune-cancel-btn {
  padding: 0.35rem 0.85rem;
  border-radius: 6px;
  border: 1px solid var(--toc-surface-border);
  background: var(--toc-surface);
  color: var(--toc-text);
  font-size: 0.84rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}

.tune-cancel-btn:hover {
  background: var(--toc-hover-subtle);
  border-color: var(--toc-accent);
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

.reset-btn {
  padding: 0.45rem 1.1rem;
  border-radius: 8px;
  border: 1px solid var(--toc-accent);
  background: var(--toc-surface);
  color: var(--toc-accent);
  cursor: pointer;
  font-size: 0.88rem;
  font-weight: 600;
}

.reset-btn:hover {
  background: var(--toc-accent);
  color: var(--toc-badge-contrast);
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
    right: 8px;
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
    right: 4px;
    width: 28px;
    padding: 8px 4px;
  }

  .rail-item {
    height: 11px;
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

  .item-meta .meta-tag {
    display: none;
  }
}

.meta-bitmap {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 99px;
  background: #fef3c7;
  color: #b45309;
  flex-shrink: 0;
}

.book-fmt-tag {
  display: inline-block;
  margin-left: 5px;
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 600;
  vertical-align: middle;
}

.book-fmt-tag.bitmap {
  background: #fef3c7;
  color: #b45309;
}

.book-fmt-tag.hybrid {
  background: #dcfce7;
  color: #15803d;
}

.book-nav-item.active .book-fmt-tag {
  background: rgba(255, 255, 255, 0.22);
  color: #ffffff;
}
</style>
