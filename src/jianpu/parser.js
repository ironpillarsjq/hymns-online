/**
 * Jianpu DSL Parser for pu.db hymn scores.
 * Pure ES module with zero DOM dependencies — runs both in browser and Node/tests.
 *
 * Pipeline: DSL text -> ScoreIR
 * See src/jianpu/DSL_SPEC.md for full grammar documentation.
 */

import { normalizeNoteName } from './transpose.js'

const CLOSE_PUNCT = new Set(Array.from('，。、；：！？,.;:!?"\'”’）》」】)~…—·-'))
const OPEN_PUNCT = new Set(Array.from('（“‘《「【('))

/**
 * Parse a full Jianpu DSL string into a structured ScoreIR.
 * @param {string} dslText
 * @param {{ id?: number|string }} [options]
 * @returns {object} ScoreIR
 */
export function parseScore(dslText, options = {}) {
  const normalized = String(dslText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const rawPages = splitPages(normalized)
  const warnings = []

  const pages = rawPages.map((pageLines, pageIndex) =>
    parsePage(pageLines, pageIndex, warnings)
  )

  const firstMeta = pages[0]?.meta || createEmptyMeta()

  return {
    id: options.id ?? null,
    meta: firstMeta,
    pages,
    warnings,
  }
}

/**
 * Split raw DSL lines into pages by projection page-break lines (`****...`).
 */
function splitPages(text) {
  const lines = text.split('\n')
  const pages = []
  let current = []

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (/^\*{5,}$/.test(trimmed)) {
      if (current.some((l) => l.trim() !== '')) {
        pages.push(current)
      }
      current = []
      // Skip immediately following "----..." separator after "****..."
      if (i + 1 < lines.length && /^-{5,}$/.test(lines[i + 1].trim())) {
        i++
      }
      continue
    }
    current.push(lines[i])
  }

  if (current.some((l) => l.trim() !== '')) {
    pages.push(current)
  }
  return pages.length ? pages : [[]]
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
 * Parse a single page of DSL lines.
 */
function parsePage(lines, pageIndex, warnings) {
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

    // Horizontal divider line inside a page (e.g. "------------------------------")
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
        // Mid-piece key/time change
        currentSystem = null
        blocks.push({ type: 'keyChange', ...parsedKT })
      }
      if (parsedKT.timeSignature.beats) {
        currentTimeSig = parsedKT.timeSignature
      }
      continue
    }

    // Directive line: PREFIX: value (supports Q-:, Q!:, W<4>:, C1-3:, and full-width colons)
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

    // Music line: Q:, Q-:, or Q!:
    if (prefix === 'Q' || prefix === 'Q-' || prefix === 'Q!') {
      seenMusic = true
      const parsedQ = parseMusicLine(body, currentTimeSig, {
        compact: prefix === 'Q-' || prefix === 'Q!',
        pageIndex,
        lineNo: idx + 1,
        warnings,
      })
      // Propagate mid-line time signature changes to following lines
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

    // Lyric line: C:, C1:, C2:, C1-3:, etc.
    if (prefix === 'C' || /^C\d+(?:-\d+)?$/.test(prefix)) {
      const verse = parseLyricLine(prefix, body)
      if (currentSystem) {
        alignVerseToSystem(verse, currentSystem, warnings, pageIndex, idx + 1)
        currentSystem.verses.push(verse)
      } else {
        // Orphan lyric line -> render as text block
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

    // Metadata & layout directives
    switch (prefix) {
      case 'T':
        if (!seenMusic) {
          meta.titles.push(body.trim())
        } else {
          // Subtitle after 1=... or mid-song section title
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

  // Extract one or more time signatures like "4/4" or "4/4 3/4"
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
 * Music Line (`Q:` / `Q-:`) Lexer & Parser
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

    // Whitespace
    if (ch === ' ' || ch === '\t') {
      i++
      continue
    }

    // Quoted annotation: "..."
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

      // If inside volta header right after `[+++`
      if (
        voltaStack.length > 0 &&
        voltaStack[voltaStack.length - 1].label === null &&
        voltaStack[voltaStack.length - 1].startIdx === items.length
      ) {
        voltaStack[voltaStack.length - 1].label = q.raw || q.value
        continue
      }

      // Time signature change `"p:4/4"` applies to the upcoming note / current barline
      if (q.type === 'timeChange') {
        pendingQuoteMeta.push(q)
        continue
      }

      // Repeat count/text attaches to previous barline or current item
      if (q.type === 'repeatCount' || q.type === 'repeatText') {
        attachQuoteToItem(lastAnyItem(), q)
        continue
      }

      // Leading quote at start of line or right after barline attaches forward if no note yet
      const prev = lastAnyItem()
      if (!prev || prev.kind === 'barline') {
        pendingQuoteMeta.push(q)
      } else {
        attachQuoteToItem(prev, q)
      }
      continue
    }

    // Accompaniment block: {bz...}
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

    // Volta bracket start: [ or [+++"1."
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

    // Volta bracket end: ] (optionally followed by stray `/`)
    if (ch === ']') {
      i++
      if (i < len && body[i] === '/') {
        // Optional volta closing hint `]/`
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

    // Slur / Tie / Triplet start: `(` or `(y`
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

    // Slur / Tie / Triplet end: `)`
    if (ch === ')') {
      i++
      const sOpen = slurStack.pop()
      // Check if `)` is followed immediately by `/` (shared beam shorthand like `(7/ 6)/`)
      let trailingBeams = 0
      while (i < len && body[i] === '/') {
        trailingBeams++
        i++
      }
      if (sOpen) {
        const endIdx = items.length - 1
        if (trailingBeams > 0) {
          // Apply trailing beam to any note inside the slur that had 0 beams (e.g. `(7/ 6)/` -> `6` gets 1 beam)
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

    // Barlines: |:, :|, :||, |||, ||, |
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

    // Hairpins: `<` (crescendo), `>` (decrescendo), `!` (end hairpin)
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

    // & tags: &yc, &zy, &+, &++, &zkh, &ykh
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
      // Skip any unrecognized &... gracefully
      i++
      continue
    }

    // Beam break `^` or full-width `「`
    if (ch === '^' || ch === '「') {
      const prev = lastMusicalItem()
      if (prev) prev.beamBreak = true
      i++
      continue
    }

    // Beam join `~`
    if (ch === '~') {
      const prev = lastMusicalItem()
      if (prev) prev.beamJoin = true
      i++
      continue
    }

    // Spacer `9`
    if (ch === '9') {
      items.push({ kind: 'spacer' })
      i++
      continue
    }

    // Accompaniment non-lyric dash placeholder `-@` or standalone `@`
    if (ch === '@') {
      const prev = lastAnyItem()
      if (prev && prev.kind === 'dash') {
        prev.isAccompaniment = true
      }
      i++
      continue
    }

    // Dash `-` (sustain beat)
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

    // Postfix modifiers attached to the immediately preceding note/rest
    // Octave `g` / `d`
    if (ch === 'g' || ch === 'd') {
      const prev = lastMusicalItem()
      if (prev && prev.kind === 'note') {
        prev.octave += ch === 'g' ? 1 : -1
      }
      i++
      continue
    }

    // Beams `/`
    if (ch === '/') {
      const prev = lastMusicalItem()
      if (prev && (prev.kind === 'note' || prev.kind === 'rest')) {
        prev.beams += 1
      }
      i++
      continue
    }

    // Augmentation dot `.`
    if (ch === '.') {
      const prev = lastMusicalItem()
      if (prev && (prev.kind === 'note' || prev.kind === 'rest')) {
        prev.dots += 1
      }
      i++
      continue
    }

    // Accidentals: `#`, `♯`, `♭`, `♮`, and postfix `b`
    if (ch === '#' || ch === '♯' || ch === '♭' || ch === '♮') {
      const acc = ch === '#' || ch === '♯' ? '#' : ch === '♭' ? 'b' : 'n'
      // Decide whether prefix (next char is 1-7) or postfix (attaches to previous note)
      const prev = lastAnyItem()
      const nextCh = body[i + 1]
      const isPrefix =
        nextCh >= '1' &&
        nextCh <= '7' &&
        (!prev || prev.kind === 'barline' || prev.kind === 'dash' || prev.kind === 'spacer' || body[i - 1] === ' ' || body[i - 1] === '(' || body[i - 1] === '|' || body[i - 1] === '/')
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

    // Rest `0`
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

    // Notes `1`-`7` and optional/ghost note `8`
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

    // Stray '+' outside quotes/brackets/hairpins
    if (ch === '+') {
      i++
      continue
    }

    // Any remaining unknown char -> log warning and skip safely
    ctx.warnings.push({
      page: ctx.pageIndex,
      line: ctx.lineNo,
      code: 'UNKNOWN_Q_CHAR',
      message: `Unexpected char ${JSON.stringify(ch)} in Q line at col ${i + 1}`,
    })
    i++
  }

  // Close unclosed hairpin / volta / slur safely at line end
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

  // Compute beam groups from rhythmic durations + explicit `^` (break) & `~` (join)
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

/**
 * Parse a quoted annotation tag inside a Q: line.
 */
function parseQuoteTag(raw) {
  const s = raw.trim()
  if (!s) return null

  // Key:value tags
  const colonIdx = s.indexOf(':')
  if (colonIdx !== -1) {
    const keyPart = s.slice(0, colonIdx).trim()
    const valPart = s.slice(colonIdx + 1).trim()

    // Extract optional lift like `sd+3`, `ld++`, `hx+`, `+3`, `+++`, `ffs+9`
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

  // Raw quoted label without colon: e.g. "(副歌)", "1.", "2.", "快活", "rit."
  return { type: 'text', value: s, lift: 0, raw: s }
}

/**
 * Compute continuous beam spans (underline levels 1..3) respecting barlines,
 * beat boundaries, explicit `^` breaks, and explicit `~` joins.
 * Returns array of { level: 1|2|3, startIdx, endIdx }.
 */
function computeBeamGroups(items, timeSig) {
  const isCompound = timeSig && timeSig.beatValue === 8 && timeSig.beats % 3 === 0
  const beatUnit = isCompound ? 1.5 : 1.0 // in quarter-note beats

  const itemDuration = (it) => {
    if (it.kind === 'dash') return 1.0
    if (it.kind !== 'note' && it.kind !== 'rest') return 0
    let d = 1.0 / Math.pow(2, it.beams || 0)
    if (it.dots === 1) d *= 1.5
    else if (it.dots === 2) d *= 1.75
    return d
  }

  // First determine break-after flags between adjacent beamed items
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

    // Break beam cleanly at beat boundary (with small epsilon for float precision)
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
      if (it.kind === 'spacer') {
        // Spacer does not break an active beam if next item continues
        continue
      }
      const hasBeam = (it.kind === 'note' || it.kind === 'rest') && (it.beams || 0) >= level
      if (hasBeam) {
        if (start === -1) start = i
        lastInGroup = i
        if (breakAfter[i]) {
          groups.push({ level, startIdx: start, endIdx: lastInGroup })
          start = -1
          lastInGroup = -1
        }
      } else {
        if (start !== -1) {
          groups.push({ level, startIdx: start, endIdx: lastInGroup })
          start = -1
          lastInGroup = -1
        }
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

  // Leading verse marker like <1.>, <1-3.>, <1.%40>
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
    slotOffset: 0, // non-zero if aligned to trailing "Amen" bar
  }
}

/**
 * Tokenize lyric text into slot-aligned cells.
 * Rules:
 * - `{...}` -> single chant cell (multi-syllable on one sustained note)
 * - `/`     -> empty skip cell (one note sustained from previous syllable)
 * - Opening punctuation attaches to the next syllable
 * - Closing punctuation attaches to the previous syllable
 * - Consecutive ASCII word characters form one syllable cell
 */
function tokenizeLyricCells(text) {
  const cells = []
  let pendingOpen = ''
  let i = 0
  const len = text.length

  while (i < len) {
    const ch = text[i]

    // Skip spaces (full-width or ASCII)
    if (ch === ' ' || ch === '\t' || ch === '\u3000') {
      i++
      continue
    }

    // Skip slot `/`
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

    // Chant multi-syllable group `{...}`
    if (ch === '{') {
      const endBrace = text.indexOf('}', i + 1)
      if (endBrace !== -1) {
        const inner = text.slice(i + 1, endBrace)
        // Inside chant blocks, `/` is subtle spacing, `|` is chant cadence bar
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

    // Opening punctuation -> attach to next cell
    if (OPEN_PUNCT.has(ch)) {
      pendingOpen += ch
      i++
      continue
    }

    // Closing punctuation -> attach to previous non-skip cell (or last cell)
    if (CLOSE_PUNCT.has(ch)) {
      if (cells.length > 0) {
        // Attach to the nearest previous visible cell so punctuation stays on the word, not on `/`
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

    // Latin word or number sequence (e.g. "Hallelujah", "3")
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

    // Normal CJK / single syllable character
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

  // If dangling opening punct at end, append to last cell
  if (pendingOpen && cells.length > 0) {
    cells[cells.length - 1].suffixPunct += pendingOpen
  }

  return cells
}

/**
 * Align a parsed verse to its system's lyric slots.
 * Handles normal left-to-right alignment as well as standalone trailing Amen bars.
 */
function alignVerseToSystem(verse, system, warnings, pageIndex, lineNo) {
  const slots = system.lyricSlotCount
  const cellCount = verse.cells.length

  // Detect standalone "（阿们）" / "(阿们)" on a line that ends with `||| 1--- | 1--- |||`
  const plainText = verse.cells.map((c) => c.text).join('')
  if (
    plainText === '阿们' &&
    slots > 2 &&
    cellCount === 2
  ) {
    // Place on the last 2 notes after the first `final` barline
    const finalBarIdx = system.items.findIndex((it) => it.kind === 'barline' && it.style === 'final')
    if (finalBarIdx !== -1) {
      const amenNote = system.items.find(
        (it, idx) => idx > finalBarIdx && it.kind === 'note'
      )
      if (amenNote) {
        verse.slotOffset = amenNote.slotIndex
        return
      }
    }
  }

  if (cellCount > slots && slots > 0) {
    // Check if trailing skips pushed it slightly over; trim trailing skips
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
