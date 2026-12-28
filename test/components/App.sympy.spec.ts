import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { parseChangelog } from '../../src/changelog.ts'
import changelogRaw from '../../CHANGELOG.md?raw'
import { useCalcStore } from '../../src/stores/calc.ts'
import { mountApp, pressKey, textarea, typeText, unmountApp, type MountedApp } from './mountApp.ts'

// A worker that never replies, so SymPy stays loading.
class SilentWorker {
  static instances: SilentWorker[] = []
  readonly posted: { kind: string }[] = []
  /** Whether the app was already in the page when the worker was started. */
  readonly startedAfterRender = document.querySelector('#expr') !== null

  constructor() {
    SilentWorker.instances.push(this)
  }

  postMessage(message: { kind: string }): void {
    this.posted.push(message)
  }

  terminate(): void {}
}

describe('App while SymPy loads', () => {
  let app: MountedApp

  beforeEach(async () => {
    SilentWorker.instances = []
    vi.stubGlobal('Worker', SilentWorker)
    app = mountApp()
    await flushPromises()
  })

  afterEach(() => {
    unmountApp(app)
    vi.unstubAllGlobals()
  })

  it('starts one worker after the app is rendered and asks it once to load', () => {
    expect(SilentWorker.instances).toHaveLength(1)
    expect(SilentWorker.instances[0]?.startedAfterRender).toBe(true)
    expect(SilentWorker.instances[0]?.posted.map((request) => request.kind)).toEqual(['load'])
  })

  it('keeps the header, input and calculation working', async () => {
    expect(app.wrapper.get('.sympy').text()).toContain('Loading SymPy')
    expect(app.wrapper.find('header').exists()).toBe(true)

    await typeText(app.wrapper, '2+3')
    pressKey(textarea(app.wrapper), { key: 'Enter' })
    await flushPromises()

    expect(useCalcStore(app.pinia).history.map((entry) => entry.numeric)).toEqual(['5'])
  })
})

describe('changelog', () => {
  it('tells users about the SymPy loading indicator', () => {
    const items = parseChangelog(changelogRaw).flatMap((entry) => [entry.title, ...entry.items])

    expect(items.some((line) => line.includes('SymPy'))).toBe(true)
  })
})
