<script setup lang="ts">
import {
  computed,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
  watchEffect,
} from 'vue'
import {
  gridLines,
  gridPointOn,
  gridStep,
  curveLabel,
  MAX_SCALE,
  MIN_SCALE,
  nearestCurve,
  niceStep,
  parseCoordinate,
  placeLabel,
  plan,
  revealedCentre,
  shadedPolygons,
  slopeAt,
  snapToStep,
  STEP_CHOICES,
  stepBeyond,
  tangentDashOffset,
  tangentEnds,
  trace,
  traceFields,
  traceReadout,
  viewIncluding,
  type Curve,
  type Point,
  type Rect,
  type Sampler,
  type ShadeView,
} from './graph'
import {
  findSpecialPoints,
  nearestSpecial,
  neighbourSpecial,
  specialName,
  type SpecialKind,
  type SpecialPoint,
  type SpecialView,
} from './specialPoints'
import { useCalcStore } from './stores/calc'
import { useGraphStore, type Plotted } from './stores/graph'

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
      return { ...c, curve: plan(graph.sourceOf(c), store.scope()) as Curve | undefined, error: '' }
    } catch (e) {
      return { ...c, curve: undefined, error: (e as Error).message }
    }
  }),
)
// ponytail: sliders fixed to -10..10 in 0.1 steps; per-slider range if that proves too coarse
const sliders = computed(() => [...new Set(curves.value.flatMap((c) => c.curve?.free ?? []))])

const reset = () => Object.assign(view, { cx: 0, cy: 0, s: 40 })

// how close, in CSS pixels, a tap or a press on the marker must be to count
const TAP_REACH = 22
// how far a press may wander and still be a tap
const TAP_SLOP = 6
// how far a tap or a drag snaps the marker's x, in CSS pixels, while the step is Auto
const SNAP_PIXELS = 8
// how far an arrow key moves the marker, in CSS pixels, while the step is Auto
const KEY_STEP = 4
// the space kept between a point that a step or a tap moves and the edge of the view, in CSS pixels
const REVEAL_PIXELS = 16
// how much of the grid shows through the shade of an integral; the curve itself is drawn in full
const SHADE_OPACITY = 0.25
const KEY_DIRECTION: Readonly<Record<string, 1 | -1>> = { ArrowLeft: -1, ArrowRight: 1 }

function zoom(factor: number, px = size.w / 2, py = size.h / 2) {
  // keep the world point under (px, py) fixed
  const wx = view.cx + (px - size.w / 2) / view.s
  const wy = view.cy - (py - size.h / 2) / view.s
  view.s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.s * factor))
  view.cx = wx - (px - size.w / 2) / view.s
  view.cy = wy + (py - size.h / 2) / view.s
}

/** The marker: a curve (by its entry, so removing another curve cannot move it), an x, and for a special point the mark it was selected as. */
interface Probe {
  entry: Plotted
  x: number
  special?: Mark
  /** a smooth turn the point was placed on: stays level after its mark is switched off, until it moves */
  level?: boolean
}
const probe = shallowRef<Probe>()
const samplerOf = (f: Curve | undefined): Sampler | undefined => f && ((x) => f.at(x, params))
const probeSampler = (): Sampler | undefined => {
  if (!probe.value) return undefined
  const index = graph.curves.indexOf(probe.value.entry)
  return index < 0 ? undefined : samplerOf(curves.value[index]?.curve)
}

const toScreen = (x: number, y: number) => ({
  x: size.w / 2 + (x - view.cx) * view.s,
  y: size.h / 2 - (y - view.cy) * view.s,
})
const toWorld = (p: { x: number; y: number }) => ({
  x: view.cx + (p.x - size.w / 2) / view.s,
  y: view.cy - (p.y - size.h / 2) / view.s,
})

/** The x spacing for a snap or a key press, at the current zoom. */
const stepAt = (pixels: number) => gridStep(graph.step, pixels, 1 / view.s)

/** The marker's name: its curve, or for a special point what it is and the curves it is on (a removed partner is not named). */
function nameOf({ entry, special }: Probe): string {
  const partnerGone = special?.partner !== undefined && !graph.curves.includes(special.partner)
  if (!special || partnerGone) return curveLabel(entry.src)
  const partners = special.partner ? [curveLabel(special.partner.src)] : []
  return specialName(special.kind, [curveLabel(entry.src), ...partners])
}

/** A smooth turn is level, though its x is only as exact as the search; a corner has no slope to show. */
const isSmoothTurn = (kind: SpecialKind) => kind === 'minimum' || kind === 'maximum'

function slopeOf(sample: Sampler, x: number, level: boolean): number | undefined {
  const slope = slopeAt(sample, x)
  if (!level) return slope
  return slope === undefined ? undefined : 0
}

const marker = computed(() => {
  if (!probe.value) return undefined
  const index = graph.curves.indexOf(probe.value.entry)
  const plotted = index < 0 ? undefined : curves.value[index]
  const f = plotted?.curve
  if (!plotted || !f) return undefined
  const x = probe.value.x
  const sample: Sampler = (v) => f.at(v, params)
  const height = sample(x)
  const y = Number.isFinite(height) ? height : undefined
  const name = nameOf(probe.value)
  const reading = { name, x, y, slope: slopeOf(sample, x, probe.value.level === true) }
  return {
    x,
    y,
    slope: reading.slope,
    name,
    color: plotted.color,
    shown: traceFields(reading, 1 / view.s),
    announcement: traceReadout(reading, 1 / view.s),
  }
})

/** A special point, with the curves it is on as they were when it was found. */
type Mark = SpecialPoint & { owner: Plotted; partner?: Plotted }

// the view is searched once it settles: a drag or a wheel turn moves it many times a second
const SETTLE_MS = 120
// how big a mark is, in CSS pixels from its centre to its tip
const MARK_RADIUS = 5
// how close, in CSS pixels, a tap must be to a mark, which also has to be about as near as the curve
const MARK_REACH = 12
// how far apart, in CSS pixels, two marks or a mark and a curve may be and still count as equally near a tap
const TIE_PIXELS = 2
const marks = shallowRef<Mark[]>([])
let settleTimer: ReturnType<typeof setTimeout> | undefined
// what the marks were found for: the view, the sliders and the curves; the same again is not searched
let markedFor: { key: string; curves: unknown } | undefined

const viewWindow = (): SpecialView => ({
  x0: view.cx - size.w / 2 / view.s,
  x1: view.cx + size.w / 2 / view.s,
  y0: view.cy - size.h / 2 / view.s,
  y1: view.cy + size.h / 2 / view.s,
  columns: Math.round(size.w),
})

/** Finds the marks for the view on screen, unless the same are found already or a pointer is still down. */
function findMarks() {
  settleTimer = undefined
  if (pointers.size || !size.w || !size.h || !graph.details.points) return
  const key = JSON.stringify([view.cx, view.cy, view.s, size.w, size.h, params])
  if (markedFor?.key === key && markedFor.curves === curves.value) return
  markedFor = { key, curves: curves.value }
  const points = findSpecialPoints(
    curves.value.map((c) => samplerOf(c.curve)),
    viewWindow(),
  )
  marks.value = points.map((point) => ({
    ...point,
    owner: graph.curves[point.curve],
    partner: point.other === undefined ? undefined : graph.curves[point.other],
  }))
}

function scheduleMarks() {
  clearTimeout(settleTimer)
  settleTimer = setTimeout(findMarks, SETTLE_MS)
}

/** Forgets the marks, and the selection of one: they were found for curves that have since changed. */
function clearMarks() {
  marks.value = []
  markedFor = undefined
  if (probe.value?.special) probe.value = { ...probe.value, special: undefined }
}

// a pan or zoom keeps the marks, which stay right in world units, until the view settles
watch(() => [view.cx, view.cy, view.s, size.w, size.h], scheduleMarks)
// switching the points off drops the marks, and switching them on finds them again
watch(
  () => graph.details.points,
  (on) => {
    if (on) scheduleMarks()
    else clearMarks()
  },
)
// a changed curve or variable moves its marks, so they go at once and are found again once it settles
watch(
  () => [curves.value, JSON.stringify(params)],
  () => {
    clearMarks()
    // a changed curve takes the level of its point with it, as moving the point does
    if (probe.value) moveProbeTo(probe.value.x)
    scheduleMarks()
  },
)
onUnmounted(() => {
  clearTimeout(settleTimer)
  window.removeEventListener('pointerdown', onShowPointerDown)
})

// the controls over the plot, measured where they change, so the label can keep clear of them
const plotEl = useTemplateRef('plot')
const obstacles = ref<Rect[]>([])
const CONTROLS = ':scope > .curves, :scope > .zoom, :scope > .x-step, :scope > .bad, :scope > .soon'
function controlElements(): HTMLElement[] {
  return [...(plotEl.value?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])]
}
function measureObstacles() {
  const plot = plotEl.value
  if (!plot) return
  const origin = plot.getBoundingClientRect()
  obstacles.value = controlElements()
    .filter((el) => el.getClientRects().length > 0)
    .map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.left - origin.left, y: r.top - origin.top, width: r.width, height: r.height }
    })
}
// a control that grows after it is drawn, such as a message that wraps, is measured again
const controlSizes = new ResizeObserver(measureObstacles)
function refreshControls() {
  controlElements().forEach((el) => controlSizes.observe(el))
  measureObstacles()
}
// the controls change with the curves and the error message; the plot's own resize is seen in onMounted
watch([curves, () => graph.error], refreshControls, { flush: 'post' })

// the label's size, kept current as it changes (its x field grows with the value typed into it)
const labelEl = useTemplateRef('label')
const labelBox = reactive({ width: 0, height: 0 })
const measureLabel = () => {
  const el = labelEl.value
  if (!el) return
  labelBox.width = el.offsetWidth
  labelBox.height = el.offsetHeight
}
const labelSize = new ResizeObserver(measureLabel)
watch(
  labelEl,
  (el, before) => {
    if (before) labelSize.unobserve(before)
    if (el) labelSize.observe(el)
  },
  { flush: 'post' },
)

// the label's offset from its dot, kept while that side is free so it does not flip as the dot moves; a plain
// variable, not state, since only the placement reads and writes it
let labelOffset: Point | undefined
// beside the dot, or on the middle row when the curve has no y there; kept inside the plot and clear of the controls
const labelStyle = computed(() => {
  const dot = marker.value
  if (!dot) {
    labelOffset = undefined
    return {}
  }
  const screen = toScreen(dot.x, dot.y ?? view.cy)
  const [left, top] = placeLabel([screen.x, screen.y], labelBox, {
    width: size.w,
    height: size.h,
    obstacles: obstacles.value,
    kept: labelOffset,
  })
  labelOffset = [left - screen.x, top - screen.y]
  return { left: `${left}px`, top: `${top}px` }
})

// a curve that is removed, or can no longer be planned, takes its marker with it
watch(marker, (now) => {
  if (!now) probe.value = undefined
})

// a solve's roots are brought into view with its plot, once the plot has a size to fit them in
watch(
  [() => graph.reveal, () => size.w, () => size.h],
  ([points]) => {
    if (!points || !size.w || !size.h) return
    Object.assign(
      view,
      viewIncluding(view, points, { width: size.w, height: size.h, margin: REVEAL_PIXELS }),
    )
    graph.clearReveal()
  },
  { flush: 'post' },
)

// the x field's text: the marker's x, or what is being typed into it; only typed text is committed
const xDraft = ref('')
const xDirty = ref(false)
watch(
  () => marker.value?.shown.x,
  (text) => {
    xDraft.value = text ?? ''
    xDirty.value = false
  },
  { immediate: true },
)

const pointers = new Map<number, { x: number; y: number }>()
const spread = () => {
  const [a, b] = [...pointers.values()]
  return Math.hypot(a.x - b.x, a.y - b.y)
}
const at = (e: PointerEvent) => {
  const r = canvas.value!.getBoundingClientRect()
  // the rect is the border box; the canvas drawn inside starts past its border
  const canvasEl = canvas.value!
  return {
    x: e.clientX - r.left - canvasEl.clientLeft,
    y: e.clientY - r.top - canvasEl.clientTop,
  }
}

/**
 * One press with a single finger, from the moment it lands until it is released. `anchor` is where
 * the view or the marker was last moved to, so nothing moves until the press passes the tap slop.
 */
interface Press {
  start: { x: number; y: number }
  anchor: { x: number; y: number }
  travel: number
  pinched: boolean
  onMarker: boolean
  /** the marker's x before snapping, so small moves add up instead of each being snapped away */
  markerX?: number
}
let press: Press | undefined

function onMarker(p: { x: number; y: number }) {
  const dot = marker.value
  if (dot?.y === undefined) return false
  const centre = toScreen(dot.x, dot.y)
  return Math.hypot(p.x - centre.x, p.y - centre.y) <= TAP_REACH
}

function down(e: PointerEvent) {
  canvas.value!.setPointerCapture(e.pointerId)
  const p = at(e)
  pointers.set(e.pointerId, p)
  if (pointers.size > 1) {
    if (press) {
      press.pinched = true
      press.onMarker = false
    }
    return
  }
  press = { start: p, anchor: p, travel: 0, pinched: false, onMarker: onMarker(p) }
}

function move(e: PointerEvent) {
  if (!pointers.has(e.pointerId)) return
  const p = at(e)
  if (pointers.size === 2) {
    const before = spread()
    pointers.set(e.pointerId, p)
    const mid = [...pointers.values()].reduce((m, q) => ({ x: m.x + q.x / 2, y: m.y + q.y / 2 }), {
      x: 0,
      y: 0,
    })
    zoom(spread() / before, mid.x, mid.y)
    return
  }
  pointers.set(e.pointerId, p)
  if (!press) return
  press.travel = Math.max(press.travel, Math.hypot(p.x - press.start.x, p.y - press.start.y))
  if (press.travel <= TAP_SLOP) return
  const dx = p.x - press.anchor.x
  const dy = p.y - press.anchor.y
  press.anchor = p
  if (press.onMarker && probe.value) {
    // read at the first move, not the press: a press on the canvas commits the x field, which moves the marker
    press.markerX ??= probe.value.x
    press.markerX += dx / view.s
    const x = draggedX(press.markerX)
    if (x !== undefined) moveProbeTo(x)
  } else {
    view.cx -= dx / view.s
    view.cy += dy / view.s
  }
}

function release(e: PointerEvent) {
  pointers.delete(e.pointerId)
  if (!pointers.size) scheduleMarks()
  if (!press) return
  const [remaining] = pointers.values()
  if (remaining) press.anchor = remaining
  else press = undefined
}

function up(e: PointerEvent) {
  const last = pointers.size === 1 && pointers.has(e.pointerId)
  if (last && press && isTap(press)) placeProbe(press.start)
  else if (last && press?.onMarker) revealMarker()
  release(e)
}

const isTap = (p: Press) => !p.pinched && p.travel <= TAP_SLOP

/**
 * Marks the curve nearest the tap, at the x of its nearest point; a tap with no curve near clears it. A mark
 * the tap is on is selected at its own x, whatever the step, and a repeated tap cycles the marks in one place.
 */
function placeProbe(p: { x: number; y: number }) {
  const world = toWorld(p)
  const hit = nearestCurve(
    [world.x, world.y],
    curves.value.map((c) => samplerOf(c.curve)),
    {
      reach: TAP_REACH / view.s,
      span: size.h / view.s,
    },
  )
  const mark = nearestSpecial([world.x, world.y], marks.value, {
    reach: MARK_REACH / view.s,
    tie: TIE_PIXELS / view.s,
    after: selectedIn(marks.value),
  })
  if (
    mark &&
    (!hit || Math.hypot(mark.x - world.x, mark.y - world.y) <= hit.distance + TIE_PIXELS / view.s)
  ) {
    selectMark(mark)
    return
  }
  if (!hit) {
    probe.value = undefined
    return
  }
  const x = tapX(hit.index, hit.x, p)
  // no point on the grid near the tap: the point stays as it was
  if (x === undefined) return
  probe.value = { entry: graph.curves[hit.index], x }
  revealMarker()
}

/** A special point becomes the marker, labelled with its kind and the curves it is on. */
function selectMark(mark: Mark) {
  probe.value = { entry: mark.owner, x: mark.x, special: mark, level: isSmoothTurn(mark.kind) }
  revealMarker()
}

/** Where a drag takes the point: Auto snaps it; a fixed step takes the nearest multiple the curve is drawn at, or none. */
function draggedX(x: number): number | undefined {
  const step = graph.step
  if (step === 'auto') return snapToStep(x, stepAt(SNAP_PIXELS))
  const sample = probeSampler()
  return sample && gridPointOn(x, step, sample)
}

/** Pans the view by as little as brings the point into it, so a point moved to the edge is seen without a jump. */
function revealMarker() {
  const dot = marker.value
  if (!dot) return
  view.cx = revealedCentre(dot.x, { centre: view.cx, extent: size.w, scale: view.s }, REVEAL_PIXELS)
  if (dot.y !== undefined)
    view.cy = revealedCentre(
      dot.y,
      { centre: view.cy, extent: size.h, scale: view.s },
      REVEAL_PIXELS,
    )
}

/**
 * The x a tap on a curve places the point at. A fixed step always lands on its grid, at the nearest
 * multiple the curve is drawn at, or nowhere; Auto snaps when it can.
 */
function tapX(index: number, x: number, tap: { x: number; y: number }): number | undefined {
  const f = curves.value[index]?.curve
  const step = graph.step
  if (f && step !== 'auto') return gridPointOn(x, step, (v) => f.at(v, params))
  return snappedX(index, x, tap)
}

/**
 * The Auto x a tap places the point at: the snapped x where the curve is drawn and the snapped point
 * is within reach of the tap, otherwise the tapped x itself.
 */
function snappedX(index: number, x: number, tap: { x: number; y: number }): number {
  const snapped = snapToStep(x, stepAt(SNAP_PIXELS))
  const height = curves.value[index]?.curve?.at(snapped, params) ?? Number.NaN
  if (!Number.isFinite(height)) return x
  const screen = toScreen(snapped, height)
  return Math.hypot(screen.x - tap.x, screen.y - tap.y) <= TAP_REACH ? snapped : x
}

/** A point that moves is no longer the special point it was selected as, so it loses its kind. */
function moveProbeTo(x: number) {
  if (probe.value) probe.value = { entry: probe.value.entry, x }
}

/** Moves the marker to x (a key or a typed value), panning the view so the point stays on screen. */
function moveMarkerTo(x: number) {
  moveProbeTo(x)
  const dot = marker.value
  if (dot) keepInView(dot.x, dot.y)
}

// choosing a fixed step puts the point on its grid at once; Auto leaves it where it is, and a point with no
// grid point near it stays where it is
watch(
  () => graph.step,
  (step) => {
    const sample = probeSampler()
    if (step === 'auto' || !probe.value || !sample) return
    const x = gridPointOn(probe.value.x, step, sample)
    if (x === undefined) return
    moveProbeTo(x)
    revealMarker()
  },
)

/**
 * Pans the view to the point when it has moved past an edge; a point with no y keeps the y view. A
 * coordinate that one pixel cannot tell from its neighbour is not panned to, since it would stall the view.
 */
function keepInView(x: number, y: number | undefined) {
  const pixel = 1 / view.s
  if (Math.abs(x - view.cx) > size.w / 2 / view.s && x + pixel !== x) view.cx = x
  if (y !== undefined && Math.abs(y - view.cy) > size.h / 2 / view.s && y + pixel !== y) view.cy = y
}

/**
 * The mark in the list that is the selected one. A pan or zoom finds the marks again as new objects, so the
 * selected one is matched by its kind, its curves and its place, to within a pixel.
 */
function selectedIn(list: readonly Mark[]): Mark | undefined {
  const selected = probe.value?.special
  if (!selected) return undefined
  const pixel = 1 / view.s
  return list.find(
    (mark) =>
      mark.kind === selected.kind &&
      mark.owner === selected.owner &&
      mark.partner === selected.partner &&
      Math.abs(mark.x - selected.x) <= pixel &&
      Math.abs(mark.y - selected.y) <= pixel,
  )
}

/**
 * Shift+Left and Shift+Right select the mark before or after the selected one, in order along x, so marks in
 * one place are each reached. With no mark selected, the nearest one beyond the marker, or the view centre.
 */
function selectNeighbour(direction: 1 | -1) {
  const list = marks.value
  const selected = selectedIn(list)
  const at = selected ? list.indexOf(selected) : -1
  const mark =
    at >= 0 ? list[at + direction] : neighbourSpecial(marker.value?.x ?? view.cx, list, direction)
  if (mark) selectMark(mark)
}

/** Left and Right move the marker one step and Escape removes it; Enter places or moves a marker. */
function key(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    cycleProbe()
    return
  }
  const direction = KEY_DIRECTION[e.key]
  if (direction && e.shiftKey) {
    e.preventDefault()
    selectNeighbour(direction)
    return
  }
  const current = marker.value
  if (!current) return
  if (e.key === 'Escape') {
    probe.value = undefined
    return
  }
  if (!direction) return
  e.preventDefault()
  moveMarkerTo(stepBeyond(current.x, stepAt(KEY_STEP), direction))
}

/** The typed x, exactly as typed; text that is not a number is put back as it was. */
function commitX() {
  if (!marker.value || !xDirty.value) return
  xDirty.value = false
  const x = parseCoordinate(xDraft.value)
  if (x !== undefined) moveMarkerTo(x)
  xDraft.value = marker.value?.shown.x ?? ''
}

/** The label's × removes the point, and the canvas takes the focus so the keyboard keeps its place. */
function removePoint() {
  probe.value = undefined
  canvas.value?.focus()
}

/** With no marker, Enter puts one at the view centre on the first drawable curve; with one, the next curve at the same x. */
function cycleProbe() {
  const drawable = graph.curves.filter((_, i) => curves.value[i]?.curve)
  if (!drawable.length) return
  if (!marker.value || !probe.value) {
    probe.value = { entry: drawable[0], x: snapToStep(view.cx, stepAt(SNAP_PIXELS)) }
    return
  }
  const next = drawable[(drawable.indexOf(probe.value.entry) + 1) % drawable.length]
  probe.value = { entry: next, x: probe.value.x }
}

function wheel(e: WheelEvent) {
  const p = { x: e.offsetX, y: e.offsetY }
  zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y)
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name)

type Marker = NonNullable<typeof marker.value>

/** The tangent through the point, dashed in the curve's colour and clipped to the plot; none where the slope is undefined. */
function drawTangent(g: CanvasRenderingContext2D, dot: Marker) {
  if (dot.y === undefined) return
  const { w, h } = size
  const anchor = toScreen(dot.x, dot.y)
  const ends = tangentEnds([anchor.x, anchor.y], dot.slope, { width: w, height: h })
  if (!ends) return
  g.save()
  g.beginPath()
  g.rect(0, 0, w, h)
  g.clip()
  g.strokeStyle = dot.color
  g.lineWidth = 1.5
  g.setLineDash([6, 4])
  g.lineDashOffset = tangentDashOffset([anchor.x, anchor.y], ends)
  g.beginPath()
  g.moveTo(...ends[0])
  g.lineTo(...ends[1])
  g.stroke()
  g.restore()
}

/** The area each integral covers, between its curve and the x axis, in the curve's colour and translucent. */
function drawShades(
  g: CanvasRenderingContext2D,
  px: (x: number) => number,
  py: (y: number) => number,
  shadeView: ShadeView,
) {
  g.save()
  g.globalAlpha = SHADE_OPACITY
  for (const c of curves.value) {
    if (!c.curve || !c.area) continue
    const f = c.curve
    const at: Sampler = (x) => f.at(x, params)
    g.fillStyle = c.color
    for (const polygon of shadedPolygons(at, [Number(c.area.from), Number(c.area.to)], shadeView)) {
      g.beginPath()
      polygon.forEach(([x, y], i) => (i ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y))))
      g.closePath()
      g.fill()
    }
  }
  g.restore()
}

/**
 * The outline of a special point's mark: a diamond for a zero, a triangle pointing up for a maximum and down
 * for a minimum, and a cross where two curves meet. Each line is a list of its points.
 */
function markLines(kind: SpecialKind, [x, y]: Point, r: number): Point[][] {
  if (kind === 'zero')
    return [
      [
        [x, y - r],
        [x + r, y],
        [x, y + r],
        [x - r, y],
        [x, y - r],
      ],
    ]
  if (kind === 'maximum')
    return [
      [
        [x, y - r],
        [x + r, y + r],
        [x - r, y + r],
        [x, y - r],
      ],
    ]
  if (kind === 'minimum')
    return [
      [
        [x, y + r],
        [x + r, y - r],
        [x - r, y - r],
        [x, y + r],
      ],
    ]
  return [
    [
      [x - r, y - r],
      [x + r, y + r],
    ],
    [
      [x + r, y - r],
      [x - r, y + r],
    ],
  ]
}

function strokeMark(
  g: CanvasRenderingContext2D,
  mark: Mark,
  px: (x: number) => number,
  py: (y: number) => number,
) {
  g.strokeStyle = css('--text')
  g.lineWidth = 1.5
  g.beginPath()
  for (const [start, ...rest] of markLines(mark.kind, [px(mark.x), py(mark.y)], MARK_RADIUS)) {
    g.moveTo(...start)
    for (const point of rest) g.lineTo(...point)
  }
  g.stroke()
}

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
  for (const x of gridLines(x0, x1, step)) {
    g.strokeStyle = css('--line')
    g.beginPath()
    g.moveTo(Math.round(px(x)) + 0.5, 0)
    g.lineTo(Math.round(px(x)) + 0.5, h)
    g.stroke()
    g.fillStyle = css('--dim')
    g.textAlign = 'center'
    if (Math.abs(x) > step / 2) g.fillText(String(+x.toPrecision(10)), px(x), ax + 12)
  }
  for (const y of gridLines(y0, y1, step)) {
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

  if (graph.details.areas)
    drawShades(g, px, py, { x0, x1, span: y1 - y0, samples: Math.ceil(w / 1.5) })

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

  // the special points, in the ink colour so they read on every curve
  for (const mark of marks.value) strokeMark(g, mark, px, py)

  // the marker's tangent and dot; nothing is drawn where the curve has no y
  const dot = marker.value
  if (dot && graph.details.tangent) drawTangent(g, dot)
  if (dot?.y !== undefined) {
    g.fillStyle = dot.color
    g.beginPath()
    g.arc(px(dot.x), py(dot.y), 5, 0, 2 * Math.PI)
    g.fill()
  }
}

// the Show panel closes when a press lands outside it, and when focus moves to a control outside it
const showPanel = useTemplateRef('showPanel')
function closeShowPanel() {
  if (showPanel.value) showPanel.value.open = false
}
function onShowPointerDown(e: PointerEvent) {
  if (e.target instanceof Node && showPanel.value?.contains(e.target)) return
  closeShowPanel()
}
function onShowFocusOut(e: FocusEvent) {
  // focus leaving to no element, as a press on the panel's padding does, keeps the panel open
  if (e.relatedTarget instanceof Node && !showPanel.value?.contains(e.relatedTarget))
    closeShowPanel()
}
// Escape closes the panel and returns focus to its Show summary, which it was opened from
function onShowEscape() {
  closeShowPanel()
  showPanel.value?.querySelector('summary')?.focus()
}

onMounted(() => {
  window.addEventListener('pointerdown', onShowPointerDown)
  scheduleMarks()
  const el = canvas.value!
  // the tab stays mounted but hidden; this also fires when it is shown again
  new ResizeObserver(() => {
    size.w = el.clientWidth
    size.h = el.clientHeight
  }).observe(el)
  new ResizeObserver(measureObstacles).observe(plotEl.value!)
  refreshControls()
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
    <div ref="plot" class="plot">
      <canvas
        ref="canvas"
        tabindex="0"
        aria-label="Graph"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="release"
        @wheel.prevent="wheel"
        @keydown="key"
      />
      <p v-if="graph.error" class="bad">{{ graph.error }}</p>
      <p v-else-if="!curves.length" class="soon">Type f(x) = x^2 or a*x^2 below and press Enter.</p>
      <div v-if="marker" ref="label" class="point-label" :style="labelStyle">
        <span class="point-name">{{ marker.name }}</span>
        <label class="point-x">
          x =
          <input
            v-model="xDraft"
            type="text"
            inputmode="text"
            @input="xDirty = true"
            @keydown.enter="commitX"
            @blur="commitX"
          />
        </label>
        <span class="point-values">
          <span class="point-y">y = {{ marker.shown.y }}</span>
          <span v-if="marker.shown.slope !== undefined" class="point-slope">
            slope = {{ marker.shown.slope }}
          </span>
        </span>
        <!-- the press keeps focus in the x field, so the field does not commit before the click -->
        <button
          type="button"
          class="point-remove"
          aria-label="Remove point"
          @pointerdown.prevent
          @mousedown.prevent
          @click="removePoint"
        >
          ×
        </button>
      </div>
      <p class="point-announce" aria-live="polite">{{ marker?.announcement ?? '' }}</p>
      <ul ref="curveRow" class="curves">
        <li v-for="(c, i) in curves" :key="i">
          <span class="dot" :style="{ background: c.color }" />
          <code>{{ curveLabel(c.src) }}</code>
          <small v-if="c.error" class="bad">{{ c.error }}</small>
          <button
            type="button"
            class="chip del"
            :aria-label="`Remove ${curveLabel(c.src)}`"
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
        <details
          ref="showPanel"
          class="show"
          @toggle="refreshControls"
          @keydown.escape="onShowEscape"
          @focusout="onShowFocusOut"
        >
          <summary aria-label="Show on graph">
            <svg
              viewBox="0 0 24 24"
              width="1.1em"
              height="1.1em"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12Z"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2" />
            </svg>
          </summary>
          <div class="show-switches" role="group" aria-label="Show on graph">
            <label><input v-model="graph.details.points" type="checkbox" /> Points</label>
            <label><input v-model="graph.details.tangent" type="checkbox" /> Tangent</label>
            <label><input v-model="graph.details.areas" type="checkbox" /> Areas</label>
          </div>
        </details>
      </div>

      <label class="x-step">
        x step
        <select v-model="graph.step" class="step-select">
          <option v-for="choice in STEP_CHOICES" :key="choice" :value="choice">
            {{ choice === 'auto' ? 'Auto' : choice }}
          </option>
        </select>
      </label>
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
