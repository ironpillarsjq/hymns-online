<script setup>
/**
 * Low-bandwidth, strictly prioritized on-demand Bitmap Score Renderer.
 *
 * Bandwidth guarantees for slow networks (e.g. GitHub Pages):
 *  1. Active page exclusive priority: only the requested page starts downloading first
 *     with `fetchpriority="high"`. Unrevealed pages NEVER mount an `<img src>` tag.
 *  2. Wait until active page finishes loading AND paints (`decode` + rAF) before
 *     starting a single low-priority background prefetch for ONLY `activePage + 1`.
 *  3. If the user switches pages before a background prefetch finishes, immediately
 *     abort the stale prefetch so 100% bandwidth serves the newly clicked page.
 *  4. In multi-page scroll reading mode, pages beyond Page 2 only load on-demand
 *     when scrolled near the viewport (or clicked) and never concurrently flood the link.
 */
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import LoadingSpinner from './LoadingSpinner.vue'

const props = defineProps({
  pages: { type: Array, required: true }, // string[] bitmap URLs
  songTitle: { type: String, default: '' },
  pageIndex: { type: Number, default: -1 }, // -1 = reading scroll mode, >= 0 = single-page projection mode
  fontScale: { type: Number, default: 1.0 },
  theme: { type: String, default: 'light' }, // 'light' | 'sepia' | 'dark' | 'projection'
  invertInDark: { type: Boolean, default: true },
  fitViewport: { type: Boolean, default: false },
})

const emit = defineEmits(['ready'])

const containerRef = ref(null)

// Per-page reactive state arrays
const pageStatus = ref([]) // 'idle' | 'loading' | 'loaded' | 'error'
const revealed = ref([]) // boolean[] — ONLY true pages mount <img :src>
const retryTokens = ref([]) // number[] — incremented on explicit retry only
const prefetchingIdx = ref(-1)

let prefetchTimer = null
let activePrefetchImg = null
let activePrefetchIndex = -1
let observer = null
let songSessionSeq = 0

function cancelBackgroundPrefetch() {
  if (prefetchTimer) {
    clearTimeout(prefetchTimer)
    prefetchTimer = null
  }
  if (activePrefetchImg) {
    activePrefetchImg.onload = null
    activePrefetchImg.onerror = null
    activePrefetchImg.src = ''
    activePrefetchImg = null
  }
  activePrefetchIndex = -1
  prefetchingIdx.value = -1
}

function getPageSrc(idx) {
  const base = props.pages[idx] || ''
  const token = retryTokens.value[idx] || 0
  if (!base || !token) return base
  return `${base}${base.includes('?') ? '&' : '?'}r=${token}`
}

function emitReadySummary() {
  const summary = props.pages.map((url, idx) => ({
    kind: 'bitmap',
    url: getPageSrc(idx),
    loaded: pageStatus.value[idx] === 'loaded',
    pageNum: idx + 1,
  }))
  emit('ready', {
    totalPages: props.pages.length,
    pages: summary,
  })
}

function isAnyPrimaryLoading() {
  return pageStatus.value.some((st) => st === 'loading')
}

function activatePage(idx) {
  if (idx < 0 || idx >= props.pages.length) return
  // Switching to a page immediately cancels competing background prefetch
  if (activePrefetchIndex !== idx) {
    cancelBackgroundPrefetch()
  } else {
    // User jumped to the page we were already prefetching — promote it to active
    cancelBackgroundPrefetch()
  }

  if (!revealed.value[idx]) {
    revealed.value[idx] = true
  }
  if (pageStatus.value[idx] === 'idle' || pageStatus.value[idx] === 'error') {
    pageStatus.value[idx] = 'loading'
  } else if (pageStatus.value[idx] === 'loaded') {
    // Already cached in memory — schedule next-page prefetch cleanly
    scheduleNextPagePrefetch(idx)
  }
}

function scheduleNextPagePrefetch(completedIdx) {
  const nextIdx = completedIdx + 1
  if (nextIdx >= props.pages.length) return
  if (pageStatus.value[nextIdx] === 'loaded' || pageStatus.value[nextIdx] === 'loading') return
  if (activePrefetchIndex === nextIdx) return

  cancelBackgroundPrefetch()
  const session = songSessionSeq

  // Wait one paint frame + brief settle so the active page is visibly displayed first
  prefetchTimer = setTimeout(() => {
    if (session !== songSessionSeq) return
    if (isAnyPrimaryLoading()) return
    if (pageStatus.value[nextIdx] !== 'idle') return

    // In reading scroll mode, automatically reveal Page 2 right after Page 1 displays
    if (props.pageIndex < 0 && nextIdx === 1) {
      revealed.value[1] = true
      pageStatus.value[1] = 'loading'
      return
    }

    // In single-page projection mode (or for next page after scrolled page), prefetch strictly ONE page ahead
    const img = new Image()
    if ('fetchPriority' in img) {
      img.fetchPriority = 'low'
    }
    img.decoding = 'async'
    activePrefetchImg = img
    activePrefetchIndex = nextIdx
    prefetchingIdx.value = nextIdx

    img.onload = () => {
      if (session !== songSessionSeq || activePrefetchImg !== img) return
      activePrefetchImg = null
      activePrefetchIndex = -1
      prefetchingIdx.value = -1
      pageStatus.value[nextIdx] = 'loaded'
      revealed.value[nextIdx] = true
      emitReadySummary()
    }

    img.onerror = () => {
      if (session !== songSessionSeq || activePrefetchImg !== img) return
      activePrefetchImg = null
      activePrefetchIndex = -1
      prefetchingIdx.value = -1
      // Leave status 'idle' so navigating to it will perform a clean foreground load
    }

    img.src = getPageSrc(nextIdx)
  }, 180)
}

function onImgLoad(idx, event) {
  const session = songSessionSeq
  const imgEl = event?.target

  const finalize = () => {
    if (session !== songSessionSeq) return
    pageStatus.value[idx] = 'loaded'
    emitReadySummary()
    requestAnimationFrame(() => {
      if (session !== songSessionSeq) return
      scheduleNextPagePrefetch(idx)
    })
  }

  if (imgEl && typeof imgEl.decode === 'function') {
    imgEl.decode().then(finalize, finalize)
  } else {
    finalize()
  }
}

function onImgError(idx) {
  pageStatus.value[idx] = 'error'
  emitReadySummary()
}

function retryPage(idx) {
  retryTokens.value[idx] = (retryTokens.value[idx] || 0) + 1
  revealed.value[idx] = true
  pageStatus.value[idx] = 'loading'
}

function setupScrollObserver() {
  if (observer) {
    observer.disconnect()
    observer = null
  }
  if (props.pageIndex >= 0 || props.pages.length <= 1) return
  if (typeof IntersectionObserver === 'undefined') return

  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const idx = Number(entry.target.getAttribute('data-bitmap-idx'))
        if (!Number.isFinite(idx) || idx < 0 || idx >= props.pages.length) continue
        if (revealed.value[idx] || pageStatus.value[idx] !== 'idle') continue
        // Never interrupt Page 1 before it has finished displaying
        if (pageStatus.value[0] !== 'loaded') continue
        // Only start one foreground scroll load at a time on low bandwidth
        if (isAnyPrimaryLoading()) continue
        revealed.value[idx] = true
        pageStatus.value[idx] = 'loading'
        break
      }
    },
    { rootMargin: '220px 0px', threshold: 0.01 }
  )

  nextTick(() => {
    const cards = containerRef.value?.querySelectorAll('[data-bitmap-idx]') || []
    cards.forEach((el) => observer?.observe(el))
  })
}

function resetForSong() {
  songSessionSeq++
  cancelBackgroundPrefetch()
  const n = props.pages.length
  pageStatus.value = Array.from({ length: n }, () => 'idle')
  revealed.value = Array.from({ length: n }, () => false)
  retryTokens.value = Array.from({ length: n }, () => 0)
  emitReadySummary()

  if (n > 0) {
    const startIdx = props.pageIndex >= 0 && props.pageIndex < n ? props.pageIndex : 0
    activatePage(startIdx)
    if (props.pageIndex < 0) {
      setupScrollObserver()
    }
  }
}

watch(
  () => props.pages.join('|'),
  () => resetForSong(),
  { immediate: true }
)

watch(
  () => props.pageIndex,
  (nextIdx) => {
    if (!props.pages.length) return
    if (nextIdx >= 0 && nextIdx < props.pages.length) {
      if (observer) {
        observer.disconnect()
        observer = null
      }
      activatePage(nextIdx)
    } else {
      // Switched back to multi-page reading mode
      if (!revealed.value[0]) activatePage(0)
      setupScrollObserver()
    }
  }
)

const visibleIndices = computed(() => {
  const n = props.pages.length
  if (!n) return []
  if (props.pageIndex >= 0 && props.pageIndex < n) {
    return [props.pageIndex]
  }
  return Array.from({ length: n }, (_, i) => i)
})

const cardMaxWidthStyle = computed(() => {
  if (props.fitViewport) return {}
  const basePx = Math.round(920 * props.fontScale)
  return { maxWidth: `${basePx}px` }
})

const imageFilterClass = computed(() => {
  if (props.theme === 'sepia') return 'bmp-filter-sepia'
  if ((props.theme === 'dark' || props.theme === 'projection') && props.invertInDark) {
    return props.theme === 'projection' ? 'bmp-filter-projection' : 'bmp-filter-dark'
  }
  return ''
})

function scrollToPage(pageNum) {
  const idx = pageNum - 1
  if (idx >= 0 && idx < props.pages.length && !revealed.value[idx]) {
    activatePage(idx)
  }
  const el = containerRef.value?.querySelector(`[data-page-card="${pageNum}"]`)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

onMounted(() => {
  if (props.pageIndex < 0) setupScrollObserver()
})

onBeforeUnmount(() => {
  songSessionSeq++
  cancelBackgroundPrefetch()
  if (observer) {
    observer.disconnect()
    observer = null
  }
})

defineExpose({ scrollToPage })
</script>

<template>
  <div
    ref="containerRef"
    class="bitmap-renderer"
    :class="[`theme-${theme}`, { 'fit-viewport': fitViewport }]"
  >
    <div
      v-for="idx in visibleIndices"
      :key="`${pages[idx]}-${idx}`"
      :data-page-card="idx + 1"
      :data-bitmap-idx="idx"
      class="bitmap-page-card"
      :class="{
        'is-loading': pageStatus[idx] === 'loading',
        'is-loaded': pageStatus[idx] === 'loaded',
      }"
      :style="cardMaxWidthStyle"
    >
      <!-- Only mount <img> once this page is explicitly revealed by the sequential loader -->
      <img
        v-if="revealed[idx]"
        :src="getPageSrc(idx)"
        :alt="`${songTitle} 第 ${idx + 1} 页`"
        :fetchpriority="idx === (pageIndex >= 0 ? pageIndex : 0) ? 'high' : 'auto'"
        decoding="async"
        class="bitmap-img"
        :class="[imageFilterClass, { 'img-visible': pageStatus[idx] === 'loaded' }]"
        @load="onImgLoad(idx, $event)"
        @error="onImgError(idx)"
      />

      <!-- Loading overlay (foreground active page) -->
      <div v-if="pageStatus[idx] === 'loading'" class="bitmap-overlay">
        <LoadingSpinner>
          正在加载第 {{ idx + 1 }} / {{ pages.length }} 页位图...
        </LoadingSpinner>
      </div>

      <!-- Error state with manual retry -->
      <div v-else-if="pageStatus[idx] === 'error'" class="bitmap-overlay" @click.stop>
        <p class="bitmap-err-text">第 {{ idx + 1 }} 页位图加载失败（网络较慢或中断）</p>
        <button type="button" class="bitmap-retry-btn" @click="retryPage(idx)">
          重新加载本页
        </button>
      </div>

      <!-- Unloaded lazy placeholder (in multi-page scroll reading mode) -->
      <div
        v-else-if="!revealed[idx]"
        class="bitmap-placeholder"
        @click.stop="activatePage(idx)"
      >
        <div class="placeholder-page-num">第 {{ idx + 1 }} / {{ pages.length }} 页</div>
        <div class="placeholder-hint">按需加载中（等待当前页显示后加载，或点击立即加载）</div>
      </div>

      <!-- Subtle non-intrusive status badge while next page is prefetching in background -->
      <div
        v-if="fitViewport && pageStatus[idx] === 'loaded' && prefetchingIdx === idx + 1"
        class="prefetch-hint"
      >
        正在后台准备第 {{ idx + 2 }} 页...
      </div>
    </div>
  </div>
</template>

<style scoped>
.bitmap-renderer {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.25rem;
}

.bitmap-page-card {
  width: 100%;
  max-width: 920px;
  min-height: 280px;
  border-radius: 10px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
  overflow: hidden;
  position: relative;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
}

.theme-sepia .bitmap-page-card {
  background: #faf6ee;
}

.theme-dark .bitmap-page-card {
  background: #141820;
}

.theme-projection .bitmap-page-card {
  background: #0e121a;
}

.bitmap-img {
  display: block;
  width: 100%;
  height: auto;
  opacity: 0;
  transition: opacity 0.18s ease-out;
  user-select: none;
  -webkit-user-drag: none;
}

.bitmap-img.img-visible {
  opacity: 1;
}

/* Theme filters so white scanned sheets look comfortable in sepia/dark/projection */
.bmp-filter-sepia {
  filter: sepia(0.24) brightness(0.97) contrast(1.03);
}

.bmp-filter-dark {
  filter: invert(0.91) hue-rotate(180deg) contrast(1.06);
}

.bmp-filter-projection {
  filter: invert(0.94) hue-rotate(180deg) contrast(1.12);
}

.bitmap-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
  z-index: 2;
}

.bitmap-err-text {
  font-size: 14px;
  opacity: 0.85;
}

.bitmap-retry-btn {
  border: 1px solid #2b5ea7;
  background: #2b5ea7;
  color: #ffffff;
  padding: 7px 16px;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.bitmap-retry-btn:hover {
  background: #214a86;
}

.bitmap-placeholder {
  width: 100%;
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  color: #64748b;
  padding: 24px;
  text-align: center;
}

.placeholder-page-num {
  font-size: 16px;
  font-weight: 700;
}

.placeholder-hint {
  font-size: 12.5px;
  opacity: 0.78;
}

.prefetch-hint {
  position: absolute;
  right: 14px;
  bottom: 12px;
  background: rgba(15, 23, 42, 0.72);
  color: rgba(255, 255, 255, 0.82);
  font-size: 11.5px;
  padding: 4px 10px;
  border-radius: 99px;
  pointer-events: none;
  z-index: 3;
}

/* Projection / full-viewport fit mode */
.bitmap-renderer.fit-viewport {
  height: 100%;
  justify-content: center;
  gap: 0;
}

.bitmap-renderer.fit-viewport .bitmap-page-card {
  width: 100%;
  max-width: 100%;
  height: 100%;
  min-height: 0;
  border-radius: 8px;
  box-shadow: none;
}

.bitmap-renderer.fit-viewport .bitmap-img {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

@media print {
  .bitmap-renderer {
    gap: 0 !important;
    height: auto !important;
  }

  .bitmap-page-card {
    max-width: none !important;
    height: auto !important;
    min-height: 0 !important;
    box-shadow: none !important;
    border-radius: 0 !important;
    break-after: page;
    page-break-after: always;
  }

  .bitmap-page-card:last-child {
    break-after: auto;
    page-break-after: auto;
  }

  .bitmap-img {
    width: 100% !important;
    height: auto !important;
    filter: none !important;
    opacity: 1 !important;
  }

  .prefetch-hint {
    display: none !important;
  }
}
</style>
