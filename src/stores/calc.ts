import { defineStore } from 'pinia'
import { ref } from 'vue'
import { parse } from 'mathjs'
import { run } from 'algebrite'

export interface Entry {
  input: string
  inputTex: string
  numeric: string
  symbolic: string
  symbolicTex: string
  error?: string
}

export const useCalcStore = defineStore('calc', () => {
  const history = ref<Entry[]>([])

  function evaluate(input: string) {
    const entry: Entry = { input, inputTex: '', numeric: '', symbolic: '', symbolicTex: '' }
    try {
      const node = parse(input)
      entry.inputTex = node.toTex()
      try {
        entry.numeric = String(node.evaluate())
      } catch {
        // free variables: no numeric value, symbolic result still useful
      }
      entry.symbolic = run(`simplify(${input})`)
      entry.symbolicTex = run(`printlatex(simplify(${input}))`)
    } catch (e) {
      entry.error = (e as Error).message
    }
    history.value.unshift(entry)
  }

  return { history, evaluate }
})
