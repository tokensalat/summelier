import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import type { Vars } from '../../src/engine.ts'
import type { Angle } from '../../src/degrees.ts'
import type { Preview } from '../../src/preview.ts'
import { PREVIEW_DELAY_MS, usePreview } from '../../src/usePreview.ts'

interface Computation {
  readonly text: string
  readonly resolve: (result: Preview | null) => void
  readonly reject: (error: Error) => void
}

const computations: Computation[] = []

// preview settles only when a test says so
vi.mock('../../src/preview.ts', async (original) => ({
  ...(await original<typeof import('../../src/preview.ts')>()),
  preview: (text: string) =>
    new Promise<Preview | null>((resolve, reject) => computations.push({ text, resolve, reject })),
}))

const result = (inputTex: string): Preview => ({
  inputTex,
  numeric: '',
  symbolic: '',
  symbolicTex: '',
})

describe('usePreview with a preview that takes time', () => {
  const input = ref('')
  const vars = ref<Vars>({})
  const angle = ref<Angle>('rad')
  const wanted = ref(true)
  let scope = effectScope()
  let shown: ReturnType<typeof usePreview>['shown']

  beforeEach(() => {
    vi.useFakeTimers()
    computations.length = 0
    input.value = ''
    vars.value = {}
    angle.value = 'rad'
    wanted.value = true
    scope = effectScope()
    shown = scope.run(
      () =>
        usePreview(input, {
          scope: () => vars.value,
          angle: () => angle.value,
          wanted: () => wanted.value,
        }).shown,
    )!
  })
  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  /** Types `text` and lets the pause run out, so its computation has started. */
  async function start(text: string): Promise<Computation> {
    input.value = text
    await vi.advanceTimersByTimeAsync(PREVIEW_DELAY_MS)
    return computations.at(-1)!
  }

  async function settle(run: () => void) {
    run()
    await vi.advanceTimersByTimeAsync(0)
  }

  it('shows a current result, and only once it has settled', async () => {
    const computation = await start('1+1')
    expect(shown.value).toBeNull()

    await settle(() => computation.resolve(result('1+1')))

    expect(shown.value).toEqual(result('1+1'))
  })

  const changes: [string, () => void][] = [
    ['the text changes', () => (input.value = '2')],
    ['the text is emptied', () => (input.value = '')],
    ['the variables or ans change', () => (vars.value = { ans: '1' })],
    ['the angle changes', () => (angle.value = 'deg')],
    ['a preview is no longer wanted', () => (wanted.value = false)],
    ['the scope is disposed', () => scope.stop()],
  ]
  for (const [name, change] of changes)
    it(`discards a result when ${name} while it is computed`, async () => {
      const computation = await start('1+1')

      change()
      await settle(() => computation.resolve(result('stale')))

      expect(shown.value).toBeNull()
    })

  it('keeps the newer result when the older one settles after it', async () => {
    const older = await start('1')
    const newer = await start('12')

    await settle(() => newer.resolve(result('12')))
    await settle(() => older.resolve(result('1')))

    expect(shown.value).toEqual(result('12'))
  })

  for (const [name, fail] of [
    ['none', (c: Computation) => c.resolve(null)],
    ['rejected', (c: Computation) => c.reject(new Error('boom'))],
  ] as const) {
    it(`keeps the shown result through an edit whose preview is ${name}`, async () => {
      const first = await start('1+1')
      await settle(() => first.resolve(result('1+1')))

      const edit = await start('1+1+')
      await settle(() => fail(edit))

      expect(shown.value).toEqual(result('1+1'))
    })

    it(`clears the shown result for another text whose preview is ${name}`, async () => {
      const first = await start('1+1')
      await settle(() => first.resolve(result('1+1')))

      const other = await start('zzz')
      await settle(() => fail(other))

      expect(shown.value).toBeNull()
    })
  }
})
