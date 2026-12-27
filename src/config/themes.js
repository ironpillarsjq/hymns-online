/**
 * 诗幕 (HymnFlow) — Unified Theme Registry (Single Source of Truth)
 *
 * Every theme is defined by a strictly bounded 10-color seed palette:
 *   - 7 UI core seeds:    bg, surface, border, text, textStrong, textMuted, accent
 *   - 3 Score core seeds: scoreBg, scoreLyric, scoreAccent
 *
 * All derived UI shades (glass, hover, soft-bg, rings, shadows) are computed
 * automatically in `src/styles/ui-tokens.css` via `color-mix()`.
 * All SVG Jianpu score colors (`SCORE_THEMES`) are derived automatically below.
 */

export const THEME_LIST = Object.freeze([
  Object.freeze({
    id: 'light',
    label: '白',
    name: '晴空轻白',
    scheme: 'light',
    primary: true,
    readingAllowed: true,
    swatch: '#ffffff',
    swatchBorder: '#cbd5e1',
    accentContrast: '#ffffff',
    seeds: Object.freeze({
      // 7 UI core seeds
      bg: '#f6faff',
      surface: '#ffffff',
      border: '#d5dfee',
      text: '#1e293b',
      textStrong: '#142c52',
      textMuted: '#64748b',
      accent: '#2b5ea7',
      // 3 Score core seeds
      scoreBg: '#ffffff',
      scoreLyric: '#1b3e94',
      scoreAccent: '#c62828',
    }),
  }),
  Object.freeze({
    id: 'pink',
    label: '粉',
    name: '淡樱浅粉',
    scheme: 'light',
    primary: false,
    readingAllowed: true,
    swatch: '#fde8f0',
    swatchBorder: '#e6a8bf',
    accentContrast: '#ffffff',
    seeds: Object.freeze({
      // 7 UI core seeds
      bg: '#fff8fa',
      surface: '#ffffff',
      border: '#f0d7e0',
      text: '#36252c',
      textStrong: '#4a2535',
      textMuted: '#856874',
      accent: '#c2567c',
      // 3 Score core seeds
      scoreBg: '#fffbfd',
      scoreLyric: '#7a2e4d',
      scoreAccent: '#c9446b',
    }),
  }),
  Object.freeze({
    id: 'sepia',
    label: '纸',
    name: '暖调宣纸',
    scheme: 'light',
    primary: true,
    readingAllowed: true,
    swatch: '#f5ebd6',
    swatchBorder: '#d6c3a1',
    accentContrast: '#ffffff',
    seeds: Object.freeze({
      // 7 UI core seeds
      bg: '#f4ede0',
      surface: '#fcf9f2',
      border: '#dfd2ba',
      text: '#3b2d1f',
      textStrong: '#352516',
      textMuted: '#7c6a57',
      accent: '#9c6a37',
      // 3 Score core seeds
      scoreBg: '#faf6ee',
      scoreLyric: '#2c241b',
      scoreAccent: '#a33e24',
    }),
  }),
  Object.freeze({
    id: 'dark',
    label: '夜',
    name: '深邃海蓝',
    scheme: 'dark',
    primary: false,
    readingAllowed: true,
    swatch: '#1a2232',
    swatchBorder: '#3b4860',
    accentContrast: '#ffffff',
    seeds: Object.freeze({
      // 7 UI core seeds
      bg: '#0d121c',
      surface: '#182133',
      border: '#2a3852',
      text: '#e6edf7',
      textStrong: '#f1f6ff',
      textMuted: '#8fa2bf',
      accent: '#6aa8ff',
      // 3 Score core seeds
      scoreBg: '#141820',
      scoreLyric: '#e3e8f1',
      scoreAccent: '#f08c6a',
    }),
  }),
  Object.freeze({
    id: 'projection',
    label: '幕',
    name: '剧场黑金',
    scheme: 'dark',
    primary: true,
    readingAllowed: false,
    swatch: '#0e121a',
    swatchBorder: '#ffd166',
    accentContrast: '#141820',
    seeds: Object.freeze({
      // 7 UI core seeds
      bg: '#0a0d14',
      surface: '#161b28',
      border: '#293145',
      text: '#f1f5f9',
      textStrong: '#fafcff',
      textMuted: '#94a0b8',
      accent: '#ffd166',
      // 3 Score core seeds
      scoreBg: '#0e121a',
      scoreLyric: '#fff7e0',
      scoreAccent: '#ffd166',
    }),
  }),
])

export const PRIMARY_THEME_LIST = Object.freeze(THEME_LIST.filter((t) => t.primary))
export const EXTRA_THEME_LIST = Object.freeze(THEME_LIST.filter((t) => !t.primary))
export const VALID_THEMES = Object.freeze(THEME_LIST.map((t) => t.id))
export const VALID_READING_THEMES = Object.freeze(
  THEME_LIST.filter((t) => t.readingAllowed).map((t) => t.id)
)
export const THEME_MAP = Object.freeze(
  Object.fromEntries(THEME_LIST.map((t) => [t.id, t]))
)

function hexToRgb(hex) {
  const clean = String(hex).replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const n = parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  )
}

/** Mix `ratio` (0..1) of `c1` into `c2`. */
function mixHex(c1, c2, ratio) {
  const [r1, g1, b1] = hexToRgb(c1)
  const [r2, g2, b2] = hexToRgb(c2)
  return rgbToHex(
    r1 * ratio + r2 * (1 - ratio),
    g1 * ratio + g2 * (1 - ratio),
    b1 * ratio + b2 * (1 - ratio)
  )
}

function hexAlpha(hex, alpha) {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function deriveScoreTheme(themeDef) {
  const { scheme, seeds } = themeDef
  const isDark = scheme === 'dark'
  return Object.freeze({
    bg: seeds.scoreBg,
    ink: isDark ? seeds.textStrong : seeds.text,
    muted: seeds.textMuted,
    lyric: seeds.scoreLyric,
    lyricDim: mixHex(seeds.scoreBg, seeds.scoreLyric, isDark ? 0.66 : 0.68),
    chord: seeds.accent,
    tag: seeds.textMuted,
    accent: seeds.scoreAccent,
    divider: seeds.border,
    badgeBg: mixHex(seeds.accent, seeds.scoreBg, isDark ? 0.14 : 0.08),
    badgeStroke: mixHex(seeds.accent, seeds.scoreBg, isDark ? 0.34 : 0.24),
    highlightBg: hexAlpha(seeds.accent, isDark ? 0.13 : 0.09),
  })
}

/** Derived SVG Jianpu renderer themes for all 5 themes. */
export const SCORE_THEMES = Object.freeze(
  Object.fromEntries(THEME_LIST.map((t) => [t.id, deriveScoreTheme(t)]))
)
