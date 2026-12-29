/**
 * Client-side site default configuration loader.
 * Reads static relative `./config.json` (managed offline by the local admin tool)
 * and falls back safely to built-in defaults if missing.
 */

import { VALID_THEMES, VALID_READING_THEMES } from './themes.js'
import { getCachedMeta, saveCachedMeta } from '@/jianpu/offlineCache.js'

export const VALID_MODES = ['regular', 'big', 'projection']
export { VALID_THEMES, VALID_READING_THEMES }

export const DEFAULT_SITE_CONFIG = Object.freeze({
  configVersion: 1,
  siteTitle: '诗幕',
  toc: {
    defaultBookId: 31,
    defaultLayoutMode: 'grid',
    defaultOpenMode: 'regular',
    enabledModes: ['regular', 'projection'],
    hoverDelayMs: 450,
    mergeMultiTune: true,
  },
  viewer: {
    defaultReadingTheme: 'light',
    defaultProjectionTheme: 'projection',
    defaultShowChords: true,
    projectionShowChords: false,
    defaultFontScale: 1.0,
    autoHideControlsMs: 3000,
  },
  renderer: {
    presets: {
      regular: { pageWidth: 860, baseNoteSize: 23, baseLyricSize: 19.5 },
      big: { pageWidth: 860, baseNoteSize: 30, baseLyricSize: 27 },
      projection: { pageWidth: 1280, baseNoteSize: 54, baseLyricSize: 50 },
    },
  },
})

let cachedConfig = null

function clampNum(val, min, max, fallback) {
  const n = Number(val)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

function normalizePreset(raw, def) {
  const src = raw && typeof raw === 'object' ? raw : {}
  return {
    pageWidth: Math.round(clampNum(src.pageWidth, 640, 1600, def.pageWidth)),
    baseNoteSize: Number(clampNum(src.baseNoteSize, 14, 64, def.baseNoteSize).toFixed(1)),
    baseLyricSize: Number(clampNum(src.baseLyricSize, 12, 60, def.baseLyricSize).toFixed(1)),
  }
}

export function normalizeSiteConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const tocRaw = src.toc && typeof src.toc === 'object' ? src.toc : {}
  const viewerRaw = src.viewer && typeof src.viewer === 'object' ? src.viewer : {}
  const presetsRaw =
    src.renderer?.presets && typeof src.renderer.presets === 'object'
      ? src.renderer.presets
      : {}

  const rawEnabled = Array.isArray(tocRaw.enabledModes)
    ? tocRaw.enabledModes.filter((m) => VALID_MODES.includes(m))
    : DEFAULT_SITE_CONFIG.toc.enabledModes
  const enabledModes = rawEnabled.length ? [...new Set(rawEnabled)] : ['regular']

  const rawDefaultMode = VALID_MODES.includes(tocRaw.defaultOpenMode)
    ? tocRaw.defaultOpenMode
    : DEFAULT_SITE_CONFIG.toc.defaultOpenMode
  const defaultOpenMode = enabledModes.includes(rawDefaultMode)
    ? rawDefaultMode
    : enabledModes[0]

  return {
    configVersion: Math.max(1, Math.floor(clampNum(src.configVersion, 1, 999999, 1))),
    siteTitle:
      typeof src.siteTitle === 'string' && src.siteTitle.trim()
        ? src.siteTitle.trim()
        : DEFAULT_SITE_CONFIG.siteTitle,
    toc: {
      defaultBookId: Number.isFinite(Number(tocRaw.defaultBookId))
        ? Number(tocRaw.defaultBookId)
        : DEFAULT_SITE_CONFIG.toc.defaultBookId,
      defaultLayoutMode: tocRaw.defaultLayoutMode === 'list' ? 'list' : 'grid',
      defaultOpenMode,
      enabledModes,
      hoverDelayMs: Math.round(
        clampNum(tocRaw.hoverDelayMs, 0, 2000, DEFAULT_SITE_CONFIG.toc.hoverDelayMs)
      ),
      mergeMultiTune:
        typeof tocRaw.mergeMultiTune === 'boolean'
          ? tocRaw.mergeMultiTune
          : DEFAULT_SITE_CONFIG.toc.mergeMultiTune,
    },
    viewer: {
      defaultReadingTheme: VALID_READING_THEMES.includes(viewerRaw.defaultReadingTheme)
        ? viewerRaw.defaultReadingTheme
        : DEFAULT_SITE_CONFIG.viewer.defaultReadingTheme,
      defaultProjectionTheme: VALID_THEMES.includes(viewerRaw.defaultProjectionTheme)
        ? viewerRaw.defaultProjectionTheme
        : DEFAULT_SITE_CONFIG.viewer.defaultProjectionTheme,
      defaultShowChords:
        typeof viewerRaw.defaultShowChords === 'boolean'
          ? viewerRaw.defaultShowChords
          : DEFAULT_SITE_CONFIG.viewer.defaultShowChords,
      projectionShowChords:
        typeof viewerRaw.projectionShowChords === 'boolean'
          ? viewerRaw.projectionShowChords
          : DEFAULT_SITE_CONFIG.viewer.projectionShowChords,
      defaultFontScale: Number(
        clampNum(viewerRaw.defaultFontScale, 0.75, 1.6, DEFAULT_SITE_CONFIG.viewer.defaultFontScale).toFixed(2)
      ),
      autoHideControlsMs: Math.round(
        clampNum(
          viewerRaw.autoHideControlsMs,
          1000,
          15000,
          DEFAULT_SITE_CONFIG.viewer.autoHideControlsMs
        )
      ),
    },
    renderer: {
      presets: {
        regular: normalizePreset(presetsRaw.regular, DEFAULT_SITE_CONFIG.renderer.presets.regular),
        big: normalizePreset(presetsRaw.big, DEFAULT_SITE_CONFIG.renderer.presets.big),
        projection: normalizePreset(
          presetsRaw.projection,
          DEFAULT_SITE_CONFIG.renderer.presets.projection
        ),
      },
    },
  }
}

export async function loadSiteConfig(baseUrl = './') {
  if (cachedConfig) return cachedConfig
  const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  try {
    const resp = await fetch(`${prefix}config.json`, { cache: 'no-cache' })
    if (!resp.ok) {
      const offlineJson = await getCachedMeta('config')
      cachedConfig = normalizeSiteConfig(offlineJson)
      return cachedConfig
    }
    const json = await resp.json()
    saveCachedMeta('config', json).catch(() => {})
    cachedConfig = normalizeSiteConfig(json)
    return cachedConfig
  } catch {
    const offlineJson = await getCachedMeta('config')
    cachedConfig = normalizeSiteConfig(offlineJson)
    return cachedConfig
  }
}
