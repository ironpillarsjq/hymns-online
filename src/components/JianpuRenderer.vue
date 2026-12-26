<script setup>
import { ref, computed, watch } from 'vue'
import { parseScoreByMode } from '@/jianpu/parsers/index.js'
import { renderScoreToSvg } from '@/jianpu/svgRenderer.js'

const props = defineProps({
  dsl: { type: String, required: true },
  songId: { type: [Number, String], default: null },
  mode: { type: String, default: 'regular' }, // 'regular' | 'big' | 'projection'
  pageIndex: { type: Number, default: -1 }, // -1 = all pages, >=0 = single page
  showChords: { type: Boolean, default: true },
  transpose: { type: Number, default: 0 },
  fontScale: { type: Number, default: 1.0 },
  activeVerse: { type: Number, default: 0 },
  theme: { type: String, default: 'light' },
  pageWidth: { type: Number, default: null },
  presetOverrides: { type: Object, default: null },
  projectionShowChords: { type: Boolean, default: false },
  fitViewport: { type: Boolean, default: false },
})

const emit = defineEmits(['parsed', 'rendered'])

const containerRef = ref(null)

const scoreIR = computed(() => {
  if (!props.dsl) return null
  return parseScoreByMode(props.mode, props.dsl, { id: props.songId })
})

watch(
  scoreIR,
  (ir) => {
    if (ir) {
      emit('parsed', {
        totalPages: ir.pages.length,
        meta: ir.meta,
        warnings: ir.warnings,
      })
    }
  },
  { immediate: true }
)

// Render all pages once per score/style change so page-switching & preview thumbnails are instant
const allRendered = computed(() => {
  if (!scoreIR.value) return { pages: [], totalPages: 0 }
  return renderScoreToSvg(scoreIR.value, {
    mode: props.mode,
    pageWidth: props.pageWidth,
    presetOverrides: props.presetOverrides,
    fontScale: props.fontScale,
    showChords: props.mode === 'projection' ? props.projectionShowChords : props.showChords,
    transpose: props.transpose,
    pageIndex: -1,
    activeVerse: props.activeVerse,
    theme: props.theme,
  })
})

watch(
  allRendered,
  (res) => {
    emit('rendered', {
      pages: res.pages,
      totalPages: res.totalPages,
    })
  },
  { immediate: true }
)

const visiblePages = computed(() => {
  const list = allRendered.value.pages
  if (!list.length) return []
  if (props.pageIndex >= 0 && props.pageIndex < list.length) {
    return [{ page: list[props.pageIndex], num: props.pageIndex + 1 }]
  }
  return list.map((page, i) => ({ page, num: i + 1 }))
})

function scrollToPage(pageNum) {
  const el = containerRef.value?.querySelector(`[data-page-card="${pageNum}"]`)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

defineExpose({ scrollToPage })
</script>

<template>
  <div
    ref="containerRef"
    class="jianpu-renderer"
    :class="[`mode-${mode}`, `theme-${theme}`, { 'fit-viewport': fitViewport }]"
  >
    <div
      v-for="item in visiblePages"
      :key="item.num"
      :data-page-card="item.num"
      class="jianpu-page-card"
      v-html="item.page.svg"
    />
  </div>
</template>

<style scoped>
.jianpu-renderer {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.25rem;
}

.jianpu-page-card {
  width: 100%;
  max-width: 960px;
  border-radius: 10px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
  overflow: hidden;
  line-height: 0;
}

.jianpu-page-card :deep(svg) {
  display: block;
  width: 100%;
  height: auto;
}

/* Projection / PPT slide-fit mode: scale cleanly to fill viewport without scrolling */
.jianpu-renderer.fit-viewport {
  height: 100%;
  justify-content: center;
  gap: 0;
}

.jianpu-renderer.fit-viewport .jianpu-page-card {
  width: 100%;
  max-width: 100%;
  height: 100%;
  border-radius: 8px;
  box-shadow: none;
  display: flex;
  align-items: center;
  justify-content: center;
}

.jianpu-renderer.fit-viewport .jianpu-page-card :deep(svg) {
  width: 100%;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
}

@media print {
  .jianpu-renderer {
    gap: 0 !important;
    height: auto !important;
  }

  .jianpu-page-card {
    max-width: none !important;
    height: auto !important;
    box-shadow: none !important;
    border-radius: 0 !important;
    break-after: page;
    page-break-after: always;
  }

  .jianpu-page-card:last-child {
    break-after: auto;
    page-break-after: auto;
  }

  .jianpu-page-card :deep(svg) {
    width: 100% !important;
    height: auto !important;
  }
}
</style>
