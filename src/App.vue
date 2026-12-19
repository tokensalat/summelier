<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue'
import katex from 'katex'
import { parse } from 'mathjs'
import { useRegisterSW } from 'virtual:pwa-register/vue'
import { useCalcStore } from './stores/calc'
import { useSettingsStore } from './stores/settings'

const store = useCalcStore()
const settings = useSettingsStore()
const input = ref('')
const tabs = [
  { name: 'Calc', color: '#a8c7fa', icon: '＝' },
  { name: 'Graph', color: '#b5ead7', icon: '∿' },
  { name: 'CAS', color: '#ffd6a5', icon: '∫' },
  { name: 'Matrix', color: '#fdb7d0', icon: '▦' },
  { name: 'Vars', color: '#d4c1f5', icon: 'x' },
  { name: 'Docs', color: '#fff3b0', icon: 'ⓘ' },
] as const
const tab = ref<(typeof tabs)[number]['name'] | 'Settings'>('Calc')
const screen = useTemplateRef('screen')
const field = useTemplateRef('field')
const { needRefresh, updateServiceWorker } = useRegisterSW()

const tex = (s: string) => katex.renderToString(s, { throwOnError: false })
const varTex = (name: string, expr: string) => tex(`${name} = ${parse(expr).toTex()}`)

function insert(name: string) {
  input.value += name
  field.value?.focus()
}

// Enter submits, Shift+Enter inserts a newline
function onEnter(e: KeyboardEvent) {
  if (e.isComposing) return
  e.preventDefault()
  submit()
}

function submit() {
  if (!input.value.trim()) return
  store.evaluate(input.value)
  input.value = ''
}

// grow the input with its content
watch(input, () =>
  nextTick(() => {
    const el = field.value
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }),
)

// newest entry sits at the bottom, like the TI home screen
watch(
  () => [store.history.length, tab.value],
  () => nextTick(() => screen.value?.scrollTo(0, screen.value.scrollHeight)),
)
</script>

<template>
  <div class="calc">
    <header>
      <h1>Sumeral</h1>
      <button
        class="gear"
        aria-label="Settings"
        :aria-pressed="tab === 'Settings'"
        @click="tab = 'Settings'"
      >
        ⚙
      </button>
    </header>

    <nav role="tablist">
      <button
        v-for="t in tabs"
        :key="t.name"
        role="tab"
        :style="{ '--c': t.color }"
        :aria-selected="tab === t.name"
        @click="tab = t.name"
      >
        <span aria-hidden="true">{{ t.icon }}</span> {{ t.name }}
      </button>
    </nav>

    <section ref="screen" class="screen" role="tabpanel">
      <template v-if="tab === 'Calc'">
        <div v-for="(e, i) in store.history" :key="i" class="entry">
          <div v-if="e.error" class="error" :class="{ located: e.where }">
            <template v-if="e.where">
              <pre
                class="src">{{ e.where.before }}<mark>{{ e.where.at }}</mark>{{ e.where.after }}</pre>
              <div class="arrow" :style="{ '--col': e.where.col }" />
              <div class="bubble">
                {{ e.error }}<small v-if="e.hint" class="hint">{{ e.hint }}</small>
              </div>
              <pre v-if="e.where.rest" class="src">{{ e.where.rest }}</pre>
            </template>
            <template v-else>
              <pre class="src">{{ e.input }}</pre>
              {{ e.error }}<small v-if="e.hint" class="hint">{{ e.hint }}</small>
            </template>
          </div>
          <template v-else>
            <div class="in" v-html="tex(e.inputTex)" />
            <div v-if="e.symbolicTex" class="out" v-html="tex(e.symbolicTex)" />
            <div v-if="e.numeric" class="out num">≈ {{ e.numeric }}</div>
          </template>
        </div>
      </template>
      <pre v-else-if="tab === 'Docs'">
Try:
  x^2 + 2x + x^2
  sqrt(2)*3
  sin(pi/4)
  (x+1)^3

Results are simplified symbolically;
a numeric value is shown when the
expression has no free variables.</pre>
      <template v-else-if="tab === 'Vars'">
        <p v-if="!Object.keys(store.vars).length" class="soon">No variables yet. Try x = 2+4</p>
        <div v-for="(expr, name) in store.vars" :key="name" v-html="varTex(name, expr)" />
      </template>
      <label v-else-if="tab === 'Settings'" class="setting">
        <input v-model="settings.storeSolutions" type="checkbox" />
        <span>
          <strong>Store solutions</strong>
          <small
            >A single solution also defines the unknown: <code>x+2 = 4</code> sets x to 2.</small
          >
        </span>
      </label>
      <p v-else class="soon">{{ tab }} is coming soon.</p>
    </section>

    <ul class="vars" aria-label="Variables">
      <li v-if="!Object.keys(store.vars).length" class="empty">No variables yet, try x = 2+4</li>
      <li v-for="(expr, name) in store.vars" :key="name">
        <button
          type="button"
          class="chip"
          :title="`Insert ${name}`"
          @click="insert(name)"
          v-html="varTex(name, expr)"
        />
        <button
          type="button"
          class="chip del"
          :aria-label="`Delete ${name}`"
          @click="store.remove(name)"
        >
          ×
        </button>
      </li>
    </ul>

    <form @submit.prevent="submit">
      <label for="expr">Expression</label>
      <textarea
        id="expr"
        ref="field"
        v-model="input"
        rows="1"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        autofocus
        @keydown.enter.exact="onEnter"
      />
      <button type="submit">Enter</button>
    </form>

    <div v-if="needRefresh" class="toast" role="status">
      New version available.
      <button @click="updateServiceWorker(true)">Reload</button>
    </div>
  </div>
</template>
