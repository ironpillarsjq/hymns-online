/**
 * Lightweight client-side loader & cache for exported Jianpu JSON bundles.
 */

let manifestCache = null
const bundleCache = new Map()
const FALLBACK_MODE_ORDER = ['regular', 'big', 'projection']

/**
 * Load the global catalog manifest (`scores/manifest.json`).
 * @param {string} [baseUrl]
 */
export async function loadManifest(baseUrl = './') {
  if (manifestCache) return manifestCache
  const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  const resp = await fetch(`${prefix}scores/manifest.json`)
  if (!resp.ok) throw new Error(`加载歌谱目录失败 (${resp.status})`)
  manifestCache = await resp.json()
  return manifestCache
}

/**
 * Load a specific book + mode bundle (cached in memory).
 * @param {number|string} bookId
 * @param {'regular'|'big'|'projection'} [mode]
 * @param {string} [baseUrl]
 */
export async function loadBookBundle(bookId, mode = 'regular', baseUrl = './') {
  const key = `${bookId}:${mode}`
  if (bundleCache.has(key)) return bundleCache.get(key)
  const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  const resp = await fetch(`${prefix}scores/book-${bookId}-${mode}.json`)
  if (!resp.ok) throw new Error(`加载诗集数据失败 (${resp.status})`)
  const data = await resp.json()
  bundleCache.set(key, data)
  return data
}

/**
 * Fetch raw DSL string for a specific song ID.
 * Automatically falls back to another exported mode (preferring `regular`)
 * when a book/song does not have a dedicated `big` or `projection` bundle.
 * @param {number|string} songId
 * @param {number|string} bookId
 * @param {'regular'|'big'|'projection'} [mode]
 * @param {string} [baseUrl]
 */
export async function getSongDsl(songId, bookId, mode = 'regular', baseUrl = './') {
  const idKey = String(songId)
  const book = manifestCache?.books?.find((b) => String(b.id) === String(bookId)) || null
  const declaredFiles = book?.files && typeof book.files === 'object' ? book.files : null

  const candidateModes = [mode, ...FALLBACK_MODE_ORDER.filter((m) => m !== mode)]
  let lastError = null

  for (const candidate of candidateModes) {
    if (declaredFiles && !declaredFiles[candidate]) continue
    try {
      const bundle = await loadBookBundle(bookId, candidate, baseUrl)
      if (bundle[idKey] !== undefined) {
        return bundle[idKey]
      }
    } catch (e) {
      lastError = e
    }
  }

  throw lastError || new Error(`未找到歌谱 #${songId}`)
}
