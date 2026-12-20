import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useCalcStore, type Entry } from '../stores/calc.ts'
import { useSettingsStore } from '../stores/settings.ts'

/** Starts a page load with empty storage; scenarios drive the stores through `run`. */
export function freshApp() {
  const storage = new Map<string, string>()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    },
  })
  setActivePinia(createPinia())
  let calc = useCalcStore()

  function run(lines: readonly string[]): Entry[] {
    return lines.flatMap((line) => calc.evaluate(line))
  }

  /** Simulates a page reload: the next store read starts from what was saved. */
  async function reload() {
    await nextTick()
    setActivePinia(createPinia())
    calc = useCalcStore()
    return { calc, settings: useSettingsStore() }
  }

  return {
    get calc() {
      return calc
    },
    storage,
    run,
    reload,
  }
}

/** The shape scenarios assert on: the result per entry, or 'error' when it failed. */
export function outputs(entries: readonly Entry[]): string[] {
  return entries.map((entry) => (entry.error ? 'error' : entry.symbolic))
}
