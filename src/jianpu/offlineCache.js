/**
 * Browser-local offline cache store for 诗幕 (HymnFlow) powered by IndexedDB.
 *
 * Works across all origins (HTTPS, localhost, and LAN HTTP where Cache API may be unavailable).
 * Stores:
 *  - `meta` entries: manifest.json & config.json fallback copies
 *  - `vector` entries: per-(bookId, mode) JSON score bundles (`book-{id}-{mode}.json`)
 *  - `bitmap` entries: per-(bookId, filename) binary image Blobs
 *
 * Caching policy:
 *  1. First visit: auto-cache the active book's `projection` vector bundle in background.
 *  2. Other books / vector modes: lazily cache on first actual visit to that (bookId, mode).
 *  3. Bitmaps: NEVER proactively bulk-cache; lazily cache only visited pages,
 *     unless the user explicitly triggers full-book bitmap download in Cache Settings.
 */

import { reactive } from 'vue'

const DB_NAME = 'hymns-online-offline-cache'
const DB_VERSION = 1
const STORE_META = 'meta'
const STORE_VECTOR = 'vectors'
const STORE_BITMAP = 'bitmaps'
const INITIAL_AUTO_CACHE_KEY = 'hymns-online:initial-proj-cached'

let dbPromise = null
const activeDownloadTasks = new Map() // key -> AbortController

/**
 * Shared reactive cache summary for live UI updates in TocPage cache settings.
 */
export const cacheState = reactive({
  supported: typeof indexedDB !== 'undefined',
  loading: false,
  totalBytes: 0,
  metaBytes: 0,
  vectorBytes: 0,
  bitmapBytes: 0,
  /** @type {Record<string, { modes: Record<string, { bytes: number, cachedAt: number, exportedAt: string }>, bitmapCount: number, bitmapBytes: number, totalBytes: number }>} */
  books: {},
  /** Active download progress map keyed by `vector:{bookId}:{mode}` or `bitmap:{bookId}` */
  tasks: {},
})

function normalizeBase(baseUrl = './') {
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
}

function estimateJsonBytes(data) {
  try {
    const str = typeof data === 'string' ? data : JSON.stringify(data)
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str).byteLength
    }
    return str.length * 2
  } catch {
    return 0
  }
}

export function formatCacheBytes(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

function openDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null)
  }
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains(STORE_VECTOR)) {
          const store = db.createObjectStore(STORE_VECTOR, { keyPath: 'key' })
          store.createIndex('byBook', 'bookId', { unique: false })
        }
        if (!db.objectStoreNames.contains(STORE_BITMAP)) {
          const store = db.createObjectStore(STORE_BITMAP, { keyPath: 'key' })
          store.createIndex('byBook', 'bookId', { unique: false })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

function idbReq(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function readRecord(storeName, key) {
  const db = await openDb()
  if (!db) return null
  try {
    const tx = db.transaction(storeName, 'readonly')
    return (await idbReq(tx.objectStore(storeName).get(key))) || null
  } catch {
    return null
  }
}

async function writeRecord(storeName, record) {
  const db = await openDb()
  if (!db) return false
  try {
    const tx = db.transaction(storeName, 'readwrite')
    await idbReq(tx.objectStore(storeName).put(record))
    return true
  } catch {
    return false
  }
}

async function deleteRecord(storeName, key) {
  const db = await openDb()
  if (!db) return false
  try {
    const tx = db.transaction(storeName, 'readwrite')
    await idbReq(tx.objectStore(storeName).delete(key))
    return true
  } catch {
    return false
  }
}

// ── Meta (manifest.json / config.json) ─────────────────────────────────────

export async function getCachedMeta(key) {
  const rec = await readRecord(STORE_META, key)
  return rec ? rec.data : null
}

export async function saveCachedMeta(key, data) {
  const bytes = estimateJsonBytes(data)
  const ok = await writeRecord(STORE_META, {
    key,
    data,
    bytes,
    cachedAt: Date.now(),
  })
  if (ok) scheduleSummaryRefresh()
  return ok
}

// ── Vector Bundles (book-{bookId}-{mode}.json) ─────────────────────────────

export function makeVectorKey(bookId, mode) {
  return `${Number(bookId)}:${mode}`
}

export async function getCachedVectorBundle(bookId, mode) {
  return readRecord(STORE_VECTOR, makeVectorKey(bookId, mode))
}

export async function saveCachedVectorBundle(bookId, mode, data, { exportedAt = '', rawBytes = 0 } = {}) {
  const numBookId = Number(bookId)
  const bytes = rawBytes > 0 ? rawBytes : estimateJsonBytes(data)
  const ok = await writeRecord(STORE_VECTOR, {
    key: makeVectorKey(numBookId, mode),
    bookId: numBookId,
    mode,
    data,
    bytes,
    exportedAt: String(exportedAt || ''),
    cachedAt: Date.now(),
  })
  if (ok) scheduleSummaryRefresh()
  return ok
}

export async function deleteCachedVectorBundle(bookId, mode) {
  const ok = await deleteRecord(STORE_VECTOR, makeVectorKey(bookId, mode))
  if (ok) await refreshCacheSummary()
  return ok
}

/**
 * Fetch and store a book's vector bundle for a specific mode.
 * Returns the parsed bundle data.
 */
export async function downloadAndCacheVectorBundle(
  bookId,
  mode,
  baseUrl = './',
  { exportedAt = '' } = {}
) {
  const numBookId = Number(bookId)
  const taskKey = `vector:${numBookId}:${mode}`
  if (activeDownloadTasks.has(taskKey)) {
    return null
  }
  const controller = new AbortController()
  activeDownloadTasks.set(taskKey, controller)
  cacheState.tasks[taskKey] = { kind: 'vector', bookId: numBookId, mode, done: 0, total: 1 }

  try {
    const prefix = normalizeBase(baseUrl)
    const resp = await fetch(`${prefix}scores/book-${numBookId}-${mode}.json`, {
      signal: controller.signal,
    })
    if (!resp.ok) throw new Error(`下载矢量分包失败 (${resp.status})`)
    const text = await resp.text()
    const rawBytes =
      typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(text).byteLength
        : text.length * 2
    const data = JSON.parse(text)
    await saveCachedVectorBundle(numBookId, mode, data, { exportedAt, rawBytes })
    await refreshCacheSummary()
    return data
  } finally {
    activeDownloadTasks.delete(taskKey)
    delete cacheState.tasks[taskKey]
  }
}

// ── Bitmap Pages (scores/bitmaps/book-{bookId}/{filename}) ─────────────────

export function makeBitmapKey(bookId, filename) {
  return `${Number(bookId)}/${filename}`
}

export function parseBitmapUrlInfo(url) {
  const m = String(url || '').match(/scores\/bitmaps\/book-(\d+)\/([^?#]+)/)
  if (!m) return null
  try {
    return { bookId: Number(m[1]), filename: decodeURIComponent(m[2]) }
  } catch {
    return { bookId: Number(m[1]), filename: m[2] }
  }
}

export async function getCachedBitmapBlob(bookId, filename) {
  const rec = await readRecord(STORE_BITMAP, makeBitmapKey(bookId, filename))
  return rec?.blob instanceof Blob ? rec.blob : null
}

export async function saveCachedBitmapBlob(bookId, filename, blob) {
  if (!(blob instanceof Blob)) return false
  const numBookId = Number(bookId)
  const ok = await writeRecord(STORE_BITMAP, {
    key: makeBitmapKey(numBookId, filename),
    bookId: numBookId,
    filename,
    blob,
    bytes: blob.size || 0,
    cachedAt: Date.now(),
  })
  if (ok) scheduleSummaryRefresh()
  return ok
}

export async function getCachedBitmapFilenames(bookId) {
  const db = await openDb()
  const result = new Set()
  if (!db) return result
  try {
    const tx = db.transaction(STORE_BITMAP, 'readonly')
    const idx = tx.objectStore(STORE_BITMAP).index('byBook')
    const keys = await idbReq(idx.getAllKeys(IDBKeyRange.only(Number(bookId))))
    const prefix = `${Number(bookId)}/`
    for (const k of keys) {
      if (typeof k === 'string' && k.startsWith(prefix)) {
        result.add(k.slice(prefix.length))
      }
    }
  } catch {
    // ignore
  }
  return result
}

/**
 * Collect all unique bitmap filenames belonging to a book from manifest.
 */
export function getBookBitmapFilenames(manifest, bookId) {
  if (!manifest?.songs) return []
  const numBookId = Number(bookId)
  const seen = new Set()
  const list = []
  for (const song of manifest.songs) {
    if (Number(song.bookId) !== numBookId) continue
    if (!Array.isArray(song.bitmaps)) continue
    for (const fname of song.bitmaps) {
      if (fname && !seen.has(fname)) {
        seen.add(fname)
        list.push(fname)
      }
    }
  }
  return list
}

/**
 * Explicitly download & cache all bitmap pages for a book (user-initiated only).
 */
export async function downloadAndCacheBookBitmaps(manifest, bookId, baseUrl = './') {
  const numBookId = Number(bookId)
  const taskKey = `bitmap:${numBookId}`
  if (activeDownloadTasks.has(taskKey)) return null

  const allFiles = getBookBitmapFilenames(manifest, numBookId)
  if (!allFiles.length) return { total: 0, cached: 0, failed: 0, cancelled: false }

  const existing = await getCachedBitmapFilenames(numBookId)
  const pending = allFiles.filter((fname) => !existing.has(fname))

  const controller = new AbortController()
  activeDownloadTasks.set(taskKey, controller)

  let completed = allFiles.length - pending.length
  let failed = 0
  cacheState.tasks[taskKey] = {
    kind: 'bitmap',
    bookId: numBookId,
    done: completed,
    total: allFiles.length,
    failed: 0,
  }

  const prefix = normalizeBase(baseUrl)
  const CONCURRENCY = 3
  let cursor = 0

  async function worker() {
    while (cursor < pending.length) {
      if (controller.signal.aborted) break
      const fname = pending[cursor++]
      const url = `${prefix}scores/bitmaps/book-${numBookId}/${encodeURIComponent(fname)}`
      try {
        const resp = await fetch(url, { signal: controller.signal })
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        const blob = await resp.blob()
        await saveCachedBitmapBlob(numBookId, fname, blob)
        completed++
      } catch (err) {
        if (controller.signal.aborted || err?.name === 'AbortError') break
        failed++
      }
      if (cacheState.tasks[taskKey]) {
        cacheState.tasks[taskKey].done = completed
        cacheState.tasks[taskKey].failed = failed
      }
    }
  }

  try {
    const workers = Array.from(
      { length: Math.min(CONCURRENCY, Math.max(1, pending.length)) },
      () => worker()
    )
    await Promise.all(workers)
    await refreshCacheSummary()
    return {
      total: allFiles.length,
      cached: completed,
      failed,
      cancelled: controller.signal.aborted,
    }
  } finally {
    activeDownloadTasks.delete(taskKey)
    delete cacheState.tasks[taskKey]
  }
}

export function cancelCacheTask(taskKey) {
  const ctrl = activeDownloadTasks.get(taskKey)
  if (ctrl) ctrl.abort()
}

// ── Delete Helpers ─────────────────────────────────────────────────────────

async function deleteByBookIndex(storeName, bookId) {
  const db = await openDb()
  if (!db) return 0
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite')
      const store = tx.objectStore(storeName)
      const idx = store.index('byBook')
      let count = 0
      const cursorReq = idx.openCursor(IDBKeyRange.only(Number(bookId)))
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result
        if (cursor) {
          cursor.delete()
          count++
          cursor.continue()
        }
      }
      tx.oncomplete = () => resolve(count)
      tx.onerror = () => resolve(count)
    } catch {
      resolve(0)
    }
  })
}

export async function deleteCachedBookBitmaps(bookId) {
  const numBookId = Number(bookId)
  cancelCacheTask(`bitmap:${numBookId}`)
  await deleteByBookIndex(STORE_BITMAP, numBookId)
  await refreshCacheSummary()
}

export async function deleteCachedBook(bookId) {
  const numBookId = Number(bookId)
  cancelCacheTask(`bitmap:${numBookId}`)
  for (const key of [...activeDownloadTasks.keys()]) {
    if (key.startsWith(`vector:${numBookId}:`)) cancelCacheTask(key)
  }
  await Promise.all([
    deleteByBookIndex(STORE_VECTOR, numBookId),
    deleteByBookIndex(STORE_BITMAP, numBookId),
  ])
  await refreshCacheSummary()
}

export async function clearAllOfflineCache() {
  for (const ctrl of activeDownloadTasks.values()) {
    ctrl.abort()
  }
  activeDownloadTasks.clear()
  const db = await openDb()
  if (db) {
    try {
      const tx = db.transaction([STORE_META, STORE_VECTOR, STORE_BITMAP], 'readwrite')
      tx.objectStore(STORE_META).clear()
      tx.objectStore(STORE_VECTOR).clear()
      tx.objectStore(STORE_BITMAP).clear()
      await new Promise((resolve) => {
        tx.oncomplete = resolve
        tx.onerror = resolve
      })
    } catch {
      // ignore
    }
  }
  await refreshCacheSummary()
}

// ── Summary Inspection (cursor-based to avoid loading Blobs into RAM) ──────

let refreshTimer = null

function scheduleSummaryRefresh() {
  if (refreshTimer) return
  refreshTimer = setTimeout(() => {
    refreshTimer = null
    refreshCacheSummary()
  }, 160)
}

function scanStoreSummary(db, storeName, onItem) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly')
      const req = tx.objectStore(storeName).openCursor()
      req.onsuccess = () => {
        const cursor = req.result
        if (cursor) {
          onItem(cursor.value)
          cursor.continue()
        }
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function refreshCacheSummary() {
  const db = await openDb()
  if (!db) {
    cacheState.supported = false
    cacheState.totalBytes = 0
    cacheState.metaBytes = 0
    cacheState.vectorBytes = 0
    cacheState.bitmapBytes = 0
    cacheState.books = {}
    return cacheState
  }

  cacheState.supported = true
  cacheState.loading = true

  let metaBytes = 0
  let vectorBytes = 0
  let bitmapBytes = 0
  const nextBooks = {}

  const ensureBook = (bookId) => {
    const k = String(bookId)
    if (!nextBooks[k]) {
      nextBooks[k] = {
        modes: {},
        bitmapCount: 0,
        bitmapBytes: 0,
        totalBytes: 0,
      }
    }
    return nextBooks[k]
  }

  try {
    await Promise.all([
      scanStoreSummary(db, STORE_META, (rec) => {
        metaBytes += Number(rec?.bytes) || 0
      }),
      scanStoreSummary(db, STORE_VECTOR, (rec) => {
        if (!rec) return
        const b = Number(rec.bytes) || 0
        vectorBytes += b
        const entry = ensureBook(rec.bookId)
        entry.modes[rec.mode] = {
          bytes: b,
          cachedAt: rec.cachedAt || 0,
          exportedAt: rec.exportedAt || '',
        }
        entry.totalBytes += b
      }),
      scanStoreSummary(db, STORE_BITMAP, (rec) => {
        if (!rec) return
        const b = Number(rec.bytes) || 0
        bitmapBytes += b
        const entry = ensureBook(rec.bookId)
        entry.bitmapCount += 1
        entry.bitmapBytes += b
        entry.totalBytes += b
      }),
    ])
  } finally {
    cacheState.metaBytes = metaBytes
    cacheState.vectorBytes = vectorBytes
    cacheState.bitmapBytes = bitmapBytes
    cacheState.totalBytes = metaBytes + vectorBytes + bitmapBytes
    cacheState.books = nextBooks
    cacheState.loading = false
  }

  return cacheState
}

// ── First-Visit Background Auto-Cache for Active Book's Projection Vector ──

let initialAutoCacheTriggered = false

function readInitialAutoCacheMark() {
  try {
    const raw = localStorage.getItem(INITIAL_AUTO_CACHE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeInitialAutoCacheMark(mark) {
  try {
    localStorage.setItem(INITIAL_AUTO_CACHE_KEY, JSON.stringify(mark))
  } catch {
    // ignore
  }
}

/**
 * On the user's first visit to the site, silently cache the active book's
 * `projection` vector bundle in the background.
 * Other books & modes are NOT pre-cached here — they cache lazily on first visit.
 * Bitmaps are NEVER pre-cached here.
 */
export function scheduleInitialProjectionAutoCache({
  manifest,
  bookId,
  baseUrl = './',
  enabled = true,
}) {
  if (!enabled || initialAutoCacheTriggered || !manifest?.books?.length) return
  if (typeof indexedDB === 'undefined') return

  const book = manifest.books.find((b) => Number(b.id) === Number(bookId))
  if (!book || !book.files?.projection) return

  const mark = readInitialAutoCacheMark()
  // Only auto-cache on first visit (or if site data was freshly re-exported for that initial book)
  if (mark && mark.done) return

  initialAutoCacheTriggered = true

  const run = async () => {
    try {
      const existing = await getCachedVectorBundle(book.id, 'projection')
      if (!existing || (manifest.exportedAt && existing.exportedAt !== manifest.exportedAt)) {
        await downloadAndCacheVectorBundle(book.id, 'projection', baseUrl, {
          exportedAt: manifest.exportedAt || '',
        })
      }
      writeInitialAutoCacheMark({
        done: true,
        bookId: book.id,
        exportedAt: manifest.exportedAt || '',
        cachedAt: Date.now(),
      })
    } catch {
      // Silently ignore offline/network errors during background pre-cache
      initialAutoCacheTriggered = false
    }
  }

  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => run(), { timeout: 1200 })
  } else {
    setTimeout(run, 450)
  }
}
