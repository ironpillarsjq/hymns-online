/**
 * Cross-window Presenter View controller & Stage synchronization channel.
 *
 * Architecture:
 *  - Single active Master window election across tabs of the same browser
 *    using BroadcastChannel + localStorage heartbeat TTL.
 *  - Controlled Stage window (`#/stage`, window.name === 'hymnflow-stage')
 *    receives all playback state from the active Master and never navigates
 *    back to the main UI or console.
 *  - Window Management API (`window.getScreenDetails()`) is used when
 *    supported & authorized to automatically open and fullscreen the Stage
 *    window on a secondary monitor, with graceful popup fallback.
 */

import { reactive, ref, computed } from 'vue'

export const STAGE_WINDOW_NAME = 'hymnflow-stage'
export const STAGE_SESSION_FLAG = 'hymnflow:is-stage-window'
const CHANNEL_NAME = 'hymnflow-presenter-v1'
const MASTER_LOCK_KEY = 'hymns-online:presenter-master'
const MASTER_HEARTBEAT_MS = 1500
const MASTER_TTL_MS = 4500
const STAGE_HEARTBEAT_MS = 1500
const STAGE_TTL_MS = 4800

function getOrCreateWindowId() {
  if (typeof window === 'undefined') return 'ssr'
  try {
    const existing = sessionStorage.getItem('hymnflow:window-id')
    if (existing) return existing
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `win-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    sessionStorage.setItem('hymnflow:window-id', id)
    return id
  } catch {
    return `win-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  }
}

export function isLockedStageWindow() {
  if (typeof window === 'undefined') return false
  if (window.name === STAGE_WINDOW_NAME) return true
  try {
    return sessionStorage.getItem(STAGE_SESSION_FLAG) === '1'
  } catch {
    return false
  }
}

export function markAsStageWindow() {
  if (typeof window === 'undefined') return
  try {
    window.name = STAGE_WINDOW_NAME
    sessionStorage.setItem(STAGE_SESSION_FLAG, '1')
  } catch {
    // ignore
  }
}

const myWindowId = getOrCreateWindowId()

// Shared reactive presentation state (Master owns truth; Stage mirrors it)
export const presenterState = reactive({
  // 'blackout' | 'slide'
  stageView: 'blackout',
  // 'before' | 'playing' | 'after' | 'manual-blackout'
  flowPhase: 'before',
  songId: null,
  songMeta: null, // { id, bookId, displayNo, title, bookName }
  currentPage: 1,
  totalPages: 1,
  updatedAt: 0,
})

export const isMaster = ref(false)
export const activeMasterId = ref('')
export const otherMasterActive = ref(false)
export const stageConnected = ref(false)
export const stageIsFullscreen = ref(false)
export const popupBlockedNotice = ref(false)
export const stageNotice = ref('')
export const multiScreenSupported = ref(
  typeof window !== 'undefined' &&
    window.isSecureContext !== false &&
    'getScreenDetails' in window
)
// 'unsupported' | 'prompt' | 'granted' | 'denied'
export const multiScreenPermission = ref(
  multiScreenSupported.value ? 'prompt' : 'unsupported'
)
export const hasSecondaryScreen = ref(false)
export const secondaryScreenLabel = ref('')

/**
 * Detect whether the current browser/device environment supports
 * dual-window Presenter View (BroadcastChannel + window.open + desktop multi-window).
 */
export function detectPresenterSupport() {
  if (typeof window === 'undefined') {
    return { supported: false, reason: '当前环境不支持演讲者视图' }
  }
  if (typeof BroadcastChannel === 'undefined') {
    return { supported: false, reason: '当前浏览器不支持跨窗口通信，无法使用演讲者视图' }
  }
  if (typeof window.open !== 'function') {
    return { supported: false, reason: '当前浏览器不支持多窗口打开，无法使用演讲者视图' }
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''
  if (/MicroMessenger|QQ\/|Weibo|DingTalk|AlipayClient/i.test(ua)) {
    return { supported: false, reason: '应用内置浏览器不支持双窗口演讲者视图，请改用桌面浏览器' }
  }
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)
  const isTouchNarrow =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    window.innerWidth <= 900
  if (isMobileUA || isTouchNarrow) {
    return { supported: false, reason: '移动设备暂不支持双窗口演讲者视图，请在桌面端浏览器使用' }
  }
  try {
    const probe = new BroadcastChannel(`${CHANNEL_NAME}-probe`)
    probe.close()
  } catch {
    return { supported: false, reason: '当前浏览器受隐私或安全策略限制，无法启用演讲者视图' }
  }
  return { supported: true, reason: '' }
}

const initialSupport = detectPresenterSupport()
export const presenterSupported = ref(initialSupport.supported)
export const presenterUnsupportedReason = ref(initialSupport.reason)

export function refreshPresenterSupport() {
  const res = detectPresenterSupport()
  presenterSupported.value = res.supported
  presenterUnsupportedReason.value = res.reason
  return res
}

let channel = null
let roleMode = null // 'master' | 'stage'
let stageWinRef = null
let masterHeartbeatTimer = null
let masterWatchdogTimer = null
let stageHeartbeatTimer = null
let stageWatchdogTimer = null
let lastStageSeenAt = 0
let lastMasterSeenAt = 0
let cachedScreenDetails = null
let cachedSecondaryScreen = null
let screenDetailsBound = false
let permissionStatusRef = null
let pendingStageAutoPlace = false
let unloadBound = false

function readMasterLock() {
  try {
    const raw = localStorage.getItem(MASTER_LOCK_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed.masterId === 'string' && typeof parsed.updatedAt === 'number') {
      return parsed
    }
  } catch {
    // ignore
  }
  return null
}

function writeMasterLock(masterId) {
  try {
    localStorage.setItem(
      MASTER_LOCK_KEY,
      JSON.stringify({ masterId, updatedAt: Date.now() })
    )
  } catch {
    // ignore
  }
}

function clearMasterLockIfMine() {
  try {
    const lock = readMasterLock()
    if (lock && lock.masterId === myWindowId) {
      localStorage.removeItem(MASTER_LOCK_KEY)
    }
  } catch {
    // ignore
  }
}

function ensureChannel() {
  if (channel || typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return channel
  }
  try {
    channel = new BroadcastChannel(CHANNEL_NAME)
  } catch {
    presenterSupported.value = false
    presenterUnsupportedReason.value = '当前浏览器受隐私或安全策略限制，无法启用演讲者视图'
    return null
  }
  channel.onmessage = (event) => {
    const msg = event?.data
    if (!msg || typeof msg !== 'object') return
    if (roleMode === 'master') {
      handleMasterIncoming(msg)
    } else if (roleMode === 'stage') {
      handleStageIncoming(msg)
    }
  }
  return channel
}

function postMsg(payload) {
  const ch = ensureChannel()
  if (!ch) return
  try {
    ch.postMessage(payload)
  } catch {
    // ignore serialization errors
  }
}

function buildStateSnapshot() {
  return {
    stageView: presenterState.stageView,
    flowPhase: presenterState.flowPhase,
    songId: presenterState.songId,
    songMeta: presenterState.songMeta ? { ...presenterState.songMeta } : null,
    currentPage: presenterState.currentPage,
    totalPages: presenterState.totalPages,
    updatedAt: presenterState.updatedAt || Date.now(),
  }
}

function applyStateSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return
  presenterState.stageView = snap.stageView === 'slide' ? 'slide' : 'blackout'
  presenterState.flowPhase = snap.flowPhase || 'before'
  presenterState.songId = typeof snap.songId === 'number' ? snap.songId : null
  presenterState.songMeta = snap.songMeta ? { ...snap.songMeta } : null
  presenterState.currentPage = Math.max(1, Number(snap.currentPage) || 1)
  presenterState.totalPages = Math.max(1, Number(snap.totalPages) || 1)
  presenterState.updatedAt = Number(snap.updatedAt) || Date.now()
}

export function broadcastState() {
  if (roleMode !== 'master' || !isMaster.value) return
  presenterState.updatedAt = Date.now()
  postMsg({
    type: 'STAGE_SYNC',
    masterId: myWindowId,
    state: buildStateSnapshot(),
  })
}

// ── Multi-Screen Detection & Placement (Window Management API) ──

function pickSecondaryScreen(details) {
  if (!details || !Array.isArray(details.screens) || details.screens.length < 2) {
    return null
  }
  const current = details.currentScreen
  const others = details.screens.filter((s) => s !== current)
  if (!others.length) return null
  // Prefer an external non-internal screen when available
  return others.find((s) => s.isInternal === false) || others[0]
}

function formatScreenLabel(screen) {
  if (!screen) return ''
  const name = typeof screen.label === 'string' && screen.label.trim() ? screen.label.trim() : '外接副屏'
  const w = Math.round(screen.width || screen.availWidth || 0)
  const h = Math.round(screen.height || screen.availHeight || 0)
  return w && h ? `${name} (${w}×${h})` : name
}

function updateCachedScreens(details) {
  cachedScreenDetails = details
  cachedSecondaryScreen = pickSecondaryScreen(details)
  hasSecondaryScreen.value = Boolean(cachedSecondaryScreen)
  secondaryScreenLabel.value = formatScreenLabel(cachedSecondaryScreen)
}

function bindScreenDetails(details) {
  if (!details) return
  updateCachedScreens(details)
  if (screenDetailsBound) return
  screenDetailsBound = true
  const onChange = () => updateCachedScreens(details)
  details.addEventListener?.('screenschange', onChange)
  details.addEventListener?.('currentscreenchange', onChange)
}

async function queryWindowManagementPermission() {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) return null
  for (const name of ['window-management', 'window-placement']) {
    try {
      return await navigator.permissions.query({ name })
    } catch {
      // try legacy name or ignore
    }
  }
  return null
}

async function probeScreenDetailsSilently() {
  if (!multiScreenSupported.value) {
    multiScreenPermission.value = 'unsupported'
    return
  }
  try {
    const perm = await queryWindowManagementPermission()
    if (perm) {
      multiScreenPermission.value = perm.state
      if (!permissionStatusRef) {
        permissionStatusRef = perm
        perm.addEventListener?.('change', async () => {
          multiScreenPermission.value = perm.state
          if (perm.state === 'granted') {
            try {
              const details = cachedScreenDetails || (await window.getScreenDetails())
              bindScreenDetails(details)
            } catch {
              // ignore
            }
          } else {
            cachedSecondaryScreen = null
            hasSecondaryScreen.value = false
            secondaryScreenLabel.value = ''
          }
        })
      }
      if (perm.state !== 'granted') return
    } else {
      // Permissions API doesn't expose window-management; wait for explicit user gesture
      multiScreenPermission.value = 'prompt'
      return
    }
    const details = await window.getScreenDetails()
    bindScreenDetails(details)
  } catch {
    // ignore if unsupported or denied
  }
}

/**
 * Explicitly request Window Management permission inside a user click gesture
 * so secondary displays are detected cleanly before (or while) opening the Stage.
 */
export async function authorizeMultiScreen() {
  if (!multiScreenSupported.value) {
    return { granted: false, hasSecondary: false }
  }
  try {
    const details = cachedScreenDetails || (await window.getScreenDetails())
    multiScreenPermission.value = 'granted'
    bindScreenDetails(details)

    // If a Stage window is already open and a secondary monitor exists, move it over
    if (stageWinRef && !stageWinRef.closed && cachedSecondaryScreen) {
      applyStageWindowBounds(stageWinRef, cachedSecondaryScreen)
      await tryStageFullscreen(stageWinRef, cachedSecondaryScreen)
    }

    return { granted: true, hasSecondary: hasSecondaryScreen.value }
  } catch (err) {
    if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
      multiScreenPermission.value = 'denied'
    }
    return { granted: false, hasSecondary: false }
  }
}

function applyStageWindowBounds(winRef, targetScreen) {
  if (!winRef || winRef.closed || !targetScreen) return
  try {
    winRef.moveTo(Math.round(targetScreen.availLeft), Math.round(targetScreen.availTop))
    winRef.resizeTo(Math.round(targetScreen.availWidth), Math.round(targetScreen.availHeight))
  } catch {
    // ignore if browser restricts move/resize
  }
}

async function tryStageFullscreen(winRef, targetScreen) {
  if (!winRef || winRef.closed) return false
  try {
    // Never request fullscreen on transient about:blank before #/stage loads
    const href = String(winRef.location?.href || '')
    if (!href || href === 'about:blank') return false
    const doc = winRef.document
    if (!doc || doc.fullscreenElement || doc.webkitFullscreenElement) return true
    const docEl = doc.documentElement
    if (!docEl) return false

    if (docEl.requestFullscreen) {
      await docEl.requestFullscreen(targetScreen ? { screen: targetScreen } : undefined)
      return true
    }
    if (docEl.webkitRequestFullscreen) {
      docEl.webkitRequestFullscreen()
      return true
    }
  } catch {
    // Browser blocked cross-window auto-fullscreen; stage shows faint "双击 / F11 全屏" hint
  }
  return false
}

function schedulePostLoadPlacement(winRef, targetScreen) {
  if (!winRef || winRef.closed) return
  pendingStageAutoPlace = true
  const onStageReady = () => {
    if (!pendingStageAutoPlace) return
    pendingStageAutoPlace = false
    const target = cachedSecondaryScreen || targetScreen
    if (target) {
      applyStageWindowBounds(winRef, target)
      tryStageFullscreen(winRef, target)
    }
  }
  try {
    winRef.addEventListener('load', onStageReady, { once: true })
  } catch {
    // ignore
  }
}

function buildStageWindowFeatures(targetScreen) {
  let features = 'popup=yes,menubar=no,toolbar=no,location=no,status=no,resizable=yes'
  if (targetScreen) {
    features += `,left=${Math.round(targetScreen.availLeft)},top=${Math.round(targetScreen.availTop)},width=${Math.round(targetScreen.availWidth)},height=${Math.round(targetScreen.availHeight)}`
  } else {
    const w = Math.min(1280, Math.max(800, Math.round((window.screen?.availWidth || 1280) * 0.78)))
    const h = Math.min(760, Math.max(520, Math.round((window.screen?.availHeight || 760) * 0.78)))
    const left = Math.round(((window.screen?.availWidth || w) - w) / 2)
    const top = Math.round(((window.screen?.availHeight || h) - h) / 2)
    features += `,left=${left},top=${top},width=${w},height=${h}`
  }
  return features
}

function buildStageUrl() {
  if (typeof window === 'undefined') return '#/stage'
  const base = window.location.href.split('#')[0]
  return `${base}#/stage`
}

function openStageWindowSync({ afterPermissionPrompt = false } = {}) {
  // Reuse live reference if we already opened it
  if (stageWinRef && !stageWinRef.closed) {
    if (cachedSecondaryScreen) {
      applyStageWindowBounds(stageWinRef, cachedSecondaryScreen)
    }
    try {
      stageWinRef.focus()
    } catch {
      // ignore
    }
    if (cachedSecondaryScreen) {
      tryStageFullscreen(stageWinRef, cachedSecondaryScreen)
    }
    broadcastState()
    return { ok: true, reused: true }
  }

  const targetScreen = cachedSecondaryScreen
  const features = buildStageWindowFeatures(targetScreen)

  let opened = null
  try {
    opened = window.open(buildStageUrl(), STAGE_WINDOW_NAME, features)
  } catch {
    opened = null
  }

  if (!opened) {
    popupBlockedNotice.value = true
    stageNotice.value =
      afterPermissionPrompt && multiScreenPermission.value === 'granted'
        ? '已获取副屏权限，请再次点击「打开演示屏」即可自动投放'
        : '弹窗被拦截，请允许浏览器弹窗后重试'
    return { ok: false, blocked: true }
  }

  popupBlockedNotice.value = false
  stageNotice.value = ''
  stageWinRef = opened
  try {
    opened.focus()
  } catch {
    // ignore
  }

  if (targetScreen) {
    applyStageWindowBounds(opened, targetScreen)
    schedulePostLoadPlacement(opened, targetScreen)
  }

  // Push state once stage boots (and stage also requests sync via STAGE_HELLO)
  setTimeout(() => {
    broadcastState()
  }, 220)

  return { ok: true, reused: false }
}

/**
 * Open (or focus) the single controlled Stage window.
 * - When multi-screen permission is already resolved (granted/denied/unsupported),
 *   opens synchronously inside the click gesture directly onto the secondary screen.
 * - On first use while Window Management permission is still 'prompt', requests
 *   permission cleanly on the main window first so the new Stage opens straight on
 *   the secondary monitor without a popup covering the browser permission prompt.
 */
export function openStageWindow() {
  if (typeof window === 'undefined') return { ok: false, blocked: false }
  if (!presenterSupported.value) {
    return { ok: false, blocked: false, unsupported: true }
  }
  if (roleMode === 'master' && !isMaster.value) {
    return { ok: false, blocked: false, notMaster: true }
  }
  popupBlockedNotice.value = false
  stageNotice.value = ''

  // Fast path: reuse existing live window immediately
  if (stageWinRef && !stageWinRef.closed) {
    return openStageWindowSync()
  }

  // First-time Chromium multi-screen path: authorize first so window.open lands directly on secondary screen
  if (
    multiScreenSupported.value &&
    multiScreenPermission.value === 'prompt' &&
    !cachedScreenDetails
  ) {
    authorizeMultiScreen().then(() => {
      openStageWindowSync({ afterPermissionPrompt: true })
    })
    return { ok: true, pendingPermission: true }
  }

  return openStageWindowSync()
}

/**
 * Explicitly move the open Stage window onto the secondary monitor and attempt
 * native multi-screen fullscreen inside a fresh user gesture.
 */
export async function moveStageToSecondaryScreen() {
  if (typeof window === 'undefined' || !presenterSupported.value) return false
  if (roleMode === 'master' && !isMaster.value) return false

  if (multiScreenSupported.value && !cachedScreenDetails) {
    const res = await authorizeMultiScreen()
    if (!res.granted) return false
  }

  const target = cachedSecondaryScreen
  if (!target) return false

  if (stageWinRef && !stageWinRef.closed) {
    applyStageWindowBounds(stageWinRef, target)
    try {
      stageWinRef.focus()
    } catch {
      // ignore
    }
    await tryStageFullscreen(stageWinRef, target)
    broadcastState()
    return true
  }

  const res = openStageWindowSync()
  return Boolean(res.ok)
}

export function focusStageWindow() {
  if (stageWinRef && !stageWinRef.closed) {
    try {
      stageWinRef.focus()
      return true
    } catch {
      // ignore
    }
  }
  // If another tab originally opened the stage or ref was lost after reload,
  // re-opening with the same window name focuses the existing window.
  const res = openStageWindow()
  return res.ok
}

export function closeStageWindow() {
  if (roleMode === 'master' && !isMaster.value) return
  postMsg({ type: 'STAGE_CLOSE', masterId: myWindowId })
  if (stageWinRef && !stageWinRef.closed) {
    try {
      stageWinRef.close()
    } catch {
      // ignore
    }
  }
  stageWinRef = null
  pendingStageAutoPlace = false
  stageConnected.value = false
  stageIsFullscreen.value = false
  popupBlockedNotice.value = false
  stageNotice.value = ''
  lastStageSeenAt = 0
}

// ── Master Election & Incoming Handlers ──

function becomeMaster({ forceClaim = false } = {}) {
  isMaster.value = true
  activeMasterId.value = myWindowId
  otherMasterActive.value = false
  writeMasterLock(myWindowId)
  postMsg({
    type: forceClaim ? 'MASTER_CLAIM' : 'MASTER_ANNOUNCE',
    masterId: myWindowId,
    ts: Date.now(),
  })
  broadcastState()
}

function stepDownMaster(newMasterId) {
  isMaster.value = false
  activeMasterId.value = newMasterId || ''
  otherMasterActive.value = Boolean(newMasterId && newMasterId !== myWindowId)
  clearMasterLockIfMine()
}

export function claimMasterControl() {
  if (roleMode !== 'master') return
  becomeMaster({ forceClaim: true })
}

function handleMasterIncoming(msg) {
  switch (msg.type) {
    case 'MASTER_ANNOUNCE':
    case 'MASTER_HEARTBEAT': {
      if (msg.masterId && msg.masterId !== myWindowId) {
        lastMasterSeenAt = Date.now()
        if (!isMaster.value) {
          activeMasterId.value = msg.masterId
          otherMasterActive.value = true
        } else {
          // Tie-breaker: if two tabs somehow both think they are master,
          // keep the lexicographically smaller ID or whoever started earlier
          if (msg.masterId < myWindowId) {
            stepDownMaster(msg.masterId)
          } else {
            // Re-assert our master status
            writeMasterLock(myWindowId)
            postMsg({ type: 'MASTER_HEARTBEAT', masterId: myWindowId, ts: Date.now() })
          }
        }
      }
      break
    }
    case 'MASTER_CLAIM': {
      if (msg.masterId && msg.masterId !== myWindowId) {
        lastMasterSeenAt = Date.now()
        stepDownMaster(msg.masterId)
      }
      break
    }
    case 'MASTER_PROBE': {
      if (isMaster.value && msg.senderId !== myWindowId) {
        postMsg({ type: 'MASTER_HEARTBEAT', masterId: myWindowId, ts: Date.now() })
      }
      break
    }
    case 'MASTER_RELEASE': {
      if (msg.masterId && msg.masterId === activeMasterId.value && msg.masterId !== myWindowId) {
        // Active master closed — promote ourselves automatically
        becomeMaster({ forceClaim: false })
      }
      break
    }
    case 'STAGE_HELLO': {
      lastStageSeenAt = Date.now()
      stageConnected.value = true
      stageIsFullscreen.value = Boolean(msg.fullscreen)
      popupBlockedNotice.value = false
      stageNotice.value = ''
      if (isMaster.value) {
        if (pendingStageAutoPlace && stageWinRef && !stageWinRef.closed && cachedSecondaryScreen) {
          pendingStageAutoPlace = false
          applyStageWindowBounds(stageWinRef, cachedSecondaryScreen)
          tryStageFullscreen(stageWinRef, cachedSecondaryScreen)
        }
        broadcastState()
      }
      break
    }
    case 'STAGE_HEARTBEAT': {
      lastStageSeenAt = Date.now()
      stageConnected.value = true
      stageIsFullscreen.value = Boolean(msg.fullscreen)
      break
    }
    case 'STAGE_BYE': {
      stageConnected.value = false
      stageIsFullscreen.value = false
      lastStageSeenAt = 0
      if (stageWinRef && stageWinRef.closed) {
        stageWinRef = null
      }
      break
    }
    case 'STAGE_CMD': {
      if (!isMaster.value) break
      lastStageSeenAt = Date.now()
      stageConnected.value = true
      if (msg.action === 'next') {
        presenterNext()
      } else if (msg.action === 'prev') {
        presenterPrev()
      } else if (msg.action === 'blackout') {
        presenterToggleBlackout()
      }
      break
    }
    default:
      break
  }
}

export function initMasterChannel() {
  if (typeof window === 'undefined') return
  if (isLockedStageWindow()) return
  if (!refreshPresenterSupport().supported) return
  if (roleMode === 'master') return

  roleMode = 'master'
  ensureChannel()
  probeScreenDetailsSilently()

  // Check if another active master already holds the lock
  const lock = readMasterLock()
  const lockFresh = lock && Date.now() - lock.updatedAt < MASTER_TTL_MS && lock.masterId !== myWindowId

  if (lockFresh) {
    isMaster.value = false
    activeMasterId.value = lock.masterId
    otherMasterActive.value = true
    lastMasterSeenAt = lock.updatedAt
    postMsg({ type: 'MASTER_PROBE', senderId: myWindowId })
  } else {
    becomeMaster({ forceClaim: false })
  }

  // Ask any already-open stage window to report in
  postMsg({ type: 'STAGE_PING', senderId: myWindowId })

  clearInterval(masterHeartbeatTimer)
  masterHeartbeatTimer = setInterval(() => {
    const now = Date.now()
    if (isMaster.value) {
      writeMasterLock(myWindowId)
      postMsg({ type: 'MASTER_HEARTBEAT', masterId: myWindowId, ts: now })
    } else if (otherMasterActive.value) {
      const currentLock = readMasterLock()
      const expired =
        (!currentLock || now - currentLock.updatedAt > MASTER_TTL_MS) &&
        now - lastMasterSeenAt > MASTER_TTL_MS
      if (expired) {
        becomeMaster({ forceClaim: false })
      }
    }

    // Check stage liveness
    if (stageConnected.value) {
      const refClosed = stageWinRef && stageWinRef.closed
      if (refClosed || (lastStageSeenAt > 0 && now - lastStageSeenAt > STAGE_TTL_MS)) {
        stageConnected.value = false
        stageIsFullscreen.value = false
        if (refClosed) stageWinRef = null
      }
    }
  }, MASTER_HEARTBEAT_MS)

  if (!unloadBound) {
    unloadBound = true
    const onUnload = () => {
      if (roleMode === 'master' && isMaster.value) {
        clearMasterLockIfMine()
        postMsg({ type: 'MASTER_RELEASE', masterId: myWindowId })
      } else if (roleMode === 'stage') {
        postMsg({ type: 'STAGE_BYE' })
      }
    }
    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('pagehide', onUnload)
  }
}

// ── Stage Role Initialization ──

function handleStageIncoming(msg) {
  switch (msg.type) {
    case 'STAGE_SYNC': {
      lastMasterSeenAt = Date.now()
      activeMasterId.value = msg.masterId || ''
      applyStateSnapshot(msg.state)
      break
    }
    case 'MASTER_ANNOUNCE':
    case 'MASTER_CLAIM':
    case 'MASTER_HEARTBEAT': {
      lastMasterSeenAt = Date.now()
      activeMasterId.value = msg.masterId || ''
      if (msg.type === 'MASTER_ANNOUNCE' || msg.type === 'MASTER_CLAIM') {
        postMsg({
          type: 'STAGE_HELLO',
          fullscreen: Boolean(document.fullscreenElement || document.webkitFullscreenElement),
        })
      }
      break
    }
    case 'STAGE_PING': {
      postMsg({
        type: 'STAGE_HELLO',
        fullscreen: Boolean(document.fullscreenElement || document.webkitFullscreenElement),
      })
      break
    }
    case 'MASTER_RELEASE': {
      if (!msg.masterId || msg.masterId === activeMasterId.value) {
        // Wait briefly in case a secondary master promotes itself, otherwise blackout
        setTimeout(() => {
          if (Date.now() - lastMasterSeenAt > 1800) {
            presenterState.stageView = 'blackout'
            presenterState.flowPhase = 'before'
          }
        }, 1900)
      }
      break
    }
    case 'STAGE_CLOSE': {
      presenterState.stageView = 'blackout'
      presenterState.flowPhase = 'before'
      postMsg({ type: 'STAGE_BYE' })
      try {
        window.close()
      } catch {
        // If browser blocks window.close(), stay safely in pure blackout
      }
      break
    }
    default:
      break
  }
}

export function initStageChannel() {
  if (typeof window === 'undefined') return
  markAsStageWindow()
  if (roleMode === 'stage') return

  roleMode = 'stage'
  ensureChannel()

  const getFs = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement)

  postMsg({ type: 'STAGE_HELLO', fullscreen: getFs() })

  clearInterval(stageHeartbeatTimer)
  stageHeartbeatTimer = setInterval(() => {
    postMsg({ type: 'STAGE_HEARTBEAT', fullscreen: getFs() })
  }, STAGE_HEARTBEAT_MS)

  clearInterval(stageWatchdogTimer)
  stageWatchdogTimer = setInterval(() => {
    if (lastMasterSeenAt > 0 && Date.now() - lastMasterSeenAt > MASTER_TTL_MS + 1500) {
      // All main windows closed -> safely return to pure blackout
      if (presenterState.stageView !== 'blackout') {
        presenterState.stageView = 'blackout'
        presenterState.flowPhase = 'before'
      }
    }
  }, 2000)

  if (!unloadBound) {
    unloadBound = true
    const onUnload = () => {
      postMsg({ type: 'STAGE_BYE' })
    }
    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('pagehide', onUnload)
  }
}

export function notifyStageFullscreenChange(isFs) {
  if (roleMode !== 'stage') return
  postMsg({ type: 'STAGE_HEARTBEAT', fullscreen: Boolean(isFs) })
}

export function sendStageCommand(action) {
  if (roleMode !== 'stage') return
  if (action !== 'next' && action !== 'prev' && action !== 'blackout') return
  postMsg({ type: 'STAGE_CMD', action })
}

export function exitStageWindow() {
  if (roleMode !== 'stage') return
  presenterState.stageView = 'blackout'
  presenterState.flowPhase = 'before'
  postMsg({ type: 'STAGE_BYE' })
  try {
    window.close()
  } catch {
    // If browser blocks closing a non-script-opened tab, stay cleanly in pure blackout
  }
}

// ── Playback State Machine Actions (Master Only) ──

export function pushSongToStage(songMeta, totalPages = 1) {
  if (!songMeta) return
  presenterState.songId = Number(songMeta.id)
  presenterState.songMeta = {
    id: Number(songMeta.id),
    bookId: Number(songMeta.bookId),
    displayNo: String(songMeta.displayNo || ''),
    title: String(songMeta.title || ''),
    bookName: String(songMeta.bookName || ''),
  }
  presenterState.totalPages = Math.max(1, Number(totalPages) || 1)
  presenterState.currentPage = 1
  presenterState.flowPhase = 'playing'
  presenterState.stageView = 'slide'
  broadcastState()
}

export function updatePresenterTotalPages(totalPages) {
  const safeTotal = Math.max(1, Number(totalPages) || 1)
  presenterState.totalPages = safeTotal
  if (presenterState.currentPage > safeTotal) {
    presenterState.currentPage = safeTotal
    broadcastState()
  }
}

/**
 * Advance along the linear presenter timeline:
 * blackout(before) -> Page 1 -> ... -> LastPage -> blackout(after)
 */
export function presenterNext() {
  if (!presenterState.songId) return

  if (presenterState.flowPhase === 'before') {
    presenterState.currentPage = 1
    presenterState.flowPhase = 'playing'
    presenterState.stageView = 'slide'
    broadcastState()
    return
  }

  if (presenterState.flowPhase === 'manual-blackout') {
    presenterState.flowPhase = 'playing'
    presenterState.stageView = 'slide'
    broadcastState()
    return
  }

  if (presenterState.flowPhase === 'playing') {
    if (presenterState.currentPage < presenterState.totalPages) {
      presenterState.currentPage++
      presenterState.stageView = 'slide'
    } else {
      presenterState.flowPhase = 'after'
      presenterState.stageView = 'blackout'
    }
    broadcastState()
    return
  }

  // flowPhase === 'after': stay safely on pure blackout, never exit to TOC
}

/**
 * Move backward along the linear presenter timeline:
 * blackout(after) -> LastPage -> ... -> Page 1 -> blackout(before)
 */
export function presenterPrev() {
  if (!presenterState.songId) return

  if (presenterState.flowPhase === 'after') {
    presenterState.currentPage = presenterState.totalPages
    presenterState.flowPhase = 'playing'
    presenterState.stageView = 'slide'
    broadcastState()
    return
  }

  if (presenterState.flowPhase === 'manual-blackout') {
    presenterState.flowPhase = 'playing'
    presenterState.stageView = 'slide'
    broadcastState()
    return
  }

  if (presenterState.flowPhase === 'playing') {
    if (presenterState.currentPage > 1) {
      presenterState.currentPage--
      presenterState.stageView = 'slide'
    } else {
      presenterState.flowPhase = 'before'
      presenterState.stageView = 'blackout'
    }
    broadcastState()
    return
  }

  // flowPhase === 'before': stay safely on pure blackout
}

export function presenterJumpToPage(pageNum) {
  if (!presenterState.songId) return
  const clamped = Math.max(1, Math.min(presenterState.totalPages, Number(pageNum) || 1))
  presenterState.currentPage = clamped
  presenterState.flowPhase = 'playing'
  presenterState.stageView = 'slide'
  broadcastState()
}

export function presenterGoEndBlackout() {
  if (!presenterState.songId) return
  presenterState.currentPage = presenterState.totalPages
  presenterState.flowPhase = 'after'
  presenterState.stageView = 'blackout'
  broadcastState()
}

export function presenterToggleBlackout() {
  if (!presenterState.songId) return
  if (presenterState.flowPhase === 'playing') {
    presenterState.stageView = 'blackout'
    presenterState.flowPhase = 'manual-blackout'
    broadcastState()
    return
  }
  if (presenterState.flowPhase === 'manual-blackout') {
    presenterState.flowPhase = 'playing'
    presenterState.stageView = 'slide'
    broadcastState()
  }
  // flowPhase === 'after' (end blackout) or 'before' (pre-song blackout):
  // never restore slide via blackout toggle
}

export function setStageToBlackout() {
  presenterState.stageView = 'blackout'
  presenterState.flowPhase = presenterState.songId ? 'manual-blackout' : 'before'
  broadcastState()
}

export function usePresenterChannel() {
  const nextFrameInfo = computed(() => {
    if (!presenterState.songId) {
      return { kind: 'blackout', pageNum: null, label: '纯黑屏' }
    }
    if (presenterState.flowPhase === 'before') {
      return { kind: 'slide', pageNum: 1, label: '第 1 页' }
    }
    if (presenterState.flowPhase === 'manual-blackout') {
      return {
        kind: 'slide',
        pageNum: presenterState.currentPage,
        label: `恢复第 ${presenterState.currentPage} 页`,
      }
    }
    if (presenterState.flowPhase === 'playing') {
      if (presenterState.currentPage < presenterState.totalPages) {
        return {
          kind: 'slide',
          pageNum: presenterState.currentPage + 1,
          label: `第 ${presenterState.currentPage + 1} 页`,
        }
      }
      return { kind: 'blackout', pageNum: null, label: '纯黑屏' }
    }
    return { kind: 'blackout', pageNum: null, label: '放映已结束' }
  })

  const stageStatusLabel = computed(() => {
    if (presenterState.stageView === 'blackout') return '纯黑屏'
    if (presenterState.songId) {
      return `第 ${presenterState.currentPage} / ${presenterState.totalPages} 页`
    }
    return '纯黑屏'
  })

  const isManualBlackout = computed(
    () =>
      presenterState.stageView === 'blackout' &&
      presenterState.flowPhase === 'manual-blackout'
  )

  const canToggleBlackout = computed(
    () =>
      Boolean(presenterState.songId) &&
      (presenterState.flowPhase === 'playing' ||
        presenterState.flowPhase === 'manual-blackout')
  )

  return {
    presenterState,
    presenterSupported,
    presenterUnsupportedReason,
    isMaster,
    activeMasterId,
    otherMasterActive,
    stageConnected,
    stageIsFullscreen,
    popupBlockedNotice,
    stageNotice,
    multiScreenSupported,
    multiScreenPermission,
    hasSecondaryScreen,
    secondaryScreenLabel,
    nextFrameInfo,
    stageStatusLabel,
    isManualBlackout,
    canToggleBlackout,
    refreshPresenterSupport,
    initMasterChannel,
    initStageChannel,
    notifyStageFullscreenChange,
    sendStageCommand,
    exitStageWindow,
    claimMasterControl,
    authorizeMultiScreen,
    openStageWindow,
    moveStageToSecondaryScreen,
    focusStageWindow,
    closeStageWindow,
    pushSongToStage,
    updatePresenterTotalPages,
    presenterNext,
    presenterPrev,
    presenterJumpToPage,
    presenterGoEndBlackout,
    presenterToggleBlackout,
    setStageToBlackout,
    broadcastState,
  }
}
