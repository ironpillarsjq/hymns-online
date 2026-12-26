<script setup>
import { ref, watch, nextTick } from 'vue'

const props = defineProps({
  pages: { type: Array, default: () => [] },
  currentPage: { type: Number, required: true }, // 1-based
  visible: { type: Boolean, default: false },
})

const emit = defineEmits(['navigateTo', 'mouseleave', 'mouseenter'])

const listRef = ref(null)

function scrollActiveIntoView() {
  nextTick(() => {
    const activeEl = listRef.value?.querySelector('.thumbnail--active')
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  })
}

watch(
  () => [props.visible, props.currentPage],
  ([vis]) => {
    if (vis) scrollActiveIntoView()
  }
)

function onThumbnailClick(pageNum) {
  emit('navigateTo', pageNum)
}
</script>

<template>
  <aside
    class="preview-bar"
    :class="{ 'preview-bar--visible': visible }"
    @mouseleave="emit('mouseleave')"
    @mouseenter="emit('mouseenter')"
    @click.stop
  >
    <div class="preview-bar__header">共 {{ pages.length }} 页</div>
    <div ref="listRef" class="preview-bar__thumbnails">
      <button
        v-for="(page, idx) in pages"
        :key="idx"
        type="button"
        :class="['thumbnail', { 'thumbnail--active': idx + 1 === currentPage }]"
        @click="onThumbnailClick(idx + 1)"
        :title="`跳转到第 ${idx + 1} 页`"
      >
        <div v-if="page.kind === 'bitmap'" class="thumbnail__bmp">
          <img
            v-if="page.loaded"
            :src="page.url"
            :alt="`第 ${idx + 1} 页`"
            class="thumbnail__img"
          />
          <div v-else class="thumbnail__placeholder">第 {{ idx + 1 }} 页</div>
        </div>
        <div v-else class="thumbnail__svg" v-html="page.svg" />
        <span class="thumbnail__label">{{ idx + 1 }}</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.preview-bar {
  position: fixed;
  left: 0;
  top: 0;
  width: 176px;
  height: 100vh;
  z-index: 30;
  background: rgba(15, 20, 30, 0.88);
  backdrop-filter: blur(10px);
  transform: translateX(-100%);
  transition: transform 0.22s ease;
  border-radius: 0 10px 10px 0;
  border-right: 1px solid rgba(255, 255, 255, 0.12);
  display: flex;
  flex-direction: column;
  box-shadow: 4px 0 24px rgba(0, 0, 0, 0.28);
}

.preview-bar--visible {
  transform: translateX(0);
}

.preview-bar__header {
  padding: 12px 12px 8px;
  font-size: 12px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.78);
  text-align: center;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  flex-shrink: 0;
}

.preview-bar__thumbnails {
  flex: 1;
  overflow-y: auto;
  padding: 10px 12px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.25) transparent;
}

.thumbnail {
  width: 100%;
  padding: 0;
  background: transparent;
  cursor: pointer;
  border: 2px solid rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  overflow: hidden;
  transition: border-color 0.15s, box-shadow 0.15s, transform 0.15s;
  position: relative;
  display: block;
  flex-shrink: 0;
}

.thumbnail:hover {
  border-color: rgba(255, 255, 255, 0.85);
  transform: translateY(-1px);
}

.thumbnail--active {
  border-color: #7cc4ff;
  box-shadow: 0 0 0 2px rgba(124, 196, 255, 0.5);
}

.thumbnail__svg {
  width: 100%;
  line-height: 0;
  pointer-events: none;
}

.thumbnail__svg :deep(svg) {
  display: block;
  width: 100%;
  height: auto;
}

.thumbnail__bmp {
  width: 100%;
  background: #ffffff;
  min-height: 76px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.thumbnail__img {
  display: block;
  width: 100%;
  height: auto;
}

.thumbnail__placeholder {
  width: 100%;
  padding: 24px 6px;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
  background: #f1f5f9;
}

.thumbnail__label {
  position: absolute;
  bottom: 4px;
  right: 4px;
  background: rgba(0, 0, 0, 0.72);
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 99px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

@media print {
  .preview-bar {
    display: none !important;
  }
}
</style>
