<script setup>
import { ref, onMounted, onUnmounted } from 'vue'

const isFullscreen = ref(false)
const visible = ref(false)
const fullscreenSupported = ref(true)
let autoHideTimer = null

function isFullscreenActive() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement)
}

function toggleFullscreen() {
  if (!fullscreenSupported.value) return
  if (isFullscreenActive()) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen
    if (exit) exit.call(document)
  } else {
    const req = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen
    if (req) req.call(document.documentElement)
  }
}

function onFullscreenChange() {
  isFullscreen.value = isFullscreenActive()
  if (isFullscreen.value) {
    visible.value = true
    clearTimeout(autoHideTimer)
    autoHideTimer = setTimeout(() => {
      visible.value = false
    }, 2000)
  }
}

function onMouseMove(e) {
  if (!fullscreenSupported.value) return
  if (e.clientY <= 60) {
    clearTimeout(autoHideTimer)
    visible.value = true
  } else {
    visible.value = false
  }
}

function onButtonMouseEnter() {
  clearTimeout(autoHideTimer)
}

onMounted(() => {
  fullscreenSupported.value = !!(document.fullscreenEnabled ?? document.webkitFullscreenEnabled)
  window.addEventListener('mousemove', onMouseMove)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
})

onUnmounted(() => {
  clearTimeout(autoHideTimer)
  window.removeEventListener('mousemove', onMouseMove)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
})
</script>

<template>
  <button
    v-if="fullscreenSupported"
    class="fullscreen-btn"
    :class="{ visible }"
    @click="toggleFullscreen"
    @mouseenter="onButtonMouseEnter"
    :title="isFullscreen ? '退出全屏 (F11)' : '进入全屏 (F11)'"
    :aria-label="isFullscreen ? '退出全屏' : '进入全屏'"
  >
    <svg
      v-if="!isFullscreen"
      width="22"
      height="22"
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
      width="22"
      height="22"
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
</template>

<style scoped>
.fullscreen-btn {
  position: fixed;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(43, 94, 167, 0.9);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.18);
  cursor: pointer;
  z-index: 9999;
  opacity: 0;
  transition: opacity 0.25s ease, background 0.2s ease, transform 0.2s ease;
  pointer-events: none;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
}

.fullscreen-btn.visible {
  opacity: 1;
  pointer-events: auto;
}

.fullscreen-btn:hover {
  background: #214a86;
}

@media print {
  .fullscreen-btn {
    display: none !important;
  }
}
</style>
