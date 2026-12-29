/**
 * Lightweight client-side loader & persistent IndexedDB cache for exported Jianpu
 * JSON bundles and on-demand bitmap score URL resolution.
 */

import {
  getCachedMeta,
  saveCachedMeta,
  getCachedVectorBundle,
  saveCachedVectorBundle,
} from './offlineCache.js'

let manifestCache = null
const bundleCache = new Map()
const FALLBACK_MODE_ORDER = ['regular', 'big', 'projection']

export function evictBundleMemoryCache(bookId = null, mode = null) {
  if (bookId === null || bookId === undefined) {
    bundleCache.clear()
    return
  }
  const prefix = `${Number(bookId)}:`
  if (mode) {
    bundleCache.delete(`${prefix}${mode}`)
    return
  }
  for (const key of [...bundleCache.keys()]) {
    if (key.startsWith(prefix)) bundleCache.delete(key)
  }
}

function normalizeBase(baseUrl = './') {
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
}

/**
 * Determine a song's format from manifest metadata (backward compatible with legacy vector-only manifests).
 * @param {object} song
 * @returns {'vector'|'bitmap'|'hybrid'}
 */
export function getSongFormat(song) {
  if (!song) return 'vector'
  if (song.format === 'bitmap' || song.format === 'hybrid' || song.format === 'vector') {
    return song.format
  }
  return Array.isArray(song.bitmaps) && song.bitmaps.length > 0 ? 'hybrid' : 'vector'
}

export function songHasVector(song) {
  const fmt = getSongFormat(song)
  return fmt === 'vector' || fmt === 'hybrid'
}

export function songHasBitmap(song) {
  return Boolean(song && Array.isArray(song.bitmaps) && song.bitmaps.length > 0)
}

/**
 * Resolve on-demand static URLs for a song's bitmap pages without fetching any image bytes.
 * @param {object} song
 * @param {string} [baseUrl]
 * @returns {string[]}
 */
export function getSongBitmapUrls(song, baseUrl = './') {
  if (!songHasBitmap(song)) return []
  const prefix = normalizeBase(baseUrl)
  return song.bitmaps.map(
    (fname) => `${prefix}scores/bitmaps/book-${song.bookId}/${encodeURIComponent(fname)}`
  )
}

/**
 * Load the global catalog manifest (`scores/manifest.json`).
 * Fetches online when available (updating local offline copy), and falls back to
 * cached IndexedDB manifest seamlessly when offline.
 * @param {string} [baseUrl]
 */
export async function loadManifest(baseUrl = './') {
  if (manifestCache) return manifestCache
  const prefix = normalizeBase(baseUrl)
  try {
    const resp = await fetch(`${prefix}scores/manifest.json`)
    if (!resp.ok) throw new Error(`加载歌谱目录失败 (${resp.status})`)
    const data = await resp.json()
    manifestCache = data
    saveCachedMeta('manifest', data).catch(() => {})
    return manifestCache
  } catch (err) {
    const cached = await getCachedMeta('manifest')
    if (cached) {
      manifestCache = cached
      return manifestCache
    }
    throw err
  }
}

/**
 * Load a specific book + mode vector bundle (memory -> IndexedDB -> network).
 * When fetched from network and `autoCache` is true, persists the entire book's
 * playback-mode vector bundle locally into IndexedDB for instant offline reuse.
 * @param {number|string} bookId
 * @param {'regular'|'big'|'projection'} [mode]
 * @param {string} [baseUrl]
 * @param {{ autoCache?: boolean }} [options]
 */
export async function loadBookBundle(
  bookId,
  mode = 'regular',
  baseUrl = './',
  { autoCache = true } = {}
) {
  const numBookId = Number(bookId)
  const key = `${numBookId}:${mode}`
  if (bundleCache.has(key)) return bundleCache.get(key)

  const currentExportedAt = manifestCache?.exportedAt || ''
  const cachedRecord = await getCachedVectorBundle(numBookId, mode)
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false

  if (cachedRecord?.data) {
    const matchesVersion =
      !currentExportedAt ||
      !cachedRecord.exportedAt ||
      cachedRecord.exportedAt === currentExportedAt
    if (matchesVersion || isOffline) {
      bundleCache.set(key, cachedRecord.data)
      return cachedRecord.data
    }
  }

  const prefix = normalizeBase(baseUrl)
  try {
    const resp = await fetch(`${prefix}scores/book-${numBookId}-${mode}.json`)
    if (!resp.ok) throw new Error(`加载诗集数据失败 (${resp.status})`)
    const text = await resp.text()
    const rawBytes =
      typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(text).byteLength
        : text.length * 2
    const data = JSON.parse(text)
    bundleCache.set(key, data)
    if (autoCache) {
      saveCachedVectorBundle(numBookId, mode, data, {
        exportedAt: currentExportedAt,
        rawBytes,
      }).catch(() => {})
    }
    return data
  } catch (err) {
    if (cachedRecord?.data) {
      bundleCache.set(key, cachedRecord.data)
      return cachedRecord.data
    }
    throw err
  }
}

/**
 * Fetch raw DSL string for a specific song ID.
 * Automatically falls back to another exported mode (preferring `regular`)
 * when a book/song does not have a dedicated `big` or `projection` bundle.
 * @param {number|string} songId
 * @param {number|string} bookId
 * @param {'regular'|'big'|'projection'} [mode]
 * @param {string} [baseUrl]
 * @param {{ autoCache?: boolean }} [options]
 */
export async function getSongDsl(
  songId,
  bookId,
  mode = 'regular',
  baseUrl = './',
  { autoCache = true } = {}
) {
  const idKey = String(songId)
  const book = manifestCache?.books?.find((b) => String(b.id) === String(bookId)) || null
  const declaredFiles = book?.files && typeof book.files === 'object' ? book.files : null

  const candidateModes = [mode, ...FALLBACK_MODE_ORDER.filter((m) => m !== mode)]
  let lastError = null

  for (const candidate of candidateModes) {
    if (declaredFiles && !declaredFiles[candidate]) continue
    try {
      const bundle = await loadBookBundle(bookId, candidate, baseUrl, { autoCache })
      if (bundle[idKey] !== undefined) {
        return bundle[idKey]
      }
    } catch (e) {
      lastError = e
    }
  }

  throw lastError || new Error(`未找到歌谱 #${songId}`)
}
