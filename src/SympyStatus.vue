<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useSympyStore } from './stores/sympy.ts'

const sympy = useSympyStore()
// starts after the first render, so the page never waits on the Python runtime
onMounted(() => sympy.load())

const message = computed(() => {
  const current = sympy.status
  if (current.status === 'loading') return 'Loading SymPy…'
  if (current.status === 'ready') return 'SymPy ready'
  return `SymPy did not load: ${current.message}`
})

// Retry removes its button, so focus moves to the status text, which stays in the page.
const announcement = ref<HTMLElement | null>(null)
function retry(): void {
  announcement.value?.focus()
  sympy.load()
}
</script>

<template>
  <!-- A status region that never leaves the page, so every change of its text is announced. -->
  <p ref="announcement" class="sronly" role="status" tabindex="-1">{{ message }}</p>
  <div
    v-if="sympy.status.status !== 'ready'"
    class="sympy"
    :class="{ failed: sympy.status.status === 'failed' }"
  >
    <span v-if="sympy.status.status === 'loading'" class="spinner" aria-hidden="true"></span>
    <span aria-hidden="true">{{ message }}</span>
    <button v-if="sympy.status.status === 'failed'" class="retry" type="button" @click="retry">
      Retry
    </button>
  </div>
</template>
