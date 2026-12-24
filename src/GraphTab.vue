<script setup lang="ts">
import { computed, onMounted, reactive, useTemplateRef, watch, watchEffect } from 'vue'
import { niceStep, plan, trace, type Curve } from './graph'
import { useCalcStore } from './stores/calc'
import { useGraphStore } from './stores/graph'

const store = useCalcStore()
const graph = useGraphStore()
const canvas = useTemplateRef('canvas')
const curveRow = useTemplateRef('curveRow')
const params = reactive<Record<string, number>>({})
// world coordinates at the canvas centre, and pixels per unit
const view = reactive({ cx: 0, cy: 0, s: 40 })
const size = reactive({ w: 0, h: 0 })

// re-planned whenever the stored variables change, so redefining f updates its curve
const curves = computed(() =>
  graph.curves.map((c) => {
    try {
      return { ...c, curve: plan(c.src, store.scope()) as Curve | undefined, error: '' }
    } catch (e) {
      return { ...c, curve: undefined, error: (e as Error).message }
    }
  }),
)
// ponytail: sliders fixed to -10..10 in 0.1 steps; per-slider range if that proves too coarse
const sliders = computed(() => [...new Set(curves.value.flatMap((c) => c.curve?.free ?? []))])

const reset = () => Object.assign(view, { cx: 0, cy: 0, s: 40 })

function zoom(factor: number, px = size.w / 2, py = size.h / 2) {
  // keep the world point under (px, py) fixed
  const wx = view.cx + (px - size.w / 2) / view.s
  const wy = view.cy - (py - size.h / 2) / view.s
  view.s = Math.min(1e6, Math.max(1e-6, view.s * factor))
  view.cx = wx - (px - size.w / 2) / view.s
  view.cy = wy + (py - size.h / 2) / view.s
}

const pointers = new Map<number, { x: number; y: number }>()
const spread = () => {
  const [a, b] = [...pointers.values()]
  return Math.hypot(a.x - b.x, a.y - b.y)
}
const at = (e: PointerEvent) => {
  const r = canvas.value!.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

function down(e: PointerEvent) {
  canvas.value!.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, at(e))
}

function move(e: PointerEvent) {
  const old = pointers.get(e.pointerId)
  if (!old) return
  const p = at(e)
  if (pointers.size === 2) {
    const before = spread()
    pointers.set(e.pointerId, p)
    const mid = [...pointers.values()].reduce((m, q) => ({ x: m.x + q.x / 2, y: m.y + q.y / 2 }), {
      x: 0,
      y: 0,
    })
    zoom(spread() / before, mid.x, mid.y)
  } else {
    view.cx -= (p.x - old.x) / view.s
    view.cy += (p.y - old.y) / view.s
    pointers.set(e.pointerId, p)
  }
}

const up = (e: PointerEvent) => pointers.delete(e.pointerId)

function wheel(e: WheelEvent) {
  const p = { x: e.offsetX, y: e.offsetY }
  zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y)
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name)

function draw() {
  const cv = canvas.value
  const { w, h } = size
  if (!cv || !w || !h) return
  const dpr = window.devicePixelRatio || 1
  cv.width = w * dpr
  cv.height = h * dpr
  const g = cv.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const px = (x: number) => w / 2 + (x - view.cx) * view.s
  const py = (y: number) => h / 2 - (y - view.cy) * view.s
  const [x0, x1] = [view.cx - w / 2 / view.s, view.cx + w / 2 / view.s]
  const [y0, y1] = [view.cy - h / 2 / view.s, view.cy + h / 2 / view.s]

  // grid, axes and labels
  const step = niceStep(60 / view.s)
  g.font = '11px system-ui, sans-serif'
  g.lineWidth = 1
  const ax = Math.min(h - 14, Math.max(12, py(0))) // labels stick to the edge when the axis is off screen
  const ay = Math.min(w - 4, Math.max(4, px(0)))
  for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
    g.strokeStyle = css('--line')
    g.beginPath()
    g.moveTo(Math.round(px(x)) + 0.5, 0)
    g.lineTo(Math.round(px(x)) + 0.5, h)
    g.stroke()
    g.fillStyle = css('--dim')
    g.textAlign = 'center'
    if (Math.abs(x) > step / 2) g.fillText(String(+x.toPrecision(10)), px(x), ax + 12)
  }
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
    g.strokeStyle = css('--line')
    g.beginPath()
    g.moveTo(0, Math.round(py(y)) + 0.5)
    g.lineTo(w, Math.round(py(y)) + 0.5)
    g.stroke()
    g.fillStyle = css('--dim')
    g.textAlign = ay > w - 40 ? 'right' : 'left'
    if (Math.abs(y) > step / 2) g.fillText(String(+y.toPrecision(10)), ay + 4, py(y) - 3)
  }
  g.strokeStyle = css('--dim')
  g.beginPath()
  g.moveTo(0, Math.round(py(0)) + 0.5)
  g.lineTo(w, Math.round(py(0)) + 0.5)
  g.moveTo(Math.round(px(0)) + 0.5, 0)
  g.lineTo(Math.round(px(0)) + 0.5, h)
  g.stroke()

  // curves; one sample per 1.5 px keeps it smooth and fast
  g.lineWidth = 2
  g.lineJoin = 'round'
  for (const c of curves.value) {
    if (!c.curve) continue
    const f = c.curve
    g.strokeStyle = c.color
    for (const line of trace((x) => f.at(x, params), x0, x1, Math.ceil(w / 1.5), y1 - y0)) {
      g.beginPath()
      line.forEach(([x, y], i) => (i ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y))))
      g.stroke()
    }
  }
}

onMounted(() => {
  const el = canvas.value!
  // the tab stays mounted but hidden; this also fires when it is shown again
  new ResizeObserver(() => {
    size.w = el.clientWidth
    size.h = el.clientHeight
  }).observe(el)
  watchEffect(draw, { flush: 'post' })
})

// a new curve is appended to the row, so scroll to the end to show it
watch(
  () => graph.curves.length,
  (count, before) => {
    if (count <= before || !curveRow.value) return
    curveRow.value.scrollLeft = curveRow.value.scrollWidth
  },
  { flush: 'post' },
)

// a vertical swipe on a slider scrolls the page: the browser cancels the pointer, so the value
// the press moved to is undone
let valueAtPress: { name: string; value: number } | undefined
const pressSlider = (name: string) => (valueAtPress = { name, value: params[name] })
const releaseSlider = () => (valueAtPress = undefined)
function cancelSlider() {
  if (valueAtPress) params[valueAtPress.name] = valueAtPress.value
  valueAtPress = undefined
}

// sliders appear with default 1 the first time a name is used
watchEffect(() => sliders.value.forEach((n) => (params[n] ??= 1)))
</script>

<template>
  <div class="graph">
    <div class="plot">
      <canvas
        ref="canvas"
        aria-label="Graph"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
        @wheel.prevent="wheel"
      />
      <p v-if="graph.error" class="bad">{{ graph.error }}</p>
      <p v-else-if="!curves.length" class="soon">Type f(x) = x^2 or a*x^2 below and press Enter.</p>
      <ul ref="curveRow" class="curves">
        <li v-for="(c, i) in curves" :key="i">
          <span class="dot" :style="{ background: c.color }" />
          <code>{{ c.src }}</code>
          <small v-if="c.error" class="bad">{{ c.error }}</small>
          <button
            type="button"
            class="chip del"
            :aria-label="`Remove ${c.src}`"
            @click="graph.remove(i)"
          >
            ×
          </button>
        </li>
      </ul>

      <div class="zoom">
        <button type="button" aria-label="Zoom in" @click="zoom(1.5)">+</button>
        <button type="button" aria-label="Zoom out" @click="zoom(1 / 1.5)">−</button>
        <button type="button" @click="reset">Reset</button>
      </div>
    </div>

    <div v-if="sliders.length" class="sliders">
      <div v-for="n in sliders" :key="n" class="slider">
        <span>{{ n }} = {{ params[n] }}</span>
        <input
          v-model.number="params[n]"
          type="range"
          min="-10"
          max="10"
          step="0.1"
          :aria-label="n"
          @pointerdown="pressSlider(n)"
          @pointerup="releaseSlider"
          @pointercancel="cancelSlider"
        />
      </div>
    </div>
  </div>
</template>
