<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import { loadManifest } from '@/jianpu/scoreStore.js'
import { DEFAULT_SITE_CONFIG, loadSiteConfig } from '@/config/siteConfig.js'

const STORAGE_KEY = 'hymns-online:toc-prefs'
const TUNE_SUFFIX_RE = /[（(](第[一二三四五六七八九十\d]+调|副调|另调)[）)]$/
const CN_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const MODE_LABELS = {
  regular: '常规',
  big: '大字',
  projection: '投影',
}

const router = useRouter()

const siteConfig = ref(DEFAULT_SITE_CONFIG)
const manifest = ref(null)
const loading = ref(true)
const error = ref('')

const searchInputRef = ref(null)
const activeBookId = ref(DEFAULT_SITE_CONFIG.toc.defaultBookId)
const searchQuery = ref('')
const activeCategory = ref('')
const layoutMode = ref(DEFAULT_SITE_CONFIG.toc.defaultLayoutMode) // 'grid' | 'list'
const defaultOpenMode = ref(DEFAULT_SITE_CONFIG.toc.defaultOpenMode) // 'regular' | 'big' | 'projection'
const prefsReady = ref(false)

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

function loadPrefs(cfg) {
  activeBookId.value = cfg.toc.defaultBookId
  layoutMode.value = cfg.toc.defaultLayoutMode
  defaultOpenMode.value = cfg.toc.defaultOpenMode

  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const p = JSON.parse(raw)
    if (p.configVersion !== cfg.configVersion) return
    if (typeof p.activeBookId === 'number') activeBookId.value = p.activeBookId
    if (p.layoutMode === 'grid' || p.layoutMode === 'list') layoutMode.value = p.layoutMode
    if (cfg.toc.enabledModes.includes(p.defaultOpenMode)) {
      defaultOpenMode.value = p.defaultOpenMode
    }
  } catch {
    // ignore storage errors
  }
}

function savePrefs() {
  if (!prefsReady.value) return
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        configVersion: siteConfig.value.configVersion,
        activeBookId: activeBookId.value,
        layoutMode: layoutMode.value,
        defaultOpenMode: defaultOpenMode.value,
      })
    )
  } catch {
    // ignore storage errors
  }
}

watch([activeBookId, layoutMode, defaultOpenMode], savePrefs)

watch(activeBookId, () => {
  activeCategory.value = ''
  clearHoverTooltip()
  closeTunePicker()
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

const totalUniqueSongs = computed(() => {
  let sum = 0
  for (const c of bookUniqueCounts.value.values()) sum += c
  return sum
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
      const smallGroups = []
      for (let i = 0; i < items.length; i += 10) {
        smallGroups.push(items.slice(i, i + 10))
      }
      const first = items[0]
      const last = items[items.length - 1]
      blocks.push({
        key: `${keyPrefix}-${bucketIdx}`,
        range: first && last ? `${first.displayNo} – ${last.displayNo}` : '',
        smallGroups,
      })
    }
    return blocks
  }

  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100)
    const smallGroups = []
    for (let j = 0; j < chunk.length; j += 10) {
      smallGroups.push(chunk.slice(j, j + 10))
    }
    const first = chunk[0]
    const last = chunk[chunk.length - 1]
    blocks.push({
      key: `${keyPrefix}-${i}`,
      range: first && last ? `${first.displayNo} – ${last.displayNo}` : '',
      smallGroups,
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

function openSong(song, overrideMode = null) {
  const targetMode = overrideMode || defaultOpenMode.value
  router.push({
    name: 'score',
    params: { id: song.id },
    query: targetMode !== siteConfig.value.toc.defaultOpenMode ? { mode: targetMode } : undefined,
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
    const centerX = rect.left + rect.width / 2
    const margin = 136
    const clampedX = Math.max(margin, Math.min(window.innerWidth - margin, centerX))
    const showBelow = rect.top < 84

    hoveredTooltip.value = {
      entry,
      x: clampedX,
      y: showBelow ? rect.bottom + 9 : rect.top - 9,
      placement: showBelow ? 'bottom' : 'top',
    }
  }, hoverDelayMs.value)
}

function onBtnHoverEnd() {
  clearHoverTooltip()
}

function toggleLayout() {
  layoutMode.value = layoutMode.value === 'list' ? 'grid' : 'list'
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
      searchInputRef.value?.focus()
      searchInputRef.value?.select()
    }
  } else if (e.key === 'Escape' && searchQuery.value) {
    searchQuery.value = ''
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onGlobalKeydown)
  try {
    const [cfg, man] = await Promise.all([
      loadSiteConfig(import.meta.env.BASE_URL),
      loadManifest(import.meta.env.BASE_URL),
    ])
    siteConfig.value = cfg
    manifest.value = man
    loadPrefs(cfg)
    if (
      manifest.value?.books?.length &&
      !manifest.value.books.some((b) => b.id === activeBookId.value)
    ) {
      activeBookId.value = manifest.value.books[0].id
    }
    if (!enabledModes.value.includes(defaultOpenMode.value)) {
      defaultOpenMode.value = enabledModes.value[0]
    }
    prefsReady.value = true
    document.title = cfg.siteTitle
  } catch (e) {
    error.value = e.message || '无法加载歌谱目录'
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  clearHoverTooltip()
  window.removeEventListener('keydown', onGlobalKeydown)
})
</script>

<template>
  <div class="toc-page">
    <div v-if="loading" class="toc-state">
      <LoadingSpinner>加载矢量歌谱目录中...</LoadingSpinner>
    </div>

    <div v-else-if="error" class="toc-state">
      <p class="error-text">{{ error }}</p>
    </div>

    <template v-else-if="manifest">
      <header class="toc-header">
        <div class="title-row">
          <h1 class="toc-title">{{ siteConfig.siteTitle }}</h1>
          <span class="total-badge">共 {{ totalUniqueSongs }} 首</span>
        </div>

        <div class="tabs-row">
          <div class="book-tabs">
            <button
              v-for="book in manifest.books"
              :key="book.id"
              :class="['book-tab', { active: book.id === activeBookId }]"
              @click="activeBookId = book.id"
            >
              {{ book.name }}
              <span class="tab-count">{{ bookUniqueCounts.get(book.id) ?? book.count }}</span>
            </button>
          </div>

          <div
            v-if="enabledModes.length > 1"
            class="open-mode-group"
            title="点击诗歌时默认打开的视图模式"
          >
            <span class="open-mode-label">打开模式</span>
            <button
              v-for="m in enabledModes"
              :key="m"
              :class="['mode-pill', { active: defaultOpenMode === m }]"
              @click="defaultOpenMode = m"
            >
              {{ MODE_LABELS[m] }}
            </button>
          </div>
        </div>

        <div class="filter-bar">
          <div class="search-wrap">
            <svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="search"
              class="search-box"
              placeholder="输入编号(如 128、短5)、歌名、首字母或首句歌词，按 Enter 直达..."
              @keydown.enter="onSearchEnter"
            />
          </div>

          <select v-if="activeBook" v-model="activeCategory" class="cat-select">
            <option value="">全部分类 ({{ bookUniqueCounts.get(activeBook.id) ?? activeBook.count }})</option>
            <option v-for="cat in activeBook.categories" :key="cat" :value="cat">
              {{ cat }}
            </option>
          </select>

          <span class="result-count">{{ filteredEntries.length }} 首</span>
        </div>
      </header>

      <button
        class="layout-switch"
        @click="toggleLayout"
        :title="layoutMode === 'list' ? '切换到网格布局' : '切换到列表布局'"
        :aria-label="layoutMode === 'list' ? '切换到网格布局' : '切换到列表布局'"
      >
        <svg v-if="layoutMode === 'list'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="7" height="7" />
          <rect x="14" y="3" width="7" height="7" />
          <rect x="14" y="14" width="7" height="7" />
          <rect x="3" y="14" width="7" height="7" />
        </svg>
        <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <line x1="3" y1="6" x2="3.01" y2="6" />
          <line x1="3" y1="12" x2="3.01" y2="12" />
          <line x1="3" y1="18" x2="3.01" y2="18" />
        </svg>
      </button>

      <div v-if="filteredEntries.length === 0" class="empty-state">
        <p>未找到匹配的诗歌，请尝试其他编号或关键词。</p>
        <button class="reset-btn" @click="searchQuery = ''; activeCategory = ''">重置筛选</button>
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

      <div v-else class="toc-grid" @scroll="clearHoverTooltip">
        <div
          v-for="lg in largeGroups"
          :key="lg.key"
          class="toc-large-group-wrapper"
        >
          <span class="toc-group-range">{{ lg.range }}</span>
          <div class="toc-large-group">
            <div
              v-for="(sg, sgIdx) in lg.smallGroups"
              :key="sgIdx"
              class="toc-small-group"
            >
              <div class="sg-buttons">
                <button
                  v-for="entry in sg"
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
            </div>
          </div>
        </div>
      </div>

      <!-- Delayed floating tooltip for grid number buttons -->
      <Transition name="tooltip-fade">
        <div
          v-if="hoveredTooltip"
          class="hover-tooltip"
          :class="`placement-${hoveredTooltip.placement}`"
          :style="{ left: `${hoveredTooltip.x}px`, top: `${hoveredTooltip.y}px` }"
          role="tooltip"
        >
          <div class="tooltip-title">{{ hoveredTooltip.entry.title }}</div>
          <div class="tooltip-meta">
            <span>第 {{ hoveredTooltip.entry.displayNo }} 首</span>
            <template v-if="hoveredTooltip.entry.variants.length > 1">
              <span class="tooltip-dot">·</span>
              <span class="tooltip-multi">含 {{ hoveredTooltip.entry.variants.length }} 个曲调（点击选择）</span>
            </template>
            <template v-else-if="hoveredTooltip.entry.variants[0]?.key">
              <span class="tooltip-dot">·</span>
              <span>1={{ hoveredTooltip.entry.variants[0].key }} {{ hoveredTooltip.entry.variants[0].time }}</span>
            </template>
          </div>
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
.toc-page {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  overflow: hidden;
  padding: 1.4rem 1rem 1rem;
  position: relative;
  background: #f5f7fb;
}

.toc-header {
  width: 100%;
  max-width: 1040px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1rem;
  flex-shrink: 0;
}

.title-row {
  display: flex;
  align-items: baseline;
  gap: 0.65rem;
}

.toc-title {
  font-size: 1.75rem;
  color: var(--color-primary);
  letter-spacing: 0.06em;
  font-weight: 700;
}

.total-badge {
  font-size: 0.82rem;
  color: var(--color-text-light);
  background: #e9eff8;
  padding: 0.15rem 0.55rem;
  border-radius: 99px;
}

.tabs-row {
  width: 100%;
  max-width: 820px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.85rem;
  flex-wrap: wrap;
}

.book-tabs {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  justify-content: center;
}

.book-tab {
  padding: 0.45rem 1.1rem;
  border-radius: 99px;
  border: 1px solid var(--color-light);
  background: #ffffff;
  color: var(--color-text);
  font-size: 0.92rem;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  transition: all 0.18s;
}

.book-tab:hover:not(.active) {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.book-tab.active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #ffffff;
  box-shadow: 0 2px 8px rgba(43, 94, 167, 0.25);
}

.tab-count {
  font-size: 0.8em;
  opacity: 0.82;
}

.open-mode-group {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  background: #ffffff;
  border: 1px solid var(--color-light);
  border-radius: 99px;
  padding: 3px 5px 3px 10px;
}

.open-mode-label {
  font-size: 0.78rem;
  color: var(--color-text-light);
  margin-right: 4px;
}

.mode-pill {
  border: none;
  background: transparent;
  color: var(--color-text);
  padding: 0.28rem 0.68rem;
  border-radius: 99px;
  font-size: 0.8rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
}

.mode-pill:hover:not(.active) {
  background: #eef2f8;
}

.mode-pill.active {
  background: var(--color-primary);
  color: #ffffff;
}

.filter-bar {
  width: 100%;
  max-width: 820px;
  display: flex;
  align-items: center;
  gap: 0.55rem;
  flex-wrap: wrap;
}

.search-wrap {
  flex: 1;
  min-width: 220px;
  position: relative;
  display: flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 11px;
  color: var(--color-text-light);
  pointer-events: none;
}

.search-box {
  width: 100%;
  padding: 0.55rem 0.85rem 0.55rem 2.15rem;
  border: 1px solid var(--color-light);
  border-radius: 8px;
  background: #ffffff;
  font-size: 0.92rem;
  color: var(--color-text);
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.search-box:focus {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px rgba(43, 94, 167, 0.12);
}

.cat-select {
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--color-light);
  border-radius: 8px;
  font-size: 0.88rem;
  background: #ffffff;
  color: var(--color-text);
  cursor: pointer;
}

.result-count {
  font-size: 0.84rem;
  color: var(--color-text-light);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.layout-switch {
  position: fixed;
  right: 16px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 15;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: var(--color-primary);
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  box-shadow: 0 3px 12px rgba(43, 94, 167, 0.28);
  transition: background 0.18s, transform 0.18s;
}

.layout-switch:hover {
  background: var(--color-primary-hover);
  transform: translateY(-50%) scale(1.06);
}

/* ── List layout ── */
.toc-list {
  list-style: none;
  width: 100%;
  max-width: 820px;
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding-bottom: 1.5rem;
}

.toc-list-item {
  background: #ffffff;
  border: 1px solid var(--color-light);
  border-radius: 8px;
  padding: 0.65rem 0.9rem;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.8rem;
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s;
}

.toc-list-item:hover {
  background: #f8fbff;
  border-color: var(--color-primary);
  box-shadow: 0 2px 8px rgba(43, 94, 167, 0.08);
}

.item-no {
  min-width: 3rem;
  font-weight: 700;
  color: var(--color-primary);
  font-variant-numeric: tabular-nums;
  font-size: 0.95rem;
}

.item-main {
  flex: 1;
  min-width: 0;
}

.item-title {
  font-size: 0.98rem;
  font-weight: 600;
  color: #1e2430;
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
  color: var(--color-text-light);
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
  border-radius: 4px;
  background: #edf2f9;
  color: #48566d;
}

.meta-chord {
  background: #e7f3ec;
  color: #1f6b43;
}

.quick-proj-btn {
  border: 1px solid #c6d7f0;
  background: #f2f7ff;
  color: var(--color-primary);
  font-size: 0.76rem;
  font-weight: 600;
  padding: 0.2rem 0.55rem;
  border-radius: 5px;
  cursor: pointer;
  transition: all 0.15s;
}

.quick-proj-btn:hover {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #ffffff;
}

/* ── 100-block 10x10 Grid layout ── */
.toc-grid {
  display: grid;
  column-gap: 1.15rem;
  row-gap: 2.1rem;
  width: 100%;
  max-width: 94vw;
  flex: 1;
  overflow-y: auto;
  align-content: start;
  justify-content: center;
  padding: 1.75rem 0.25rem 2.2rem;
}

@media (min-width: 1320px) {
  .toc-grid {
    grid-template-columns: repeat(3, minmax(0, 440px));
  }
}

@media (min-width: 840px) and (max-width: 1319px) {
  .toc-grid {
    grid-template-columns: repeat(2, minmax(0, 460px));
  }
}

@media (max-width: 839px) {
  .toc-grid {
    grid-template-columns: minmax(0, 520px);
  }
}

.toc-large-group-wrapper {
  position: relative;
}

.toc-group-range {
  position: absolute;
  top: -1.5rem;
  left: 6px;
  font-size: 0.96rem;
  color: var(--color-primary);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.toc-large-group {
  background: #ffffff;
  border: 1px solid var(--color-light);
  border-radius: 10px;
  padding: 0.55rem;
  box-shadow: 0 2px 10px rgba(24, 38, 66, 0.04);
}

.toc-small-group {
  padding: 0.2rem 0;
  border-bottom: 1px dashed #edf1f7;
}

.toc-small-group:first-child {
  padding-top: 0;
}

.toc-small-group:last-child {
  padding-bottom: 0;
  border-bottom: none;
}

.sg-buttons {
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  gap: 3px;
}

.toc-btn {
  position: relative;
  background: var(--color-very-light);
  border: 1px solid transparent;
  border-radius: 5px;
  height: 32px;
  padding: 0 2px;
  color: #242b38;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.14s, border-color 0.14s, color 0.14s, transform 0.12s;
}

.toc-btn:hover,
.toc-btn:focus-visible {
  background: #e6effc;
  border-color: var(--color-primary);
  color: var(--color-primary);
  outline: none;
}

.toc-btn:active {
  transform: scale(0.95);
}

.btn-no {
  font-size: 0.85rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
}

/* ── Delayed floating hover tooltip ── */
.hover-tooltip {
  position: fixed;
  z-index: 60;
  pointer-events: none;
  background: #162032;
  color: #f8fafc;
  padding: 0.5rem 0.78rem;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.28);
  max-width: 260px;
  text-align: center;
}

.hover-tooltip.placement-top {
  transform: translate(-50%, -100%);
}

.hover-tooltip.placement-bottom {
  transform: translate(-50%, 0);
}

.tooltip-title {
  font-size: 0.92rem;
  font-weight: 600;
  line-height: 1.35;
  color: #ffffff;
}

.tooltip-meta {
  margin-top: 2px;
  font-size: 0.75rem;
  color: #cbd5e1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  flex-wrap: wrap;
}

.tooltip-dot {
  opacity: 0.6;
}

.tooltip-multi {
  color: #fbbf24;
  font-weight: 500;
}

.tooltip-fade-enter-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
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
  background: rgba(15, 23, 42, 0.46);
  backdrop-filter: blur(3px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.tune-modal {
  width: 100%;
  max-width: 440px;
  background: #ffffff;
  border-radius: 14px;
  padding: 1.2rem 1.25rem 1.05rem;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.26);
  border: 1px solid #e2e8f0;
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
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.85rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  padding: 0.18rem 0.55rem;
  border-radius: 6px;
}

.tune-modal-title {
  font-size: 1.12rem;
  font-weight: 700;
  color: #1e2430;
  line-height: 1.3;
}

.tune-close-btn {
  flex-shrink: 0;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--color-text-light);
  font-size: 1.35rem;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s, color 0.15s;
}

.tune-close-btn:hover {
  background: #eef2f8;
  color: #1e2430;
}

.tune-modal-desc {
  margin: 0.65rem 0 0.85rem;
  font-size: 0.86rem;
  color: var(--color-text-light);
}

.tune-options {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.tune-option-btn {
  width: 100%;
  text-align: left;
  background: #f8fafd;
  border: 1px solid #dbe4f2;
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
  background: #edf4ff;
  border-color: var(--color-primary);
  box-shadow: 0 4px 12px rgba(43, 94, 167, 0.12);
  transform: translateY(-1px);
  outline: none;
}

.tune-kbd {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  background: #ffffff;
  border: 1px solid #cbd7ea;
  color: var(--color-primary);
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
  color: #1e2430;
}

.tune-option-key {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-primary);
  background: #e7f0fc;
  padding: 0.1rem 0.45rem;
  border-radius: 4px;
}

.tune-option-chord {
  font-size: 0.74rem;
  color: #1f6b43;
  background: #e7f3ec;
  padding: 0.1rem 0.4rem;
  border-radius: 4px;
}

.tune-option-sub {
  margin-top: 3px;
  font-size: 0.8rem;
  color: var(--color-text-light);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tune-arrow {
  flex-shrink: 0;
  font-size: 1rem;
  color: var(--color-primary);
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
  border-top: 1px solid #edf1f7;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.tune-mode-hint {
  font-size: 0.78rem;
  color: var(--color-text-light);
}

.tune-cancel-btn {
  padding: 0.35rem 0.85rem;
  border-radius: 6px;
  border: 1px solid var(--color-light);
  background: #ffffff;
  color: var(--color-text);
  font-size: 0.84rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}

.tune-cancel-btn:hover {
  background: #f2f5fa;
  border-color: #b8c4d8;
}

.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: opacity 0.18s ease;
}

.modal-fade-enter-from,
.modal-fade-leave-to {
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
  color: var(--color-text-light);
  gap: 0.85rem;
}

.reset-btn {
  padding: 0.45rem 1.1rem;
  border-radius: 6px;
  border: 1px solid var(--color-primary);
  background: #ffffff;
  color: var(--color-primary);
  cursor: pointer;
  font-size: 0.9rem;
}

.reset-btn:hover {
  background: var(--color-primary);
  color: #ffffff;
}

.error-text {
  color: var(--color-error);
  font-size: 1rem;
}

@media (max-width: 640px) {
  .toc-page {
    padding: 0.9rem 0.65rem 0.75rem;
  }

  .toc-title {
    font-size: 1.4rem;
  }

  .item-meta .meta-tag {
    display: none;
  }

  .layout-switch {
    right: 10px;
    top: auto;
    bottom: 18px;
    transform: none;
  }

  .layout-switch:hover {
    transform: scale(1.06);
  }
}

@media (max-width: 520px) {
  .sg-buttons {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}
</style>
