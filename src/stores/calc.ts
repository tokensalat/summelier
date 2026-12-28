import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useSettingsStore } from './settings.ts'
import { distinctCurves, drawable } from '../graph.ts'
import {
  calculateNow,
  locate,
  restore,
  splitStatements,
  STATE_VERSION,
  withAns,
  type Entry,
  type Vars,
} from '../engine.ts'

export type { Entry }

// the save at the current version; the older keys are never written again, so the app before @ still has its data
const KEY = 'summelier:state:v2'
// read only until a save exists under KEY; the app's former name is among them so saves survive
const OLDER_KEYS = ['summelier:state', 'sumeral:state']
const MAX_HISTORY = 200

function load() {
  try {
    const stored = [KEY, ...OLDER_KEYS]
      .map((key) => localStorage.getItem(key))
      .find((text) => text !== null)
    return restore(JSON.parse(stored ?? 'null'))
  } catch {
    return restore(null) // unreadable save: start fresh
  }
}

export const useCalcStore = defineStore('calc', () => {
  const saved = load()
  const history = ref<Entry[]>(saved.history)
  const vars = ref<Vars>(saved.vars)
  const settings = useSettingsStore()
  // the last result that has a value; errors and equations leave it as it was
  const ans = computed(() => history.value.filter((e) => e.ans !== undefined).at(-1)?.ans)

  /** The variables as statements and plots see them: the last result as ans, never stored. */
  const scope = (): Vars => withAns(vars.value, ans.value)

  function evaluateOne(input: string): Entry {
    const entry: Entry = { input, inputTex: '', numeric: '', symbolic: '', symbolicTex: '' }
    try {
      const { define, plot, ...result } = calculateNow(
        input,
        scope(),
        settings.storeSolutions,
        settings.angle,
      )
      Object.assign(entry, result)
      const curves = distinctCurves(plot?.filter(drawable) ?? [])
      if (curves.length) entry.plot = curves
      // the shade and the roots belong to the first curve, so they go with it when it is not drawn
      if (curves[0] !== plot?.[0]) {
        delete entry.area
        delete entry.roots
      }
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

  /** Runs each statement in order, at once; a failing one is reported and the rest still run. */
  function evaluateNow(input: string): Entry[] {
    return splitStatements(input).map(evaluateOne)
  }

  /**
   * Runs each statement in order; a failing one is reported and the rest still run. The statements run in the
   * call, so the promise is already resolved: a slow step (SymPy) will make it wait, and callers queue then.
   */
  function evaluate(input: string): Promise<Entry[]> {
    return Promise.resolve(evaluateNow(input))
  }

  function save() {
    try {
      const state = {
        version: STATE_VERSION,
        history: history.value.slice(-MAX_HISTORY),
        vars: vars.value,
      }
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      // storage full or unavailable: keep working, just don't persist
    }
  }

  watch([history, vars], save, { deep: true })
  // a save from an older version is marked on load, and written back once at the current version
  if (saved.migrated) save()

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

  return { history, vars, ans, scope, evaluate, evaluateNow, remove, clear, clearVars }
})
