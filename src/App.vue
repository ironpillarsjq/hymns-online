<script setup>
import FullscreenButton from './components/FullscreenButton.vue'
</script>

<template>
  <router-view />
  <FullscreenButton />
</template>

<style>
:root {
  --color-primary: #2b5ea7;
  --color-primary-hover: #214a86;
  --color-secondary: #5c6f8c;
  --color-light: #dce2ec;
  --color-very-light: #f7f9fc;
  --color-background: #ffffff;
  --color-text: #2c3444;
  --color-text-light: #7c8799;
  --color-error: #d9534f;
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
