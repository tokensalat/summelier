import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

const KEY = 'sumeral:settings'

export const useSettingsStore = defineStore('settings', () => {
  let saved: { storeSolutions?: boolean } = {}
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    // corrupt value: fall back to defaults
  }
  const storeSolutions = ref<boolean>(saved.storeSolutions ?? false)

  watch(storeSolutions, () =>
    localStorage.setItem(KEY, JSON.stringify({ storeSolutions: storeSolutions.value })),
  )

  return { storeSolutions }
})
