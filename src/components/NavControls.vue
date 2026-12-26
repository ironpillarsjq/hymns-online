<script setup>
defineProps({
  visible: { type: Boolean, default: true },
  showPaging: { type: Boolean, default: true },
  prevDisabled: { type: Boolean, default: false },
  nextDisabled: { type: Boolean, default: false },
})

const emit = defineEmits(['prev', 'next', 'back', 'mouseenter', 'mouseleave'])
</script>

<template>
  <Transition name="fade">
    <div
      v-if="visible"
      class="nav-controls"
      @mouseenter="emit('mouseenter')"
      @mouseleave="emit('mouseleave')"
      @click.stop
    >
      <div class="nav-spacer"></div>
      <button class="nav-btn nav-back" @click="emit('back')" title="返回目录 (Esc)">
        目录
      </button>
      <template v-if="showPaging">
        <button
          class="nav-btn nav-arrow"
          :class="{ disabled: prevDisabled }"
          @click="emit('prev')"
          title="上一页 (←)"
          aria-label="上一页"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <button
          class="nav-btn nav-arrow"
          :class="{ disabled: nextDisabled }"
          @click="emit('next')"
          title="下一页 (→)"
          aria-label="下一页"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </template>
    </div>
  </Transition>
</template>

<style scoped>
.nav-controls {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  padding: 14px 18px;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.58));
  z-index: 20;
  pointer-events: none;
}

.nav-btn {
  pointer-events: auto;
  background: rgba(15, 20, 30, 0.78);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #ffffff;
  width: 42px;
  height: 42px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 0.92rem;
  font-weight: 500;
  transition: background 0.18s, border-color 0.18s, opacity 0.18s;
  font-family: inherit;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}

.nav-btn:hover {
  background: rgba(43, 94, 167, 0.92);
  border-color: rgba(255, 255, 255, 0.35);
}

.nav-btn.disabled {
  opacity: 0.45;
}

.nav-spacer {
  flex: 1;
}

.nav-arrow {
  margin-left: 8px;
}

.nav-back {
  width: auto;
  padding: 0 16px;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.28s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media print {
  .nav-controls {
    display: none !important;
  }
}
</style>
