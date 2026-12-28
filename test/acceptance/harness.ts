import { nextTick } from 'vue'
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { useCalcStore, type Entry } from '../../src/stores/calc.ts'
import { useSettingsStore } from '../../src/stores/settings.ts'

let activePinia: Pinia | undefined

/** Disposing stops the old stores' persistence watchers, so they cannot save into a later page. */
function replacePinia(): void {
  if (activePinia) disposePinia(activePinia)
  activePinia = createPinia()
  setActivePinia(activePinia)
}

/** Starts a page load with empty storage; scenarios drive the stores through `run`. */
export function freshApp() {
  replacePinia()
  const storage = new Map<string, string>()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    },
  })
  let calc = useCalcStore()

  async function run(lines: readonly string[]): Promise<Entry[]> {
    const entries: Entry[] = []
    for (const line of lines) entries.push(...(await calc.evaluate(line)))
    return entries
  }

  /** Simulates a page reload: the next store read starts from what was saved. */
  async function reload() {
    const ownPinia = activePinia
    await nextTick() // flush pending saves into the storage they belong to, before disposing
    if (activePinia !== ownPinia)
      throw new Error('reload() on a fixture that is no longer the active page')
    replacePinia()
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
