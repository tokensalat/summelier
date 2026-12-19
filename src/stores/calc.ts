import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useSettingsStore } from './settings'
import { calculate, type Entry, type Vars } from '../engine'

export type { Entry }

export const useCalcStore = defineStore('calc', () => {
  const history = ref<Entry[]>([])
  const vars = ref<Vars>({})
  const settings = useSettingsStore()

  function evaluate(input: string) {
    const entry: Entry = { input, inputTex: '', numeric: '', symbolic: '', symbolicTex: '' }
    try {
      const { define, ...result } = calculate(input, vars.value, settings.storeSolutions)
      Object.assign(entry, result)
      if (define) vars.value[define.name] = define.expr
    } catch (e) {
      entry.error = (e as Error).message
    }
    history.value.push(entry)
  }

  function remove(name: string) {
    delete vars.value[name]
  }

  return { history, vars, evaluate, remove }
})
