<script setup lang="ts">
import { onMounted } from 'vue'
import { useSympyStore } from './stores/sympy.ts'

const sympy = useSympyStore()
// starts after the first render, so the page never waits on the Python runtime
onMounted(() => sympy.load())
</script>

<template>
  <div
    v-if="sympy.status.status === 'loading'"
    class="sympy"
    role="status"
    aria-label="Loading SymPy"
  >
    <span class="spinner" aria-hidden="true"></span>
    <span>Loading SymPy…</span>
  </div>
  <div v-else-if="sympy.status.status === 'failed'" class="sympy failed" role="alert">
    <span>SymPy did not load: {{ sympy.status.message }}</span>
    <button type="button" @click="sympy.load()">Retry</button>
  </div>
</template>
