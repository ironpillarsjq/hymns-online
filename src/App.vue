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
:root {
  --color-primary: #2b5ea7;
  --color-primary-hover: #214a86;
  --color-secondary: #5c6f8c;
  --color-light: #dce2ec;
  --color-very-light: #f7f9fc;
  --color-background: #f6faff;
  --color-text: #1e293b;
  --color-text-light: #64748b;
  --color-error: #d9534f;
}

:root[data-theme='sepia'] {
  --color-primary: #9c6a37;
  --color-primary-hover: #835629;
  --color-secondary: #7a6855;
  --color-light: #dfd2ba;
  --color-very-light: #f4ede0;
  --color-background: #f4ede0;
  --color-text: #3b2d1f;
  --color-text-light: #7c6a57;
}

:root[data-theme='dark'] {
  --color-primary: #5b9cf8;
  --color-primary-hover: #4287ec;
  --color-secondary: #94a7c4;
  --color-light: #2a3750;
  --color-very-light: #131a29;
  --color-background: #0d121c;
  --color-text: #e6edf7;
  --color-text-light: #8fa2bf;
}

:root[data-theme='projection'] {
  --color-primary: #f5c857;
  --color-primary-hover: #e5b33d;
  --color-secondary: #a1adc2;
  --color-light: #293145;
  --color-very-light: #111520;
  --color-background: #0a0d14;
  --color-text: #f1f5f9;
  --color-text-light: #94a0b8;
}

* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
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
