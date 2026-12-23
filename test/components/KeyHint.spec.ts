import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import KeyHint from '../../src/KeyHint.vue'

describe('KeyHint', () => {
  it('shows text parts as typed and each keyed part as a keycap', () => {
    const wrapper = mount(KeyHint, {
      props: { parts: ['Leader ', { key: ',,' }, ' then ', { key: 'p' }] },
    })

    expect(wrapper.findAll('kbd').map((key) => key.text())).toEqual([',,', 'p'])
    expect(wrapper.element.textContent).toBe('Leader ,, then p')
  })

  it('renders nothing for an empty hint', () => {
    const wrapper = mount(KeyHint, { props: { parts: [] } })

    expect(wrapper.element.textContent).toBe('')
    expect(wrapper.find('kbd').exists()).toBe(false)
  })
})
