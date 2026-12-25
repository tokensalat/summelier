import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import AngleToggle from '../../src/AngleToggle.vue'
import { useSettingsStore } from '../../src/stores/settings.ts'

describe('AngleToggle', () => {
  let pinia: Pinia

  beforeEach(() => {
    localStorage.clear()
    pinia = createPinia()
    setActivePinia(pinia)
  })

  const mountToggle = () => mount(AngleToggle, { global: { plugins: [pinia] } })

  it('is named for radians and shows RAD by default', () => {
    const button = mountToggle().get('button')
    expect(button.attributes('aria-label')).toBe('Angle unit: radians')
    expect(button.text()).toBe('RAD')
  })

  it('flips the angle setting when clicked, and then names degrees', async () => {
    const wrapper = mountToggle()
    await wrapper.get('button').trigger('click')
    expect(useSettingsStore().angle).toBe('deg')
    expect(wrapper.get('button').attributes('aria-label')).toBe('Angle unit: degrees')
    expect(wrapper.get('button').text()).toBe('DEG')
  })
})
