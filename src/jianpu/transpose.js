/**
 * Musical key and chord transposition + pretty formatting utilities.
 * Supports pu.db chord conventions such as "bE", "bB7", "bA", "D/F#", "A#dim/C#", "(F7)".
 */

const NOTE_TO_SEMITONE = {
  C: 0,
  'C#': 1, Db: 1,
  D: 2,
  'D#': 3, Eb: 3,
  E: 4, Fb: 4,
  'E#': 5, F: 5,
  'F#': 6, Gb: 6,
  G: 7,
  'G#': 8, Ab: 8,
  A: 9,
  'A#': 10, Bb: 10,
  B: 11, Cb: 11,
}

const FLAT_SCALE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const SHARP_SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

// Keys that conventionally prefer sharps vs flats
const SHARP_KEYS = new Set(['G', 'D', 'A', 'E', 'B', 'F#', 'C#'])

/**
 * Normalize accidental prefixes/suffixes like "bE" -> "Eb", "#F" -> "F#", "E♭" -> "Eb".
 * @param {string} rawNote
 * @returns {string | null}
 */
export function normalizeNoteName(rawNote) {
  if (!rawNote) return null
  const s = rawNote.trim().replace(/♯/g, '#').replace(/♭/g, 'b')
  // Prefix accidental: bE, bB, #F
  let m = s.match(/^([#b])([A-G])$/)
  if (m) return `${m[2]}${m[1]}`
  // Suffix accidental: Eb, F#, C
  m = s.match(/^([A-G])([#b])?$/)
  if (m) return `${m[1]}${m[2] || ''}`
  return null
}

/**
 * Pretty-print a pitch name with Unicode musical accidentals (♯ / ♭).
 * @param {string} note
 * @returns {string}
 */
export function formatPitchDisplay(note) {
  if (!note) return ''
  const norm = normalizeNoteName(note)
  if (!norm) return note
  return norm.replace('#', '♯').replace('b', '♭')
}

/**
 * Transpose a single key signature (e.g. "Eb", "G", "F#") by `semitones`.
 * @param {string} keySig
 * @param {number} semitones
 * @returns {string}
 */
export function transposeKey(keySig, semitones = 0) {
  const norm = normalizeNoteName(keySig)
  if (!norm || !(norm in NOTE_TO_SEMITONE)) return keySig || ''
  if (!semitones) return formatPitchDisplay(norm)
  const idx = ((NOTE_TO_SEMITONE[norm] + semitones) % 12 + 12) % 12
  // Pick standard hymn-friendly enharmonic spelling
  const preferred = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'][idx]
  return formatPitchDisplay(preferred)
}

/**
 * Transpose a chord token such as "bE", "bB7/D", "A#dim/C#", "(F7)", "Cmaj7".
 * @param {string} chord
 * @param {number} semitones
 * @param {string} [targetKey]
 * @returns {string}
 */
export function transposeChord(chord, semitones = 0, targetKey = '') {
  if (!chord) return ''
  const trimmed = chord.trim()
  if (!trimmed) return ''

  const useSharps = SHARP_KEYS.has(normalizeNoteName(targetKey) || '')
  const scale = useSharps ? SHARP_SCALE : FLAT_SCALE

  const shiftPitch = (raw) => {
    const norm = normalizeNoteName(raw)
    if (!norm || !(norm in NOTE_TO_SEMITONE)) return raw
    if (!semitones) return formatPitchDisplay(norm)
    const idx = ((NOTE_TO_SEMITONE[norm] + semitones) % 12 + 12) % 12
    return formatPitchDisplay(scale[idx])
  }

  // Handle parenthesized optional chord like "(F7)"
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return `(${transposeChord(trimmed.slice(1, -1), semitones, targetKey)})`
  }

  // Split slash bass chord: e.g. "bB7/D" or "D/F#"
  const parts = trimmed.split('/')
  const converted = parts.map((part, i) => {
    // Match leading pitch: either prefix accidental ([b#][A-G]) or standard ([A-G][b#♯♭]?)
    const m = part.match(/^([b#♯♭][A-G]|[A-G][b#♯♭]?)(.*)$/)
    if (!m) return part
    const [, root, suffix] = m
    return shiftPitch(root) + suffix
  })

  return converted.join('/')
}

export const KEY_OPTIONS = [
  'C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B',
]

export function keyToSemitone(keySig) {
  const norm = normalizeNoteName(keySig)
  return norm && norm in NOTE_TO_SEMITONE ? NOTE_TO_SEMITONE[norm] : null
}
