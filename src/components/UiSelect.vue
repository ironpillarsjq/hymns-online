<script setup>
import { ref, computed, watch, nextTick, onBeforeUnmount, useSlots } from 'vue'

const props = defineProps({
  modelValue: {
    type: [String, Number, Boolean],
    default: '',
  },
  options: {
    type: Array,
    default: () => [],
  },
  size: {
    type: String,
    default: 'md', // 'lg' | 'md' | 'sm'
    validator: (v) => v === 'lg' || v === 'md' || v === 'sm',
  },
  variant: {
    type: String,
    default: 'capsule', // 'capsule' | 'segment'
    validator: (v) => v === 'capsule' || v === 'segment',
  },
  block: {
    type: Boolean,
    default: null, // defaults to true for 'md' capsule, false for 'sm' or 'segment'
  },
  placeholder: {
    type: String,
    default: '请选择',
  },
  menuTitle: {
    type: String,
    default: '',
  },
  hideMenuHeader: {
    type: Boolean,
    default: false,
  },
  ariaLabel: {
    type: String,
    default: '',
  },
  title: {
    type: String,
    default: '',
  },
  disabled: {
    type: Boolean,
    default: false,
  },
  showTriggerMeta: {
    type: Boolean,
    default: false,
  },
  showTriggerSwatch: {
    type: Boolean,
    default: false,
  },
  maxMenuHeight: {
    type: Number,
    default: 268,
  },
})

const emit = defineEmits(['update:modelValue', 'change'])
const slots = useSlots()

const triggerRef = ref(null)
const capsuleRef = ref(null)
const listRef = ref(null)

const isMounted = ref(false)
const isExpanded = ref(false)
const isClosing = ref(false)
const opensUp = ref(false)
const highlightedIndex = ref(-1)
const pickedValue = ref(null)

const capsuleBox = ref({
  top: 0,
  left: 0,
  width: 0,
  height: 0,
  radius: 18,
})

let openRafId = 0
let pickTimer = null
let closeTimer = null
let listenersAttached = false

const isLg = computed(() => props.size === 'lg')
const isSm = computed(() => props.size === 'sm')
const isSegment = computed(() => props.variant === 'segment')
const isBlock = computed(() =>
  props.block !== null ? props.block : !isSm.value && !isSegment.value
)

const normalizedOptions = computed(() =>
  (props.options || []).map((opt) => {
    if (opt && typeof opt === 'object') {
      return {
        value: opt.value,
        label: String(opt.label ?? opt.value ?? ''),
        triggerLabel: opt.triggerLabel != null ? String(opt.triggerLabel) : '',
        title: opt.title != null ? String(opt.title) : '',
        meta: opt.meta != null ? String(opt.meta) : '',
        swatch: opt.swatch ? String(opt.swatch) : '',
        swatchBorder: opt.swatchBorder ? String(opt.swatchBorder) : '',
        disabled: Boolean(opt.disabled),
      }
    }
    return {
      value: opt,
      label: String(opt ?? ''),
      triggerLabel: '',
      title: '',
      meta: '',
      swatch: '',
      swatchBorder: '',
      disabled: false,
    }
  })
)

const selectedOption = computed(() =>
  normalizedOptions.value.find((opt) => opt.value === props.modelValue) || null
)

const isIconPlaceholder = computed(
  () => !selectedOption.value && Boolean(slots.placeholder)
)

const displayLabel = computed(() =>
  selectedOption.value
    ? selectedOption.value.triggerLabel || selectedOption.value.label
    : props.placeholder
)

const headLabel = computed(() =>
  selectedOption.value
    ? selectedOption.value.label
    : props.menuTitle || props.placeholder
)

const capsuleStyle = computed(() => ({
  top: `${capsuleBox.value.top}px`,
  left: `${capsuleBox.value.left}px`,
  width: `${capsuleBox.value.width}px`,
  height: `${capsuleBox.value.height}px`,
  borderRadius: `${capsuleBox.value.radius}px`,
}))

function clearTimers() {
  if (openRafId) {
    cancelAnimationFrame(openRafId)
    openRafId = 0
  }
  if (pickTimer) {
    clearTimeout(pickTimer)
    pickTimer = null
  }
  if (closeTimer) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
}

function attachGlobalListeners() {
  if (listenersAttached || typeof window === 'undefined') return
  listenersAttached = true
  document.addEventListener('pointerdown', onOutsidePointerDown, true)
  window.addEventListener('keydown', onOpenKeydown, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportScroll, true)
}

function detachGlobalListeners() {
  if (!listenersAttached || typeof window === 'undefined') return
  listenersAttached = false
  document.removeEventListener('pointerdown', onOutsidePointerDown, true)
  window.removeEventListener('keydown', onOpenKeydown, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportScroll, true)
}

function findNextEnabledIndex(startIdx, direction = 1) {
  const opts = normalizedOptions.value
  const len = opts.length
  if (!len) return -1
  let idx = startIdx
  for (let i = 0; i < len; i++) {
    idx = (idx + direction + len) % len
    if (!opts[idx].disabled) return idx
  }
  return -1
}

function measureTargetWidth(rect) {
  const vw = window.innerWidth
  const maxAllowed = Math.max(120, vw - 20)

  if (isBlock.value) {
    // Subtle +8px horizontal capsule breathing on expand
    return Math.min(maxAllowed, Math.round(rect.width + 8))
  }

  // Compact trigger: measure natural width needed by longest option
  let naturalWidth = rect.width + (props.hideMenuHeader ? 16 : 26)
  const listEl = listRef.value
  if (listEl) {
    const optionEls = listEl.querySelectorAll('.ui-select-option')
    optionEls.forEach((el) => {
      const swatchEl = el.querySelector('.ui-select-swatch')
      const labelEl = el.querySelector('.ui-select-option-label')
      const rightEl = el.querySelector('.ui-select-option-right')
      const swatchW = swatchEl ? 18 : 0
      const labelW = labelEl ? labelEl.scrollWidth : 0
      const rightW = rightEl ? rightEl.offsetWidth : 0
      const chromePad = props.hideMenuHeader
        ? (isSm.value ? 34 : 42)
        : (isSm.value ? 42 : 48)
      const needed = swatchW + labelW + rightW + chromePad
      if (needed > naturalWidth) naturalWidth = needed
    })
  }
  const minCompactW = props.hideMenuHeader
    ? (isSm.value ? 82 : 94)
    : (isSm.value ? 128 : 148)
  return Math.min(maxAllowed, Math.max(minCompactW, Math.ceil(naturalWidth)))
}

async function open() {
  if (props.disabled || !normalizedOptions.value.length) return
  const triggerEl = triggerRef.value
  if (!triggerEl) return

  clearTimers()
  const rect = triggerEl.getBoundingClientRect()
  const closedRadius = isSegment.value ? (isSm.value ? 5 : 7) : Math.round(rect.height / 2)

  capsuleBox.value = {
    top: Math.round(rect.top),
    left: Math.round(rect.left),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    radius: closedRadius,
  }

  isExpanded.value = false
  isClosing.value = false
  pickedValue.value = null
  isMounted.value = true

  const activeIdx = normalizedOptions.value.findIndex(
    (opt) => opt.value === props.modelValue && !opt.disabled
  )
  highlightedIndex.value = activeIdx >= 0 ? activeIdx : findNextEnabledIndex(-1, 1)

  attachGlobalListeners()
  await nextTick()

  if (!isMounted.value || !capsuleRef.value) return

  const targetWidth = measureTargetWidth(rect)
  const vw = window.innerWidth
  const vh = window.innerHeight

  // Compute horizontal anchor
  let targetLeft
  if (isBlock.value) {
    targetLeft = Math.round(rect.left - (targetWidth - rect.width) / 2)
  } else if (isSegment.value && props.hideMenuHeader) {
    targetLeft = Math.round(rect.right - targetWidth)
  } else {
    targetLeft = Math.round(rect.left - 4)
    if (targetLeft + targetWidth > vw - 12) {
      targetLeft = Math.round(rect.right + 4 - targetWidth)
    }
  }
  targetLeft = Math.max(10, Math.min(vw - targetWidth - 10, targetLeft))

  // Measure vertical height from actual rendered option list
  const listEl = listRef.value
  const listScrollH = listEl
    ? listEl.scrollHeight
    : normalizedOptions.value.length * (isSm.value ? 31 : 38) + 12
  const headH = props.hideMenuHeader
    ? 0
    : isSegment.value
      ? (isSm.value ? 28 : 34)
      : Math.round(rect.height)
  const rawTotalH = props.hideMenuHeader
    ? listScrollH + 2
    : headH + 1 + listScrollH + 2

  const spaceBelow = vh - rect.top - 12
  const spaceAbove = rect.bottom - 12
  const shouldOpenUp = rawTotalH > spaceBelow && spaceAbove > spaceBelow
  opensUp.value = shouldOpenUp

  const availH = shouldOpenUp ? spaceAbove : spaceBelow
  const cappedH = Math.min(
    rawTotalH,
    headH + props.maxMenuHeight + (props.hideMenuHeader ? 2 : 3)
  )
  const minOpenH = props.hideMenuHeader ? 36 : headH + 44
  const targetHeight = Math.round(Math.max(minOpenH, Math.min(cappedH, availH)))

  const targetTop = shouldOpenUp
    ? Math.max(10, Math.round(rect.bottom - targetHeight + 2))
    : Math.max(10, Math.round(rect.top - 2))

  const openRadius = isSm.value ? 16 : 20

  // Force paint of initial closed pill state before morphing
  void capsuleRef.value.offsetHeight

  openRafId = requestAnimationFrame(() => {
    openRafId = 0
    if (!isMounted.value || isClosing.value) return
    capsuleBox.value = {
      top: targetTop,
      left: targetLeft,
      width: targetWidth,
      height: targetHeight,
      radius: openRadius,
    }
    isExpanded.value = true

    nextTick(() => {
      const activeEl = listRef.value?.querySelector('.ui-select-option.is-active')
      activeEl?.scrollIntoView?.({ block: 'nearest' })
    })
  })
}

function close({ restoreFocus = false } = {}) {
  if (!isMounted.value || isClosing.value) return
  clearTimers()
  detachGlobalListeners()

  isClosing.value = true
  isExpanded.value = false

  const triggerEl = triggerRef.value
  if (triggerEl) {
    const rect = triggerEl.getBoundingClientRect()
    capsuleBox.value = {
      top: Math.round(rect.top),
      left: Math.round(rect.left),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      radius: isSegment.value ? (isSm.value ? 5 : 7) : Math.round(rect.height / 2),
    }
  }

  closeTimer = setTimeout(() => {
    closeTimer = null
    isMounted.value = false
    isClosing.value = false
    pickedValue.value = null
    if (restoreFocus) {
      triggerRef.value?.focus?.({ preventScroll: true })
    }
  }, 270)
}

function toggle() {
  if (isMounted.value && !isClosing.value) {
    close({ restoreFocus: true })
  } else {
    open()
  }
}

function selectOption(opt) {
  if (!opt || opt.disabled || isClosing.value) return
  pickedValue.value = opt.value

  if (opt.value !== props.modelValue) {
    emit('update:modelValue', opt.value)
    emit('change', opt.value)
  }

  if (pickTimer) clearTimeout(pickTimer)
  // Brief micro-beat so user sees the checkmark land & trigger width updates before smooth contraction
  pickTimer = setTimeout(() => {
    pickTimer = null
    nextTick(() => {
      close({ restoreFocus: true })
    })
  }, 85)
}

function onTriggerKeydown(e) {
  if (props.disabled) return
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    open()
  }
}

function onOpenKeydown(e) {
  if (!isMounted.value || isClosing.value) return

  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopImmediatePropagation()
    e.stopPropagation()
    close({ restoreFocus: true })
    return
  }

  if (e.key === 'Tab') {
    close()
    return
  }

  if (e.key === 'ArrowDown') {
    e.preventDefault()
    e.stopPropagation()
    highlightedIndex.value = findNextEnabledIndex(highlightedIndex.value, 1)
    scrollHighlightedIntoView()
    return
  }

  if (e.key === 'ArrowUp') {
    e.preventDefault()
    e.stopPropagation()
    const base = highlightedIndex.value < 0 ? 0 : highlightedIndex.value
    highlightedIndex.value = findNextEnabledIndex(base, -1)
    scrollHighlightedIntoView()
    return
  }

  if (e.key === 'Home') {
    e.preventDefault()
    e.stopPropagation()
    highlightedIndex.value = findNextEnabledIndex(-1, 1)
    scrollHighlightedIntoView()
    return
  }

  if (e.key === 'End') {
    e.preventDefault()
    e.stopPropagation()
    highlightedIndex.value = findNextEnabledIndex(0, -1)
    scrollHighlightedIntoView()
    return
  }

  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    e.stopPropagation()
    const opt = normalizedOptions.value[highlightedIndex.value]
    if (opt && !opt.disabled) {
      selectOption(opt)
    }
  }
}

function scrollHighlightedIntoView() {
  nextTick(() => {
    const items = listRef.value?.querySelectorAll('.ui-select-option')
    const el = items?.[highlightedIndex.value]
    el?.scrollIntoView?.({ block: 'nearest' })
  })
}

function onOutsidePointerDown(e) {
  if (!isMounted.value || isClosing.value) return
  const target = e.target
  if (capsuleRef.value && capsuleRef.value.contains(target)) return
  if (triggerRef.value && triggerRef.value.contains(target)) return
  close()
}

function onViewportChange() {
  if (isMounted.value && !isClosing.value) close()
}

function onViewportScroll(e) {
  if (!isMounted.value || isClosing.value) return
  if (capsuleRef.value && capsuleRef.value.contains(e.target)) return
  close()
}

watch(
  () => props.disabled,
  (val) => {
    if (val && isMounted.value) close()
  }
)

onBeforeUnmount(() => {
  clearTimers()
  detachGlobalListeners()
})

defineExpose({ open, close })
</script>

<template>
  <div :class="['ui-select-root', { 'is-block': isBlock, 'is-segment': isSegment }]">
    <button
      ref="triggerRef"
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="isMounted && !isClosing"
      :aria-label="ariaLabel || title || placeholder"
      :title="title || undefined"
      :disabled="disabled"
      :class="
        isSegment
          ? ['ui-seg-item', 'ui-select-seg-trigger', { active: Boolean(selectedOption), 'is-morphing': isMounted }]
          : ['ui-select-trigger', { 'ui-lg': isLg, 'ui-sm': isSm, 'is-morphing': isMounted }]
      "
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <span
        v-if="showTriggerSwatch && selectedOption?.swatch"
        class="ui-select-swatch"
        :style="{ background: selectedOption.swatch, borderColor: selectedOption.swatchBorder || 'transparent' }"
        aria-hidden="true"
      />
      <span
        v-if="isIconPlaceholder"
        class="ui-select-placeholder-icon"
        aria-hidden="true"
      >
        <slot name="placeholder" />
      </span>
      <span
        v-else
        :class="
          isSegment
            ? 'ui-select-seg-label'
            : ['ui-select-label', { 'is-placeholder': !selectedOption }]
        "
      >
        {{ displayLabel }}
      </span>
      <span
        v-if="!isSegment && showTriggerMeta && selectedOption?.meta"
        class="ui-select-trigger-meta"
      >
        {{ selectedOption.meta }}
      </span>
      <span v-if="!isIconPlaceholder" class="ui-select-chevron" aria-hidden="true">
        <svg
          :width="isSegment ? 11 : (isSm ? 13 : 14)"
          :height="isSegment ? 11 : (isSm ? 13 : 14)"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </span>
    </button>

    <Teleport to="body">
      <div
        v-if="isMounted"
        ref="capsuleRef"
        :class="[
          'ui-select-capsule',
          {
            'ui-lg': isLg,
            'ui-sm': isSm,
            'is-expanded': isExpanded,
            'is-closing': isClosing,
            'opens-up': opensUp,
            'is-headless': hideMenuHeader,
          },
        ]"
        :style="capsuleStyle"
      >
        <template v-if="!hideMenuHeader">
          <button
            type="button"
            class="ui-select-head"
            tabindex="-1"
            :aria-label="`收起${ariaLabel || '下拉菜单'}`"
            @click="close({ restoreFocus: true })"
          >
            <span class="ui-select-head-main">
              <span
                v-if="selectedOption?.swatch"
                class="ui-select-swatch"
                :style="{ background: selectedOption.swatch, borderColor: selectedOption.swatchBorder || 'transparent' }"
                aria-hidden="true"
              />
              <span :class="['ui-select-label', { 'is-placeholder': !selectedOption }]">
                {{ headLabel }}
              </span>
            </span>
            <span
              v-if="showTriggerMeta && selectedOption?.meta"
              class="ui-select-trigger-meta"
            >
              {{ selectedOption.meta }}
            </span>
            <span class="ui-select-chevron" aria-hidden="true">
              <svg
                :width="isSm ? 13 : 14"
                :height="isSm ? 13 : 14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </button>

          <div class="ui-select-divider" aria-hidden="true" />
        </template>

        <div
          ref="listRef"
          class="ui-select-list"
          role="listbox"
          :aria-label="ariaLabel || title || placeholder"
        >
          <button
            v-for="(opt, idx) in normalizedOptions"
            :key="`${idx}-${String(opt.value)}`"
            type="button"
            role="option"
            :aria-selected="opt.value === modelValue"
            :title="opt.title || undefined"
            :disabled="opt.disabled"
            :class="[
              'ui-select-option',
              {
                'is-active': opt.value === modelValue,
                'is-highlighted': idx === highlightedIndex,
                'is-just-picked': pickedValue !== null && opt.value === pickedValue,
              },
            ]"
            :style="{ '--opt-delay': `${Math.min(idx, 8) * 22}ms` }"
            @mouseenter="highlightedIndex = idx"
            @click="selectOption(opt)"
          >
            <span class="ui-select-option-main">
              <span
                v-if="opt.swatch"
                class="ui-select-swatch"
                :style="{ background: opt.swatch, borderColor: opt.swatchBorder || 'transparent' }"
                aria-hidden="true"
              />
              <span class="ui-select-option-label">{{ opt.label }}</span>
            </span>
            <span class="ui-select-option-right">
              <span v-if="opt.meta" class="ui-select-option-meta">
                {{ opt.meta }}
              </span>
              <span class="ui-select-check" aria-hidden="true">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </span>
            </span>
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>
