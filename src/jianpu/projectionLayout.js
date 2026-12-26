/**
 * Song-Level Uniform Projection Layout & SVG Renderer (投影专用统一排版引擎).
 *
 * Design guarantees for every hymn in projection mode:
 *  1. Identical 16:9 vector canvas (`viewBox="0 0 W H"`) across ALL slides of a song,
 *     so browser `fit-viewport` applies the exact same zoom factor to every slide.
 *  2. Identical `noteFontSize`, `lyricFontSize`, `chordFontSize`, `systemGap`,
 *     `musicStartX`, `musicWidth`, and header baseline across ALL slides and ALL lines
 *     of the song — zero per-slide size jumping and zero per-line font shrinking.
 *  3. Tight, publication-grade vertical spacing (eliminates legacy `Space: qu=60` bloat
 *     and wasted post-lyric padding) and automatic song-wide font/notation maximization
 *     via exact binary search + optional song-wide consistent barline wrapping.
 */

import { transposeKey, transposeChord, formatPitchDisplay } from './transpose.js'
import { splitProjectionSystem } from './parsers/projectionParser.js'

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

/**
 * Main entry point: solve one uniform layout across all slides of a song,
 * then render the requested slide(s) onto identical 16:9 SVG canvases.
 *
 * @param {object} scoreIR - Output from parseProjectionScore()
 * @param {object} opts - Merged render options
 * @param {object} preset - Resolved projection mode preset
 * @param {object} theme - Resolved color palette
 * @returns {{ pages: { svg: string, width: number, height: number }[], totalPages: number, layoutMetrics: object }}
 */
export function renderProjectionScoreToSvg(scoreIR, opts, preset, theme) {
  const rawPages = scoreIR.pages || []
  const totalPages = rawPages.length
  if (totalPages === 0) {
    return { pages: [], totalPages: 0, layoutMetrics: null }
  }

  // 1. Uniform 16:9 canvas shared by every slide in the song
  const canvasWidth = opts.pageWidth ?? preset.pageWidth ?? 1280
  const canvasHeight = Math.round((canvasWidth * 9) / 16)
  const padX = Math.round(canvasWidth * 0.024)
  const padTop = Math.round(canvasHeight * 0.018)
  const padBottom = Math.round(canvasHeight * 0.022)
  const headerWidth = canvasWidth - padX * 2

  const lyricRatio = Math.max(
    0.76,
    Math.min(1.06, (preset.baseLyricSize || 50) / Math.max(1, preset.baseNoteSize || 54))
  )
  const chordRatio = 0.48

  const showChords =
    opts.showChords === 'auto'
      ? rawPages.some((p) => p.style?.showChords !== false)
      : Boolean(opts.showChords)

  // 2. Uniform header geometry across all slides
  const headerSpec = computeUniformHeaderSpec(rawPages, {
    canvasHeight,
    padX,
    padTop,
    headerWidth,
    transpose: opts.transpose || 0,
    totalPages,
    hideHeader: Boolean(opts.hideHeader),
  })

  const bodyTopY = headerSpec.bodyTopY
  const availBodyHeight = Math.max(160, canvasHeight - bodyTopY - padBottom)

  const solverCtx = {
    canvasWidth,
    canvasHeight,
    padX,
    headerWidth,
    availBodyHeight,
    lyricRatio,
    chordRatio,
    showChords,
    transpose: opts.transpose || 0,
    userFontScale: opts.fontScale || 1.0,
  }

  // 3. Solve optimal song-wide uniform typography + consistent wrapping plan
  const bestPlan = solveOptimalSongLayout(rawPages, solverCtx)

  const {
    pages: finalPages,
    noteFontSize,
    lyricFontSize,
    chordFontSize,
    systemGap,
    padLeft,
    musicStartX,
    musicWidth,
    labelAnchorX,
    wrapped,
  } = bestPlan

  const singleMode = opts.pageIndex >= 0 && opts.pageIndex < totalPages
  const targetIndices = singleMode ? [opts.pageIndex] : finalPages.map((_, i) => i)

  const renderedPages = targetIndices.map((pIdx) =>
    renderUniformProjectionSlide(finalPages[pIdx], pIdx, totalPages, {
      canvasWidth,
      canvasHeight,
      padX,
      padTop,
      padBottom,
      headerWidth,
      headerSpec,
      bodyTopY,
      availBodyHeight,
      noteFontSize,
      lyricFontSize,
      chordFontSize,
      systemGap,
      padLeft,
      musicStartX,
      musicWidth,
      labelAnchorX,
      noteWeight: preset.noteWeight ?? 700,
      lyricWeight: preset.lyricWeight ?? 600,
      showChords,
      transpose: opts.transpose || 0,
      activeVerse: opts.activeVerse || 0,
      theme,
      hideHeader: Boolean(opts.hideHeader),
    })
  )

  return {
    pages: renderedPages,
    totalPages,
    layoutMetrics: {
      width: canvasWidth,
      height: canvasHeight,
      noteFontSize,
      lyricFontSize,
      chordFontSize,
      systemGap: Number(systemGap.toFixed(1)),
      wrapped,
    },
  }
}

/* ==========================================================================
 * Song-Level Uniform Layout Solver (Exact Binary Search + Consistent Wrap)
 * ========================================================================== */

function computeUniformHeaderSpec(pages, ctx) {
  const { canvasHeight, padX, padTop, headerWidth, transpose, totalPages, hideHeader } = ctx
  if (hideHeader) {
    return {
      twoRow: false,
      titleSize: 0,
      ktSize: 0,
      rightSize: 0,
      bodyTopY: padTop,
    }
  }

  const titleSize = Math.round(canvasHeight * 0.044)
  const ktSize = Math.round(titleSize * 0.78)
  const rightSize = Math.round(titleSize * 0.76)

  let needsTwoRow = false
  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const meta = pages[pIdx].meta
    const transposedKey = transposeKey(meta.keySignature, transpose)
    if (!headerFitsSingleRow(meta, transposedKey, transpose, pIdx + 1, totalPages, padX, headerWidth, titleSize, ktSize, rightSize)) {
      needsTwoRow = true
      break
    }
  }

  const baselineY = padTop + titleSize
  const lineY = needsTwoRow ? baselineY + ktSize + 18 : baselineY + 10
  const bodyTopY = lineY + Math.round(canvasHeight * 0.014)

  return {
    twoRow: needsTwoRow,
    titleSize,
    ktSize,
    rightSize,
    bodyTopY,
  }
}

function headerFitsSingleRow(meta, transposedKey, transpose, pageNumber, totalPages, x, width, titleSize, ktSize, rightSize) {
  const cx = x + width / 2
  const keyText = transposedKey ? `1 = ${transposedKey}` : ''
  const origHint = transpose !== 0 && meta.keySignature ? `(原调 1=${formatPitchDisplay(meta.keySignature)})` : ''
  const leftApproxW =
    (keyText ? measureTextWidth(keyText, ktSize) + ktSize * 0.8 : 0) +
    (meta.timeSignature?.raw ? ktSize * 2.2 : 0) +
    (meta.tempoNote ? measureTextWidth(meta.tempoNote, ktSize * 0.92) + 12 : 0) +
    (origHint ? measureTextWidth(origHint, ktSize * 0.76) + 14 : 0)

  const mainTitle = meta.titles[0] || ''
  const numPrefix = meta.number?.value ? `${meta.number.value}  ` : ''
  const centerLabel = numPrefix + mainTitle
  const centerW = measureTextWidth(centerLabel, titleSize)

  const rightParts = []
  if (meta.tags.length > 0) rightParts.push(meta.tags[0].text)
  if (totalPages > 1) rightParts.push(`(${pageNumber}/${totalPages})`)
  const rightStr = rightParts.join('  ')
  const rightW = measureTextWidth(rightStr, rightSize)

  return (
    x + leftApproxW + 18 < cx - centerW / 2 &&
    cx + centerW / 2 + 18 < x + width - rightW
  )
}

function computeSongLabelGutter(pages, lyricFontSize, scale) {
  let maxLabelWidth = 0
  for (const page of pages) {
    for (const block of page.blocks || []) {
      if (block.type !== 'system') continue
      for (const v of block.verses || []) {
        if (v.label) {
          const w = measureTextWidth(v.label, lyricFontSize * 0.78)
          if (w > maxLabelWidth) maxLabelWidth = w
        }
      }
    }
  }
  if (maxLabelWidth <= 0) return 0
  return Math.min(lyricFontSize * 2.0, maxLabelWidth + 10 * scale)
}

function measureProjectionSystemWidth(system, cfg) {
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

  const slotLyricWidths = new Map()
  for (const v of verses) {
    const offset = v.slotOffset || 0
    for (let ci = 0; ci < v.cells.length; ci++) {
      const cell = v.cells[ci]
      if (cell.isSkip) continue
      const slotIdx = offset + ci
      let w
      if (cell.isChant) {
        w = measureTextWidth(cell.text, lyricFontSize * 0.92) + 8 * scale
      } else {
        const core = measureTextWidth(cell.text, lyricFontSize)
        const punct =
          measureTextWidth(cell.prefixPunct + cell.suffixPunct, lyricFontSize * 0.72) * 0.42
        w = core + punct + Math.max(2.5, 2.4 * scale)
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
          ? Math.max(14, noteFontSize * 0.64)
          : Math.max(10, noteFontSize * 0.44)
      return { minW: bw, flex: 0.25 }
    }
    if (it.kind === 'spacer') {
      return { minW: Math.max(8, noteFontSize * 0.42), flex: 0.9 }
    }
    if (it.kind === 'dash') {
      let w = Math.max(16, noteFontSize * 0.76)
      if (showChords && it.chord) {
        const cw =
          measureTextWidth(transposeChord(it.chord, transpose, transposedKey), chordFontSize) * 0.7
        w = Math.max(w, cw)
      }
      return { minW: w, flex: 0.95 }
    }

    const baseNoteW =
      it.beams >= 2
        ? noteFontSize * 0.80
        : it.beams === 1
          ? noteFontSize * 0.90
          : noteFontSize * 0.98

    let minW = baseNoteW
    if (it.dots) minW += it.dots * noteFontSize * 0.26
    if (it.accidental) minW += noteFontSize * 0.28
    if (it.grace) minW += noteFontSize * 0.54
    if (it.timeChange) minW += noteFontSize * 0.90
    if (it.parenLeft) minW += noteFontSize * 0.24
    if (it.parenRight) minW += noteFontSize * 0.24

    if (showChords && it.chord) {
      const dispChord = transposeChord(it.chord, transpose, transposedKey)
      const cw = measureTextWidth(dispChord, chordFontSize) + 4 * scale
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
 * Compute exact tight vertical bands of a projection music system at noteFontSize `N`.
 * Used identically by both the height solver AND the SVG renderer so there is zero mismatch.
 */
function computeSystemVerticalMetrics(system, cfg) {
  const { noteFontSize: N, lyricFontSize: L, chordFontSize: C, showChords } = cfg
  const items = system.items || []
  const verses = system.verses || []

  if (!items.length) {
    return {
      topSpace: 0,
      noteCapH: 0,
      octaveTopH: 0,
      hairpinYOffset: 0,
      voltaYOffset: 0,
      chordYOffset: 0,
      topTextYOffset: 0,
      beamBaseOffset: 0,
      beamStep: 0,
      beamsBottomOffset: 0,
      lowDotBottomOffset: 0,
      dynBottomOffset: 0,
      firstLyricOffset: 0,
      verseLineStep: 0,
      totalHeight: 0,
    }
  }

  let maxHighOctave = 0
  let maxLowOctave = 0
  let maxBeams = 0
  let hasFermataOrAccent = false
  let hasChords = false
  let hasTopText = false
  let hasDynamicMarks = false

  for (const it of items) {
    if (it.kind === 'note') {
      if (it.octave > maxHighOctave) maxHighOctave = it.octave
      if (it.octave < 0 && -it.octave > maxLowOctave) maxLowOctave = -it.octave
    }
    if ((it.beams || 0) > maxBeams) maxBeams = it.beams
    if (it.fermata || it.accent) hasFermataOrAccent = true
    if (showChords && it.chord) hasChords = true
    if (
      (it.speedMarks && it.speedMarks.length) ||
      (it.textMarks && it.textMarks.length) ||
      it.repeatText ||
      it.repeatInfo
    ) {
      hasTopText = true
    }
    if (it.dynamicMarks && it.dynamicMarks.length) hasDynamicMarks = true
  }

  const hasSlurs = Boolean(system.slurs && system.slurs.length > 0)
  const maxSlurDepth = hasSlurs ? Math.max(...system.slurs.map((s) => s.depth || 0)) + 1 : 0
  const hasTriplet = hasSlurs && system.slurs.some((s) => s.isTriplet)
  const hasVoltas = Boolean(system.voltas && system.voltas.length > 0)
  const hasHairpins = Boolean(system.hairpins && system.hairpins.length > 0)

  const noteCapH = N * 0.78
  let topSpace = noteCapH + 0.06 * N
  const octaveTopH = maxHighOctave > 0 ? maxHighOctave * (0.155 * N) + 0.08 * N : 0
  topSpace += octaveTopH

  if (hasSlurs) {
    topSpace += (0.28 + (maxSlurDepth - 1) * 0.14 + (hasTriplet ? 0.15 : 0)) * N
  }
  if (hasFermataOrAccent) topSpace += 0.25 * N
  const hairpinYOffset = topSpace
  if (hasHairpins) topSpace += 0.23 * N
  const voltaYOffset = topSpace
  if (hasVoltas) topSpace += 0.42 * N
  const chordYOffset = topSpace
  if (hasChords) topSpace += C + 0.14 * N
  const topTextYOffset = topSpace
  if (hasTopText) topSpace += C + 0.18 * N

  const beamBaseOffset = 0.155 * N
  const beamStep = 0.12 * N
  const beamsBottomOffset =
    maxBeams > 0 ? beamBaseOffset + (maxBeams - 1) * beamStep + 0.07 * N : 0.07 * N
  const lowDotBottomOffset =
    maxLowOctave > 0
      ? beamsBottomOffset + maxLowOctave * (0.15 * N) + 0.065 * N
      : beamsBottomOffset
  const dynBottomOffset = hasDynamicMarks ? lowDotBottomOffset + 0.34 * N : lowDotBottomOffset

  const firstLyricOffset = dynBottomOffset + 1.0 * L
  const verseLineStep = 1.26 * L
  const bottomHeight =
    verses.length > 0
      ? firstLyricOffset + (verses.length - 1) * verseLineStep + 0.18 * L
      : dynBottomOffset + 0.14 * N

  return {
    topSpace,
    noteCapH,
    octaveTopH,
    hairpinYOffset,
    voltaYOffset,
    chordYOffset,
    topTextYOffset,
    beamBaseOffset,
    beamStep,
    beamsBottomOffset,
    lowDotBottomOffset,
    dynBottomOffset,
    firstLyricOffset,
    verseLineStep,
    totalHeight: topSpace + bottomHeight,
  }
}

/**
 * Measure total content height of a single slide (below header) at a given typography setting.
 */
function measureSlideBodyHeight(page, cfg, systemGap) {
  const { noteFontSize: N, lyricFontSize: L, musicWidth, headerWidth } = cfg
  const blocks = page.blocks || []
  let h = 0
  let sysCount = 0

  for (const block of blocks) {
    if (block.type === 'divider') {
      h += 0.36 * N
    } else if (block.type === 'subtitle') {
      h += 1.45 * L
    } else if (block.type === 'keyChange') {
      h += 1.1 * N
    } else if (block.type === 'text') {
      const indentPx = (block.indentChars || 0) * L * 0.9
      const wrapped = wrapChineseText(block.text, Math.max(120, musicWidth - indentPx), L)
      h += 0.16 * L + wrapped.length * (1.36 * L) + 0.16 * L
    } else if (block.type === 'system') {
      if (sysCount > 0) h += systemGap
      const vm = computeSystemVerticalMetrics(block, cfg)
      h += vm.totalHeight
      sysCount++
    }
  }

  if (page.footnotes && page.footnotes.length > 0) {
    const fnFont = Math.max(14, Math.round(L * 0.62))
    h += 0.18 * N
    for (const fn of page.footnotes) {
      if (fn.isDivider) {
        h += 0.25 * N
      } else {
        const lines = wrapChineseText(fn.text, headerWidth, fnFont)
        h += lines.length * fnFont * 1.42
      }
    }
  }

  return { height: h, systemCount: sysCount }
}

/**
 * Check whether ALL slides and ALL systems of a song fit cleanly at noteFontSize `N`.
 */
function evaluateSongAtNoteSize(pages, N, solverCtx, opts = {}) {
  const {
    canvasWidth,
    padX,
    headerWidth,
    availBodyHeight,
    lyricRatio,
    chordRatio,
    showChords,
    transpose,
  } = solverCtx

  const noteFontSize = N
  const lyricFontSize = N * lyricRatio
  const chordFontSize = N * chordRatio
  const scale = N / 21

  const songLabelGutter = computeSongLabelGutter(pages, lyricFontSize, scale)
  const padLeft = songLabelGutter > 0 ? Math.max(padX, Math.ceil(songLabelGutter + 12)) : padX
  const musicStartX = padLeft
  const musicWidth = canvasWidth - padLeft - padX
  const labelAnchorX = musicStartX - Math.max(10, Math.round(0.24 * N))

  const baseSystemGap = 0.28 * N

  let widthOk = true
  let heightOk = true
  let maxSlideH = 0
  let maxSysBreaks = 0

  for (const page of pages) {
    const transposedKey = transposeKey(page.meta.keySignature, transpose)
    const cfg = {
      scale,
      noteFontSize,
      lyricFontSize,
      chordFontSize,
      showChords,
      transpose,
      transposedKey,
      musicWidth,
      headerWidth,
    }

    if (!opts.heightOnly) {
      for (const block of page.blocks || []) {
        if (block.type !== 'system' || !block.items?.length) continue
        const { totalMinW } = measureProjectionSystemWidth(block, cfg)
        if (totalMinW > musicWidth) {
          widthOk = false
          break
        }
      }
    }

    const { height, systemCount } = measureSlideBodyHeight(page, cfg, baseSystemGap)
    if (height > maxSlideH) maxSlideH = height
    if (systemCount - 1 > maxSysBreaks) maxSysBreaks = systemCount - 1
    if (height > availBodyHeight) {
      heightOk = false
    }

    if (!widthOk && !opts.heightOnly) break
    if (!heightOk && opts.heightOnly) break
  }

  return {
    fits: widthOk && heightOk,
    widthOk,
    heightOk,
    maxSlideH,
    maxSysBreaks,
    noteFontSize,
    lyricFontSize,
    chordFontSize,
    baseSystemGap,
    padLeft,
    musicStartX,
    musicWidth,
    labelAnchorX,
  }
}

/**
 * Exact binary search for the largest uniform `noteFontSize` that fits all slides of `pages`.
 */
function solveUniformNoteSizeForPages(pages, solverCtx) {
  const { canvasWidth, userFontScale } = solverCtx
  const minN = Math.max(14, canvasWidth * 0.013)
  // Upper cap scales cleanly with canvas width (~72px on 1280px, ~56px on 1000px);
  // user A+ zoom can raise the cap further when space permits.
  const maxN = canvasWidth * 0.056 * Math.max(1.0, userFontScale)

  let lo = minN
  let hi = maxN

  if (!evaluateSongAtNoteSize(pages, lo, solverCtx).fits) {
    // Extremely dense fallback: drop floor lower and search
    lo = 10
  }

  for (let iter = 0; iter < 18; iter++) {
    const mid = (lo + hi) / 2
    if (evaluateSongAtNoteSize(pages, mid, solverCtx).fits) {
      lo = mid
    } else {
      hi = mid
    }
  }

  // Apply user zoom-out cleanly (< 1.0) uniformly across the entire song
  let solvedN = userFontScale < 1.0 ? Math.max(minN, lo * userFontScale) : lo
  // Snap cleanly to 0.5px floor so rendered geometry is strictly within bounds
  solvedN = Math.floor(solvedN * 2) / 2

  const evalRes = evaluateSongAtNoteSize(pages, solvedN, solverCtx)

  // Gentle, strictly capped song-wide breathing adjustment when vertical space remains
  // (never inflates gaps into large empty voids — capped at 0.48 * noteFontSize)
  const spareY = Math.max(0, solverCtx.availBodyHeight - evalRes.maxSlideH)
  const extraGap =
    evalRes.maxSysBreaks > 0
      ? Math.min(0.20 * solvedN, (spareY * 0.16) / evalRes.maxSysBreaks)
      : 0
  const finalSystemGap = evalRes.baseSystemGap + extraGap

  return {
    pages,
    noteFontSize: solvedN,
    lyricFontSize: Math.floor(solvedN * solverCtx.lyricRatio * 2) / 2,
    chordFontSize: Math.max(12, Math.round(solvedN * solverCtx.chordRatio)),
    systemGap: finalSystemGap,
    padLeft: evalRes.padLeft,
    musicStartX: evalRes.musicStartX,
    musicWidth: evalRes.musicWidth,
    labelAnchorX: evalRes.labelAnchorX,
  }
}

/**
 * Build a song-wide wrapped candidate by splitting every system across ALL slides
 * whose width >= `widthThreshold` at its most balanced safe barline.
 * Returns null if splitting would violate consistency or exceed `maxSystemsPerSlide`.
 */
function buildSongWrappedCandidate(pages, widthThreshold, refNoteSize, solverCtx, maxSystemsCap) {
  const { lyricRatio, chordRatio, showChords, transpose } = solverCtx
  const scale = refNoteSize / 21
  let totalSplits = 0

  const candidatePages = []

  for (const page of pages) {
    const transposedKey = transposeKey(page.meta.keySignature, transpose)
    const cfg = {
      scale,
      noteFontSize: refNoteSize,
      lyricFontSize: refNoteSize * lyricRatio,
      chordFontSize: refNoteSize * chordRatio,
      showChords,
      transpose,
      transposedKey,
    }

    let sysCount = (page.blocks || []).filter((b) => b.type === 'system').length
    const nextBlocks = []

    for (const block of page.blocks || []) {
      if (block.type !== 'system' || !block.items?.length) {
        nextBlocks.push(block)
        continue
      }

      const { metrics, totalMinW } = measureProjectionSystemWidth(block, cfg)
      if (totalMinW < widthThreshold) {
        nextBlocks.push(block)
        continue
      }

      const safeSplits = block.safeSplitIndices || []
      if (!safeSplits.length) {
        nextBlocks.push(block)
        continue
      }

      // Pick the most balanced safe barline split point
      let bestCut = -1
      let bestMaxHalf = Infinity
      let prefixW = 0
      let safePtr = 0

      for (let i = 0; i < block.items.length - 1 && safePtr < safeSplits.length; i++) {
        prefixW += metrics[i].minW
        if (i === safeSplits[safePtr]) {
          safePtr++
          const rightW = totalMinW - prefixW
          const maxHalf = Math.max(prefixW, rightW)
          if (maxHalf < bestMaxHalf) {
            bestMaxHalf = maxHalf
            bestCut = i
          }
        }
      }

      if (bestCut >= 0 && bestMaxHalf < totalMinW * 0.72) {
        if (sysCount + 1 > maxSystemsCap) {
          // Reject inconsistent candidate where one slide cannot split the same melody
          return null
        }
        const [p1, p2] = splitProjectionSystem(block, bestCut)
        nextBlocks.push(p1, p2)
        sysCount++
        totalSplits++
      } else {
        nextBlocks.push(block)
      }
    }

    candidatePages.push({
      ...page,
      blocks: nextBlocks,
    })
  }

  return totalSplits > 0 ? candidatePages : null
}

/**
 * Solve the best song-wide uniform layout, automatically testing consistent song-wide
 * barline wrapping when original slides are width-bottlenecked with spare vertical space.
 */
function solveOptimalSongLayout(rawPages, solverCtx) {
  const basePlan = solveUniformNoteSizeForPages(rawPages, solverCtx)
  let best = { ...basePlan, wrapped: false }

  // Only consider wrapping when height is NOT the bottleneck (i.e., >6% vertical headroom exists)
  const verticalCheck = evaluateSongAtNoteSize(rawPages, basePlan.noteFontSize * 1.08, solverCtx, {
    heightOnly: true,
  })
  if (!verticalCheck.heightOk) {
    return best
  }

  // Measure widest system across the whole song at basePlan.noteFontSize
  const refN = basePlan.noteFontSize
  const scale = refN / 21
  let songMaxSystemW = 0
  let origMaxSys = 0

  for (const page of rawPages) {
    const transposedKey = transposeKey(page.meta.keySignature, solverCtx.transpose)
    const cfg = {
      scale,
      noteFontSize: refN,
      lyricFontSize: refN * solverCtx.lyricRatio,
      chordFontSize: refN * solverCtx.chordRatio,
      showChords: solverCtx.showChords,
      transpose: solverCtx.transpose,
      transposedKey,
    }
    let sc = 0
    for (const block of page.blocks || []) {
      if (block.type !== 'system' || !block.items?.length) continue
      sc++
      const { totalMinW } = measureProjectionSystemWidth(block, cfg)
      if (totalMinW > songMaxSystemW) songMaxSystemW = totalMinW
    }
    if (sc > origMaxSys) origMaxSys = sc
  }

  if (songMaxSystemW <= 0) return best

  const maxSystemsCap = Math.max(5, origMaxSys)
  const thresholdRatios = [0.90, 0.80, 0.70]

  for (const ratio of thresholdRatios) {
    const wrappedPages = buildSongWrappedCandidate(
      rawPages,
      songMaxSystemW * ratio,
      refN,
      solverCtx,
      maxSystemsCap
    )
    if (!wrappedPages) continue

    const candPlan = solveUniformNoteSizeForPages(wrappedPages, solverCtx)
    // Require at least +10% larger uniform font/notation to justify altering phrase breaks
    if (
      candPlan.noteFontSize >= basePlan.noteFontSize * 1.10 &&
      candPlan.noteFontSize > best.noteFontSize
    ) {
      best = { ...candPlan, wrapped: true }
    }
  }

  return best
}

/* ==========================================================================
 * Uniform Slide SVG Renderer
 * ========================================================================== */

function renderUniformProjectionSlide(page, pageIdx, totalPages, ctx) {
  const {
    canvasWidth,
    canvasHeight,
    padX,
    padTop,
    headerWidth,
    headerSpec,
    bodyTopY,
    availBodyHeight,
    noteFontSize,
    lyricFontSize,
    chordFontSize,
    systemGap,
    musicStartX,
    musicWidth,
    labelAnchorX,
    noteWeight,
    lyricWeight,
    showChords,
    transpose,
    activeVerse,
    theme,
    hideHeader,
  } = ctx

  const scale = noteFontSize / 21
  const transposedKey = transposeKey(page.meta.keySignature, transpose)
  const svgParts = []

  // 1. Uniform compact projection header
  if (!hideHeader) {
    svgParts.push(
      renderUniformProjectionHeader(page.meta, {
        x: padX,
        y: padTop,
        width: headerWidth,
        headerSpec,
        theme,
        transposedKey,
        transpose,
        pageNumber: pageIdx + 1,
        totalPages,
      })
    )
  }

  // 2. Measure exact body height of this slide & place cleanly in upper-middle sweet spot
  const measureCfg = {
    scale,
    noteFontSize,
    lyricFontSize,
    chordFontSize,
    showChords,
    transpose,
    transposedKey,
    musicWidth,
    headerWidth,
  }
  const { height: slideBodyH } = measureSlideBodyHeight(page, measureCfg, systemGap)
  const slideSpareY = Math.max(0, availBodyHeight - slideBodyH)
  // Upper-middle anchor (max 14% of body height) keeps lines easy to read over front-row heads
  let cursorY = bodyTopY + Math.min(slideSpareY * 0.30, availBodyHeight * 0.14)

  // 3. Render blocks with identical song-wide noteFontSize & lyricFontSize
  let renderedSysCount = 0
  for (const block of page.blocks || []) {
    if (block.type === 'divider') {
      const ly = cursorY + 0.18 * noteFontSize
      svgParts.push(
        `<line x1="${musicStartX}" y1="${ly.toFixed(1)}" x2="${musicStartX + musicWidth}" y2="${ly.toFixed(1)}" stroke="${theme.divider}" stroke-width="1" stroke-dasharray="4 3" />`
      )
      cursorY += 0.36 * noteFontSize
      continue
    }

    if (block.type === 'subtitle') {
      svgParts.push(
        `<text x="${(canvasWidth / 2).toFixed(1)}" y="${(cursorY + lyricFontSize * 0.96).toFixed(1)}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${Math.round(lyricFontSize * 0.94)}" font-weight="600" fill="${theme.ink}">${esc(block.text)}</text>`
      )
      cursorY += 1.45 * lyricFontSize
      continue
    }

    if (block.type === 'keyChange') {
      const nextKey = transposeKey(block.keySignature, transpose)
      const ktSize = Math.round(noteFontSize * 0.62)
      svgParts.push(
        renderKeyTimeInline(
          nextKey,
          block.timeSignature,
          block.tempoNote,
          musicStartX,
          cursorY + ktSize,
          ktSize,
          theme
        )
      )
      cursorY += 1.1 * noteFontSize
      continue
    }

    if (block.type === 'text') {
      const indentPx = (block.indentChars || 0) * lyricFontSize * 0.9
      const wrapped = wrapChineseText(
        block.text,
        Math.max(120, musicWidth - indentPx),
        lyricFontSize
      )
      cursorY += 0.16 * lyricFontSize
      for (const line of wrapped) {
        svgParts.push(
          `<text x="${(musicStartX + indentPx).toFixed(1)}" y="${(cursorY + lyricFontSize * 0.92).toFixed(1)}" font-family="${FONT_SANS}" font-size="${lyricFontSize}" font-weight="${lyricWeight}" fill="${theme.lyric}">${esc(line)}</text>`
        )
        cursorY += 1.36 * lyricFontSize
      }
      cursorY += 0.16 * lyricFontSize
      continue
    }

    if (block.type === 'system') {
      if (renderedSysCount > 0) cursorY += systemGap
      const sysRes = renderUniformProjectionSystem(block, {
        x: musicStartX,
        y: cursorY,
        width: musicWidth,
        labelAnchorX,
        scale,
        noteFontSize,
        lyricFontSize,
        chordFontSize,
        noteWeight,
        lyricWeight,
        showChords,
        transpose,
        transposedKey,
        activeVerse,
        theme,
      })
      svgParts.push(sysRes.svg)
      cursorY = sysRes.nextY
      renderedSysCount++
    }
  }

  // 4. Optional footnotes (rare in projection, rendered cleanly if present)
  if (page.footnotes && page.footnotes.length > 0) {
    cursorY += 0.18 * noteFontSize
    const fnFont = Math.max(14, Math.round(lyricFontSize * 0.62))
    for (const fn of page.footnotes) {
      if (fn.isDivider) {
        const ly = cursorY + 0.1 * noteFontSize
        svgParts.push(
          `<line x1="${padX}" y1="${ly.toFixed(1)}" x2="${padX + headerWidth}" y2="${ly.toFixed(1)}" stroke="${theme.divider}" stroke-width="1" />`
        )
        cursorY += 0.25 * noteFontSize
      } else {
        const lines = wrapChineseText(fn.text, headerWidth, fnFont)
        for (const line of lines) {
          const anchor = fn.align === 'center' ? 'middle' : 'start'
          const tx = fn.align === 'center' ? canvasWidth / 2 : padX
          svgParts.push(
            `<text x="${tx.toFixed(1)}" y="${(cursorY + fnFont).toFixed(1)}" text-anchor="${anchor}" font-family="${FONT_SANS}" font-size="${fnFont}" fill="${theme.muted}">${esc(line)}</text>`
          )
          cursorY += fnFont * 1.42
        }
      }
    }
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasWidth} ${canvasHeight}" width="100%" class="jianpu-svg jianpu-svg--projection" data-page="${pageIdx + 1}" data-note-size="${noteFontSize}" data-lyric-size="${lyricFontSize}">`,
    `<rect x="0" y="0" width="${canvasWidth}" height="${canvasHeight}" fill="${theme.bg}" rx="6" />`,
    ...svgParts,
    `</svg>`,
  ].join('\n')

  return {
    svg,
    width: canvasWidth,
    height: canvasHeight,
  }
}

function renderUniformProjectionHeader(meta, ctx) {
  const { x, y, width, headerSpec, theme, transposedKey, transpose, pageNumber, totalPages } = ctx
  const { twoRow, titleSize, ktSize, rightSize } = headerSpec
  const parts = []
  const cx = x + width / 2
  const baselineY = y + titleSize

  const mainTitle = meta.titles[0] || ''
  const numPrefix = meta.number?.value ? `${meta.number.value}  ` : ''
  const centerLabel = numPrefix + mainTitle

  const rightParts = []
  if (meta.tags.length > 0) rightParts.push(meta.tags[0].text)
  if (totalPages > 1) rightParts.push(`(${pageNumber}/${totalPages})`)
  const rightStr = rightParts.join('  ')

  if (!twoRow) {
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

    if (centerLabel) {
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${baselineY.toFixed(1)}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${titleSize}" font-weight="700" letter-spacing="1.5" fill="${theme.ink}">${esc(centerLabel)}</text>`
      )
    }

    if (rightParts.length > 0) {
      let rx = x + width
      if (totalPages > 1) {
        const pageTag = `(${pageNumber}/${totalPages})`
        parts.push(
          `<text x="${rx.toFixed(1)}" y="${(baselineY - 2).toFixed(1)}" text-anchor="end" font-family="${FONT_MUSIC}" font-size="${rightSize}" font-weight="700" fill="${theme.accent}">${esc(pageTag)}</text>`
        )
        rx -= measureTextWidth(pageTag, rightSize) + 12
      }
      if (meta.tags.length > 0) {
        parts.push(
          `<text x="${rx.toFixed(1)}" y="${(baselineY - 2).toFixed(1)}" text-anchor="end" font-family="${FONT_SANS}" font-size="${Math.round(rightSize * 0.88)}" fill="${theme.tag}">${esc(meta.tags[0].text)}</text>`
        )
      }
    }

    const lineY = baselineY + 10
    parts.push(
      `<line x1="${x}" y1="${lineY.toFixed(1)}" x2="${x + width}" y2="${lineY.toFixed(1)}" stroke="${theme.divider}" stroke-width="1" opacity="0.65" />`
    )
    return parts.join('\n')
  }

  // Uniform 2-row fallback for very long song titles
  if (centerLabel) {
    parts.push(
      `<text x="${cx.toFixed(1)}" y="${baselineY.toFixed(1)}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${titleSize}" font-weight="700" letter-spacing="1" fill="${theme.ink}">${esc(centerLabel)}</text>`
    )
  }
  const row2Y = baselineY + ktSize + 8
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
      `<text x="${(x + width).toFixed(1)}" y="${row2Y.toFixed(1)}" text-anchor="end" font-family="${FONT_SANS}" font-size="${rightSize}" font-weight="600" fill="${totalPages > 1 ? theme.accent : theme.tag}">${esc(rightStr)}</text>`
    )
  }
  const lineY = row2Y + 10
  parts.push(
    `<line x1="${x}" y1="${lineY.toFixed(1)}" x2="${x + width}" y2="${lineY.toFixed(1)}" stroke="${theme.divider}" stroke-width="1" opacity="0.65" />`
  )
  return parts.join('\n')
}

function renderUniformProjectionSystem(system, ctx) {
  const {
    x: musicStartX,
    y,
    width: availWidth,
    labelAnchorX,
    scale,
    noteFontSize: N,
    lyricFontSize: L,
    chordFontSize: C,
    noteWeight,
    lyricWeight,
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
  const { metrics, totalMinW } = measureProjectionSystemWidth(system, {
    scale,
    noteFontSize: N,
    lyricFontSize: L,
    chordFontSize: C,
    showChords,
    transpose,
    transposedKey,
  })

  // Note: because N was solved globally against the widest system in the song,
  // totalMinW <= availWidth (compressScale === 1.0) — NO per-line font shrinking!
  const musicalCount = items.filter(
    (it) => it.kind === 'note' || it.kind === 'rest' || it.kind === 'dash'
  ).length
  const shouldJustify = !system.compact && musicalCount >= 6 && totalMinW < availWidth
  const compressScale = totalMinW > availWidth ? availWidth / totalMinW : 1
  const extraSpace = shouldJustify ? Math.min(availWidth - totalMinW, availWidth * 0.48) : 0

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

  // Exact vertical geometry matching computeSystemVerticalMetrics()
  const vm = computeSystemVerticalMetrics(system, {
    noteFontSize: N,
    lyricFontSize: L,
    chordFontSize: C,
    showChords,
  })

  const noteBaselineY = y + vm.topSpace
  const noteTopY = noteBaselineY - vm.noteCapH
  const beamBaseY = noteBaselineY + vm.beamBaseOffset
  const beamStep = vm.beamStep
  const lowDotBottomY = noteBaselineY + vm.lowDotBottomOffset

  const parts = []
  let lastDegree = 1

  // A. Render notes, rests, dashes, barlines, dots, octaves, accidentals, annotations
  for (let i = 0; i < n; i++) {
    const it = items[i]
    const box = boxes[i]

    if (it.kind === 'spacer') continue

    if (it.timeChange) {
      const m = it.timeChange.match(/^(\d+)\/(\d+)$/)
      if (m) {
        const tx = box.x + 2
        const tf = Math.round(N * 0.58)
        const midY = noteBaselineY - N * 0.35
        const fw = Math.max(12, tf * 0.95)
        parts.push(
          `<text x="${(tx + fw / 2).toFixed(1)}" y="${(midY - 2).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${tf}" font-weight="700" fill="${theme.ink}">${m[1]}</text>`,
          `<line x1="${tx.toFixed(1)}" y1="${midY.toFixed(1)}" x2="${(tx + fw).toFixed(1)}" y2="${midY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${Math.max(1.3, N * 0.045).toFixed(2)}" />`,
          `<text x="${(tx + fw / 2).toFixed(1)}" y="${(midY + tf * 0.9 + 1).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${tf}" font-weight="700" fill="${theme.ink}">${m[2]}</text>`
        )
      }
    }

    if (it.kind === 'barline') {
      parts.push(
        renderBarline(
          it.style,
          box.cx,
          noteTopY - 0.05 * N,
          noteBaselineY + 0.14 * N,
          theme,
          N
        )
      )
      if (it.repeatInfo) {
        parts.push(
          `<text x="${box.cx.toFixed(1)}" y="${(y + vm.topSpace - vm.topTextYOffset + C).toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${Math.round(C * 0.92)}" font-weight="600" fill="${theme.accent}">${esc(it.repeatInfo)}</text>`
        )
      }
      if (it.repeatText) {
        parts.push(
          `<text x="${box.cx.toFixed(1)}" y="${(y + vm.topSpace - vm.topTextYOffset + C).toFixed(1)}" text-anchor="end" font-family="${FONT_SERIF}" font-style="italic" font-size="${Math.round(C)}" font-weight="600" fill="${theme.ink}">${esc(it.repeatText.text)}</text>`
        )
      }
      continue
    }

    if (it.kind === 'dash') {
      const midY = noteBaselineY - N * 0.34
      const halfLen = (it.isAccompaniment ? 0.19 : 0.25) * N
      parts.push(
        `<line x1="${(box.cx - halfLen).toFixed(1)}" y1="${midY.toFixed(1)}" x2="${(box.cx + halfLen).toFixed(1)}" y2="${midY.toFixed(1)}" stroke="${it.isAccompaniment ? theme.muted : theme.ink}" stroke-width="${((it.isAccompaniment ? 0.06 : 0.085) * N).toFixed(2)}" stroke-linecap="round" />`
      )
      renderProjectionItemAnnotations(it, box, {
        y,
        noteTopY,
        lowDotBottomY,
        vm,
        noteFontSize: N,
        chordFontSize: C,
        showChords,
        transpose,
        transposedKey,
        theme,
        parts,
      })
      continue
    }

    const isSmall = it.isAccompaniment || it.isOptional
    const fs = isSmall ? Math.round(N * 0.78 * 2) / 2 : N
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

    const noteTextX = box.cx - (it.dots ? it.dots * 0.10 * N : 0)

    if (it.parenLeft) {
      parts.push(
        `<text x="${(noteTextX - fs * 0.52).toFixed(1)}" y="${noteBaselineY.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${fs}" fill="${fillCol}">(</text>`
      )
    }
    if (it.parenRight) {
      parts.push(
        `<text x="${(noteTextX + fs * 0.52).toFixed(1)}" y="${noteBaselineY.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${fs}" fill="${fillCol}">)</text>`
      )
    }

    if (it.grace) {
      const gfs = Math.round(N * 0.54)
      const gText = it.grace.replace(/[gd]/g, '')
      const gHigh = (it.grace.match(/g/g) || []).length
      const gx = noteTextX - fs * 0.56
      const gy = noteTopY + gfs * 0.45
      parts.push(
        `<text x="${gx.toFixed(1)}" y="${gy.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${gfs}" font-weight="600" fill="${theme.ink}">${esc(gText)}</text>`,
        `<line x1="${(gx - gfs * 0.35).toFixed(1)}" y1="${(gy + 0.08 * N).toFixed(1)}" x2="${(gx + gfs * 0.35).toFixed(1)}" y2="${(gy + 0.08 * N).toFixed(1)}" stroke="${theme.ink}" stroke-width="${Math.max(1.2, 0.04 * N).toFixed(2)}" />`,
        `<line x1="${(gx - gfs * 0.35).toFixed(1)}" y1="${(gy + 0.16 * N).toFixed(1)}" x2="${(gx + gfs * 0.35).toFixed(1)}" y2="${(gy + 0.16 * N).toFixed(1)}" stroke="${theme.ink}" stroke-width="${Math.max(1.2, 0.04 * N).toFixed(2)}" />`
      )
      for (let gh = 0; gh < gHigh; gh++) {
        parts.push(
          `<circle cx="${gx.toFixed(1)}" cy="${(gy - gfs * 0.85 - gh * 0.12 * N).toFixed(1)}" r="${(0.045 * N).toFixed(2)}" fill="${theme.ink}" />`
        )
      }
    }

    if (it.accidental) {
      const accSym = it.accidental === '#' ? '♯' : it.accidental === 'b' ? '♭' : '♮'
      parts.push(
        `<text x="${(noteTextX - fs * 0.46).toFixed(1)}" y="${(noteBaselineY - fs * 0.42).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${Math.round(fs * 0.6)}" font-weight="600" fill="${fillCol}">${accSym}</text>`
      )
    }

    parts.push(
      `<text x="${noteTextX.toFixed(1)}" y="${noteBaselineY.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${fs}" font-weight="${noteWeight}" fill="${fillCol}">${esc(displayChar)}</text>`
    )

    if (it.dots > 0) {
      const dotY = noteBaselineY - fs * 0.28
      for (let d = 0; d < it.dots; d++) {
        const dotX = noteTextX + fs * 0.41 + d * 0.19 * N
        parts.push(
          `<circle cx="${dotX.toFixed(1)}" cy="${dotY.toFixed(1)}" r="${(0.072 * N).toFixed(2)}" fill="${fillCol}" />`
        )
      }
    }

    if (it.kind === 'note' && it.octave > 0) {
      for (let o = 0; o < it.octave; o++) {
        const oy = noteTopY - 0.11 * N - o * 0.155 * N
        parts.push(
          `<circle cx="${noteTextX.toFixed(1)}" cy="${oy.toFixed(1)}" r="${(0.068 * N).toFixed(2)}" fill="${fillCol}" />`
        )
      }
    } else if (it.kind === 'note' && it.octave < 0) {
      const ownBeamBottom =
        it.beams > 0
          ? beamBaseY + (it.beams - 1) * beamStep + 0.12 * N
          : noteBaselineY + 0.16 * N
      for (let o = 0; o < -it.octave; o++) {
        const oy = ownBeamBottom + o * 0.15 * N
        parts.push(
          `<circle cx="${noteTextX.toFixed(1)}" cy="${oy.toFixed(1)}" r="${(0.068 * N).toFixed(2)}" fill="${fillCol}" />`
        )
      }
    }

    renderProjectionItemAnnotations(it, box, {
      y,
      noteTopY,
      lowDotBottomY,
      vm,
      noteFontSize: N,
      chordFontSize: C,
      showChords,
      transpose,
      transposedKey,
      theme,
      parts,
    })
  }

  // B. Beam Groups (Underlines)
  for (const bg of system.beamGroups || []) {
    const bStart = boxes[bg.startIdx]
    const bEnd = boxes[bg.endIdx]
    if (!bStart || !bEnd) continue
    const halfSpan = Math.min(N * 0.40, bStart.w * 0.42)
    const x1 = bStart.cx - halfSpan
    const x2 = bEnd.cx + halfSpan
    const by = beamBaseY + (bg.level - 1) * beamStep
    parts.push(
      `<line x1="${x1.toFixed(1)}" y1="${by.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${by.toFixed(1)}" stroke="${theme.ink}" stroke-width="${(0.062 * N).toFixed(2)}" />`
    )
  }

  // C. Slurs / Ties / Triplets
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
      (maxOctInSpan > 0 ? maxOctInSpan * 0.155 + 0.16 : 0.11) * N + (sl.depth || 0) * 0.14 * N
    const sy = noteTopY - baseLift
    const x1 = bStart.cx - 1
    const x2 = bEnd.cx + 1
    const span = Math.max(12, x2 - x1)
    const archH = Math.min(0.32 * N, Math.max(0.18 * N, span * 0.12))
    const midX = (x1 + x2) / 2

    if (sl.isTriplet) {
      const gap = 0.22 * N
      parts.push(
        `<path d="M ${x1.toFixed(1)} ${sy.toFixed(1)} Q ${((x1 + midX) / 2).toFixed(1)} ${(sy - archH).toFixed(1)} ${(midX - gap).toFixed(1)} ${(sy - archH * 0.72).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(0.052 * N).toFixed(2)}" />`,
        `<path d="M ${(midX + gap).toFixed(1)} ${(sy - archH * 0.72).toFixed(1)} Q ${((midX + x2) / 2).toFixed(1)} ${(sy - archH).toFixed(1)} ${x2.toFixed(1)} ${sy.toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(0.052 * N).toFixed(2)}" />`,
        `<text x="${midX.toFixed(1)}" y="${(sy - archH * 0.42).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-style="italic" font-size="${Math.round(0.42 * N)}" font-weight="700" fill="${theme.ink}">3</text>`
      )
    } else {
      parts.push(
        `<path d="M ${x1.toFixed(1)} ${sy.toFixed(1)} Q ${midX.toFixed(1)} ${(sy - archH).toFixed(1)} ${x2.toFixed(1)} ${sy.toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(0.055 * N).toFixed(2)}" stroke-linecap="round" />`
      )
    }
  }

  // D. Hairpins
  for (const hp of system.hairpins || []) {
    const bStart = boxes[hp.startIdx]
    const bEnd = boxes[hp.endIdx]
    if (!bStart || !bEnd) continue
    const hy = y + vm.topSpace - vm.hairpinYOffset - 0.10 * N
    const x1 = bStart.cx
    const x2 = Math.max(x1 + 0.6 * N, bEnd.cx)
    const halfOpen = 0.10 * N
    if (hp.type === 'cresc') {
      parts.push(
        `<path d="M ${x2.toFixed(1)} ${(hy - halfOpen).toFixed(1)} L ${x1.toFixed(1)} ${hy.toFixed(1)} L ${x2.toFixed(1)} ${(hy + halfOpen).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(0.048 * N).toFixed(2)}" />`
      )
    } else {
      parts.push(
        `<path d="M ${x1.toFixed(1)} ${(hy - halfOpen).toFixed(1)} L ${x2.toFixed(1)} ${hy.toFixed(1)} L ${x1.toFixed(1)} ${(hy + halfOpen).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(0.048 * N).toFixed(2)}" />`
      )
    }
  }

  // E. Voltas
  for (const v of system.voltas || []) {
    const bStart = boxes[v.startIdx]
    const bEnd = boxes[v.endIdx]
    if (!bStart || !bEnd) continue
    const vy = y + vm.topSpace - vm.voltaYOffset - 0.24 * N
    const x1 = bStart.x + 2
    const x2 = bEnd.x + bEnd.w - 2
    const legH = 0.24 * N
    parts.push(
      `<path d="M ${x1.toFixed(1)} ${(vy + legH).toFixed(1)} L ${x1.toFixed(1)} ${vy.toFixed(1)} L ${x2.toFixed(1)} ${vy.toFixed(1)} L ${x2.toFixed(1)} ${(vy + legH * 0.6).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(0.052 * N).toFixed(2)}" />`
    )
    if (v.label) {
      parts.push(
        `<text x="${(x1 + 0.14 * N).toFixed(1)}" y="${(vy + 0.28 * N).toFixed(1)}" font-family="${FONT_MUSIC}" font-size="${Math.round(0.38 * N)}" font-weight="600" fill="${theme.ink}">${esc(v.label)}</text>`
      )
    }
  }

  // F. Lyrics aligned precisely under note slots with tight spacing
  const slotToBox = new Map()
  for (let i = 0; i < n; i++) {
    if (items[i].kind === 'note') {
      slotToBox.set(items[i].slotIndex, boxes[i])
    }
  }

  let curLyricY = noteBaselineY + vm.firstLyricOffset

  for (let vIdx = 0; vIdx < verses.length; vIdx++) {
    const verse = verses[vIdx]
    const verseNum = parseVerseNumber(verse)
    const isDimmed = activeVerse > 0 && verseNum > 0 && !verseMatchesActive(verse, activeVerse)
    const isHighlighted = activeVerse > 0 && verseMatchesActive(verse, activeVerse)
    const textFill = isDimmed ? theme.lyricDim : theme.lyric

    if (isHighlighted) {
      parts.push(
        `<rect x="${(musicStartX - 6).toFixed(1)}" y="${(curLyricY - L * 0.90).toFixed(1)}" width="${(availWidth + 12).toFixed(1)}" height="${(L * 1.20).toFixed(1)}" rx="4" fill="${theme.highlightBg}" />`
      )
    }

    if (verse.label) {
      const labelSize = Math.round(L * 0.78)
      const labelColor = isDimmed ? theme.lyricDim : theme.accent
      parts.push(
        `<text x="${labelAnchorX.toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="end" font-family="${FONT_MUSIC}" font-size="${labelSize}" font-weight="700" fill="${labelColor}">${esc(verse.label)}</text>`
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
          `<text x="${box.cx.toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${Math.round(L * 0.9)}" font-weight="${weight}" fill="${textFill}">${esc(fullDisplay)}</text>`
        )
      } else {
        parts.push(
          `<text x="${box.cx.toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${L}" font-weight="${weight}" fill="${textFill}">${esc(cell.text)}</text>`
        )
        const halfCore = measureTextWidth(cell.text, L) / 2
        if (cell.prefixPunct) {
          parts.push(
            `<text x="${(box.cx - halfCore - 1).toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="end" font-family="${FONT_SANS}" font-size="${Math.round(L * 0.88)}" font-weight="${weight}" fill="${textFill}">${esc(cell.prefixPunct)}</text>`
          )
        }
        if (cell.suffixPunct) {
          parts.push(
            `<text x="${(box.cx + halfCore + 0.5).toFixed(1)}" y="${curLyricY.toFixed(1)}" text-anchor="start" font-family="${FONT_SANS}" font-size="${Math.round(L * 0.88)}" font-weight="${weight}" fill="${textFill}">${esc(cell.suffixPunct)}</text>`
          )
        }
      }
    }

    if (vIdx < verses.length - 1) {
      curLyricY += vm.verseLineStep
    }
  }

  return {
    svg: `<g class="jianpu-system">\n${parts.join('\n')}\n</g>`,
    nextY: y + vm.totalHeight,
  }
}

function renderProjectionItemAnnotations(it, box, ctx) {
  const {
    y,
    noteTopY,
    lowDotBottomY,
    vm,
    noteFontSize: N,
    chordFontSize: C,
    showChords,
    transpose,
    transposedKey,
    theme,
    parts,
  } = ctx

  if (it.fermata) {
    const octH = it.kind === 'note' && it.octave > 0 ? it.octave * 0.155 * N : 0
    const fy = noteTopY - octH - 0.16 * N
    const r = 0.21 * N
    parts.push(
      `<path d="M ${(box.cx - r).toFixed(1)} ${fy.toFixed(1)} A ${r.toFixed(1)} ${(r * 0.85).toFixed(1)} 0 0 1 ${(box.cx + r).toFixed(1)} ${fy.toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(0.055 * N).toFixed(2)}" stroke-linecap="round" />`,
      `<circle cx="${box.cx.toFixed(1)}" cy="${(fy - 0.04 * N).toFixed(1)}" r="${(0.058 * N).toFixed(2)}" fill="${theme.ink}" />`
    )
  }

  if (it.accent) {
    const octH = it.kind === 'note' && it.octave > 0 ? it.octave * 0.155 * N : 0
    const ay = noteTopY - octH - (it.fermata ? 0.36 : 0.18) * N
    const aw = 0.18 * N
    const ah = 0.095 * N
    parts.push(
      `<path d="M ${(box.cx - aw).toFixed(1)} ${(ay - ah).toFixed(1)} L ${(box.cx + aw).toFixed(1)} ${ay.toFixed(1)} L ${(box.cx - aw).toFixed(1)} ${(ay + ah).toFixed(1)}" fill="none" stroke="${theme.ink}" stroke-width="${(0.055 * N).toFixed(2)}" stroke-linejoin="round" />`
    )
  }

  if (showChords && it.chord) {
    const disp = transposeChord(it.chord, transpose, transposedKey)
    const cy = y + vm.topSpace - vm.chordYOffset - 0.05 * N
    parts.push(
      `<text x="${box.cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${C}" font-weight="600" fill="${theme.chord}">${esc(disp)}</text>`
    )
  }

  const topLabels = [...(it.textMarks || []), ...(it.speedMarks || [])]
  if (topLabels.length > 0) {
    const ty = y + vm.topSpace - vm.topTextYOffset - 0.05 * N
    const combined = topLabels.map((m) => m.text).join(' ')
    const isChorus = /副歌|结束句|前奏/.test(combined)
    if (isChorus) {
      const badgeW = measureTextWidth(combined, C * 0.95) + 0.32 * N
      const badgeH = C * 1.36
      parts.push(
        `<rect x="${(box.x - 2).toFixed(1)}" y="${(ty - badgeH + 0.08 * N).toFixed(1)}" width="${badgeW.toFixed(1)}" height="${badgeH.toFixed(1)}" rx="4" fill="${theme.badgeBg}" stroke="${theme.badgeStroke}" stroke-width="1" />`,
        `<text x="${(box.x + badgeW / 2 - 2).toFixed(1)}" y="${(ty - 1).toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="${Math.round(C * 0.92)}" font-weight="700" fill="${theme.accent}">${esc(combined)}</text>`
      )
    } else {
      const isLatin = /^[A-Za-z.\s|]+$/.test(combined)
      parts.push(
        `<text x="${box.x.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="start" font-family="${isLatin ? FONT_SERIF : FONT_SANS}" font-style="${isLatin ? 'italic' : 'normal'}" font-size="${Math.round(C * 0.96)}" font-weight="600" fill="${theme.muted}">${esc(combined.replace(/\|/g, ' '))}</text>`
      )
    }
  }

  if (it.dynamicMarks && it.dynamicMarks.length > 0) {
    const dy = lowDotBottomY + 0.28 * N
    const text = it.dynamicMarks.map((d) => d.text).join(' ')
    parts.push(
      `<text x="${box.cx.toFixed(1)}" y="${dy.toFixed(1)}" text-anchor="middle" font-family="${FONT_SERIF}" font-style="italic" font-size="${Math.round(C * 1.05)}" font-weight="700" fill="${theme.ink}">${esc(text)}</text>`
    )
  }
}

function renderKeyTimeInline(keySig, timeSig, tempoNote, x, baselineY, fontSize, theme, origKey = '') {
  const parts = []
  let curX = x

  if (keySig) {
    const label = `1 = ${keySig}`
    parts.push(
      `<text x="${curX.toFixed(1)}" y="${baselineY.toFixed(1)}" font-family="${FONT_MUSIC}" font-size="${fontSize}" font-weight="700" fill="${theme.ink}">${esc(label)}</text>`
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
          `<text x="${midX.toFixed(1)}" y="${(midY - 2.5).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${numFont}" font-weight="700" fill="${theme.ink}">${m[1]}</text>`,
          `<line x1="${curX.toFixed(1)}" y1="${midY.toFixed(1)}" x2="${(curX + fracW).toFixed(1)}" y2="${midY.toFixed(1)}" stroke="${theme.ink}" stroke-width="${Math.max(1.3, fontSize * 0.08).toFixed(2)}" />`,
          `<text x="${midX.toFixed(1)}" y="${(midY + numFont * 0.92 + 1).toFixed(1)}" text-anchor="middle" font-family="${FONT_MUSIC}" font-size="${numFont}" font-weight="700" fill="${theme.ink}">${m[2]}</text>`
        )
        curX += fracW + fontSize * 0.65
      } else {
        parts.push(
          `<text x="${curX.toFixed(1)}" y="${baselineY.toFixed(1)}" font-family="${FONT_MUSIC}" font-size="${fontSize}" font-weight="600" fill="${theme.ink}">${esc(frac)}</text>`
        )
        curX += measureTextWidth(frac, fontSize) + fontSize * 0.6
      }
    }
  }

  if (tempoNote) {
    parts.push(
      `<text x="${(curX + 4).toFixed(1)}" y="${baselineY.toFixed(1)}" font-family="${FONT_SANS}" font-size="${Math.round(fontSize * 0.92)}" fill="${theme.muted}">${esc(tempoNote)}</text>`
    )
    curX += measureTextWidth(tempoNote, fontSize * 0.92) + 12
  }

  if (origKey) {
    const hint = `(原调 1=${origKey})`
    parts.push(
      `<text x="${(curX + 6).toFixed(1)}" y="${baselineY.toFixed(1)}" font-family="${FONT_SANS}" font-size="${Math.round(fontSize * 0.76)}" fill="${theme.chord}">${esc(hint)}</text>`
    )
  }

  return parts.join('\n')
}

function renderBarline(style, cx, topY, bottomY, theme, noteFontSize) {
  const s = Math.max(1, noteFontSize / 26)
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
