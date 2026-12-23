import { ref } from 'vue'

// no service worker in tests: no update is ever waiting
export function useRegisterSW() {
  return { needRefresh: ref(false), updateServiceWorker: () => Promise.resolve() }
}
