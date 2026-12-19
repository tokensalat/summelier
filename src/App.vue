<script setup lang="ts">
import { ref } from 'vue'
import katex from 'katex'
import { useRegisterSW } from 'virtual:pwa-register/vue'
import { useCalcStore } from './stores/calc'

const store = useCalcStore()
const input = ref('')
const { needRefresh, updateServiceWorker } = useRegisterSW()

const tex = (s: string) => katex.renderToString(s, { throwOnError: false, displayMode: true })

function submit() {
  if (!input.value.trim()) return
  store.evaluate(input.value)
  input.value = ''
}
</script>

<template>
  <main>
    <h1>Sumeral</h1>
    <form @submit.prevent="submit">
      <label for="expr">Expression</label>
      <input id="expr" v-model="input" placeholder="e.g. x^2 + 2x + x^2  or  sqrt(2)*3" autocomplete="off" />
      <button type="submit">=</button>
    </form>

    <ul>
      <li v-for="(e, i) in store.history" :key="i">
        <p v-if="e.error" class="error">{{ e.input }}: {{ e.error }}</p>
        <template v-else>
          <div v-html="tex(e.inputTex)" />
          <div v-if="e.symbolicTex" v-html="tex('= ' + e.symbolicTex)" />
          <p v-if="e.numeric" class="num">≈ {{ e.numeric }}</p>
        </template>
      </li>
    </ul>

    <div v-if="needRefresh" class="toast" role="status">
      New version available.
      <button @click="updateServiceWorker(true)">Reload</button>
    </div>
  </main>
</template>
