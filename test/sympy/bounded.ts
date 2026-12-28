import { fork, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./child.ts', import.meta.url))
let child: ChildProcess | undefined

function reply(process: ChildProcess, ms: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      process.off('message', onMessage)
      process.off('exit', onExit)
    }
    const fail = (message: string) => {
      done()
      stop()
      reject(new Error(message))
    }
    const onMessage = ({ value, error }: { value?: string; error?: string }) => {
      if (value === undefined) return fail(error ?? 'no value')
      done()
      resolve(value)
    }
    const onExit = () => fail('the SymPy process exited')
    const timer = setTimeout(() => fail(`no result within ${ms} ms`), ms)
    process.on('message', onMessage)
    process.on('exit', onExit)
  })
}

export function stop() {
  child?.kill('SIGKILL')
  child = undefined
}

/** Runs code in a warmed-up SymPy process; gives its str and the time the run took, or fails after `limit` ms. */
export async function runBounded(code: string, limit = 20_000) {
  if (!child) {
    child = fork(script)
    await reply(child, 120_000)
  }
  const started = performance.now()
  const result = reply(child, limit)
  child.send(code)
  return { value: await result, ms: performance.now() - started }
}
