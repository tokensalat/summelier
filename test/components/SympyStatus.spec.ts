import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import SympyStatus from '../../src/SympyStatus.vue'

// A worker that only replies when the test says so.
class FakeWorker {
  static instances: FakeWorker[] = []
  readonly posted: { kind: string; id: number }[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  terminated = false

  constructor() {
    FakeWorker.instances.push(this)
  }

  postMessage(message: { kind: string; id: number }): void {
    this.posted.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  reply(data: unknown): void {
    this.onmessage?.(new MessageEvent('message', { data }))
  }
}

const latestWorker = (): FakeWorker => {
  const worker = FakeWorker.instances.at(-1)
  if (!worker) throw new Error('no worker was started')
  return worker
}

const loadIdOf = (worker: FakeWorker): number => {
  const load = worker.posted[0]
  if (!load) throw new Error('the worker was not asked to load')
  return load.id
}

describe('SympyStatus', () => {
  let wrapper: VueWrapper

  function render(): void {
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(SympyStatus, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })
  }

  beforeEach(() => {
    FakeWorker.instances = []
    vi.stubGlobal('Worker', FakeWorker)
  })

  afterEach(() => {
    wrapper?.unmount()
    vi.unstubAllGlobals()
  })

  it('announces loading through a status region that is there from the first render', async () => {
    render()
    await nextTick()

    const region = wrapper.get('[role=status]')
    expect(region.text()).toBe('Loading SymPy…')
  })

  it('shows the loading indicator with its text hidden from assistive tech', async () => {
    render()
    await nextTick()

    expect(wrapper.get('.sympy .spinner').attributes('aria-hidden')).toBe('true')
    expect(wrapper.get('.sympy').text()).toContain('Loading SymPy')
  })

  it('starts the worker on mount and asks it to load', async () => {
    render()
    await nextTick()

    expect(latestWorker().posted[0]).toMatchObject({ kind: 'load' })
  })

  it('hides the indicator once SymPy is ready but keeps the region, now saying ready', async () => {
    render()
    await nextTick()
    const worker = latestWorker()

    worker.reply({ kind: 'loaded', id: loadIdOf(worker) })
    await nextTick()

    expect(wrapper.find('.sympy').exists()).toBe(false)
    expect(wrapper.get('[role=status]').text()).toBe('SymPy ready')
  })

  it('shows the failure in the status region with a retry', async () => {
    render()
    await nextTick()
    const worker = latestWorker()
    worker.reply({ kind: 'error', id: loadIdOf(worker), message: 'no network' })
    await nextTick()

    expect(wrapper.get('[role=status]').text()).toContain('no network')
    expect(wrapper.get('.sympy button').text()).toBe('Retry')
  })

  it('starts loading again on retry and keeps focus on the status region', async () => {
    render()
    await nextTick()
    const worker = latestWorker()
    worker.reply({ kind: 'error', id: loadIdOf(worker), message: 'no network' })
    await nextTick()

    await wrapper.get('.sympy button').trigger('click')

    expect(FakeWorker.instances).toHaveLength(2)
    expect(wrapper.get('[role=status]').text()).toBe('Loading SymPy…')
    expect(document.activeElement).toBe(wrapper.get('[role=status]').element)
  })
})
