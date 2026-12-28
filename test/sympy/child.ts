// SymPy in its own process, so a run that never returns can be killed (see bounded.ts)
import { WARM_UP } from '../../src/sympy/program.ts'
import { execute, runPython } from './pyodide.ts'

await execute(WARM_UP)
process.on('message', (code: string) => {
  runPython(code).then(
    (value) => process.send!({ value }),
    (error: unknown) => process.send!({ error: String(error) }),
  )
})
process.send!({ value: 'ready' })
