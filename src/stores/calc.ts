import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useSettingsStore } from './settings.ts'
import { calculate, locate, splitStatements, type Entry, type Vars } from '../engine.ts'

export type { Entry }

export const useCalcStore = defineStore('calc', () => {
  const history = ref<Entry[]>([])
  const vars = ref<Vars>({})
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
  }

  /** Runs each statement in order; a failing one is reported and the rest still run. */
  function evaluate(input: string) {
    splitStatements(input).forEach(evaluateOne)
  }

  function remove(name: string) {
    delete vars.value[name]
  }

  return { history, vars, evaluate, remove }
})
