<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import katex from 'katex'
import { parse } from 'mathjs'
import { useRegisterSW } from 'virtual:pwa-register/vue'
import { onFirstLine, onLastLine, useRecall } from './recall'
import { useCalcStore } from './stores/calc'
import { useSettingsStore } from './stores/settings'

const logo = `${import.meta.env.BASE_URL}favicon.svg`
const REPO = 'https://github.com/tokensalat/summelier'
const version = __APP_VERSION__
const versionUrl = __APP_COMMIT__ ? `${REPO}/commit/${__APP_COMMIT__}` : REPO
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
  { name: 'Settings', color: '#dfe2ea', icon: '⚙' },
] as const
const tab = ref<(typeof tabs)[number]['name']>('Calc')
const screen = useTemplateRef('screen')
const field = useTemplateRef('field')
const searchField = useTemplateRef('searchField')
const { needRefresh, updateServiceWorker } = useRegisterSW()
const { step, reset, search, hits, openSearch, closeSearch, moveSearch, acceptSearch } = useRecall(
  () => store.history.map((e) => ({ input: e.input, kind: e.error ? 'error' : (e.kind ?? '') })),
  input,
)

// the finder lists up to VISIBLE matches, newest at the bottom (next to the prompt)
const VISIBLE = 8
const rows = computed(() => {
  const skip = search.value?.skip ?? 0
  const from = Math.max(0, skip - (VISIBLE - 1))
  return hits.value
    .slice(from, from + VISIBLE)
    .map((h, k) => ({ ...h, i: from + k }))
    .reverse()
})

function pick(i: number) {
  acceptSearch(i)
  field.value?.focus()
  caretToEnd()
}

const tex = (s: string) => katex.renderToString(s, { throwOnError: false })
const varTex = (name: string, expr: string) => {
  const node = parse(expr)
  return tex(node.type === 'FunctionAssignmentNode' ? node.toTex() : `${name} = ${node.toTex()}`)
}

function insert(name: string) {
  input.value += name
  field.value?.focus()
}

function caretToEnd() {
  nextTick(() => field.value?.setSelectionRange(input.value.length, input.value.length))
}

// Enter submits, Shift+Enter inserts a newline, Up/Down browse history from the first/last
// line, Ctrl+R searches it
function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  const el = e.currentTarget as HTMLTextAreaElement
  const plain = !(e.shiftKey || e.ctrlKey || e.altKey || e.metaKey)
  if (e.key === 'Enter' && plain) {
    e.preventDefault()
    submit()
  } else if (e.key === 'r' && e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault()
    openSearch()
    nextTick(() => searchField.value?.focus())
  } else if (e.key === 'ArrowUp' && plain && onFirstLine(el.value, el.selectionStart)) {
    if (step(1)) caretToEnd()
    e.preventDefault()
  } else if (e.key === 'ArrowDown' && plain && onLastLine(el.value, el.selectionEnd)) {
    if (step(-1)) caretToEnd()
    e.preventDefault()
  }
}

function onSearchKey(e: KeyboardEvent) {
  if (e.isComposing) return
  if ((e.ctrlKey && e.key === 'r') || e.key === 'ArrowUp') moveSearch(1)
  else if (e.key === 'ArrowDown') moveSearch(-1)
  else if (e.key === 'Enter') acceptSearch()
  else if (e.key === 'Escape') closeSearch()
  else return
  e.preventDefault()
  if (e.key === 'Enter' || e.key === 'Escape') {
    field.value?.focus()
    caretToEnd()
  }
}

function clear() {
  if (confirm('Clear the history? Variables are kept.')) store.clear()
}

function clearVars() {
  if (confirm('Delete all variables and functions? The history is kept.')) store.clearVars()
}

function submit() {
  if (!input.value.trim()) return
  store.evaluate(input.value)
  input.value = ''
  reset()
}

// grow the input with its content
watch(input, () =>
  nextTick(() => {
    const el = field.value
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px` // + borders
  }),
)

// newest entry sits at the bottom, like the TI home screen
const toBottom = () => nextTick(() => screen.value?.scrollTo(0, screen.value.scrollHeight))
watch(() => [store.history.length, tab.value], toBottom)
onMounted(toBottom)
</script>

<template>
  <div class="calc">
    <header>
      <div>
        <h1><img :src="logo" alt="" />Summelier</h1>
        <p class="tagline" lang="de">Nachgerechnet und originalverkorkst in Massachusetts</p>
      </div>
      <a
        class="version"
        :href="versionUrl"
        target="_blank"
        rel="noopener"
        title="View this build on GitHub"
        >v{{ version }}</a
      >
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

    <div class="varbar">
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
      <button
        v-if="Object.keys(store.vars).length"
        type="button"
        class="chip del clearvars"
        title="Delete all variables"
        @click="clearVars"
      >
        Clear all
      </button>
    </div>

    <div class="dock">
      <div v-if="search" class="finder" role="search">
        <ul v-if="rows.length" class="matches" role="listbox" aria-label="Matches">
          <li
            v-for="r in rows"
            :key="r.i"
            role="option"
            :aria-selected="r.i === search.skip"
            @mousedown.prevent="pick(r.i)"
          >
            <code>{{ r.input.replaceAll('\n', ' ↵ ') }}</code>
            <small :class="{ bad: r.kind === 'error' }">{{ r.kind }}</small>
          </li>
        </ul>
        <p v-else class="none">no match</p>
        <label class="prompt">
          <span aria-hidden="true">›</span>
          <input
            ref="searchField"
            v-model="search.query"
            aria-label="Search history"
            placeholder="search history"
            autocomplete="off"
            spellcheck="false"
            @input="search.skip = 0"
            @keydown="onSearchKey"
            @blur="closeSearch"
          />
          <small>{{ hits.length ? search.skip + 1 : 0 }}/{{ hits.length }}</small>
        </label>
      </div>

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
          @input="reset"
          @keydown="onKey"
        />
        <button type="submit" aria-label="Enter" title="Enter (Shift+Enter for a new line)">
          ↵
        </button>
        <button
          type="button"
          class="clear"
          aria-label="Clear history"
          title="Clear history"
          :disabled="!store.history.length"
          @click="clear"
        >
          ⌫
        </button>
      </form>
    </div>

    <div v-if="needRefresh" class="toast" role="status">
      New version available.
      <button @click="updateServiceWorker(true)">Reload</button>
    </div>
  </div>
</template>
