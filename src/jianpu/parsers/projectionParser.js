/**
 * Independent Jianpu DSL Parser for PROJECTION (投影) mode.
 * Pure ES module with zero DOM dependencies and zero coupling to regular/big parsers.
 *
 * Pipeline:
 *   Projection DSL text
 *     -> Slide splitting (`****...`)
 *     -> Per-slide parsing (`Q:`, `Q-:`, `Q!:`, `C:`, metadata)
 *     -> Song-level uniform projection normalization:
 *        1. Neutralizes legacy per-slide `Space: qu=...` / `FontSize:` / `Margin:` hacks
 *           that caused huge blank gaps and inconsistent sizes across slides.
 *        2. Normalizes header metadata uniformly across every slide of the song.
 *        3. Pre-computes musically safe barline split points (`safeSplitIndices`) for
 *           song-wide balanced line wrapping without breaking slurs/beams/voltas.
 *        4. Emits song-level `projectionSpec` for uniform sizing across all slides.
 */

import { normalizeNoteName } from '../transpose.js'

const CLOSE_PUNCT = new Set(Array.from('，。、；：！？,.;:!?"\'”’）》」】)~…—·-'))
const OPEN_PUNCT = new Set(Array.from('（“‘《「【('))

/**
 * Parse a Projection-mode Jianpu DSL string into a normalized multi-slide ScoreIR.
 * @param {string} dslText
 * @param {{ id?: number|string }} [options]
 * @returns {object} ScoreIR
 */
export function parseProjectionScore(dslText, options = {}) {
  const normalized = String(dslText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const rawSlides = splitProjectionSlides(normalized)
  const warnings = []

  const rawPages = rawSlides.map((slideLines, pageIndex) =>
    parseProjectionSlide(slideLines, pageIndex, warnings)
  )

  const firstMeta = rawPages[0]?.meta || createEmptyMeta()
  const { pages, projectionSpec } = normalizeProjectionSong(rawPages, firstMeta)

  return {
    id: options.id ?? null,
    mode: 'projection',
    meta: firstMeta,
    pages,
    projectionSpec,
    warnings,
  }
}

/**
 * Song-level projection normalization pass.
 * Guarantees every slide in the song starts from identical baseline style & metadata
 * and pre-annotates every music system with safe barline split candidates.
 */
function normalizeProjectionSong(pages, firstMeta) {
  let maxSystemsPerSlide = 0
  let minSystemsPerSlide = Infinity
  let maxMusicalItemsInSystem = 0
  let hasVerseLabels = false
  let hasChords = false
  let hasNonSystemBlocks = false
  let neutralizedLegacySpacingCount = 0

  const normalizedPages = pages.map((page) => {
    // 1. Ensure consistent header metadata across all slides (fallback to first slide)
    const meta = {
      titles: page.meta.titles.length ? page.meta.titles : [...firstMeta.titles],
      number: page.meta.number || firstMeta.number,
      tags: page.meta.tags.length ? page.meta.tags : [...firstMeta.tags],
      keySignature: page.meta.keySignature || firstMeta.keySignature,
      timeSignature:
        page.meta.timeSignature && page.meta.timeSignature.raw
          ? page.meta.timeSignature
          : { ...firstMeta.timeSignature },
      tempoNote: page.meta.tempoNote || firstMeta.tempoNote,
    }

    // 2. Neutralize legacy per-slide spacing/sizing hacks (`Space: qu=60`, `FontSize:`, `Margin:`)
    //    so slides in the same song never inflate blank gaps or diverge in size.
    const rawLineSpacingDelta = page.style.lineSpacingDelta || 0
    const rawFontScale = page.style.fontScale || 1
    if (rawLineSpacingDelta !== 0) neutralizedLegacySpacingCount++

    const style = {
      ...page.style,
      fontScale: 1,
      titleScale: 1,
      tagScale: 1,
      lineSpacingDelta: 0,
      margins: {},
      legacyLineSpacingDelta: rawLineSpacingDelta,
      legacyFontScale: rawFontScale,
    }

    // 3. Annotate every music system with structural metrics & safe barline split indices
    let systemCount = 0
    const blocks = page.blocks.map((block) => {
      if (block.type !== 'system') {
        hasNonSystemBlocks = true
        return block
      }
      systemCount++
      const musicalCount = countMusicalItems(block.items)
      if (musicalCount > maxMusicalItemsInSystem) maxMusicalItemsInSystem = musicalCount

      for (const v of block.verses || []) {
        if (v.label) hasVerseLabels = true
      }
      for (const it of block.items || []) {
        if (it.chord) {
          hasChords = true
          break
        }
      }

      return {
        ...block,
        musicalCount,
        safeSplitIndices: findSafeSplitBarlines(block),
      }
    })

    if (systemCount > maxSystemsPerSlide) maxSystemsPerSlide = systemCount
    if (systemCount < minSystemsPerSlide) minSystemsPerSlide = systemCount

    return {
      meta,
      style,
      blocks,
      footnotes: page.footnotes || [],
    }
  })

  if (!Number.isFinite(minSystemsPerSlide)) minSystemsPerSlide = 0

  return {
    pages: normalizedPages,
    projectionSpec: {
      uniformScale: true,
      uniformCanvasRatio: 16 / 9,
      totalSlides: normalizedPages.length,
      maxSystemsPerSlide,
      minSystemsPerSlide,
      maxMusicalItemsInSystem,
      hasVerseLabels,
      hasChords,
      hasNonSystemBlocks,
      neutralizedLegacySpacingCount,
    },
  }
}

function countMusicalItems(items = []) {
  let count = 0
  for (const it of items) {
    if (it.kind === 'note' || it.kind === 'rest' || it.kind === 'dash') count++
  }
  return count
}

/**
 * Find all internal barline indices where splitting a system will NOT break
 * across any slur, beam group, hairpin, or volta bracket, and leaves at least
 * 4 musical items on both sides.
 */
function findSafeSplitBarlines(system) {
  const items = system.items || []
  const totalMusical = countMusicalItems(items)
  if (totalMusical < 8) return []

  const spans = [
    ...(system.slurs || []),
    ...(system.beamGroups || []),
    ...(system.hairpins || []),
    ...(system.voltas || []),
  ]

  const safeIndices = []
  let prefixMusical = 0
  for (let i = 0; i < items.length - 1; i++) {
    const it = items[i]
    if (it.kind === 'note' || it.kind === 'rest' || it.kind === 'dash') {
      prefixMusical++
      continue
    }
    if (it.kind !== 'barline') continue
    const rightMusical = totalMusical - prefixMusical
    if (prefixMusical < 4 || rightMusical < 4) continue

    let blocked = false
    for (const sp of spans) {
      if (sp.startIdx <= i && sp.endIdx > i) {
        blocked = true
        break
      }
    }
    if (!blocked) safeIndices.push(i)
  }

  return safeIndices
}

/**
 * Split a projection music system cleanly right after barline index `cutIdx` into two systems,
 * preserving verse labels on part 1 only and remapping all span indices & lyric slots on part 2.
 * @param {object} system
 * @param {number} cutIdx
 * @returns {[object, object]}
 */
export function splitProjectionSystem(system, cutIdx) {
  const items1 = system.items.slice(0, cutIdx + 1)
  const rawItems2 = system.items.slice(cutIdx + 1)
  const shift = cutIdx + 1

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
    lyricSlotCount: splitSlotCount,
    musicalCount: countMusicalItems(items1),
  }
  part1.safeSplitIndices = findSafeSplitBarlines(part1)

  const part2 = {
    ...system,
    items: items2,
    slurs: slurs2,
    beamGroups: beams2,
    hairpins: hairpins2,
    voltas: voltas2,
    verses: verses2,
    lyricSlotCount: Math.max(0, (system.lyricSlotCount || 0) - splitSlotCount),
    musicalCount: countMusicalItems(items2),
  }
  part2.safeSplitIndices = findSafeSplitBarlines(part2)

  return [part1, part2]
}

/**
 * Split projection DSL text into discrete slides by `*****...` markers
 * (automatically stripping immediately following `-----...` slide divider lines).
 */
function splitProjectionSlides(text) {
  const lines = text.split('\n')
  const slides = []
  let current = []

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (/^\*{5,}$/.test(trimmed)) {
      if (current.some((l) => l.trim() !== '')) {
        slides.push(current)
      }
      current = []
      if (i + 1 < lines.length && /^-{5,}$/.test(lines[i + 1].trim())) {
        i++
      }
      continue
    }
    current.push(lines[i])
  }

  if (current.some((l) => l.trim() !== '')) {
    slides.push(current)
  }
  return slides.length ? slides : [[]]
}

function createEmptyMeta() {
  return {
    titles: [],
    number: null, // { value, align: 'left' | 'right' }
    tags: [], // { text, align: 'left' | 'right' }
    keySignature: '',
    timeSignature: { beats: 4, beatValue: 4, raw: '' },
    tempoNote: '',
  }
}

function createEmptyStyle() {
  return {
    fontScale: 1,
    titleScale: 1,
    tagScale: 1,
    showChords: true,
    lineSpacingDelta: 0,
    margins: {},
    flags: {},
  }
}

/**
 * Parse a single projection slide of DSL lines.
 */
function parseProjectionSlide(lines, pageIndex, warnings) {
  const meta = createEmptyMeta()
  const style = createEmptyStyle()
  const blocks = []
  const footnotes = []

  let currentSystem = null
  let currentTimeSig = { beats: 4, beatValue: 4, raw: '4/4' }
  let seenMusic = false

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx]
    const s = rawLine.trim()
    if (!s) continue

    // Proofreader comment
    if (s.startsWith('#')) continue

    // Horizontal divider line inside a slide
    if (/^-{5,}$/.test(s)) {
      currentSystem = null
      blocks.push({ type: 'divider' })
      continue
    }

    // Key & time signature line: "1=Eb4/4", "1=G", "1=Bb4/4 3/4", "1=D 节奏自由"
    if (/^1\s*=/.test(s)) {
      const parsedKT = parseKeyTimeLine(s)
      if (!seenMusic && !meta.keySignature) {
        meta.keySignature = parsedKT.keySignature
        meta.timeSignature = parsedKT.timeSignature
        meta.tempoNote = parsedKT.tempoNote
      } else {
        currentSystem = null
        blocks.push({ type: 'keyChange', ...parsedKT })
      }
      if (parsedKT.timeSignature.beats) {
        currentTimeSig = parsedKT.timeSignature
      }
      continue
    }

    // Directive line: PREFIX: value (supports Q-:, Q!:, Space:, Margin:, W<4>:, C:, etc.)
    const dirMatch = s.match(/^([A-Za-z][A-Za-z0-9\-_!<>]*)\s*[:：]\s*(.*)$/)
    if (!dirMatch) {
      warnings.push({
        page: pageIndex,
        line: idx + 1,
        code: 'UNKNOWN_LINE',
        message: `Unrecognized line: ${s.slice(0, 60)}`,
      })
      continue
    }

    const prefix = dirMatch[1]
    const body = dirMatch[2]

    // Music line: Q:, Q-:, or projection-specific Q!:
    if (prefix === 'Q' || prefix === 'Q-' || prefix === 'Q!') {
      seenMusic = true
      const parsedQ = parseMusicLine(body, currentTimeSig, {
        compact: prefix === 'Q-' || prefix === 'Q!',
        pageIndex,
        lineNo: idx + 1,
        warnings,
      })
      for (const item of parsedQ.items) {
        if (item.timeChange) {
          const m = item.timeChange.match(/^(\d+)\s*\/\s*(\d+)$/)
          if (m) {
            currentTimeSig = {
              beats: parseInt(m[1], 10),
              beatValue: parseInt(m[2], 10),
              raw: `${m[1]}/${m[2]}`,
            }
          }
        }
      }
      currentSystem = {
        type: 'system',
        compact: prefix === 'Q-',
        ...parsedQ,
        verses: [],
      }
      blocks.push(currentSystem)
      continue
    }

    // Lyric line: C: (primary in projection) or C1:, C2:, C1-3: (fallback support)
    if (prefix === 'C' || /^C\d+(?:-\d+)?$/.test(prefix)) {
      const verse = parseLyricLine(prefix, body)
      if (currentSystem) {
        alignVerseToSystem(verse, currentSystem, warnings, pageIndex, idx + 1)
        currentSystem.verses.push(verse)
      } else {
        blocks.push({ type: 'text', text: body, align: 'left' })
      }
      continue
    }

    // Indented text line: W<4>: ...
    const wIndentMatch = prefix.match(/^W<(\d+)>$/)
    if (wIndentMatch) {
      currentSystem = null
      blocks.push({
        type: 'text',
        text: body.trim(),
        align: 'left',
        indentChars: parseInt(wIndentMatch[1], 10),
      })
      continue
    }

    // Metadata & slide layout directives
    switch (prefix) {
      case 'T':
        if (!seenMusic) {
          meta.titles.push(body.trim())
        } else {
          if (meta.titles.length === 1 && blocks.length === 0) {
            meta.titles.push(body.trim())
          } else {
            currentSystem = null
            blocks.push({ type: 'subtitle', text: body.trim() })
          }
        }
        break
      case 'XL':
        meta.number = { value: body.trim(), align: 'left' }
        break
      case 'XR':
        meta.number = { value: body.trim(), align: 'right' }
        break
      case 'TL':
        meta.tags.push({ text: body.trim(), align: 'left' })
        break
      case 'TR':
        meta.tags.push({ text: body.trim(), align: 'right' })
        break
      case 'W':
        currentSystem = null
        blocks.push({ type: 'text', text: body.trim(), align: 'left' })
        break
      case 'BL':
      case 'BC': {
        const val = body.trim()
        footnotes.push({
          align: prefix === 'BC' ? 'center' : 'left',
          isDivider: val === '-',
          text: val === '-' ? '' : val,
        })
        break
      }
      case 'FontSize':
        parseFontSizeDirective(body, style)
        break
      case 'Space':
        parseSpaceDirective(body, style)
        break
      case 'Margin':
        parseMarginDirective(body, style)
        break
      case 'Off':
        if (/\bhx\b/i.test(body)) style.showChords = false
        for (const tok of body.split(/[;\s,]+/).filter(Boolean)) {
          style.flags[tok] = false
        }
        break
      case 'On':
        if (/\bhx\b/i.test(body)) style.showChords = true
        for (const tok of body.split(/[;\s,]+/).filter(Boolean)) {
          style.flags[tok] = true
        }
        break
      default:
        warnings.push({
          page: pageIndex,
          line: idx + 1,
          code: 'UNKNOWN_DIRECTIVE',
          message: `Unknown directive ${prefix}: ${body.slice(0, 40)}`,
        })
    }
  }

  return {
    meta,
    style,
    blocks,
    footnotes,
  }
}

function parseKeyTimeLine(s) {
  const rest = s.replace(/^1\s*=\s*/, '').trim()
  const keyMatch = rest.match(/^([A-G][#b♯♭]?)(.*)$/)
  if (!keyMatch) {
    return {
      keySignature: rest,
      timeSignature: { beats: 4, beatValue: 4, raw: '' },
      tempoNote: '',
    }
  }
  const keySignature = normalizeNoteName(keyMatch[1]) || keyMatch[1]
  const tail = keyMatch[2].trim()

  const timeMatches = tail.match(/(\d+)\s*\/\s*(\d+)/g)
  let timeSignature = { beats: 4, beatValue: 4, raw: '' }
  let tempoNote = tail

  if (timeMatches && timeMatches.length > 0) {
    const [b, v] = timeMatches[0].split('/').map((n) => parseInt(n.trim(), 10))
    timeSignature = {
      beats: b,
      beatValue: v,
      raw: timeMatches.join(' '),
    }
    tempoNote = tail.replace(/(\d+)\s*\/\s*(\d+)/g, '').trim()
  }

  return { keySignature, timeSignature, tempoNote }
}

function parseFontSizeDirective(body, style) {
  for (const part of body.split(';')) {
    const m = part.trim().match(/^([a-zA-Z]+)\s*=\s*(\d+(?:\.\d+)?)%?$/)
    if (!m) continue
    const k = m[1].toLowerCase()
    const pct = parseFloat(m[2]) / 100
    if (k === 'all') style.fontScale = pct
    else if (k === 't') style.titleScale = pct
    else if (k === 'tl' || k === 'tr') style.tagScale = pct
  }
}

function parseSpaceDirective(body, style) {
  for (const part of body.split(';')) {
    const m = part.trim().match(/^qu\s*=\s*(-?\d+(?:\.\d+)?)$/)
    if (m) style.lineSpacingDelta = parseFloat(m[1])
  }
}

function parseMarginDirective(body, style) {
  for (const part of body.split(';')) {
    const m = part.trim().match(/^([a-zA-Z]+)\s*=\s*(-?\d+(?:\.\d+)?)$/)
    if (m) style.margins[m[1].toLowerCase()] = parseFloat(m[2])
  }
}

/* ==========================================================================
 * Music Line (`Q:` / `Q-:` / `Q!:`) Lexer & Parser
 * ========================================================================== */

function parseMusicLine(body, timeSig, ctx) {
  const items = []
  const slurs = []
  const hairpins = []
  const voltas = []

  const slurStack = []
  const voltaStack = []
  let activeHairpin = null

  let pendingAccidental = null
  let pendingQuoteMeta = []
  let inAccompaniment = false
  let pendingParenLeft = false
  let lyricSlotCount = 0

  let i = 0
  const len = body.length

  const lastMusicalItem = () => {
    for (let k = items.length - 1; k >= 0; k--) {
      if (items[k].kind === 'note' || items[k].kind === 'rest' || items[k].kind === 'dash') {
        return items[k]
      }
    }
    return null
  }

  const lastAnyItem = () => (items.length ? items[items.length - 1] : null)

  const attachQuoteToItem = (target, q) => {
    if (!target) {
      pendingQuoteMeta.push(q)
      return
    }
    switch (q.type) {
      case 'chord':
        if (q.value) {
          target.chord = q.value
          target.chordLift = Math.max(target.chordLift || 0, q.lift || 0)
        }
        break
      case 'grace':
        target.grace = q.value
        break
      case 'timeChange':
        target.timeChange = q.value
        break
      case 'speed':
        target.speedMarks = target.speedMarks || []
        target.speedMarks.push({ text: q.value, lift: q.lift || 0 })
        break
      case 'dynamic':
        target.dynamicMarks = target.dynamicMarks || []
        target.dynamicMarks.push({ text: q.value, lift: q.lift || 0 })
        break
      case 'repeatCount':
        target.repeatInfo = q.value ? `×${q.value}` : ''
        break
      case 'repeatText':
        target.repeatText = { text: q.value, lift: q.lift || 0 }
        break
      case 'text':
        if (q.value) {
          target.textMarks = target.textMarks || []
          target.textMarks.push({ text: q.value, lift: q.lift || 0 })
        }
        break
    }
  }

  const flushPendingQuotes = (target) => {
    if (!pendingQuoteMeta.length) return
    const queued = pendingQuoteMeta
    pendingQuoteMeta = []
    for (const q of queued) {
      attachQuoteToItem(target, q)
    }
  }

  while (i < len) {
    const ch = body[i]

    if (ch === ' ' || ch === '\t') {
      i++
      continue
    }

    if (ch === '"') {
      const endQ = body.indexOf('"', i + 1)
      if (endQ === -1) {
        i++
        continue
      }
      const rawQuote = body.slice(i + 1, endQ)
      i = endQ + 1
      const q = parseQuoteTag(rawQuote)
      if (!q) continue

      if (
        voltaStack.length > 0 &&
        voltaStack[voltaStack.length - 1].label === null &&
        voltaStack[voltaStack.length - 1].startIdx === items.length
      ) {
        voltaStack[voltaStack.length - 1].label = q.raw || q.value
        continue
      }

      if (q.type === 'timeChange') {
        pendingQuoteMeta.push(q)
        continue
      }

      if (q.type === 'repeatCount' || q.type === 'repeatText') {
        attachQuoteToItem(lastAnyItem(), q)
        continue
      }

      const prev = lastAnyItem()
      if (!prev || prev.kind === 'barline') {
        pendingQuoteMeta.push(q)
      } else {
        attachQuoteToItem(prev, q)
      }
      continue
    }

    if (ch === '{') {
      if (body.slice(i, i + 3).toLowerCase() === '{bz') {
        inAccompaniment = true
        i += 3
        continue
      }
      i++
      continue
    }
    if (ch === '}') {
      inAccompaniment = false
      i++
      continue
    }

    if (ch === '[') {
      i++
      let lift = 0
      while (i < len && body[i] === '+') {
        lift++
        i++
      }
      voltaStack.push({
        label: null,
        lift,
        startIdx: items.length,
      })
      continue
    }

    if (ch === ']') {
      i++
      if (i < len && body[i] === '/') {
        i++
      }
      const v = voltaStack.pop()
      if (v) {
        voltas.push({
          label: v.label || '',
          lift: v.lift,
          startIdx: v.startIdx,
          endIdx: Math.max(v.startIdx, items.length - 1),
        })
      }
      continue
    }

    if (ch === '(') {
      i++
      let isTriplet = false
      if (i < len && body[i] === 'y') {
        isTriplet = true
        i++
      }
      slurStack.push({
        startIdx: items.length,
        isTriplet,
        depth: slurStack.length,
      })
      continue
    }

    if (ch === ')') {
      i++
      const sOpen = slurStack.pop()
      let trailingBeams = 0
      while (i < len && body[i] === '/') {
        trailingBeams++
        i++
      }
      if (sOpen) {
        const endIdx = items.length - 1
        if (trailingBeams > 0) {
          for (let k = sOpen.startIdx; k <= endIdx; k++) {
            if ((items[k].kind === 'note' || items[k].kind === 'rest') && items[k].beams === 0) {
              items[k].beams = trailingBeams
            }
          }
        }
        if (endIdx >= sOpen.startIdx) {
          slurs.push({
            startIdx: sOpen.startIdx,
            endIdx,
            isTriplet: sOpen.isTriplet,
            depth: sOpen.depth,
          })
        }
      }
      continue
    }

    if (ch === ':' && body[i + 1] === '|') {
      let end = i + 2
      while (end < len && body[end] === '|') end++
      const token = { kind: 'barline', style: 'repeatEnd', raw: body.slice(i, end) }
      items.push(token)
      i = end
      continue
    }
    if (ch === '|') {
      let end = i
      while (end < len && body[end] === '|') end++
      let style = 'single'
      if (end < len && body[end] === ':') {
        style = 'repeatStart'
        end++
      } else {
        const count = end - i
        if (count >= 3) style = 'final'
        else if (count === 2) style = 'double'
      }
      const token = { kind: 'barline', style, raw: body.slice(i, end) }
      items.push(token)
      i = end
      continue
    }

    if (ch === '<' || ch === '>') {
      const type = ch === '<' ? 'cresc' : 'dim'
      i++
      let lift = 0
      while (i < len && body[i] === '+') {
        lift++
        i++
      }
      if (activeHairpin) {
        hairpins.push({
          ...activeHairpin,
          endIdx: Math.max(activeHairpin.startIdx, items.length - 1),
        })
      }
      activeHairpin = {
        type,
        lift,
        startIdx: Math.max(0, items.length - 1),
      }
      continue
    }
    if (ch === '!') {
      i++
      if (activeHairpin) {
        hairpins.push({
          ...activeHairpin,
          endIdx: Math.max(activeHairpin.startIdx, items.length - 1),
        })
        activeHairpin = null
      }
      continue
    }

    if (ch === '&') {
      if (body.slice(i, i + 4) === '&zkh') {
        pendingParenLeft = true
        i += 4
        continue
      }
      if (body.slice(i, i + 4) === '&ykh') {
        const prev = lastMusicalItem()
        if (prev) prev.parenRight = true
        i += 4
        continue
      }
      if (body.slice(i, i + 3) === '&yc') {
        const prev = lastMusicalItem()
        if (prev) prev.fermata = true
        i += 3
        continue
      }
      if (body.slice(i, i + 3) === '&zy') {
        const prev = lastMusicalItem()
        if (prev) prev.accent = true
        i += 3
        continue
      }
      if (body[i + 1] === '+') {
        i++
        let lift = 0
        while (i < len && body[i] === '+') {
          lift++
          i++
        }
        const prev = lastMusicalItem()
        if (prev) prev.accentLift = (prev.accentLift || 0) + lift
        continue
      }
      i++
      continue
    }

    if (ch === '^' || ch === '「') {
      const prev = lastMusicalItem()
      if (prev) prev.beamBreak = true
      i++
      continue
    }

    if (ch === '~') {
      const prev = lastMusicalItem()
      if (prev) prev.beamJoin = true
      i++
      continue
    }

    // Legacy manual horizontal spacer (`9`) is ignored in projection mode:
    // our song-level vector layout auto-spaces and justifies every system cleanly,
    // avoiding crushed font sizes on songs with dense `999` padding hacks.
    if (ch === '9') {
      i++
      continue
    }

    if (ch === '@') {
      const prev = lastAnyItem()
      if (prev && prev.kind === 'dash') {
        prev.isAccompaniment = true
      }
      i++
      continue
    }

    if (ch === '-') {
      const dash = {
        kind: 'dash',
        isAccompaniment: inAccompaniment,
        chord: null,
        chordLift: 0,
        fermata: false,
        accent: false,
        accentLift: 0,
        speedMarks: [],
        dynamicMarks: [],
        textMarks: [],
      }
      flushPendingQuotes(dash)
      items.push(dash)
      i++
      continue
    }

    if (ch === 'g' || ch === 'd') {
      const prev = lastMusicalItem()
      if (prev && prev.kind === 'note') {
        prev.octave += ch === 'g' ? 1 : -1
      }
      i++
      continue
    }

    if (ch === '/') {
      const prev = lastMusicalItem()
      if (prev && (prev.kind === 'note' || prev.kind === 'rest')) {
        prev.beams += 1
      }
      i++
      continue
    }

    if (ch === '.') {
      const prev = lastMusicalItem()
      if (prev && (prev.kind === 'note' || prev.kind === 'rest')) {
        prev.dots += 1
      }
      i++
      continue
    }

    if (ch === '#' || ch === '♯' || ch === '♭' || ch === '♮') {
      const acc = ch === '#' || ch === '♯' ? '#' : ch === '♭' ? 'b' : 'n'
      const prev = lastAnyItem()
      const nextCh = body[i + 1]
      const isPrefix =
        nextCh >= '1' &&
        nextCh <= '7' &&
        (!prev ||
          prev.kind === 'barline' ||
          prev.kind === 'dash' ||
          prev.kind === 'spacer' ||
          body[i - 1] === ' ' ||
          body[i - 1] === '9' ||
          body[i - 1] === '(' ||
          body[i - 1] === '|' ||
          body[i - 1] === '/')
      if (isPrefix) {
        pendingAccidental = acc
      } else if (prev && prev.kind === 'note' && !prev.accidental) {
        prev.accidental = acc
      } else if (nextCh >= '1' && nextCh <= '7') {
        pendingAccidental = acc
      } else if (prev && prev.kind === 'note') {
        prev.accidental = acc
      }
      i++
      continue
    }

    if (ch === 'b') {
      const prev = lastMusicalItem()
      if (prev && prev.kind === 'note') {
        prev.accidental = 'b'
      }
      i++
      continue
    }

    if (ch === '0') {
      const rest = {
        kind: 'rest',
        beams: 0,
        dots: 0,
        beamBreak: false,
        beamJoin: false,
        fermata: false,
        accent: false,
        accentLift: 0,
        chord: null,
        chordLift: 0,
        speedMarks: [],
        dynamicMarks: [],
        textMarks: [],
        timeChange: null,
        isAccompaniment: inAccompaniment,
      }
      flushPendingQuotes(rest)
      items.push(rest)
      i++
      continue
    }

    if (ch >= '1' && ch <= '8') {
      const degree = parseInt(ch, 10)
      const note = {
        kind: 'note',
        degree,
        isOptional: degree === 8,
        octave: 0,
        accidental: pendingAccidental,
        beams: 0,
        dots: 0,
        beamBreak: false,
        beamJoin: false,
        fermata: false,
        accent: false,
        accentLift: 0,
        chord: null,
        chordLift: 0,
        grace: null,
        speedMarks: [],
        dynamicMarks: [],
        textMarks: [],
        timeChange: null,
        isAccompaniment: inAccompaniment,
        parenLeft: pendingParenLeft,
        parenRight: false,
        slotIndex: lyricSlotCount++,
      }
      pendingAccidental = null
      pendingParenLeft = false
      flushPendingQuotes(note)
      items.push(note)
      i++
      continue
    }

    if (ch === '+') {
      i++
      continue
    }

    ctx.warnings.push({
      page: ctx.pageIndex,
      line: ctx.lineNo,
      code: 'UNKNOWN_Q_CHAR',
      message: `Unexpected char ${JSON.stringify(ch)} in Q line at col ${i + 1}`,
    })
    i++
  }

  if (activeHairpin) {
    hairpins.push({
      ...activeHairpin,
      endIdx: Math.max(activeHairpin.startIdx, items.length - 1),
    })
  }
  while (voltaStack.length) {
    const v = voltaStack.pop()
    voltas.push({
      label: v.label || '',
      lift: v.lift,
      startIdx: v.startIdx,
      endIdx: Math.max(v.startIdx, items.length - 1),
    })
  }
  while (slurStack.length) {
    const sOpen = slurStack.pop()
    if (items.length - 1 >= sOpen.startIdx) {
      slurs.push({
        startIdx: sOpen.startIdx,
        endIdx: items.length - 1,
        isTriplet: sOpen.isTriplet,
        depth: sOpen.depth,
      })
    }
  }

  const beamGroups = computeBeamGroups(items, timeSig)

  return {
    items,
    slurs,
    hairpins,
    voltas,
    beamGroups,
    lyricSlotCount,
  }
}

function parseQuoteTag(raw) {
  const s = raw.trim()
  if (!s) return null

  const colonIdx = s.indexOf(':')
  if (colonIdx !== -1) {
    const keyPart = s.slice(0, colonIdx).trim()
    const valPart = s.slice(colonIdx + 1).trim()

    const liftMatch = keyPart.match(/^([a-zA-Z]*)(\++\d*|\d*)$/)
    let tagName = keyPart.toLowerCase()
    let lift = 0
    if (liftMatch) {
      tagName = liftMatch[1].toLowerCase()
      const mod = liftMatch[2]
      if (mod) {
        const numM = mod.match(/^\+(\d+)$/)
        if (numM) lift = parseInt(numM[1], 10)
        else lift = (mod.match(/\+/g) || []).length
      }
    }

    if (tagName === 'hx') return { type: 'chord', value: valPart, lift, raw: s }
    if (tagName === 'yy') return { type: 'grace', value: valPart, lift, raw: s }
    if (tagName === 'p') return { type: 'timeChange', value: valPart, lift, raw: s }
    if (tagName === 'sd') return { type: 'speed', value: valPart, lift, raw: s }
    if (tagName === 'ld') return { type: 'dynamic', value: valPart, lift, raw: s }
    if (tagName === 'ffcs') return { type: 'repeatCount', value: valPart, lift, raw: s }
    if (tagName === 'ffs') return { type: 'repeatText', value: valPart, lift, raw: s }
    if (tagName === '') return { type: 'text', value: valPart, lift, raw: s }
    return { type: 'text', value: s, lift, raw: s }
  }

  return { type: 'text', value: s, lift: 0, raw: s }
}

function computeBeamGroups(items, timeSig) {
  const isCompound = timeSig && timeSig.beatValue === 8 && timeSig.beats % 3 === 0
  const beatUnit = isCompound ? 1.5 : 1.0

  const itemDuration = (it) => {
    if (it.kind === 'dash') return 1.0
    if (it.kind !== 'note' && it.kind !== 'rest') return 0
    let d = 1.0 / Math.pow(2, it.beams || 0)
    if (it.dots === 1) d *= 1.5
    else if (it.dots === 2) d *= 1.75
    return d
  }

  const breakAfter = new Array(items.length).fill(false)
  let beatAccum = 0

  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.kind === 'barline') {
      beatAccum = 0
      breakAfter[i] = true
      continue
    }
    if (it.kind === 'spacer') continue

    const dur = itemDuration(it)
    beatAccum += dur

    if (it.beamBreak) {
      breakAfter[i] = true
      beatAccum = 0
      continue
    }

    if (it.beamJoin) {
      breakAfter[i] = false
      continue
    }

    const mod = beatAccum % beatUnit
    if (mod < 0.001 || Math.abs(mod - beatUnit) < 0.001) {
      breakAfter[i] = true
    }
  }

  const groups = []
  for (let level = 1; level <= 3; level++) {
    let start = -1
    let lastInGroup = -1
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      if (it.kind === 'spacer') continue
      const hasBeam = (it.kind === 'note' || it.kind === 'rest') && (it.beams || 0) >= level
      if (hasBeam) {
        if (start === -1) start = i
        lastInGroup = i
        if (breakAfter[i]) {
          groups.push({ level, startIdx: start, endIdx: lastInGroup })
          start = -1
          lastInGroup = -1
        }
      } else if (start !== -1) {
        groups.push({ level, startIdx: start, endIdx: lastInGroup })
        start = -1
        lastInGroup = -1
      }
    }
    if (start !== -1) {
      groups.push({ level, startIdx: start, endIdx: lastInGroup })
    }
  }

  return groups
}

/* ==========================================================================
 * Lyric Line (`C:` / `C1:`...) Lexer & Alignment
 * ========================================================================== */

function parseLyricLine(prefix, body) {
  let text = body.trim()
  let label = ''
  let indentPct = 0

  const angleMatch = text.match(/^<([^>]*)>\s*/)
  if (angleMatch) {
    const rawTag = angleMatch[1]
    const pctMatch = rawTag.match(/^(.*?)%(\d+)$/)
    if (pctMatch) {
      label = pctMatch[1].trim()
      indentPct = parseInt(pctMatch[2], 10)
    } else {
      label = rawTag.trim()
    }
    text = text.slice(angleMatch[0].length)
  }

  const cells = tokenizeLyricCells(text)

  return {
    prefix,
    label,
    indentPct,
    raw: body,
    cells,
    slotOffset: 0,
  }
}

function tokenizeLyricCells(text) {
  const cells = []
  let pendingOpen = ''
  let i = 0
  const len = text.length

  while (i < len) {
    const ch = text[i]

    if (ch === ' ' || ch === '\t' || ch === '\u3000') {
      i++
      continue
    }

    if (ch === '/') {
      cells.push({
        text: '',
        prefixPunct: '',
        suffixPunct: '',
        isSkip: true,
        isChant: false,
      })
      i++
      continue
    }

    if (ch === '{') {
      const endBrace = text.indexOf('}', i + 1)
      if (endBrace !== -1) {
        const inner = text.slice(i + 1, endBrace)
        const cleaned = inner.replace(/\/+/g, '')
        cells.push({
          text: cleaned,
          prefixPunct: pendingOpen,
          suffixPunct: '',
          isSkip: false,
          isChant: true,
        })
        pendingOpen = ''
        i = endBrace + 1
        continue
      }
    }

    if (OPEN_PUNCT.has(ch)) {
      pendingOpen += ch
      i++
      continue
    }

    if (CLOSE_PUNCT.has(ch)) {
      if (cells.length > 0) {
        let target = cells[cells.length - 1]
        for (let k = cells.length - 1; k >= 0; k--) {
          if (!cells[k].isSkip) {
            target = cells[k]
            break
          }
        }
        target.suffixPunct += ch
      } else {
        pendingOpen += ch
      }
      i++
      continue
    }

    if (/[A-Za-z0-9]/.test(ch)) {
      let end = i + 1
      while (end < len && /[A-Za-z0-9'\-]/.test(text[end])) end++
      cells.push({
        text: text.slice(i, end),
        prefixPunct: pendingOpen,
        suffixPunct: '',
        isSkip: false,
        isChant: false,
      })
      pendingOpen = ''
      i = end
      continue
    }

    cells.push({
      text: ch,
      prefixPunct: pendingOpen,
      suffixPunct: '',
      isSkip: false,
      isChant: false,
    })
    pendingOpen = ''
    i++
  }

  if (pendingOpen && cells.length > 0) {
    cells[cells.length - 1].suffixPunct += pendingOpen
  }

  return cells
}

function alignVerseToSystem(verse, system, warnings, pageIndex, lineNo) {
  const slots = system.lyricSlotCount
  const cellCount = verse.cells.length

  const plainText = verse.cells.map((c) => c.text).join('')
  if (plainText === '阿们' && slots > 2 && cellCount === 2) {
    const finalBarIdx = system.items.findIndex((it) => it.kind === 'barline' && it.style === 'final')
    if (finalBarIdx !== -1) {
      const amenNote = system.items.find((it, idx) => idx > finalBarIdx && it.kind === 'note')
      if (amenNote) {
        verse.slotOffset = amenNote.slotIndex
        return
      }
    }
  }

  if (cellCount > slots && slots > 0) {
    while (verse.cells.length > slots && verse.cells[verse.cells.length - 1].isSkip) {
      verse.cells.pop()
    }
    if (verse.cells.length > slots) {
      warnings.push({
        page: pageIndex,
        line: lineNo,
        code: 'LYRIC_OVERFLOW',
        message: `Lyric cells (${verse.cells.length}) > note slots (${slots}): ${verse.raw.slice(0, 40)}`,
      })
    }
  }
}
