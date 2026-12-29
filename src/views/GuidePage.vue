<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { DEFAULT_SITE_CONFIG, loadSiteConfig } from '@/config/siteConfig.js'
import { initUserPrefs } from '@/config/userPrefs.js'

const CONTACT_EMAIL = 'ironpillarsjq@outlook.com'

const GUIDE_CARDS = [
  {
    id: 'find',
    title: '找歌与目录',
    points: [
      '点编号即开，悬停速览歌名',
      '按 / 搜索编号、歌名或首字母',
      '右侧控制台切诗集与网格 / 列表',
    ],
  },
  {
    id: 'read',
    title: '阅谱与调谱',
    points: [
      '支持移调、缩放、和弦与段落高亮',
      '点顶栏歌号或按 G 键快速跳号',
      '多曲调曲目支持顶栏一键切换',
    ],
  },
  {
    id: 'project',
    title: '投影与演讲者',
    points: [
      '全屏零干扰放映，右键可返回目录',
      '演讲者双窗同步，预演下页与黑屏',
      '支持拖动分栏与数字键盘精确切歌',
    ],
  },
  {
    id: 'prefs',
    title: '偏好与离线',
    points: [
      '「显示设置」调主题字号并实时预览',
      '偏好自动保存，放映期锁定防误触',
      '「离线缓存」存本地，断网也能用',
    ],
  },
]

const SHORTCUT_GROUPS = [
  {
    title: '目录',
    items: [
      { keys: ['/'], desc: '展开并搜索' },
      { keys: ['Enter'], desc: '打开匹配曲目' },
      { keys: ['1–9'], desc: '选多曲调' },
      { keys: ['Esc'], desc: '返回 / 收起' },
    ],
  },
  {
    title: '阅谱',
    items: [
      { keys: ['G'], desc: '快速跳号' },
      { keys: ['[', ']'], desc: '移调（0 复位）' },
      { keys: ['-', '+'], desc: '缩放字号' },
      { keys: ['C'], desc: '开关和弦' },
    ],
  },
  {
    title: '投影 · 演讲者',
    items: [
      { keys: ['←', '→'], desc: '上下翻页' },
      { keys: ['B'], desc: '切换纯黑屏' },
      { keys: ['G'], desc: '序号速切' },
      { keys: ['F11'], desc: '全屏 / 退出' },
    ],
  },
]

const router = useRouter()
const siteConfig = ref(DEFAULT_SITE_CONFIG)
const scrollContainerRef = ref(null)
const isScrolled = ref(false)
const copied = ref(false)
let copyTimer = null

function goBack() {
  router.push({ name: 'toc' })
}

function onScroll() {
  const el = scrollContainerRef.value
  if (!el) return
  isScrolled.value = el.scrollTop > 8
}

async function copyEmail() {
  let ok = false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(CONTACT_EMAIL)
      ok = true
    }
  } catch {
    ok = false
  }

  if (!ok) {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = CONTACT_EMAIL
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      ok = document.execCommand('copy')
      document.body.removeChild(textarea)
    } catch {
      ok = false
    }
  }

  if (ok) {
    copied.value = true
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 2000)
  }
}

function onKeydown(e) {
  if (e.key === 'Escape') {
    e.preventDefault()
    goBack()
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  const cfg = await loadSiteConfig(import.meta.env.BASE_URL)
  siteConfig.value = cfg
  initUserPrefs(cfg)
  document.title = `使用指南 · ${cfg.siteTitle}`
})

onBeforeUnmount(() => {
  clearTimeout(copyTimer)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="guide-shell">
    <div ref="scrollContainerRef" class="guide-scroll" @scroll="onScroll">
      <!-- Sticky Translucent Frosted Header -->
      <header :class="['guide-header', { 'is-scrolled': isScrolled }]">
        <div class="guide-header-inner">
          <div class="guide-header-left">
            <button
              type="button"
              class="ui-btn-icon"
              aria-label="返回目录"
              title="返回目录 (Esc)"
              @click="goBack"
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.1"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <div class="guide-brand">
              <svg
                class="guide-brand-logo"
                width="24"
                height="24"
                viewBox="0 0 32 32"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4.5 8.5c3.2-1 7-.6 9.5 1.3v14.2c-2.5-1.5-6.3-1.9-9.5-1V8.5Z"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linejoin="round"
                />
                <path
                  d="M23.5 8.5c-3.2-1-7-.6-9.5 1.3v14.2c2.5-1.5 6.3-1.9 9.5-1V8.5Z"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linejoin="round"
                />
                <path
                  d="M21.8 19.6V8.8l6-1.5v3.2"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <circle cx="19.6" cy="20" r="2.4" fill="currentColor" />
              </svg>
              <h1 class="guide-brand-title">使用指南</h1>
            </div>
          </div>

          <span class="guide-brand-pill">{{ siteConfig.siteTitle }} · HymnFlow</span>
        </div>
      </header>

      <!-- Main Centered Content -->
      <main class="guide-main">
        <!-- Core Usage (2x2 Scannable Bullet Cards) -->
        <section class="guide-section" aria-labelledby="usage-heading">
          <h2 id="usage-heading" class="section-heading">快速上手</h2>
          <div class="feature-grid">
            <article v-for="card in GUIDE_CARDS" :key="card.id" class="guide-card feature-card">
              <div class="feature-head">
                <span class="feature-icon" aria-hidden="true">
                  <svg
                    v-if="card.id === 'find'"
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <circle cx="11" cy="11" r="7.5" />
                    <path d="m20.5 20.5-4.2-4.2" />
                  </svg>
                  <svg
                    v-else-if="card.id === 'read'"
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M9 18V5l12-2v13" />
                    <circle cx="6" cy="18" r="3" />
                    <circle cx="18" cy="16" r="3" />
                  </svg>
                  <svg
                    v-else-if="card.id === 'project'"
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <rect x="2" y="4" width="20" height="13" rx="2" />
                    <path d="M8 21h8" />
                    <path d="M12 17v4" />
                  </svg>
                  <svg
                    v-else
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <line x1="4" y1="21" x2="4" y2="14" />
                    <line x1="4" y1="10" x2="4" y2="3" />
                    <line x1="12" y1="21" x2="12" y2="12" />
                    <line x1="12" y1="8" x2="12" y2="3" />
                    <line x1="20" y1="21" x2="20" y2="16" />
                    <line x1="20" y1="12" x2="20" y2="3" />
                    <line x1="2" y1="14" x2="6" y2="14" />
                    <line x1="10" y1="8" x2="14" y2="8" />
                    <line x1="18" y1="16" x2="22" y2="16" />
                  </svg>
                </span>
                <h3 class="feature-title">{{ card.title }}</h3>
              </div>

              <ul class="feature-points">
                <li v-for="pt in card.points" :key="pt" class="feature-point">
                  <span class="point-dot" aria-hidden="true" />
                  <span>{{ pt }}</span>
                </li>
              </ul>
            </article>
          </div>
        </section>

        <!-- Compact 3-Column Shortcut Matrix -->
        <section class="guide-section" aria-labelledby="shortcuts-heading">
          <h2 id="shortcuts-heading" class="section-heading">快捷键</h2>
          <div class="guide-card shortcuts-card">
            <div v-for="group in SHORTCUT_GROUPS" :key="group.title" class="shortcut-group">
              <div class="shortcut-group-title">{{ group.title }}</div>
              <ul class="shortcut-list">
                <li v-for="item in group.items" :key="item.desc" class="shortcut-row">
                  <span class="shortcut-keys">
                    <kbd v-for="k in item.keys" :key="k" class="guide-kbd">{{ k }}</kbd>
                  </span>
                  <span class="shortcut-desc">{{ item.desc }}</span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        <!-- Minimal Contact Bar -->
        <section class="guide-section" aria-labelledby="contact-heading">
          <h2 id="contact-heading" class="section-heading">反馈与联系</h2>
          <div class="guide-card contact-card">
            <div class="contact-lead">
              <span class="contact-icon" aria-hidden="true">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
              </span>
              <div class="contact-meta">
                <div class="contact-email">{{ CONTACT_EMAIL }}</div>
                <div class="contact-desc">勘误或建议，欢迎来信</div>
              </div>
            </div>

            <div class="contact-actions">
              <a
                :href="`mailto:${CONTACT_EMAIL}`"
                class="ui-btn ui-btn-primary ui-sm contact-mail-link"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.1"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="m22 2-7 20-4-9-9-4Z" />
                  <path d="M22 2 11 13" />
                </svg>
                <span>发邮件</span>
              </a>

              <button
                type="button"
                :class="['ui-btn', 'ui-btn-secondary', 'ui-sm', { active: copied }]"
                :title="copied ? '已复制到剪贴板' : '复制邮箱地址'"
                @click="copyEmail"
              >
                <svg
                  v-if="!copied"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                <svg
                  v-else
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span>{{ copied ? '已复制' : '复制' }}</span>
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  </div>
</template>

<style scoped>
.guide-shell {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--ui-canvas-bg);
  color: var(--ui-text);
  transition: background 0.25s ease, color 0.25s ease;
}

.guide-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scroll-behavior: smooth;
}

/* ── Sticky Translucent Frosted Header ── */
.guide-header {
  position: sticky;
  top: 0;
  z-index: 25;
  height: 64px;
  padding: 0 2rem;
  display: flex;
  align-items: center;
  background: var(--ui-header-bg);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border-bottom: 1px solid transparent;
  transition: background 0.22s ease, border-color 0.22s ease, box-shadow 0.22s ease;
}

.guide-header.is-scrolled {
  background: var(--ui-header-scrolled-bg);
  backdrop-filter: blur(20px) saturate(175%);
  -webkit-backdrop-filter: blur(20px) saturate(175%);
  border-bottom-color: var(--ui-header-border);
  box-shadow: var(--ui-header-shadow);
}

.guide-header-inner {
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.guide-header-left {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.guide-brand {
  display: inline-flex;
  align-items: center;
  gap: 0.48rem;
  min-width: 0;
}

.guide-brand-logo {
  flex-shrink: 0;
  color: var(--ui-accent);
}

.guide-brand-title {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--ui-text-strong);
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.guide-brand-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.65rem;
  border-radius: var(--ui-radius-pill);
  background: var(--ui-accent-soft-bg);
  border: 1px solid var(--ui-accent-soft-border);
  color: var(--ui-accent);
  font-size: 0.74rem;
  font-weight: 600;
  letter-spacing: 0.03em;
  white-space: nowrap;
}

/* ── Main Editorial Canvas ── */
.guide-main {
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
  padding: 1.15rem 2rem 2.75rem;
  display: flex;
  flex-direction: column;
  gap: 1.55rem;
}

.guide-section {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.section-heading {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--ui-text-muted);
  letter-spacing: 0.06em;
  padding-left: 0.2rem;
}

.guide-card {
  background: var(--ui-card-bg);
  backdrop-filter: blur(14px) saturate(150%);
  -webkit-backdrop-filter: blur(14px) saturate(150%);
  border: 1px solid var(--ui-card-border);
  border-radius: var(--ui-radius-lg);
  box-shadow: var(--ui-card-shadow);
  transition: border-color 0.2s ease, box-shadow 0.2s ease, background 0.25s ease;
}

/* ── Core Usage 2x2 Grid ── */
.feature-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.85rem;
}

.feature-card {
  padding: 1.05rem 1.2rem;
  display: flex;
  flex-direction: column;
  gap: 0.72rem;
}

.feature-card:hover {
  border-color: var(--ui-accent-soft-border);
}

.feature-head {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.feature-icon {
  width: 30px;
  height: 30px;
  border-radius: var(--ui-radius-md);
  background: var(--ui-accent-soft-bg);
  color: var(--ui-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.feature-title {
  margin: 0;
  font-size: 0.94rem;
  font-weight: 700;
  color: var(--ui-text-strong);
  letter-spacing: 0.01em;
}

.feature-points {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0.42rem;
}

.feature-point {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.84rem;
  color: var(--ui-text-muted);
  line-height: 1.45;
}

.point-dot {
  width: 4.5px;
  height: 4.5px;
  border-radius: 50%;
  background: var(--ui-accent);
  opacity: 0.65;
  flex-shrink: 0;
}

/* ── 3-Column Shortcut Matrix ── */
.shortcuts-card {
  padding: 1.05rem 1.25rem;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1.15rem 1.65rem;
}

.shortcut-group {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  min-width: 0;
}

.shortcut-group-title {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--ui-text-strong);
  letter-spacing: 0.03em;
  padding-bottom: 0.42rem;
  border-bottom: 1px solid var(--ui-divider);
}

.shortcut-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0.46rem;
}

.shortcut-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  min-height: 24px;
}

.shortcut-keys {
  display: inline-flex;
  align-items: center;
  gap: 0.24rem;
  flex-shrink: 0;
}

.guide-kbd {
  min-width: 22px;
  height: 22px;
  padding: 0 0.4rem;
  border-radius: var(--ui-radius-xs);
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  box-shadow: 0 1px 0 var(--ui-border);
  color: var(--ui-text-strong);
  font-family: inherit;
  font-size: 0.72rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.shortcut-desc {
  font-size: 0.81rem;
  color: var(--ui-text-muted);
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── Minimal Contact Bar ── */
.contact-card {
  padding: 0.95rem 1.2rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.contact-lead {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
  flex: 1 1 240px;
}

.contact-icon {
  width: 34px;
  height: 34px;
  border-radius: var(--ui-radius-md);
  background: var(--ui-accent-soft-bg);
  color: var(--ui-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.contact-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
}

.contact-email {
  font-size: 0.94rem;
  font-weight: 700;
  color: var(--ui-text-strong);
  word-break: break-all;
  -webkit-user-select: text;
  user-select: text;
}

.contact-desc {
  font-size: 0.8rem;
  color: var(--ui-text-muted);
}

.contact-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  flex-shrink: 0;
}

.contact-mail-link {
  text-decoration: none;
}

/* ── Responsive ── */
@media (max-width: 780px) {
  .shortcuts-card {
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }
}

@media (max-width: 680px) {
  .guide-header {
    height: 56px;
    padding: 0 1rem;
  }

  .guide-main {
    padding: 0.9rem 1rem 2.25rem;
    gap: 1.25rem;
  }

  .feature-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .feature-card,
  .shortcuts-card,
  .contact-card {
    padding: 0.95rem 1.05rem;
  }

  .contact-actions {
    width: 100%;
  }

  .contact-actions > * {
    flex: 1 1 0;
  }
}
</style>
