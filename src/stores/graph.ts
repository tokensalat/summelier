import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import {
  commandIn,
  funcOf,
  isEquationOrSet,
  isInterval,
  splitStatements,
  type Entry,
  type Interval,
} from '../engine.ts'
import {
  canonicalCurve,
  effectiveRead,
  effectiveSource,
  isStepChoice,
  plan,
  readError,
  type Curve,
  type Point,
  type StepChoice,
} from '../graph.ts'
import { typedText } from '../percent.ts'
import { readOperators } from '../prefix.ts'
import { useCalcStore } from './calc.ts'
import { useSettingsStore } from './settings.ts'

const KEY = 'summelier:graph'
const MAX_HISTORY = 200
const COLORS = ['#3b6fd4', '#d4553b', '#2f9e6e', '#9b59d0', '#d4a017', '#2a9bb5']

export interface Plotted {
  src: string
  color: string
  /** A result of the calculator, already in radians: it is drawn the same whatever the angle setting. */
  fixed?: boolean
  /** The interval shaded between this curve and the x axis, when it is a definite integral's integrand. */
  area?: Interval
}

const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string')

/** The details the Show switches can hide; each is shown unless it was saved as off. */
export interface Details {
  /** the zeros, extrema and intersections marked on the graph */
  points: boolean
  /** the tangent through a selected point */
  tangent: boolean
  /** the area shaded under an integral */
  areas: boolean
}

/** Only an explicit false hides a detail, so a save from before the switches shows them all. */
const detailsFrom = (value: unknown): Details => {
  const saved: Partial<Record<keyof Details, unknown>> =
    typeof value === 'object' && value !== null ? value : {}
  return {
    points: saved.points !== false,
    tangent: saved.tangent !== false,
    areas: saved.areas !== false,
  }
}

/** A saved curve keeps its shade only when the shade is well formed, and its fixed mark. */
const restoredCurve = (c: Plotted): Plotted => {
  const plain: Plotted =
    c.fixed === true ? { src: c.src, color: c.color, fixed: true } : { src: c.src, color: c.color }
  return isInterval(c.area) ? { ...plain, area: c.area } : plain
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    const curves = (Array.isArray(raw?.curves) ? raw.curves : [])
      .filter((c: Plotted) => typeof c?.src === 'string' && typeof c?.color === 'string')
      .map(restoredCurve)
    const step: StepChoice = isStepChoice(raw?.step) ? raw.step : 'auto'
    return {
      curves: curves as Plotted[],
      history: isStrings(raw?.history) ? raw.history : [],
      step,
      details: detailsFrom(raw?.details),
    }
  } catch {
    return { curves: [], history: [], step: 'auto' as const, details: detailsFrom(undefined) } // unreadable save: start fresh
  }
}

/** What is plotted, its own input history (kept apart from the calculator's), and the x step. */
export const useGraphStore = defineStore('graph', () => {
  const calc = useCalcStore()
  const saved = load()
  const curves = ref<Plotted[]>(saved.curves)
  const history = ref<string[]>(saved.history)
  const step = ref<StepChoice>(saved.step)
  const details = ref<Details>(saved.details)
  /** Why the last input didn't plot, if it didn't. */
  const error = ref('')
  /** Points the graph should bring into view, from a solve's plot; cleared once the view has moved to them. */
  const reveal = ref<Point[]>()
  const settings = useSettingsStore()

  /** The source a curve is drawn from: its trigonometric names read in the angle setting, unless it is fixed. */
  const sourceOf = (curve: Pick<Plotted, 'src' | 'fixed'>) =>
    effectiveSource(curve, settings.angle, calc.vars)

  /** Adds a curve that can be drawn, with the next free colour; one that cannot is reported, not added. */
  function pushCurve(curve: Omit<Plotted, 'color'>) {
    const read = effectiveRead(curve, settings.angle, calc.vars)
    try {
      plan(read.text, calc.scope())
    } catch (e) {
      error.value = readError(e, read)
      return
    }
    const used = new Set(curves.value.map((c) => c.color))
    const color = COLORS.find((c) => !used.has(c)) ?? COLORS[curves.value.length % COLORS.length]
    curves.value.push({ ...curve, color })
  }

  function add(input: string) {
    let src: string
    try {
      src = typedText(readOperators(input), calc.scope()).text
    } catch (e) {
      error.value = (e as Error).message
      return
    }
    const command = commandIn(src, calc.vars)
    if (command) {
      error.value = `Run ${command} on the Calc tab`
      return
    }
    pushCurve({ src })
  }

  /**
   * Expressions are plotted. Anything with "=" goes to the calculator (so `f(x) = x^2` and
   * `a = 2` define names as usual), and a newly defined function is plotted right away.
   */
  /** Runs the input's statements at once, so they finish in the call; see calc.evaluate. */
  function submit(input: string): Promise<void> {
    error.value = ''
    history.value.push(input)
    for (const s of splitStatements(input)) {
      if (!isEquationOrSet(s) || commandIn(s, calc.vars)) {
        add(s)
        continue
      }
      const [entry] = calc.evaluateNow(s)
      const name = /^\s*([A-Za-z_]\w*)\s*\(/.exec(s)?.[1]
      if (entry.error) error.value = entry.error
      else if (name && funcOf(calc.vars, name)) add(name)
    }
    return Promise.resolve()
  }

  /** Shades the area under a plotted curve, found by its drawn source so that its spacing does not matter. */
  function shadeCurve(src: string, area: Interval) {
    const key = canonicalCurve(src, calc.vars)
    const curve = curves.value.find((c) => canonicalCurve(sourceOf(c), calc.vars) === key)
    if (curve) curve.area = area
  }

  /** The roots as points on the curve, where it is drawn; a root it is not drawn at is not asked for. */
  function revealRoots(curveSource: Pick<Plotted, 'src' | 'fixed'>, roots: readonly number[]) {
    let curve: Curve
    try {
      curve = plan(sourceOf(curveSource), calc.scope())
    } catch (e) {
      error.value = (e as Error).message
      return
    }
    const points = roots.flatMap((x): Point[] => {
      const y = curve.at(x, {})
      return Number.isFinite(y) ? [[x, y]] : []
    })
    if (points.length) reveal.value = points
  }

  /**
   * Plots a command result's curves; one already plotted is not added again, and one that fails shows its error.
   * The first curve is the one shaded and the one whose roots are shown.
   */
  function plotResult(srcs: readonly string[], shown: Pick<Entry, 'area' | 'roots'> = {}) {
    error.value = ''
    for (const src of srcs) {
      const key = canonicalCurve(src, calc.vars)
      const existing = curves.value.find((c) => canonicalCurve(sourceOf(c), calc.vars) === key)
      if (existing) Object.assign(existing, { src, fixed: true })
      else pushCurve({ src, fixed: true })
    }
    const [first] = srcs
    if (first === undefined) return
    if (shown.area) shadeCurve(first, shown.area)
    if (shown.roots?.length) revealRoots({ src: first, fixed: true }, shown.roots)
  }

  const clearReveal = () => (reveal.value = undefined)

  const remove = (i: number) => curves.value.splice(i, 1)
  const clear = () => (curves.value = [])

  watch(
    [curves, history, step, details],
    () => {
      try {
        const state = {
          curves: curves.value,
          history: history.value.slice(-MAX_HISTORY),
          step: step.value,
          details: details.value,
        }
        localStorage.setItem(KEY, JSON.stringify(state))
      } catch {
        // storage full or unavailable: keep working, just don't persist
      }
    },
    { deep: true },
  )

  return {
    curves,
    history,
    step,
    details,
    sourceOf,
    error,
    reveal,
    clearReveal,
    submit,
    plotResult,
    remove,
    clear,
  }
})
