import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { commandIn, funcOf, splitStatements } from '../engine.ts'
import { canonicalCurve, isStepChoice, plan, type StepChoice } from '../graph.ts'
import { useCalcStore } from './calc.ts'

const KEY = 'summelier:graph'
const MAX_HISTORY = 200
const COLORS = ['#3b6fd4', '#d4553b', '#2f9e6e', '#9b59d0', '#d4a017', '#2a9bb5']

export interface Plotted {
  src: string
  color: string
}

const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string')

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    const curves = (Array.isArray(raw?.curves) ? raw.curves : []).filter(
      (c: Plotted) => typeof c?.src === 'string' && typeof c?.color === 'string',
    )
    const step: StepChoice = isStepChoice(raw?.step) ? raw.step : 'auto'
    return {
      curves: curves as Plotted[],
      history: isStrings(raw?.history) ? raw.history : [],
      step,
    }
  } catch {
    return { curves: [], history: [], step: 'auto' as const } // unreadable save: start fresh
  }
}

/** What is plotted, its own input history (kept apart from the calculator's), and the x step. */
export const useGraphStore = defineStore('graph', () => {
  const calc = useCalcStore()
  const saved = load()
  const curves = ref<Plotted[]>(saved.curves)
  const history = ref<string[]>(saved.history)
  const step = ref<StepChoice>(saved.step)
  /** Why the last input didn't plot, if it didn't. */
  const error = ref('')

  function add(src: string) {
    const command = commandIn(src, calc.vars)
    if (command) {
      error.value = `Run ${command} on the Calc tab`
      return
    }
    try {
      plan(src, calc.scope())
    } catch (e) {
      error.value = (e as Error).message
      return
    }
    const used = new Set(curves.value.map((c) => c.color))
    const color = COLORS.find((c) => !used.has(c)) ?? COLORS[curves.value.length % COLORS.length]
    curves.value.push({ src, color })
  }

  /**
   * Expressions are plotted. Anything with "=" goes to the calculator (so `f(x) = x^2` and
   * `a = 2` define names as usual), and a newly defined function is plotted right away.
   */
  function submit(input: string) {
    error.value = ''
    history.value.push(input)
    for (const s of splitStatements(input)) {
      if (!/(?<![=<>!])=(?!=)/.test(s) || commandIn(s, calc.vars)) {
        add(s)
        continue
      }
      const [entry] = calc.evaluate(s)
      const name = /^\s*([A-Za-z_]\w*)\s*\(/.exec(s)?.[1]
      if (entry.error) error.value = entry.error
      else if (name && funcOf(calc.vars, name)) add(name)
    }
  }

  /** Plots a command result's curves; one already plotted is not added again, and one that fails shows its error. */
  function plotResult(srcs: readonly string[]) {
    error.value = ''
    for (const src of srcs) {
      const key = canonicalCurve(src)
      if (!curves.value.some((c) => canonicalCurve(c.src) === key)) add(src)
    }
  }

  const remove = (i: number) => curves.value.splice(i, 1)
  const clear = () => (curves.value = [])

  watch(
    [curves, history, step],
    () => {
      try {
        const state = {
          curves: curves.value,
          history: history.value.slice(-MAX_HISTORY),
          step: step.value,
        }
        localStorage.setItem(KEY, JSON.stringify(state))
      } catch {
        // storage full or unavailable: keep working, just don't persist
      }
    },
    { deep: true },
  )

  return { curves, history, step, error, submit, plotResult, remove, clear }
})
