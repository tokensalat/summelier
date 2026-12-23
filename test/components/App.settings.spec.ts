import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { useCalcStore } from '../../src/stores/calc.ts'
import {
  mountApp,
  pressKey,
  readText,
  textarea,
  typeKeys,
  typeText,
  unmountApp,
  type MountedApp,
} from './mountApp.ts'

describe('App Settings tab', () => {
  let app: MountedApp
  const field = () => textarea(app.wrapper)
  const findSetting = (label: string) => {
    const match = app.wrapper
      .findAll('label.setting')
      .find((l) => readText(l.element).startsWith(label))
    if (!match) throw new Error(`no setting ${label}`)
    return match
  }
  const keyInput = (commandLabel: string) =>
    app.wrapper.get<HTMLInputElement>(`input[aria-label="Key for ${commandLabel}"]`)
  const leaderInput = () => app.wrapper.get<HTMLInputElement>('.keymap > label.keyline input')

  async function openSettings() {
    await app.wrapper.get('[role=tab][aria-label=Settings]').trigger('click')
    await flushPromises()
  }
  async function openCalc() {
    await app.wrapper.get('[role=tab][aria-label=Calc]').trigger('click')
    await flushPromises()
  }
  async function submit(text: string) {
    await typeText(app.wrapper, text)
    pressKey(field(), { key: 'Enter' })
    await flushPromises()
  }
  const saved = () => JSON.parse(localStorage.getItem('summelier:settings') ?? '{}')

  beforeEach(async () => {
    app = mountApp()
    await submit('x = 2+4')
    await openSettings()
  })
  afterEach(() => unmountApp(app))

  it('Store solutions is off by default, so an equation does not define its unknown', async () => {
    await openCalc()
    await submit('x+2 = 4')

    expect(Object.keys(useCalcStore(app.pinia).vars)).toEqual(['x'])
    expect(useCalcStore(app.pinia).vars.x).toBe('2 + 4')
  })

  it('turning on Store solutions defines the unknown from a single solution', async () => {
    const box = findSetting('Store solutions').get('input')
    await box.setValue(true)
    await openCalc()

    await submit('z+2 = 4')

    expect(useCalcStore(app.pinia).vars.z).toBe('2')
    expect(saved().storeSolutions).toBe(true)
  })

  it('Show hints can hide the hint line above the input', async () => {
    expect(app.wrapper.find('.keyhint').exists()).toBe(true)

    await findSetting('Show hints').get('input').setValue(false)
    await openCalc()

    expect(app.wrapper.find('.keyhint').exists()).toBe(false)
    expect(saved().showHints).toBe(false)
  })

  it('the paste form set in Settings is the form a click inserts', async () => {
    await findSetting('Paste a variable as').get('select').setValue('def')
    await openCalc()

    await app.wrapper.get('.varbar button[aria-label^="Insert x,"]').trigger('click')
    await flushPromises()

    expect(field().value).toBe('x = 2 + 4')
    expect(saved().pasteForm).toBe('def')
  })

  it('a valid leader replaces the default leader for commands', async () => {
    await leaderInput().setValue('%%')
    await openCalc()

    await typeKeys(field(), '%%p1')
    pressKey(field(), { key: 'Enter' })
    await flushPromises()

    expect(field().value).toBe('x')
  })

  it('an invalid leader is flagged, and the default leader keeps working', async () => {
    await leaderInput().setValue('ab')

    expect(leaderInput().attributes('aria-invalid')).toBe('true')
    expect(readText(app.wrapper.get('.keyerr').element)).toBe(
      'An invalid setting is ignored until it is fixed.',
    )
    await openCalc()
    await typeKeys(field(), ',,p1')
    pressKey(field(), { key: 'Enter' })
    await flushPromises()
    expect(field().value).toBe('x')
  })

  it('a changed command key takes effect', async () => {
    await keyInput('Paste variable').setValue('q')
    await openCalc()

    await typeKeys(field(), ',,q1')
    pressKey(field(), { key: 'Enter' })
    await flushPromises()

    expect(field().value).toBe('x')
  })

  it('a command key that another command uses is flagged, and the defaults apply', async () => {
    await keyInput('Search history').setValue('p')

    expect(keyInput('Search history').attributes('aria-invalid')).toBe('true')
    await openCalc()
    await typeKeys(field(), ',,p1')
    pressKey(field(), { key: 'Enter' })
    await flushPromises()
    expect(field().value).toBe('x')
  })

  it('the keyboard reference shows the leader with each command key', () => {
    const sequence = (label: string) =>
      readText(
        app.wrapper
          .findAll('.keymap-list li')
          .find((li) => readText(li.find('.cmdlabel').element) === label)
          ?.find('.cmdseq').element,
      )

    expect(sequence('Paste variable')).toBe(',, p')
    expect(sequence('Delete variable')).toBe(',, d')
  })

  it('Reset keyboard puts the leader and the command keys back', async () => {
    await leaderInput().setValue('%%')
    await keyInput('Paste variable').setValue('q')

    await app.wrapper.get('button.reset').trigger('click')
    await flushPromises()

    expect(leaderInput().element.value).toBe(',,')
    expect(keyInput('Paste variable').element.value).toBe('p')
  })

  it('settings are kept across a page load', async () => {
    await findSetting('Show hints').get('input').setValue(false)
    unmountApp(app)

    app = mountApp({ reload: true })
    await openSettings()

    expect(findSetting('Show hints').get('input').element.checked).toBe(false)
  })
})
