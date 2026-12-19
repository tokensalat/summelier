import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

const KEY = 'summelier:settings'
const LEGACY_KEY = 'sumeral:settings' // the app's former name: still read so settings survive

export const useSettingsStore = defineStore('settings', () => {
  let saved: { storeSolutions?: boolean } = {}
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY) ?? '{}')
  } catch {
    // corrupt value: fall back to defaults
  }
  const storeSolutions = ref<boolean>(saved.storeSolutions ?? false)

  watch(storeSolutions, () =>
    localStorage.setItem(KEY, JSON.stringify({ storeSolutions: storeSolutions.value })),
  )

  return { storeSolutions }
})
