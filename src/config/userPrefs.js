/**
 * Unified browser-local global user preferences store.
 * Persists user settings in `localStorage` so every hymn opened adopts the
 * same global configuration across reloads and across songs.
 */

import { reactive, ref, computed } from 'vue'
import { DEFAULT_SITE_CONFIG, VALID_MODES, VALID_THEMES } from './siteConfig.js'
import { THEME_MAP } from './themes.js'

export const GLOBAL_PREFS_KEY = 'hymns-online:global-prefs'
const LEGACY_TOC_KEY = 'hymns-online:toc-prefs'
const LEGACY_VIEWER_KEY = 'hymns-online:viewer-prefs'

export const VALID_LAYOUTS = ['grid', 'list']
export const VALID_FORMATS = ['vector', 'bitmap']
export const VALID_PROJECTION_MODES = ['fullscreen', 'presenter']

function clampFontScale(val, fallback = 1.0) {
  const n = Number(val)
  if (!Number.isFinite(n)) return fallback
  return Number(Math.max(0.75, Math.min(1.6, n)).toFixed(2))
}

function getDefaultTheme(cfg) {
  return cfg.toc.defaultOpenMode === 'projection'
    ? cfg.viewer.defaultProjectionTheme
    : cfg.viewer.defaultReadingTheme
}

export function buildDefaultsFromSiteConfig(cfg = DEFAULT_SITE_CONFIG) {
  return {
    activeBookId: cfg.toc.defaultBookId,
    layoutMode: cfg.toc.defaultLayoutMode,
    openMode: cfg.toc.defaultOpenMode,
    projectionMode: 'fullscreen',
    theme: getDefaultTheme(cfg),
    fontScale: cfg.viewer.defaultFontScale,
    showChords: cfg.viewer.defaultShowChords,
    preferredFormat: 'vector',
    bitmapInvertInDark: true,
    autoCacheVector: true,
  }
}

const userPrefs = reactive(buildDefaultsFromSiteConfig(DEFAULT_SITE_CONFIG))
const prefsInitialized = ref(false)
const activeSiteConfig = ref(DEFAULT_SITE_CONFIG)
let storageListenerBound = false

export function syncDocumentTheme(theme) {
  if (typeof document === 'undefined') return
  const safeTheme = VALID_THEMES.includes(theme) ? theme : 'light'
  const scheme = THEME_MAP[safeTheme]?.scheme || 'light'
  document.documentElement.dataset.theme = safeTheme
  document.documentElement.dataset.scheme = scheme
  document.documentElement.style.colorScheme = scheme
}

// Immediately apply any persisted theme before first paint to prevent flash
;(function bootstrapInitialTheme() {
  if (typeof window === 'undefined') return
  try {
    const raw = localStorage.getItem(GLOBAL_PREFS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && VALID_THEMES.includes(parsed.theme)) {
        userPrefs.theme = parsed.theme
        syncDocumentTheme(parsed.theme)
        return
      }
    }
  } catch {
    // ignore storage errors
  }
  syncDocumentTheme(userPrefs.theme)
})()

function readJson(key) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function applyPartialPrefs(raw, cfg) {
  const defs = buildDefaultsFromSiteConfig(cfg)
  const src = raw && typeof raw === 'object' ? raw : {}

  userPrefs.activeBookId =
    typeof src.activeBookId === 'number' && Number.isFinite(src.activeBookId)
      ? src.activeBookId
      : defs.activeBookId

  userPrefs.layoutMode = VALID_LAYOUTS.includes(src.layoutMode)
    ? src.layoutMode
    : defs.layoutMode

  const candidateMode = VALID_MODES.includes(src.openMode) ? src.openMode : defs.openMode
  userPrefs.openMode = cfg.toc.enabledModes.includes(candidateMode)
    ? candidateMode
    : cfg.toc.enabledModes[0]

  userPrefs.projectionMode = VALID_PROJECTION_MODES.includes(src.projectionMode)
    ? src.projectionMode
    : defs.projectionMode

  userPrefs.theme = VALID_THEMES.includes(src.theme) ? src.theme : defs.theme
  syncDocumentTheme(userPrefs.theme)
  userPrefs.fontScale = clampFontScale(src.fontScale, defs.fontScale)
  userPrefs.showChords =
    typeof src.showChords === 'boolean' ? src.showChords : defs.showChords
  userPrefs.preferredFormat = VALID_FORMATS.includes(src.preferredFormat)
    ? src.preferredFormat
    : defs.preferredFormat
  userPrefs.bitmapInvertInDark =
    typeof src.bitmapInvertInDark === 'boolean'
      ? src.bitmapInvertInDark
      : defs.bitmapInvertInDark
  userPrefs.autoCacheVector =
    typeof src.autoCacheVector === 'boolean'
      ? src.autoCacheVector
      : defs.autoCacheVector
}

function loadFromStorage(cfg) {
  const saved = readJson(GLOBAL_PREFS_KEY)
  if (saved && saved.configVersion === cfg.configVersion) {
    applyPartialPrefs(saved, cfg)
    return true
  }

  // Graceful one-time migration from legacy split keys if present
  const legacyToc = readJson(LEGACY_TOC_KEY)
  const legacyViewer = readJson(LEGACY_VIEWER_KEY)
  const merged = {}
  let migrated = false

  if (legacyToc && legacyToc.configVersion === cfg.configVersion) {
    if (typeof legacyToc.activeBookId === 'number') merged.activeBookId = legacyToc.activeBookId
    if (VALID_LAYOUTS.includes(legacyToc.layoutMode)) merged.layoutMode = legacyToc.layoutMode
    if (VALID_MODES.includes(legacyToc.defaultOpenMode)) {
      merged.openMode = legacyToc.defaultOpenMode
    }
    migrated = true
  }

  if (legacyViewer && legacyViewer.configVersion === cfg.configVersion) {
    if (typeof legacyViewer.showChords === 'boolean') merged.showChords = legacyViewer.showChords
    if (typeof legacyViewer.fontScale === 'number') merged.fontScale = legacyViewer.fontScale
    const modeForTheme = merged.openMode || cfg.toc.defaultOpenMode
    const legacyTheme =
      modeForTheme === 'projection'
        ? legacyViewer.projectionTheme
        : legacyViewer.readingTheme
    if (VALID_THEMES.includes(legacyTheme)) merged.theme = legacyTheme
    migrated = true
  }

  applyPartialPrefs(merged, cfg)
  return migrated
}

export function saveUserPrefs() {
  if (!prefsInitialized.value) return
  try {
    localStorage.setItem(
      GLOBAL_PREFS_KEY,
      JSON.stringify({
        configVersion: activeSiteConfig.value.configVersion,
        activeBookId: userPrefs.activeBookId,
        layoutMode: userPrefs.layoutMode,
        openMode: userPrefs.openMode,
        projectionMode: userPrefs.projectionMode,
        theme: userPrefs.theme,
        fontScale: userPrefs.fontScale,
        showChords: userPrefs.showChords,
        preferredFormat: userPrefs.preferredFormat,
        bitmapInvertInDark: userPrefs.bitmapInvertInDark,
        autoCacheVector: userPrefs.autoCacheVector,
      })
    )
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function updateUserPrefs(patch) {
  if (!patch || typeof patch !== 'object') return
  if (typeof patch.activeBookId === 'number' && Number.isFinite(patch.activeBookId)) {
    userPrefs.activeBookId = patch.activeBookId
  }
  if (VALID_LAYOUTS.includes(patch.layoutMode)) {
    userPrefs.layoutMode = patch.layoutMode
  }
  if (
    VALID_MODES.includes(patch.openMode) &&
    activeSiteConfig.value.toc.enabledModes.includes(patch.openMode)
  ) {
    userPrefs.openMode = patch.openMode
  }
  if (VALID_PROJECTION_MODES.includes(patch.projectionMode)) {
    userPrefs.projectionMode = patch.projectionMode
  }
  if (VALID_THEMES.includes(patch.theme)) {
    userPrefs.theme = patch.theme
    syncDocumentTheme(patch.theme)
  }
  if (patch.fontScale !== undefined) {
    userPrefs.fontScale = clampFontScale(patch.fontScale, userPrefs.fontScale)
  }
  if (typeof patch.showChords === 'boolean') {
    userPrefs.showChords = patch.showChords
  }
  if (VALID_FORMATS.includes(patch.preferredFormat)) {
    userPrefs.preferredFormat = patch.preferredFormat
  }
  if (typeof patch.bitmapInvertInDark === 'boolean') {
    userPrefs.bitmapInvertInDark = patch.bitmapInvertInDark
  }
  if (typeof patch.autoCacheVector === 'boolean') {
    userPrefs.autoCacheVector = patch.autoCacheVector
  }
  saveUserPrefs()
}

export function resetUserPrefs(cfg = activeSiteConfig.value) {
  activeSiteConfig.value = cfg
  const keepBookId = userPrefs.activeBookId
  const keepAutoCache = userPrefs.autoCacheVector
  applyPartialPrefs({ activeBookId: keepBookId, autoCacheVector: keepAutoCache }, cfg)
  saveUserPrefs()
}

export function initUserPrefs(cfg = DEFAULT_SITE_CONFIG) {
  activeSiteConfig.value = cfg
  if (!prefsInitialized.value) {
    const shouldPersistMigrated = loadFromStorage(cfg)
    prefsInitialized.value = true
    if (shouldPersistMigrated) {
      saveUserPrefs()
    }
  }

  if (!storageListenerBound && typeof window !== 'undefined') {
    storageListenerBound = true
    window.addEventListener('storage', (e) => {
      if (e.key === GLOBAL_PREFS_KEY && e.newValue) {
        loadFromStorage(activeSiteConfig.value)
      }
    })
  }

  return userPrefs
}

export function useUserPrefs() {
  const isModifiedFromDefault = computed(() => {
    const defs = buildDefaultsFromSiteConfig(activeSiteConfig.value)
    return (
      userPrefs.layoutMode !== defs.layoutMode ||
      userPrefs.openMode !== defs.openMode ||
      userPrefs.projectionMode !== defs.projectionMode ||
      userPrefs.theme !== defs.theme ||
      userPrefs.fontScale !== defs.fontScale ||
      userPrefs.showChords !== defs.showChords ||
      userPrefs.preferredFormat !== defs.preferredFormat ||
      userPrefs.bitmapInvertInDark !== defs.bitmapInvertInDark
    )
  })

  return {
    userPrefs,
    prefsInitialized,
    isModifiedFromDefault,
    initUserPrefs,
    updateUserPrefs,
    saveUserPrefs,
    resetUserPrefs,
  }
}
