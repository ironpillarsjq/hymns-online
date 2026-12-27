<script setup>
import { watch } from 'vue'
import { useUserPrefs, syncDocumentTheme } from '@/config/userPrefs.js'

const { userPrefs } = useUserPrefs()

watch(
  () => userPrefs.theme,
  (theme) => {
    syncDocumentTheme(theme)
  },
  { immediate: true }
)
</script>

<template>
  <router-view />
</template>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

*::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

html,
body,
#app {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: var(--color-background);
  color: var(--color-text);
  font-family: 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
  -webkit-user-select: none;
  user-select: none;
}

input,
textarea,
[contenteditable]:not([contenteditable='false']) {
  -webkit-user-select: text;
  user-select: text;
}

@media print {
  html,
  body,
  #app {
    width: auto !important;
    height: auto !important;
    overflow: visible !important;
    background: #ffffff !important;
  }
}
</style>
