import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { useSettingsStore } from './settings.ts'
import { calculate, locate, restore, splitStatements, type Entry, type Vars } from '../engine.ts'

export type { Entry }

const KEY = 'summelier:state'
const LEGACY_KEY = 'sumeral:state' // the app's former name: still read once so saves survive
const MAX_HISTORY = 200

function load() {
  try {
    return restore(
      JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY) ?? 'null'),
    )
  } catch {
    return restore(null) // unreadable save: start fresh
  }
}

export const useCalcStore = defineStore('calc', () => {
  const saved = load()
  const history = ref<Entry[]>(saved.history)
  const vars = ref<Vars>(saved.vars)
  const settings = useSettingsStore()

  function evaluateOne(input: string) {
    const entry: Entry = { input, inputTex: '', numeric: '', symbolic: '', symbolicTex: '' }
    try {
      const { define, ...result } = calculate(input, vars.value, settings.storeSolutions)
      Object.assign(entry, result)
      if (define) vars.value[define.name] = define.expr
    } catch (e) {
      entry.error = (e as Error).message
      entry.hint = (e as { hint?: string }).hint
      const pos = (e as { pos?: number }).pos
      if (pos !== undefined) entry.where = locate(input, pos)
    }
    history.value.push(entry)
    return entry
  }

  /** Runs each statement in order; a failing one is reported and the rest still run. */
  function evaluate(input: string) {
    return splitStatements(input).map(evaluateOne)
  }

  watch(
    [history, vars],
    () => {
      try {
        const state = { history: history.value.slice(-MAX_HISTORY), vars: vars.value }
        localStorage.setItem(KEY, JSON.stringify(state))
      } catch {
        // storage full or unavailable: keep working, just don't persist
      }
    },
    { deep: true },
  )

  /** Clears the display; variables stay (delete them individually). */
  function clear() {
    history.value = []
  }

  /** Forgets every variable and function; the history stays. */
  function clearVars() {
    vars.value = {}
  }

  function remove(name: string) {
    delete vars.value[name]
  }

  return { history, vars, evaluate, remove, clear, clearVars }
})
