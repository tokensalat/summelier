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
    wrapper = mount(SympyStatus, { global: { plugins: [pinia] } })
  }

  beforeEach(() => {
    FakeWorker.instances = []
    vi.stubGlobal('Worker', FakeWorker)
  })

  afterEach(() => {
    wrapper?.unmount()
    vi.unstubAllGlobals()
  })

  it('shows a labelled loading status while SymPy loads', async () => {
    render()
    await nextTick()

    const status = wrapper.get('[role=status]')
    expect(status.attributes('aria-label')).toBe('Loading SymPy')
    expect(status.text()).toContain('Loading SymPy')
    expect(status.find('.spinner').attributes('aria-hidden')).toBe('true')
  })

  it('starts the worker on mount and asks it to load', async () => {
    render()
    await nextTick()

    expect(latestWorker().posted[0]).toMatchObject({ kind: 'load' })
  })

  it('goes away once SymPy is ready', async () => {
    render()
    await nextTick()
    const worker = latestWorker()

    worker.reply({ kind: 'loaded', id: loadIdOf(worker) })
    await nextTick()

    expect(wrapper.find('[role=status]').exists()).toBe(false)
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
  })

  it('shows the failure with a retry that starts loading again', async () => {
    render()
    await nextTick()
    const worker = latestWorker()
    worker.reply({ kind: 'error', id: loadIdOf(worker), message: 'no network' })
    await nextTick()

    expect(wrapper.get('[role=alert]').text()).toContain('no network')

    await wrapper.get('[role=alert] button').trigger('click')

    expect(FakeWorker.instances).toHaveLength(2)
    expect(wrapper.get('[role=status]').text()).toContain('Loading SymPy')
  })
})
