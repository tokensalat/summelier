import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, disposePinia, type Pinia } from 'pinia'
import { nextTick } from 'vue'
import App from '../../src/App.vue'

export interface MountedApp {
  readonly wrapper: VueWrapper
  readonly pinia: Pinia
}

/** A page load: by default with empty storage; a reload keeps what the last page saved. */
export function mountApp(options: { reload?: boolean } = {}): MountedApp {
  if (!options.reload) localStorage.clear()
  const pinia = createPinia()
  const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
  return { wrapper, pinia }
}

export function unmountApp({ wrapper, pinia }: MountedApp): void {
  wrapper.unmount()
  disposePinia(pinia)
}

export const textarea = (wrapper: VueWrapper) => wrapper.get<HTMLTextAreaElement>('#expr').element

export async function typeText(wrapper: VueWrapper, text: string): Promise<void> {
  await wrapper.get('#expr').setValue(text)
}

/** Presses a key in the input and reports the event, so a test can see whether it was handled. */
export function pressKey(
  el: EventTarget,
  init: KeyboardEventInit & { key: string },
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  el.dispatchEvent(event)
  return event
}

/**
 * Types one character the way a browser does: beforeinput first, and the character only lands
 * in the field when no handler cancelled it.
 */
export async function typeChar(el: HTMLTextAreaElement, data: string): Promise<void> {
  const start = el.selectionStart
  const end = el.selectionEnd
  const before = new InputEvent('beforeinput', {
    bubbles: true,
    cancelable: true,
    inputType: 'insertText',
    data,
  })
  el.dispatchEvent(before)
  if (!before.defaultPrevented) {
    el.value = el.value.slice(0, start) + data + el.value.slice(end)
    el.setSelectionRange(start + data.length, start + data.length)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await nextTick()
}

/** Types a run of characters, e.g. a leader and a command key, one beforeinput at a time. */
export async function typeKeys(el: HTMLTextAreaElement, keys: string): Promise<void> {
  for (const key of keys) await typeChar(el, key)
  await flushPromises()
}

/** The text a user reads: happy-dom's innerText drops spaces, so the DOM text is compared. */
export const readText = (element: Element | null | undefined): string =>
  (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
