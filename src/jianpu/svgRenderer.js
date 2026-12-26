/**
 * Publication-grade SVG Vector Renderer for Jianpu ScoreIR.
 * Zero DOM dependencies (builds pure SVG markup string, works in Vue v-html,
 * standalone browser preview, or SSR/Node).
 *
 * Pipeline: ScoreIR -> Page-level Measurement & Auto-Fit -> SVG Vector Markup
 */

import { transposeKey, transposeChord, formatPitchDisplay } from './transpose.js'
import { renderProjectionScoreToSvg } from './projectionLayout.js'

const MODE_PRESETS = {
  regular: {
    pageWidth: 860,
    paddingX: 40,
    paddingTop: 30,
    paddingBottom: 36,
    baseNoteSize: 23,
    baseLyricSize: 19.5,
    baseChordSize: 13.5,
    baseMetaSize: 15,
    systemGap: 18,
    compactHeader: false,
    lyricWeight: 400,
    noteWeight: 600,
    minFitScale: 0.72,
  },
  big: {
    pageWidth: 860,
    paddingX: 34,
    paddingTop: 26,
    paddingBottom: 32,
    baseNoteSize: 30,
    baseLyricSize: 27,
    baseChordSize: 16,
    baseMetaSize: 18,
    systemGap: 20,
    compactHeader: false,
    lyricWeight: 500,
    noteWeight: 600,
    minFitScale: 0.68,
  },
  projection: {
    pageWidth: 1280,
    paddingX: 30,
    paddingTop: 14,
    paddingBottom: 16,
    baseNoteSize: 54,
    baseLyricSize: 50,
    baseChordSize: 26,
    baseMetaSize: 28,
    systemGap: 16,
    compactHeader: true,
    lyricWeight: 600,
    noteWeight: 700,
    minFitScale: 0.60,
  },
}

const DEFAULT_OPTIONS = {
  mode: 'regular', // 'regular' | 'big' | 'projection'
  pageWidth: null, // null = use mode preset
  paddingX: null,
  paddingTop: null,
  paddingBottom: null,
  fontScale: 1.0,
  showChords: true,
  transpose: 0, // semitones (-6 .. +6)
  pageIndex: -1, // -1 renders all pages stacked; >=0 renders a single page
  activeVerse: 0, // 0 = all equal, 1..N = highlight specific verse
  theme: 'light', // 'light' | 'dark' | 'sepia' | 'projection'
  hideHeader: false,
  presetOverrides: null, // optional per-mode overrides { regular, big, projection }
}

const THEMES = {
  light: {
    bg: '#FFFFFF',
    ink: '#1A1F2B',
    muted: '#5D6677',
    lyric: '#1B3E94',
    lyricDim: '#B4BAC6',
    chord: '#2B5EA7',
    tag: '#4E5A70',
    accent: '#C62828',
    divider: '#D6DCE5',
    badgeBg: '#F1F5FB',
    badgeStroke: '#C8D8F0',
    highlightBg: 'rgba(43, 94, 167, 0.08)',
  },
  sepia: {
    bg: '#FAF6EE',
    ink: '#2C241B',
    muted: '#6E6254',
    lyric: '#2C241B',
    lyricDim: '#C2B8AA',
    chord: '#8C4A27',
    tag: '#6E6254',
    accent: '#A33E24',
    divider: '#E0D6C4',
    badgeBg: '#F2E9D8',
    badgeStroke: '#D8C7AB',
    highlightBg: 'rgba(140, 74, 39, 0.08)',
  },
  dark: {
    bg: '#141820',
    ink: '#E9EEF6',
    muted: '#96A1B5',
    lyric: '#E3E8F1',
    lyricDim: '#4E586B',
    chord: '#7DB2FF',
    tag: '#9AA8C0',
    accent: '#F08C6A',
    divider: '#2B3342',
    badgeBg: '#1E2634',
    badgeStroke: '#33425B',
    highlightBg: 'rgba(125, 178, 255, 0.11)',
  },
  projection: {
    bg: '#0E121A',
    ink: '#FFFFFF',
    muted: '#B5C2D6',
    lyric: '#FFF7E0',
    lyricDim: '#5B6475',
    chord: '#7CC4FF',
    tag: '#B5C2D6',
    accent: '#FFD166',
    divider: '#2D3748',
    badgeBg: '#1D2738',
    badgeStroke: '#3D5173',
    highlightBg: 'rgba(255, 209, 102, 0.14)',
  },
}

const FONT_SANS = "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', 'Segoe UI', sans-serif"
const FONT_SERIF = "'Noto Serif SC', 'Songti SC', 'SimSun', Georgia, serif"
const FONT_MUSIC = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif"

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Estimate visual width of a string at a given font size.
 * CJK wide chars ≈ 1.02em, ASCII/digits ≈ 0.58em, half-width punct ≈ 0.36em.
 */
function measureTextWidth(str, fontSize) {
  if (!str) return 0
  let units = 0
  for (const ch of str) {
    const code = ch.codePointAt(0)
    if (
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      units += 1.02
    } else if ('.,!?;:\'"()[]| '.includes(ch)) {
      units += 0.36
    } else {
      units += 0.58
    }
  }
  return units * fontSize
}

/**
 * Render a parsed ScoreIR into an array of page SVG descriptors.
 * @param {object} scoreIR - Output from parseScore()
 * @param {object} [userOpts]
 * @returns {{ pages: { svg: string, width: number, height: number }[], totalPages: number }}
 */
export function renderScoreToSvg(scoreIR, userOpts = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...userOpts }
  const totalPages = scoreIR.pages.length

  // Dedicated song-level uniform layout engine for projection mode
  if (opts.mode === 'projection') {
    const basePreset = MODE_PRESETS.projection
    const modeOverride = opts.presetOverrides?.projection
    const preset = modeOverride ? { ...basePreset, ...modeOverride } : basePreset
    const theme = THEMES[opts.theme] || THEMES.projection
    return renderProjectionScoreToSvg(scoreIR, opts, preset, theme)
  }

  const singleMode = opts.pageIndex >= 0 && opts.pageIndex < totalPages
  const targetIndices = singleMode ? [opts.pageIndex] : scoreIR.pages.map((_, i) => i)

  const renderedPages = targetIndices.map((pIdx) =>
    renderSinglePage(scoreIR.pages[pIdx], opts, pIdx, totalPages)
  )

  return {
    pages: renderedPages,
    totalPages,
  }
}

/**
 * Measure all items of a system at a candidate typography setting.
 */
function measureSystemMetrics(system, cfg) {
  const {
    scale,
    noteFontSize,
    lyricFontSize,
    chordFontSize,
    showChords,
    transpose,
    transposedKey,
  } = cfg
  const items = system.items || []
  const verses = system.verses || []

  // Build map from lyric slotIndex -> max lyric text width needed at that slot
  const slotLyricWidths = new Map()
  for (const v of verses) {
    const offset = v.slotOffset || 0
    for (let ci = 0; ci < v.cells.length; ci++) {
      const cell = v.cells[ci]
      if (cell.isSkip) continue
      const slotIdx = offset + ci
      let w
      if (cell.isChant) {
        w = measureTextWidth(cell.text, lyricFontSize * 0.92) + 10 * scale
      } else {
        const core = measureTextWidth(cell.text, lyricFontSize)
        const punct = measureTextWidth(cell.prefixPunct + cell.suffixPunct, lyricFontSize * 0.72) * 0.45
        w = core + punct + Math.max(3, 3.2 * scale)
      }
      if (!slotLyricWidths.has(slotIdx) || w > slotLyricWidths.get(slotIdx)) {
        slotLyricWidths.set(slotIdx, w)
      }
    }
  }

  const metrics = items.map((it) => {
    if (it.kind === 'barline') {
      const bw =
        it.style === 'final' || it.style === 'repeatStart' || it.style === 'repeatEnd'
          ? Math.max(16, noteFontSize * 0.72)
          : Math.max(12, noteFontSize * 0.52)
      return { minW: bw, flex: 0.25 }
    }
    if (it.kind === 'spacer') {
      return { minW: Math.max(10, noteFontSize * 0.48), flex: 0.9 }
    }
    if (it.kind === 'dash') {
      let w = Math.max(18, noteFontSize * 0.82)
      if (showChords && it.chord) {
        const cw = measureTextWidth(transposeChord(it.chord, transpose, transposedKey), chordFontSize) * 0.7
        w = Math.max(w, cw)
      }
      return { minW: w, flex: 0.95 }
    }

    // Note or rest
    const baseNoteW =
      it.beams >= 2
        ? noteFontSize * 0.84
        : it.beams === 1
          ? noteFontSize * 0.94
          : noteFontSize * 1.04

    let minW = baseNoteW
    if (it.dots) minW += it.dots * noteFontSize * 0.28
    if (it.accidental) minW += noteFontSize * 0.30
    if (it.grace) minW += noteFontSize * 0.58
    if (it.timeChange) minW += noteFontSize * 0.95
    if (it.parenLeft) minW += noteFontSize * 0.25
    if (it.parenRight) minW += noteFontSize * 0.25

    if (showChords && it.chord) {
      const dispChord = transposeChord(it.chord, transpose, transposedKey)
      const cw = measureTextWidth(dispChord, chordFontSize) + 5 * scale
      minW = Math.max(minW, cw * 0.78)
    }

    if (it.kind === 'note' && slotLyricWidths.has(it.slotIndex)) {
      const lw = slotLyricWidths.get(it.slotIndex)
      minW = Math.max(minW, lw)
    }

    const flex = it.beams >= 2 ? 0.52 : it.beams === 1 ? 0.76 : 1.05
    return { minW, flex }
  })

  const totalMinW = metrics.reduce((acc, m) => acc + m.minW, 0)
  return { metrics, totalMinW }
}

/**
 * Compute uniform page-level left gutter required for verse labels ("1.", "1-3.", etc.)
 * so verse labels live OUTSIDE every system's music column and Line 1 aligns strictly with Line 2+.
 */
function computePageLabelGutter(page, lyricFontSize, scale) {
  let maxLabelWidth = 0
  for (const block of page.blocks) {
    if (block.type !== 'system') continue
    for (const v of block.verses || []) {
      if (v.label) {
        const w = measureTextWidth(v.label, lyricFontSize * 0.82)
        if (w > maxLabelWidth) maxLabelWidth = w
      }
    }
  }
  if (maxLabelWidth <= 0) return 0
  return Math.min(lyricFontSize * 2.1, maxLabelWidth + 10 * scale)
}

/**
 * Check if splitting a system right after item index `cutIdx` is musically safe
 * (does not break across any slur, beam group, hairpin, or volta bracket).
 */
function isSafeSplitIndex(system, cutIdx) {
  const spans = [
    ...(system.slurs || []),
    ...(system.beamGroups || []),
    ...(system.hairpins || []),
    ...(system.voltas || []),
  ]
  for (const sp of spans) {
    if (sp.startIdx <= cutIdx && sp.endIdx > cutIdx) return false
  }
  return true
}

/**
 * Split a single overlong system cleanly at barline index `cutIdx` into two systems,
 * preserving verse labels on part 1 only and remapping all indices & lyric slots on part 2.
 */
function splitSystemAtIndex(system, cutIdx) {
  const items1 = system.items.slice(0, cutIdx + 1)
  const rawItems2 = system.items.slice(cutIdx + 1)
  const shift = cutIdx + 1

  // Count note slots consumed in part 1
  let splitSlotCount = 0
  for (const it of items1) {
    if (it.kind === 'note' && typeof it.slotIndex === 'number') {
      if (it.slotIndex + 1 > splitSlotCount) splitSlotCount = it.slotIndex + 1
    }
  }

  const items2 = rawItems2.map((it) =>
    it.kind === 'note' && typeof it.slotIndex === 'number'
      ? { ...it, slotIndex: it.slotIndex - splitSlotCount }
      : it
  )

  const splitSpans = (list = []) => {
    const a = []
    const b = []
    for (const sp of list) {
      if (sp.endIdx <= cutIdx) {
        a.push(sp)
      } else if (sp.startIdx > cutIdx) {
        b.push({ ...sp, startIdx: sp.startIdx - shift, endIdx: sp.endIdx - shift })
      }
    }
    return [a, b]
  }

  const [slurs1, slurs2] = splitSpans(system.slurs)
  const [beams1, beams2] = splitSpans(system.beamGroups)
  const [hairpins1, hairpins2] = splitSpans(system.hairpins)
  const [voltas1, voltas2] = splitSpans(system.voltas)

  const verses1 = []
  const verses2 = []
  for (const v of system.verses || []) {
    const offset = v.slotOffset || 0
    const cellCut = Math.max(0, Math.min(v.cells.length, splitSlotCount - offset))
    const c1 = v.cells.slice(0, cellCut)
    const c2 = v.cells.slice(cellCut)
    if (c1.length > 0 || v.label) {
      verses1.push({ ...v, cells: c1 })
    }
    if (c2.length > 0) {
      verses2.push({
        ...v,
        label: '',
        slotOffset: Math.max(0, offset - splitSlotCount),
        cells: c2,
      })
    }
  }

  const part1 = {
    ...system,
    items: items1,
    slurs: slurs1,
    beamGroups: beams1,
    hairpins: hairpins1,
    voltas: voltas1,
    verses: verses1,
  }
  const part2 = {
    ...system,
    items: items2,
    slurs: slurs2,
    beamGroups: beams2,
    hairpins: hairpins2,
    voltas: voltas2,
    verses: verses2,
  }
  return [part1, part2]
}

/**
 * In projection mode, automatically wrap overly long systems (> 1.16x width) at a balanced,
 * musically safe internal barline when the slide has room vertically (keeping <= 5 systems/slide).
 */
function wrapProjectionBlocks(blocks, musicWidth, measureCfg) {
  const maxSystemsPerSlide = 5
  let systemCount = blocks.filter((b) => b.type === 'system').length
  if (systemCount >= maxSystemsPerSlide) return blocks

  const result = []
  for (const block of blocks) {
    if (block.type !== 'system' || !block.items?.length || systemCount >= maxSystemsPerSlide) {
      result.push(block)
      continue
    }

    const { metrics, totalMinW } = measureSystemMetrics(block, measureCfg)
    if (totalMinW <= musicWidth * 1.16) {
      result.push(block)
      continue
    }

    // Find the balanced safe barline split point
    const items = block.items
    let prefixW = 0
    let prefixNotes = 0
    const totalNotes = items.filter((it) => it.kind === 'note' || it.kind === 'rest' || it.kind === 'dash').length
    let bestCut = -1
    let bestScore = Infinity

    for (let i = 0; i < items.length - 1; i++) {
      prefixW += metrics[i].minW
      if (items[i].kind === 'note' || items[i].kind === 'rest' || items[i].kind === 'dash') {
        prefixNotes++
      }
      if (items[i].kind !== 'barline') continue
      const rightNotes = totalNotes - prefixNotes
      if (prefixNotes < 4 || rightNotes < 4) continue
      if (!isSafeSplitIndex(block, i)) continue

      const rightW = totalMinW - prefixW
      const maxHalf = Math.max(prefixW, rightW)
      if (maxHalf < bestScore) {
        bestScore = maxHalf
        bestCut = i
      }
    }

    if (bestCut >= 0 && bestScore < totalMinW * 0.78) {
      const [p1, p2] = splitSystemAtIndex(block, bestCut)
      result.push(p1, p2)
      systemCount++
    } else {
      result.push(block)
    }
  }
  return result
}

function renderSinglePage(page, opts, pageIdx, totalPages) {
  const basePreset = MODE_PRESETS[opts.mode] || MODE_PRESETS.regular
  const modeOverride = opts.presetOverrides?.[opts.mode]
  const preset = modeOverride ? { ...basePreset, ...modeOverride } : basePreset
  const theme = THEMES[opts.theme] || THEMES.light
  const dslScale =
    page.style?.fontScale && opts.respectDslScale
      ? Math.min(1.5, Math.max(0.85, page.style.fontScale * 0.72))
      : 1
  const baseUserScale = opts.fontScale * dslScale

  const showChords =
    opts.showChords === 'auto'
      ? page.style?.showChords !== false
      : Boolean(opts.showChords)

  const pageWidth = opts.pageWidth ?? preset.pageWidth
  const padX = opts.paddingX ?? preset.paddingX
  const paddingTop = opts.paddingTop ?? preset.paddingTop
  const paddingBottom = opts.paddingBottom ?? preset.paddingBottom

  const transposedKey = transposeKey(page.meta.keySignature, opts.transpose)

  // Step 1: Initial candidate font sizes for this mode
  let noteFontSize = Math.round(preset.baseNoteSize * baseUserScale)
  let lyricFontSize = Math.round(preset.baseLyricSize * baseUserScale)
  let chordFontSize = Math.round(preset.baseChordSize * baseUserScale)
  let metaFontSize = Math.round(preset.baseMetaSize * baseUserScale)
  let scale = noteFontSize / 21

  // Step 2: Uniform page-level verse label gutter (independent of individual line widths)
  let pageLabelGutter = computePageLabelGutter(page, lyricFontSize, scale)
  let padLeft = pageLabelGutter > 0 ? Math.max(padX, Math.ceil(pageLabelGutter + 14)) : padX
  let padRight = padX
  let musicStartX = padLeft
  let musicWidth = pageWidth - padLeft - padRight

  // Step 2.5: In projection mode, gently wrap packed super-long systems at safe barlines
  const effectiveBlocks =
    opts.mode === 'projection'
      ? wrapProjectionBlocks(page.blocks, musicWidth, {
          scale,
          noteFontSize,
          lyricFontSize,
          chordFontSize,
          showChords,
          transpose: opts.transpose,
          transposedKey,
        })
      : page.blocks

  // Step 3: Page-level uniform density auto-fit so all systems on the slide share
  // identical font size while preventing horizontal crowding or character overlap on dense lines.
  let maxSystemMinW = 0
  for (const block of effectiveBlocks) {
    if (block.type !== 'system' || !block.items?.length) continue
    const { totalMinW } = measureSystemMetrics(block, {
      scale,
      noteFontSize,
      lyricFontSize,
      chordFontSize,
      showChords,
      transpose: opts.transpose,
      transposedKey,
    })
    if (totalMinW > maxSystemMinW) maxSystemMinW = totalMinW
  }

  let pageFitScale = 1.0
  if (maxSystemMinW > musicWidth && musicWidth > 0) {
    pageFitScale = Math.max(preset.minFitScale, musicWidth / maxSystemMinW)
    noteFontSize = Math.max(16, Math.round(preset.baseNoteSize * baseUserScale * pageFitScale))
    lyricFontSize = Math.max(14, Math.round(preset.baseLyricSize * baseUserScale * pageFitScale))
    chordFontSize = Math.max(11, Math.round(preset.baseChordSize * baseUserScale * pageFitScale))
    metaFontSize = Math.max(13, Math.round(preset.baseMetaSize * baseUserScale * Math.max(0.82, pageFitScale)))
    scale = noteFontSize / 21

    pageLabelGutter = computePageLabelGutter(page, lyricFontSize, scale)
    padLeft = pageLabelGutter > 0 ? Math.max(padX, Math.ceil(pageLabelGutter + 12)) : padX
    musicStartX = padLeft
    musicWidth = pageWidth - padLeft - padRight
  }

  const labelAnchorX = musicStartX - Math.max(10, 8 * scale)
  const headerX = padX
  const headerWidth = pageWidth - padX * 2
  const svgParts = []

  let cursorY = paddingTop

  // 1. Header (Titles, Number, Tags, Key/Time)
  if (!opts.hideHeader) {
    const headerResult = preset.compactHeader
      ? renderCompactProjectionHeader(page.meta, {
          x: headerX,
          y: cursorY,
          width: headerWidth,
          metaFontSize,
          scale: Math.max(1.0, scale * 0.85),
          theme,
          transposedKey,
          transpose: opts.transpose,
          pageNumber: pageIdx + 1,
          totalPages,
        })
      : renderHeader(page.meta, {
          x: headerX,
          y: cursorY,
          width: headerWidth,
          scale: Math.max(0.95, baseUserScale * Math.max(0.88, pageFitScale)),
          theme,
          transposedKey,
          transpose: opts.transpose,
        })
    svgParts.push(headerResult.svg)
    cursorY = headerResult.nextY
  }

  // 2. Blocks (Music Systems, Text blocks, Dividers, Subtitles, Key Changes)
  const extraLineGap = (page.style?.lineSpacingDelta || 0) * 0.55
  const systemGap = Math.max(12, preset.systemGap * baseUserScale * pageFitScale + extraLineGap)

  for (let bIdx = 0; bIdx < effectiveBlocks.length; bIdx++) {
    const block = effectiveBlocks[bIdx]

    if (block.type === 'divider') {
      cursorY += 8 * scale
      svgParts.push(
        `<line x1="${musicStartX}" y1="${cursorY}" x2="${musicStartX + musicWidth}" y2="${cursorY}" stroke="${theme.divider}" stroke-width="1" stroke-dasharray="4 3" />`
      )
      cursorY += 16 * scale
      continue
    }

    if (block.type === 'subtitle') {
      cursorY += 6 * scale
      svgParts.push(
        `<text x="${pageWidth / 2}" y="${cursorY + Math.round(lyricFontSize * 0.9)}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${Math.round(lyricFontSize * 0.95)}" font-weight="600" fill="${theme.ink}">${esc(block.text)}</text>`
      )
      cursorY += lyricFontSize * 1.6
      continue
    }

    if (block.type === 'keyChange') {
      const nextKey = transposeKey(block.keySignature, opts.transpose)
      cursorY += 6 * scale
      const ktSvg = renderKeyTimeInline(
        nextKey,
        block.timeSignature,
        block.tempoNote,
        musicStartX,
        cursorY + metaFontSize,
        metaFontSize,
        theme
      )
      svgParts.push(ktSvg)
      cursorY += metaFontSize * 1.9
      continue
    }

    if (block.type === 'text') {
      const indentPx = (block.indentChars || 0) * lyricFontSize * 0.9
      const wrapped = wrapChineseText(block.text, Math.max(120, musicWidth - indentPx), lyricFontSize)
      cursorY += 6 * scale
      for (const line of wrapped) {
        svgParts.push(
          `<text x="${musicStartX + indentPx}" y="${cursorY + lyricFontSize}" font-family="${FONT_SANS}" font-size="${lyricFontSize}" fill="${theme.lyric}">${esc(line)}</text>`
        )
        cursorY += lyricFontSize * 1.55
      }
      cursorY += 8 * scale
      continue
    }

    if (block.type === 'system') {
      const sysResult = renderSystem(block, {
        x: musicStartX,
        y: cursorY,
        width: musicWidth,
        labelAnchorX,
        scale,
        noteFontSize,
        lyricFontSize,
        chordFontSize,
        noteWeight: preset.noteWeight,
        lyricWeight: preset.lyricWeight,
        isProjection: opts.mode === 'projection',
        showChords,
        transpose: opts.transpose,
        transposedKey,
        activeVerse: opts.activeVerse,
        theme,
      })
      svgParts.push(sysResult.svg)
      cursorY = sysResult.nextY + systemGap
    }
  }

  // 3. Footnotes (BL / BC)
  if (page.footnotes && page.footnotes.length > 0) {
    cursorY += 6 * scale
    const fnFont = Math.round(Math.max(12.5, lyricFontSize * 0.68))
    for (const fn of page.footnotes) {
      if (fn.isDivider) {
        cursorY += 4 * scale
        svgParts.push(
          `<line x1="${headerX}" y1="${cursorY}" x2="${headerX + headerWidth}" y2="${cursorY}" stroke="${theme.divider}" stroke-width="${Math.max(1, scale * 0.85).toFixed(2)}" />`
        )
        cursorY += 12 * scale
      } else {
        const lines = wrapChineseText(fn.text, headerWidth, fnFont)
        for (const line of lines) {
          const anchor = fn.align === 'center' ? 'middle' : 'start'
          const tx = fn.align === 'center' ? pageWidth / 2 : headerX
          svgParts.push(
            `<text x="${tx}" y="${cursorY + fnFont}" text-anchor="${anchor}" font-family="${FONT_SANS}" font-size="${fnFont}" fill="${theme.muted}">${esc(line)}</text>`
          )
          cursorY += fnFont * 1.55
        }
      }
    }
  }

  const totalHeight = Math.max(200, Math.ceil(cursorY + paddingBottom))

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pageWidth} ${totalHeight}" width="100%" class="jianpu-svg" data-page="${pageIdx + 1}">`,
    `<rect x="0" y="0" width="${pageWidth}" height="${totalHeight}" fill="${theme.bg}" rx="6" />`,
    ...svgParts,
    `</svg>`,
  ].join('\n')

  return {
    svg,
    width: pageWidth,
    height: totalHeight,
  }
}

/* ==========================================================================
 * Header Renderers
 * ========================================================================== */

/**
 * Compact 1-row header optimized for big-screen projection slides
 * so maximum vertical space is dedicated to large notes and lyrics.
 */
function renderCompactProjectionHeader(meta, ctx) {
  const { x, y, width, metaFontSize, theme, transposedKey, transpose, pageNumber, totalPages } = ctx
  const parts = []
  const cx = x + width / 2

  const titleSize = Math.round(metaFontSize * 1.24)
  const ktSize = Math.round(metaFontSize * 0.92)
  const rightSize = Math.round(metaFontSize * 0.88)
  const baselineY = y + titleSize

  // Measure left key/time block & center title to check for potential overlap
  const keyText = transposedKey ? `1 = ${transposedKey}` : ''
  const origHint = transpose !== 0 && meta.keySignature ? `(原调 1=${formatPitchDisplay(meta.keySignature)})` : ''
  const leftApproxW =
    (keyText ? measureTextWidth(keyText, ktSize) + ktSize * 0.8 : 0) +
    (meta.timeSignature?.raw ? ktSize * 2.2 : 0) +
    (origHint ? measureTextWidth(origHint, ktSize * 0.78) + 12 : 0)

  const mainTitle = meta.titles[0] || ''
  const numPrefix = meta.number?.value ? `${meta.number.value}  ` : ''
  const centerLabel = numPrefix + mainTitle
  const centerW = measureTextWidth(centerLabel, titleSize)

  const rightParts = []
  if (meta.tags.length > 0) rightParts.push(meta.tags[0].text)
  if (totalPages > 1) rightParts.push(`(${pageNumber}/${totalPages})`)
  const rightStr = rightParts.join('  ')
  const rightW = measureTextWidth(rightStr, rightSize)

  const fitsSingleRow =
    x + leftApproxW + 18 < cx - centerW / 2 &&
    cx + centerW / 2 + 18 < x + width - rightW

  if (fitsSingleRow) {
    // Left: Key & Time
    if (transposedKey || meta.timeSignature?.raw || meta.tempoNote) {
      parts.push(
        renderKeyTimeInline(
          transposedKey,
          meta.timeSignature,
          meta.tempoNote,
          x,
          baselineY - 2,
          ktSize,
          theme,
          transpose !== 0 ? formatPitchDisplay(meta.keySignature) : ''
        )
      )
    }

    // Center: Number + Title
    if (centerLabel) {
      parts.push(
        `<text x="${cx}" y="${baselineY}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${titleSize}" font-weight="700" letter-spacing="1.5" fill="${theme.ink}">${esc(centerLabel)}</text>`
      )
    }

    // Right: Category tag & page fraction
    if (rightParts.length > 0) {
      let rx = x + width
      if (totalPages > 1) {
        const pageTag = `(${pageNumber}/${totalPages})`
        parts.push(
          `<text x="${rx}" y="${baselineY - 2}" text-anchor="end" font-family="${FONT_MUSIC}" font-size="${rightSize}" font-weight="700" fill="${theme.accent}">${esc(pageTag)}</text>`
        )
        rx -= measureTextWidth(pageTag, rightSize) + 12
      }
      if (meta.tags.length > 0) {
        parts.push(
          `<text x="${rx}" y="${baselineY - 2}" text-anchor="end" font-family="${FONT_SANS}" font-size="${Math.round(rightSize * 0.88)}" fill="${theme.tag}">${esc(meta.tags[0].text)}</text>`
        )
      }
    }

    const lineY = baselineY + 12
    parts.push(
      `<line x1="${x}" y1="${lineY}" x2="${x + width}" y2="${lineY}" stroke="${theme.divider}" stroke-width="1" opacity="0.65" />`
    )
    return { svg: parts.join('\n'), nextY: lineY + 10 }
  }

  // Fallback compact 2-row header if song title is very long
  if (centerLabel) {
    parts.push(
      `<text x="${cx}" y="${baselineY}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${titleSize}" font-weight="700" letter-spacing="1" fill="${theme.ink}">${esc(centerLabel)}</text>`
    )
  }
  const row2Y = baselineY + ktSize + 10
  if (transposedKey || meta.timeSignature?.raw || meta.tempoNote) {
    parts.push(
      renderKeyTimeInline(
        transposedKey,
        meta.timeSignature,
        meta.tempoNote,
        x,
        row2Y,
        ktSize,
        theme,
        transpose !== 0 ? formatPitchDisplay(meta.keySignature) : ''
      )
    )
  }
  if (rightParts.length > 0) {
    parts.push(
      `<text x="${x + width}" y="${row2Y}" text-anchor="end" font-family="${FONT_SANS}" font-size="${rightSize}" font-weight="600" fill="${totalPages > 1 ? theme.accent : theme.tag}">${esc(rightStr)}</text>`
    )
  }
  const lineY = row2Y + 12
  parts.push(
    `<line x1="${x}" y1="${lineY}" x2="${x + width}" y2="${lineY}" stroke="${theme.divider}" stroke-width="1" opacity="0.65" />`
  )
  return { svg: parts.join('\n'), nextY: lineY + 10 }
}

function renderHeader(meta, ctx) {
  const { x, y, width, scale, theme, transposedKey, transpose } = ctx
  const parts = []
  const cx = x + width / 2

  const titleSize = Math.round(26 * scale)
  const subSize = Math.round(14.5 * scale)
  const numSize = Math.round(24 * scale)
  const tagSize = Math.round(12.5 * scale)

  // Main title + optional subtitle
  let titleBottomY = y
  if (meta.titles.length > 0) {
    parts.push(
      `<text x="${cx}" y="${y + titleSize}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${titleSize}" font-weight="700" letter-spacing="2" fill="${theme.ink}">${esc(meta.titles[0])}</text>`
    )
    titleBottomY = y + titleSize + 10 * scale

    for (let t = 1; t < meta.titles.length; t++) {
      parts.push(
        `<text x="${cx}" y="${titleBottomY + subSize}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${subSize}" fill="${theme.muted}">${esc(meta.titles[t])}</text>`
      )
      titleBottomY += subSize + 8 * scale
    }
  }

  // Song number (XL or XR)
  if (meta.number && meta.number.value) {
    const isRight = meta.number.align === 'right'
    const nx = isRight ? x + width : x
    const anchor = isRight ? 'end' : 'start'
    parts.push(
      `<text x="${nx}" y="${y + numSize + 2}" text-anchor="${anchor}" font-family="${FONT_MUSIC}" font-size="${numSize}" font-weight="700" fill="${theme.ink}">${esc(meta.number.value)}</text>`
    )
  }

  // Category tags (TL / TR)
  const leftTags = meta.tags.filter((t) => t.align === 'left')
  const rightTags = meta.tags.filter((t) => t.align === 'right')
  let tagBottomY = y

  const drawTagCol = (list, align) => {
    let ty = y + tagSize + 2
    const tx = align === 'right' ? x + width : x
    const anchor = align === 'right' ? 'end' : 'start'
    for (const tg of list) {
      parts.push(
        `<text x="${tx}" y="${ty}" text-anchor="${anchor}" font-family="${FONT_SANS}" font-size="${tagSize}" fill="${theme.tag}">${esc(tg.text)}</text>`
      )
      ty += tagSize * 1.5
    }
    if (ty > tagBottomY) tagBottomY = ty
  }

  if (leftTags.length) drawTagCol(leftTags, 'left')
  if (rightTags.length) drawTagCol(rightTags, 'right')

  let nextY = Math.max(titleBottomY, tagBottomY) + 8 * scale

  // Key & Time Signature row
  if (transposedKey || meta.timeSignature?.raw || meta.tempoNote) {
    const ktSize = Math.round(15 * scale)
    parts.push(
      renderKeyTimeInline(
        transposedKey,
        meta.timeSignature,
        meta.tempoNote,
        x,
        nextY + ktSize,
        ktSize,
        theme,
        transpose !== 0 ? formatPitchDisplay(meta.keySignature) : ''
      )
    )
    nextY += ktSize * 2.0 + 6 * scale
  } else {
    nextY += 6 * scale
  }

  return { svg: parts.join('\n'), nextY }
}

function renderKeyTimeInline(keySig, timeSig, tempoNote, x, baselineY, fontSize, theme, origKey = '') {
  const parts = []
  let curX = x

  if (keySig) {
    const label = `1 = ${keySig}`
    parts.push(
      `<text x="${curX}" y="${baselineY}" font-family="${FONT_MUSIC}" font-size="${fontSize}" font-weight="700" fill="${theme.ink}">${esc(label)}</text>`
    )
    curX += measureTextWidth(label, fontSize) + fontSize * 0.82
  }

  if (timeSig && timeSig.raw) {
    const fracs = timeSig.raw.split(/\s+/).filter(Boolean)
    for (const frac of fracs) {
      const m = frac.match(/^(\d+)\/(\d+)$/)
      if (m) {
        const numFont = Math.round(fontSize * 0.8)
        const fracW = Math.max(14, numFont * 1.15)
        const midX = curX + fracW / 2
        const midY = baselineY - fontSize * 0.34
        parts.push(
          `<text x="${midX}" y="${midY - 2.5}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${numFont}" font-weight="700" fill="${theme.ink}">${m[1]}</text>`,
          `<line x1="${curX}" y1="${midY}" x2="${curX + fracW}" y2="${midY}" stroke="${theme.ink}" stroke-width="${Math.max(1.3, fontSize * 0.08).toFixed(2)}" />`,
          `<text x="${midX}" y="${midY + numFont * 0.92 + 1}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${numFont}" font-weight="700" fill="${theme.ink}">${m[2]}</text>`
        )
        curX += fracW + fontSize * 0.65
      } else {
        parts.push(
          `<text x="${curX}" y="${baselineY}" font-family="${FONT_MUSIC}" font-size="${fontSize}" font-weight="600" fill="${theme.ink}">${esc(frac)}</text>`
        )
        curX += measureTextWidth(frac, fontSize) + fontSize * 0.6
      }
    }
  }

  if (tempoNote) {
    parts.push(
      `<text x="${curX + 4}" y="${baselineY}" font-family="${FONT_SANS}" font-size="${Math.round(fontSize * 0.92)}" fill="${theme.muted}">${esc(tempoNote)}</text>`
    )
    curX += measureTextWidth(tempoNote, fontSize * 0.92) + 12
  }

  if (origKey) {
    const hint = `(原调 1=${origKey})`
    parts.push(
      `<text x="${curX + 6}" y="${baselineY}" font-family="${FONT_SANS}" font-size="${Math.round(fontSize * 0.76)}" fill="${theme.chord}">${esc(hint)}</text>`
    )
  }

  return parts.join('\n')
}

/* ==========================================================================
 * System (Music Line + Multi-Verse Lyrics) Layout & Renderer
 * ========================================================================== */

function renderSystem(system, ctx) {
  const {
    x: musicStartX,
    y,
    width: availWidth,
    labelAnchorX,
    scale,
    noteFontSize,
    lyricFontSize,
    chordFontSize,
    noteWeight,
    lyricWeight,
    isProjection,
    showChords,
    transpose,
    transposedKey,
    activeVerse,
    theme,
  } = ctx

  const items = system.items
  if (!items || items.length === 0) {
    return { svg: '', nextY: y }
  }

  const verses = system.verses || []

  const { metrics, totalMinW } = measureSystemMetrics(system, {
    scale,
    noteFontSize,
    lyricFontSize,
    chordFontSize,
    showChords,
    transpose,
    transposedKey,
  })

  // Determine whether to justify across the full width
  const musicalCount = items.filter(
    (it) => it.kind === 'note' || it.kind === 'rest' || it.kind === 'dash'
  ).length
  const shouldJustify = !system.compact && musicalCount >= 6 && totalMinW < availWidth
  const compressScale = totalMinW > availWidth ? availWidth / totalMinW : 1
  const extraSpace = shouldJustify ? Math.min(availWidth - totalMinW, availWidth * 0.5) : 0

  // Safety-net per-line font shrink only if a single extreme line still exceeds availWidth
  const effNoteFontSize =
    compressScale < 0.95 ? Math.max(14, Math.round(noteFontSize * Math.min(1, compressScale * 1.04))) : noteFontSize
  const effLyricFontSize =
    compressScale < 0.95 ? Math.max(13, Math.round(lyricFontSize * Math.min(1, compressScale * 1.04))) : lyricFontSize
  const effScale = effNoteFontSize / 21

  // Pin item 0's left edge strictly to musicStartX (leftPad = 0) and last item's right edge flush,
  // distributing extra justification space strictly BETWEEN items so Line 1 and Line 2 align cleanly!
  const n = items.length
  const padSpecs = metrics.map((m, i) => ({
    leftFlex: i === 0 ? 0 : m.flex * 0.5,
    rightFlex: i === n - 1 ? 0 : m.flex * 0.5,
  }))
  const totalPadFlex = padSpecs.reduce((acc, p) => acc + p.leftFlex + p.rightFlex, 0)

  const boxes = []
  let curX = musicStartX
  for (let i = 0; i < n; i++) {
    const baseW = metrics[i].minW * compressScale
    const leftExtra =
      shouldJustify && totalPadFlex > 0 ? (extraSpace * padSpecs[i].leftFlex) / totalPadFlex : 0
    const rightExtra =
      shouldJustify && totalPadFlex > 0 ? (extraSpace * padSpecs[i].rightFlex) / totalPadFlex : 0
    const boxX = curX + leftExtra
    boxes.push({
      x: boxX,
      w: baseW,
      cx: boxX + baseW / 2,
    })
    curX = boxX + baseW + rightExtra
  }

  // Dynamic vertical band heights above & below the note baseline
  const hasHighOctave = items.some((it) => it.kind === 'note' && it.octave > 0)
  const maxHighOctave = Math.max(
    0,
    ...items.map((it) => (it.kind === 'note' && it.octave > 0 ? it.octave : 0))
  )
  const hasSlurs = system.slurs && system.slurs.length > 0
  const maxSlurDepth = hasSlurs ? Math.max(...system.slurs.map((s) => s.depth || 0)) + 1 : 0
  const hasTriplet = hasSlurs && system.slurs.some((s) => s.isTriplet)
  const hasFermataOrAccent = items.some((it) => it.fermata || it.accent)
  const hasVoltas = system.voltas && system.voltas.length > 0
  const hasHairpins = system.hairpins && system.hairpins.length > 0
  const hasChords = showChords && items.some((it) => it.chord)
  const hasTopText = items.some(
    (it) =>
      (it.speedMarks && it.speedMarks.length) ||
      (it.textMarks && it.textMarks.length) ||
      it.repeatText ||
      it.repeatInfo
  )
  const hasDynamicMarks = items.some((it) => it.dynamicMarks && it.dynamicMarks.length)

  // Stack vertical headroom neatly from note top upwards
  let topSpace = effNoteFontSize * 0.96
  const octaveOffsetTop = hasHighOctave ? maxHighOctave * 6.2 * effScale + 3 * effScale : 0
  topSpace += octaveOffsetTop
  const slurZoneYOffset =
    topSpace + (hasSlurs ? (11 + (maxSlurDepth - 1) * 6.5 + (hasTriplet ? 6 : 0)) * effScale : 0)
  if (hasSlurs) topSpace = slurZoneYOffset
  if (hasFermataOrAccent) topSpace += 12 * effScale
  const hairpinYOffset = topSpace
  if (hasHairpins) topSpace += 12 * effScale
  const voltaYOffset = topSpace
  if (hasVoltas) topSpace += 20 * effScale
  const chordYOffset = topSpace
  if (hasChords) topSpace += chordFontSize + 8 * effScale
  const topTextYOffset = topSpace
  if (hasTopText) topSpace += chordFontSize + 10 * effScale

  const noteBaselineY = y + topSpace
  const noteTopY = noteBaselineY - effNoteFontSize * 0.8

  // Compute bottom space under notes (beams + low octave dots + dynamics)
  const maxBeams = Math.max(0, ...items.map((it) => it.beams || 0))
  const maxLowOctave = Math.max(
    0,
    ...items.map((it) => (it.kind === 'note' && it.octave < 0 ? -it.octave : 0))
  )
  const beamBaseY = noteBaselineY + 4.8 * effScale
  const beamStep = 4.0 * effScale
  const beamsBottomY =
    maxBeams > 0 ? beamBaseY + (maxBeams - 1) * beamStep + 2.2 * effScale : noteBaselineY + 3 * effScale
  const lowDotBottomY =
    maxLowOctave > 0 ? beamsBottomY + maxLowOctave * 5.6 * effScale + 2.5 * effScale : beamsBottomY
  const dynamicBottomY = hasDynamicMarks ? lowDotBottomY + 14 * effScale : lowDotBottomY

  const parts = []
  let lastDegree = 1

  // A. Render notes, rests, dashes, barlines, dots, octaves, accidentals, chords, marks
  for (let i = 0; i < n; i++) {
    const it = items[i]
    const box = boxes[i]

    if (it.kind === 'spacer') continue

    // Mid-line time signature change `"p:4/4"`
    if (it.timeChange) {
      const m = it.timeChange.match(/^(\d+)\/(\d+)$/)
      if (m) {
        const tx = box.x + 2
        const tf = Math.round(effNoteFontSize * 0.62)
        const midY = noteBaselineY - effNoteFontSize * 0.36
        const fw = Math.max(12, tf * 0.95)
        parts.push(
          `<text x="${(tx + fw / 2).toFixed(1)}" y="${(midY - 2).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${tf}" font-weight="700" fill="${theme.ink}">${m[1]}</text>`,
          `<line x1="${tx.toFixed(1)}" y1="${midY.toFixed(1)}" x2="${(tx + fw).toFixed(1)}" y2="${midY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${Math.max(1.2, effScale * 1.1).toFixed(2)}" />`,
          `<text x="${(tx + fw / 2).toFixed(1)}" y="${(midY + tf * 0.9 + 1).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${tf}" font-weight="700" fill="${theme.ink}">${m[2]}</text>`
        )
      }
    }

    if (it.kind === 'barline') {
      parts.push(
        renderBarline(
          it.style,
          box.cx,
          noteTopY - 2 * effScale,
          noteBaselineY + 4.5 * effScale,
          theme,
          effScale
        )
      )
      if (it.repeatInfo) {
        parts.push(
          `<text x="${box.cx.toFixed(1)}" y="${(y + topSpace - topTextYOffset + chordFontSize).toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${Math.round(chordFontSize * 0.92)}" font-weight="600" fill="${theme.accent}">${esc(it.repeatInfo)}</text>`
        )
      }
      if (it.repeatText) {
        parts.push(
          `<text x="${box.cx.toFixed(1)}" y="${(y + topSpace - topTextYOffset + chordFontSize).toFixed(1)}" text-anchor="end" font-family="${FONT_SERIF}" font-style="italic" font-size="${Math.round(chordFontSize * 1.0)}" font-weight="600" fill="${theme.ink}">${esc(it.repeatText.text)}</text>`
        )
      }
      continue
    }

    if (it.kind === 'dash') {
      const midY = noteBaselineY - effNoteFontSize * 0.34
      const halfLen = (it.isAccompaniment ? 4.4 : 6.0) * effScale
      parts.push(
        `<line x1="${(box.cx - halfLen).toFixed(1)}" y1="${midY.toFixed(1)}" x2="${(box.cx + halfLen).toFixed(1)}" y2="${midY.toFixed(1)}" stroke="${it.isAccompaniment ? theme.muted : theme.ink}" stroke-width="${((it.isAccompaniment ? 1.4 : 2.0) * effScale).toFixed(2)}" stroke-linecap="round" />`
      )
      renderItemAnnotations(it, box, {
        y,
        noteTopY,
        noteBaselineY,
        lowDotBottomY,
        topSpace,
        chordYOffset,
        topTextYOffset,
        chordFontSize,
        scale: effScale,
        showChords,
        transpose,
        transposedKey,
        theme,
        parts,
      })
      continue
    }

    // Note or Rest
    const isSmall = it.isAccompaniment || it.isOptional
    const fs = isSmall ? Math.round(effNoteFontSize * 0.78) : effNoteFontSize
    const fillCol = it.isAccompaniment ? theme.muted : theme.ink

    let displayChar = '0'
    if (it.kind === 'note') {
      if (it.isOptional) {
        displayChar = `(${lastDegree})`
      } else {
        displayChar = String(it.degree)
        lastDegree = it.degree
      }
    }

    const noteTextX = box.cx - (it.dots ? it.dots * 2.4 * effScale : 0)

    // Left / right accompaniment parenthesis
    if (it.parenLeft) {
      parts.push(
        `<text x="${(noteTextX - fs * 0.54).toFixed(1)}" y="${noteBaselineY.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${fs}" fill="${fillCol}">(</text>`
      )
    }
    if (it.parenRight) {
      parts.push(
        `<text x="${(noteTextX + fs * 0.54).toFixed(1)}" y="${noteBaselineY.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${fs}" fill="${fillCol}">)</text>`
      )
    }

    // Grace note ("yy:2g") to upper-left
    if (it.grace) {
      const gfs = Math.round(effNoteFontSize * 0.56)
      const gText = it.grace.replace(/[gd]/g, '')
      const gHigh = (it.grace.match(/g/g) || []).length
      const gx = noteTextX - fs * 0.58
      const gy = noteTopY + gfs * 0.45
      parts.push(
        `<text x="${gx.toFixed(1)}" y="${gy.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${gfs}" font-weight="600" fill="${theme.ink}">${esc(gText)}</text>`,
        `<line x1="${(gx - gfs * 0.35).toFixed(1)}" y1="${(gy + 2 * effScale).toFixed(1)}" x2="${(gx + gfs * 0.35).toFixed(1)}" y2="${(gy + 2 * effScale).toFixed(1)}" stroke="${theme.ink}" stroke-width="${Math.max(1, effScale * 0.9).toFixed(2)}" />`,
        `<line x1="${(gx - gfs * 0.35).toFixed(1)}" y1="${(gy + 4.2 * effScale).toFixed(1)}" x2="${(gx + gfs * 0.35).toFixed(1)}" y2="${(gy + 4.2 * effScale).toFixed(1)}" stroke="${theme.ink}" stroke-width="${Math.max(1, effScale * 0.9).toFixed(2)}" />`
      )
      for (let gh = 0; gh < gHigh; gh++) {
        parts.push(
          `<circle cx="${gx.toFixed(1)}" cy="${(gy - gfs * 0.85 - gh * 3.5 * effScale).toFixed(1)}" r="${(1.2 * effScale).toFixed(2)}" fill="${theme.ink}" />`
        )
      }
    }

    // Accidental at upper-left
    if (it.accidental) {
      const accSym = it.accidental === '#' ? '♯' : it.accidental === 'b' ? '♭' : '♮'
      parts.push(
        `<text x="${(noteTextX - fs * 0.48).toFixed(1)}" y="${(noteBaselineY - fs * 0.42).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${Math.round(fs * 0.62)}" font-weight="600" fill="${fillCol}">${accSym}</text>`
      )
    }

    // Main digit
    parts.push(
      `<text x="${noteTextX.toFixed(1)}" y="${noteBaselineY.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${fs}" font-weight="${noteWeight}" fill="${fillCol}">${esc(displayChar)}</text>`
    )

    // Augmentation dots (`.`)
    if (it.dots > 0) {
      const dotY = noteBaselineY - fs * 0.28
      for (let d = 0; d < it.dots; d++) {
        const dotX = noteTextX + fs * 0.42 + d * 5.0 * effScale
        parts.push(
          `<circle cx="${dotX.toFixed(1)}" cy="${dotY.toFixed(1)}" r="${(2.0 * effScale).toFixed(2)}" fill="${fillCol}" />`
        )
      }
    }

    // Octave dots (`g` above, `d` below beams)
    if (it.kind === 'note' && it.octave > 0) {
      for (let o = 0; o < it.octave; o++) {
        const oy = noteTopY - 3.8 * effScale - o * 5.0 * effScale
        parts.push(
          `<circle cx="${noteTextX.toFixed(1)}" cy="${oy.toFixed(1)}" r="${(1.9 * effScale).toFixed(2)}" fill="${fillCol}" />`
        )
      }
    } else if (it.kind === 'note' && it.octave < 0) {
      const ownBeamBottom =
        it.beams > 0 ? beamBaseY + (it.beams - 1) * beamStep + 4.2 * effScale : noteBaselineY + 5.2 * effScale
      for (let o = 0; o < -it.octave; o++) {
        const oy = ownBeamBottom + o * 5.0 * effScale
        parts.push(
          `<circle cx="${noteTextX.toFixed(1)}" cy="${oy.toFixed(1)}" r="${(1.9 * effScale).toFixed(2)}" fill="${fillCol}" />`
        )
      }
    }

    renderItemAnnotations(it, box, {
      y,
      noteTopY,
      noteBaselineY,
      lowDotBottomY,
      topSpace,
      chordYOffset,
      topTextYOffset,
      chordFontSize,
      scale: effScale,
      showChords,
      transpose,
      transposedKey,
      theme,
      parts,
    })
  }

  // B. Render Beam Groups (Underlines)
  for (const bg of system.beamGroups || []) {
    const bStart = boxes[bg.startIdx]
    const bEnd = boxes[bg.endIdx]
    if (!bStart || !bEnd) continue
    const halfSpan = Math.min(effNoteFontSize * 0.42, bStart.w * 0.42)
    const x1 = bStart.cx - halfSpan
    const x2 = bEnd.cx + halfSpan
    const by = beamBaseY + (bg.level - 1) * beamStep
    parts.push(
      `<line x1="${x1.toFixed(1)}" y1="${by.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${by.toFixed(1)}" stroke="${theme.ink}" stroke-width="${(1.55 * effScale).toFixed(2)}" />`
    )
  }

  // C. Render Slurs / Ties / Triplets
  for (const sl of system.slurs || []) {
    const bStart = boxes[sl.startIdx]
    const bEnd = boxes[sl.endIdx]
    if (!bStart || !bEnd) continue
    let maxOctInSpan = 0
    for (let k = sl.startIdx; k <= sl.endIdx; k++) {
      if (items[k]?.kind === 'note' && items[k].octave > maxOctInSpan) {
        maxOctInSpan = items[k].octave
      }
    }
    const baseLift =
      (maxOctInSpan > 0 ? maxOctInSpan * 5.8 + 5.5 : 3.8) * effScale + (sl.depth || 0) * 6.5 * effScale
    const sy = noteTopY - baseLift
    const x1 = bStart.cx - 1
    const x2 = bEnd.cx + 1
    const span = Math.max(12, x2 - x1)
    const archH = Math.min(13.5 * effScale, Math.max(6.2 * effScale, span * 0.14))
    const midX = (x1 + x2) / 2

    if (sl.isTriplet) {
      const gap = 8 * effScale
      parts.push(
        `<path d="M ${x1.toFixed(1)} ${sy.toFixed(1)} Q ${((x1 + midX) / 2).toFixed(1)} ${(sy - archH).toFixed(1)} ${(midX - gap).toFixed(1)} ${(sy - archH * 0.72).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(1.25 * effScale).toFixed(2)}" />`,
        `<path d="M ${(midX + gap).toFixed(1)} ${(sy - archH * 0.72).toFixed(1)} Q ${((midX + x2) / 2).toFixed(1)} ${(sy - archH).toFixed(1)} ${x2.toFixed(1)} ${sy.toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(1.25 * effScale).toFixed(2)}" />`,
        `<text x="${midX.toFixed(1)}" y="${(sy - archH * 0.45).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-style="italic" font-size="${Math.round(11 * effScale)}" font-weight="700" fill="${theme.ink}">3</text>`
      )
    } else {
      parts.push(
        `<path d="M ${x1.toFixed(1)} ${sy.toFixed(1)} Q ${midX.toFixed(1)} ${(sy - archH).toFixed(1)} ${x2.toFixed(1)} ${sy.toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(1.35 * effScale).toFixed(2)}" stroke-linecap="round" />`
      )
    }
  }

  // D. Render Hairpins (`<` cresc / `>` dim)
  for (const hp of system.hairpins || []) {
    const bStart = boxes[hp.startIdx]
    const bEnd = boxes[hp.endIdx]
    if (!bStart || !bEnd) continue
    const hy = y + topSpace - hairpinYOffset - 4 * effScale
    const x1 = bStart.cx
    const x2 = Math.max(x1 + 20 * effScale, bEnd.cx)
    const halfOpen = 4.2 * effScale
    if (hp.type === 'cresc') {
      parts.push(
        `<path d="M ${x2.toFixed(1)} ${(hy - halfOpen).toFixed(1)} L ${x1.toFixed(1)} ${hy.toFixed(1)} L ${x2.toFixed(1)} ${(hy + halfOpen).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(1.15 * effScale).toFixed(2)}" />`
      )
    } else {
      parts.push(
        `<path d="M ${x1.toFixed(1)} ${(hy - halfOpen).toFixed(1)} L ${x2.toFixed(1)} ${hy.toFixed(1)} L ${x1.toFixed(1)} ${(hy + halfOpen).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(1.15 * effScale).toFixed(2)}" />`
      )
    }
  }

  // E. Render Voltas (1st / 2nd endings `[...]`)
  for (const v of system.voltas || []) {
    const bStart = boxes[v.startIdx]
    const bEnd = boxes[v.endIdx]
    if (!bStart || !bEnd) continue
    const vy = y + topSpace - voltaYOffset - 11 * effScale
    const x1 = bStart.x + 2
    const x2 = bEnd.x + bEnd.w - 2
    const legH = 10.5 * effScale
    parts.push(
      `<path d="M ${x1.toFixed(1)} ${(vy + legH).toFixed(1)} L ${x1.toFixed(1)} ${vy.toFixed(1)} L ${x2.toFixed(1)} ${vy.toFixed(1)} L ${x2.toFixed(1)} ${(vy + legH * 0.6).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(1.25 * effScale).toFixed(2)}" />`
    )
    if (v.label) {
      parts.push(
        `<text x="${(x1 + 5 * effScale).toFixed(1)}" y="${(vy + 11 * effScale).toFixed(1)}" font-family="${FONT_MUSIC}" font-size="${Math.round(11.5 * effScale)}" font-weight="600" fill="${theme.ink}">${esc(v.label)}</text>`
      )
    }
  }

  // F. Render Lyric Verses aligned precisely under note slots
  const slotToBox = new Map()
  for (let i = 0; i < n; i++) {
    if (items[i].kind === 'note') {
      slotToBox.set(items[i].slotIndex, boxes[i])
    }
  }

  let curLyricY = dynamicBottomY + effLyricFontSize * (isProjection ? 1.06 : 1.12)
  const verseLineStep = effLyricFontSize * (isProjection ? 1.44 : 1.50)

  for (let vIdx = 0; vIdx < verses.length; vIdx++) {
    const verse = verses[vIdx]
    const verseNum = parseVerseNumber(verse)
    const isDimmed = activeVerse > 0 && verseNum > 0 && !verseMatchesActive(verse, activeVerse)
    const isHighlighted = activeVerse > 0 && verseMatchesActive(verse, activeVerse)
    const textFill = isDimmed ? theme.lyricDim : theme.lyric

    if (isHighlighted) {
      parts.push(
        `<rect x="${(musicStartX - 6).toFixed(1)}" y="${(curLyricY - effLyricFontSize * 0.92).toFixed(1)}" width="${(availWidth + 12).toFixed(1)}" height="${(effLyricFontSize * 1.28).toFixed(1)}" rx="4" fill="${theme.highlightBg}" />`
      )
    }

    // Verse number label sits cleanly in the independent page-level left gutter
    if (verse.label) {
      const labelSize = Math.round(effLyricFontSize * (isProjection ? 0.78 : 0.84))
      const labelColor = isDimmed ? theme.lyricDim : isProjection ? theme.accent : theme.muted
      parts.push(
        `<text x="${labelAnchorX.toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="end" font-family="${FONT_MUSIC}" font-size="${labelSize}" font-weight="${isProjection || isHighlighted ? '700' : '600'}" fill="${labelColor}">${esc(verse.label)}</text>`
      )
    }

    const offset = verse.slotOffset || 0
    const weight = isHighlighted ? Math.max(600, lyricWeight) : lyricWeight

    for (let ci = 0; ci < verse.cells.length; ci++) {
      const cell = verse.cells[ci]
      if (cell.isSkip) continue
      const slotIdx = offset + ci
      const box = slotToBox.get(slotIdx)
      if (!box) continue

      const fullDisplay = cell.isChant
        ? cell.prefixPunct + cell.text + cell.suffixPunct
        : cell.text

      if (cell.isChant) {
        parts.push(
          `<text x="${box.cx.toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${Math.round(effLyricFontSize * 0.9)}" font-weight="${weight}" fill="${textFill}">${esc(fullDisplay)}</text>`
        )
      } else {
        // Center main character precisely under the note; hang prefix/suffix punctuation beside it
        parts.push(
          `<text x="${box.cx.toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${effLyricFontSize}" font-weight="${weight}" fill="${textFill}">${esc(cell.text)}</text>`
        )
        const halfCore = measureTextWidth(cell.text, effLyricFontSize) / 2
        if (cell.prefixPunct) {
          parts.push(
            `<text x="${(box.cx - halfCore - 1).toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="end" font-family="${FONT_SANS}" font-size="${Math.round(effLyricFontSize * 0.88)}" font-weight="${weight}" fill="${textFill}">${esc(cell.prefixPunct)}</text>`
          )
        }
        if (cell.suffixPunct) {
          parts.push(
            `<text x="${(box.cx + halfCore + 0.5).toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="start" font-family="${FONT_SANS}" font-size="${Math.round(effLyricFontSize * 0.88)}" font-weight="${weight}" fill="${textFill}">${esc(cell.suffixPunct)}</text>`
          )
        }
      }
    }

    curLyricY += verseLineStep
  }

  const nextY = verses.length > 0 ? curLyricY - verseLineStep * 0.34 : dynamicBottomY + 6 * effScale

  return {
    svg: `<g class="jianpu-system">\n${parts.join('\n')}\n</g>`,
    nextY,
  }
}

function renderItemAnnotations(it, box, ctx) {
  const {
    y,
    noteTopY,
    lowDotBottomY,
    topSpace,
    chordYOffset,
    topTextYOffset,
    chordFontSize,
    scale,
    showChords,
    transpose,
    transposedKey,
    theme,
    parts,
  } = ctx

  // Fermata (&yc)
  if (it.fermata) {
    const octH = it.kind === 'note' && it.octave > 0 ? it.octave * 5.8 * scale : 0
    const fy = noteTopY - octH - 6.5 * scale
    const r = 6.4 * scale
    parts.push(
      `<path d="M ${(box.cx - r).toFixed(1)} ${fy.toFixed(1)} A ${r.toFixed(1)} ${(r * 0.85).toFixed(1)} 0 0 1 ${(box.cx + r).toFixed(1)} ${fy.toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(1.35 * scale).toFixed(2)}" stroke-linecap="round" />`,
      `<circle cx="${box.cx.toFixed(1)}" cy="${(fy - 1.2 * scale).toFixed(1)}" r="${(1.6 * scale).toFixed(2)}" fill="${theme.ink}" />`
    )
  }

  // Accent (&zy)
  if (it.accent) {
    const octH = it.kind === 'note' && it.octave > 0 ? it.octave * 5.8 * scale : 0
    const ay = noteTopY - octH - (it.fermata ? 15 : 7.5) * scale
    const aw = 5.4 * scale
    const ah = 2.9 * scale
    parts.push(
      `<path d="M ${(box.cx - aw).toFixed(1)} ${(ay - ah).toFixed(1)} L ${(box.cx + aw).toFixed(1)} ${ay.toFixed(1)} L ${(box.cx - aw).toFixed(1)} ${(ay + ah).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(1.35 * scale).toFixed(2)}" stroke-linejoin="round" />`
    )
  }

  // Chord ("hx:...")
  if (showChords && it.chord) {
    const disp = transposeChord(it.chord, transpose, transposedKey)
    const cy = y + topSpace - chordYOffset - 2 * scale
    parts.push(
      `<text x="${box.cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${chordFontSize}" font-weight="600" fill="${theme.chord}">${esc(disp)}</text>`
    )
  }

  // Top text marks (e.g. "(副歌)", "快活") & speed marks ("sd:rit.")
  const topLabels = [...(it.textMarks || []), ...(it.speedMarks || [])]
  if (topLabels.length > 0) {
    const ty = y + topSpace - topTextYOffset - 2 * scale
    const combined = topLabels.map((m) => m.text).join(' ')
    const isChorus = /副歌|结束句|前奏/.test(combined)
    if (isChorus) {
      const badgeW = measureTextWidth(combined, chordFontSize * 0.95) + 12 * scale
      const badgeH = chordFontSize * 1.4
      parts.push(
        `<rect x="${(box.x - 2).toFixed(1)}" y="${(ty - badgeH + 3 * scale).toFixed(1)}" width="${badgeW.toFixed(1)}" height="${badgeH.toFixed(1)}" rx="4" fill="${theme.badgeBg}" stroke="${theme.badgeStroke}" stroke-width="1" />`,
        `<text x="${(box.x + badgeW / 2 - 2).toFixed(1)}" y="${(ty - 1).toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${Math.round(chordFontSize * 0.92)}" font-weight="700" fill="${theme.accent}">${esc(combined)}</text>`
      )
    } else {
      const isLatin = /^[A-Za-z.\s|]+$/.test(combined)
      parts.push(
        `<text x="${box.x.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="start" font-family="${isLatin ? FONT_SERIF : FONT_SANS}" font-style="${isLatin ? 'italic' : 'normal'}" font-size="${Math.round(chordFontSize * 0.96)}" font-weight="600" fill="${theme.muted}">${esc(combined.replace(/\|/g, ' '))}</text>`
      )
    }
  }

  // Dynamic marks below notes ("ld:mf", "ld:p", "ld:cresc.")
  if (it.dynamicMarks && it.dynamicMarks.length > 0) {
    const dy = lowDotBottomY + 12 * scale
    const text = it.dynamicMarks.map((d) => d.text).join(' ')
    parts.push(
      `<text x="${box.cx.toFixed(1)}" y="${dy.toFixed(1)}" text-anchor="middle" font-family="${FONT_SERIF}" font-style="italic" font-size="${Math.round(chordFontSize * 1.05)}" font-weight="700" fill="${theme.ink}">${esc(text)}</text>`
    )
  }
}

function renderBarline(style, cx, topY, bottomY, theme, scale = 1) {
  const s = Math.max(1, scale * 0.82)
  const midY = (topY + bottomY) / 2
  const dotOff = (bottomY - topY) * 0.19
  const thin = (1.3 * s).toFixed(2)
  const thick = (3.2 * s).toFixed(2)
  const r = (1.8 * s).toFixed(2)

  switch (style) {
    case 'double':
      return [
        `<line x1="${(cx - 2.1 * s).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(cx - 2.1 * s).toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thin}" />`,
        `<line x1="${(cx + 2.1 * s).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(cx + 2.1 * s).toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thin}" />`,
      ].join('\n')
    case 'final':
      return [
        `<line x1="${(cx - 2.7 * s).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(cx - 2.7 * s).toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thin}" />`,
        `<line x1="${(cx + 1.9 * s).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(cx + 1.9 * s).toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thick}" />`,
      ].join('\n')
    case 'repeatStart':
      return [
        `<line x1="${(cx - 4.0 * s).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(cx - 4.0 * s).toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thick}" />`,
        `<line x1="${(cx + 0.3 * s).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(cx + 0.3 * s).toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thin}" />`,
        `<circle cx="${(cx + 4.8 * s).toFixed(1)}" cy="${(midY - dotOff).toFixed(1)}" r="${r}" fill="${theme.ink}" />`,
        `<circle cx="${(cx + 4.8 * s).toFixed(1)}" cy="${(midY + dotOff).toFixed(1)}" r="${r}" fill="${theme.ink}" />`,
      ].join('\n')
    case 'repeatEnd':
      return [
        `<circle cx="${(cx - 4.8 * s).toFixed(1)}" cy="${(midY - dotOff).toFixed(1)}" r="${r}" fill="${theme.ink}" />`,
        `<circle cx="${(cx - 4.8 * s).toFixed(1)}" cy="${(midY + dotOff).toFixed(1)}" r="${r}" fill="${theme.ink}" />`,
        `<line x1="${(cx - 0.3 * s).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(cx - 0.3 * s).toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thin}" />`,
        `<line x1="${(cx + 4.0 * s).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(cx + 4.0 * s).toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thick}" />`,
      ].join('\n')
    default:
      return `<line x1="${cx.toFixed(1)}" y1="${topY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${bottomY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${thin}" />`
  }
}

function parseVerseNumber(verse) {
  const m = (verse.prefix || '').match(/^C(\d+)/)
  return m ? parseInt(m[1], 10) : 0
}

function verseMatchesActive(verse, activeVerse) {
  if (!activeVerse) return true
  const p = verse.prefix || ''
  if (p === 'C') return true
  const rangeM = p.match(/^C(\d+)-(\d+)$/)
  if (rangeM) {
    const a = parseInt(rangeM[1], 10)
    const b = parseInt(rangeM[2], 10)
    return activeVerse >= a && activeVerse <= b
  }
  const singleM = p.match(/^C(\d+)$/)
  if (singleM) return parseInt(singleM[1], 10) === activeVerse
  return true
}

function wrapChineseText(text, maxWidth, fontSize) {
  if (!text) return []
  const lines = []
  let cur = ''
  let curW = 0
  for (const ch of text) {
    const cw = measureTextWidth(ch, fontSize)
    if (curW + cw > maxWidth && cur.length > 0) {
      lines.push(cur)
      cur = ch
      curW = cw
    } else {
      cur += ch
      curW += cw
    }
  }
  if (cur) lines.push(cur)
  return lines
}

export { THEMES, MODE_PRESETS }
