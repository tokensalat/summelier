import assert from 'node:assert/strict'
import { test } from 'node:test'
import { trackViewport } from '../src/viewport.ts'

type Listener = () => void

function createWindow(innerHeight: number, visualHeight: number | null) {
  const scrolls: Array<[number, number]> = []
  const windowResizeListeners: Listener[] = []
  const visualResizeListeners: Listener[] = []
  const visualViewport = {
    height: visualHeight ?? 0,
    addEventListener: (_type: 'resize', listener: Listener) => {
      visualResizeListeners.push(listener)
    },
  }
  const win = {
    innerHeight,
    visualViewport: visualHeight === null ? null : visualViewport,
    addEventListener: (_type: 'resize', listener: Listener) => {
      windowResizeListeners.push(listener)
    },
    scrollTo: (x: number, y: number) => {
      scrolls.push([x, y])
    },
  }
  return { win, visualViewport, scrolls, windowResizeListeners, visualResizeListeners }
}

function createRoot() {
  const properties = new Map<string, string>()
  const attributes = new Set<string>()
  const root = {
    style: {
      setProperty: (name: string, value: string) => {
        properties.set(name, value)
      },
    },
    toggleAttribute: (name: string, force: boolean) => {
      if (force) attributes.add(name)
      else attributes.delete(name)
      return attributes.has(name)
    },
  }
  return { root, properties, attributes }
}

test('the first call sets --vh and data-short for a 400px viewport', () => {
  const { win } = createWindow(400, 400)
  const { root, properties, attributes } = createRoot()

  trackViewport(win, root)

  assert.equal(properties.get('--vh'), '400px')
  assert.ok(attributes.has('data-short'))
})

test('the first call sets --vh and leaves data-short off for an 800px viewport', () => {
  const { win } = createWindow(800, 800)
  const { root, properties, attributes } = createRoot()

  trackViewport(win, root)

  assert.equal(properties.get('--vh'), '800px')
  assert.ok(!attributes.has('data-short'))
})

test('a visual viewport resize updates --vh and data-short and scrolls to the top', () => {
  const { win, visualViewport, scrolls, visualResizeListeners } = createWindow(800, 800)
  const { root, properties, attributes } = createRoot()
  trackViewport(win, root)

  visualViewport.height = 400
  for (const listener of visualResizeListeners) listener()

  assert.equal(properties.get('--vh'), '400px')
  assert.ok(attributes.has('data-short'))
  assert.deepEqual(scrolls.at(-1), [0, 0])
  assert.equal(scrolls.length, 2)
})

test('without a visual viewport the window resize updates the layout and never scrolls', () => {
  const { win, scrolls, windowResizeListeners } = createWindow(800, null)
  const { root, properties, attributes } = createRoot()
  trackViewport(win, root)

  win.innerHeight = 400
  for (const listener of windowResizeListeners) listener()

  assert.equal(properties.get('--vh'), '400px')
  assert.ok(attributes.has('data-short'))
  assert.deepEqual(scrolls, [])
})

test('a viewport of 479px is short and one of 480px is not', () => {
  const short = createRoot()
  trackViewport(createWindow(479, 479).win, short.root)
  assert.ok(short.attributes.has('data-short'))

  const tall = createRoot()
  trackViewport(createWindow(480, 480).win, tall.root)
  assert.ok(!tall.attributes.has('data-short'))
})
