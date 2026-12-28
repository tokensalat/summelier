<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import GraphTab from './GraphTab.vue'
import { renderFullSizeTex, renderTex } from './tex.ts'
import { storedTex } from './typeset.ts'
import { useRegisterSW } from 'virtual:pwa-register/vue'
import {
  ansLead,
  handleOf,
  joinPaste,
  nameAtHandle,
  pasteAt,
  inputInsert,
  pasteText,
  exactResultPiece,
  resultInsert,
  showsNumeric,
  useRecall,
  type Insert,
  type PasteForm,
  type TextEdit,
} from './recall'
import { editorKeyAction, finderKeyAction, finderRows } from './keys'
import { labelOf, poolFor } from './completion'
import { useCompletion } from './useCompletion'
import { usePreview } from './usePreview'
import AngleToggle from './AngleToggle.vue'
import { radianCallsText } from './degrees.ts'
import { KEYROW, insertAtSelection, type MathKey } from './keyrow'
import {
  COMMANDS,
  commandStep,
  dockHint,
  inputStep,
  type CmdAction,
  type CmdState,
} from './commands'
import KeyHint from './KeyHint.vue'
import SympyStatus from './SympyStatus.vue'
import { funcOf, ownedNames, type Entry } from './engine'
import { curveLabel } from './graph'
import { argumentHint } from './argHint'
import { parseChangelog } from './changelog'
import changelogRaw from '../CHANGELOG.md?raw'
import { useCalcStore } from './stores/calc'
import { useGraphStore } from './stores/graph'
import { useSettingsStore } from './stores/settings'
import { watchSelectedInView } from './selected'

const logo = `${import.meta.env.BASE_URL}favicon.svg`
const REPO = 'https://github.com/tokensalat/summelier'
const version = __APP_VERSION__
const versionUrl = __APP_COMMIT__ ? `${REPO}/commit/${__APP_COMMIT__}` : REPO
const store = useCalcStore()
const graph = useGraphStore()
const settings = useSettingsStore()
const changelog = parseChangelog(changelogRaw)
const input = ref('')
// set by the leader, until its command is done or cancelled
const cmd = ref<CmdState>(null)
interface Tab {
  readonly name: string
  readonly color: string
  readonly icon: string
  /** only the icon is shown; the name stays as the accessible label */
  readonly iconOnly: boolean
}
// every entry says iconOnly: with `as const`, a missing key would leave the union without it
const tabs = [
  { name: 'Calc', color: '#a8c7fa', icon: '＝', iconOnly: false },
  { name: 'Graph', color: '#b5ead7', icon: '∿', iconOnly: false },
  { name: 'Matrix', color: '#fdb7d0', icon: '▦', iconOnly: false },
  { name: 'Vars', color: '#d4c1f5', icon: 'x', iconOnly: false },
  { name: 'Docs', color: '#fff3b0', icon: 'ⓘ', iconOnly: false },
  { name: 'Settings', color: '#dfe2ea', icon: '⚙', iconOnly: true },
] as const satisfies readonly Tab[]
const tab = ref<(typeof tabs)[number]['name']>('Calc')
const onCalc = computed(() => tab.value === 'Calc')
const screen = useTemplateRef('screen')
const field = useTemplateRef('field')
const searchField = useTemplateRef('searchField')
const { needRefresh, updateServiceWorker } = useRegisterSW()
const { step, reset, search, hits, openSearch, closeSearch, moveSearch, acceptSearch } = useRecall(
  () =>
    tab.value === 'Graph'
      ? graph.history.map((input) => ({ input, kind: 'plot' }))
      : store.history.map((e) => ({ input: e.input, kind: e.error ? 'error' : (e.kind ?? '') })),
  input,
)

// the finder lists up to VISIBLE matches, newest at the bottom (next to the prompt)
const VISIBLE = 8
const rows = computed(() => finderRows(hits.value, search.value?.skip ?? 0, VISIBLE))

watchSelectedInView(useTemplateRef('matchList'), () => [rows.value, search.value?.skip])

function pick(i: number) {
  acceptFinder(i)
  field.value?.focus()
}

// the finder moves the model, and the element follows it through the same write as any other edit
function acceptFinder(index?: number) {
  readField()
  acceptSearch(index)
  writeField(input.value)
  markRecalled()
}

const varTex = (name: string, expr: string) => renderTex(storedTex(name, expr))

const PASTE_FORM_OPTIONS: readonly { form: PasteForm; label: string }[] = [
  { form: 'name', label: 'Name' },
  { form: 'body', label: 'Body' },
  { form: 'def', label: 'Definition' },
]

// Ctrl/Cmd replaces the entire input rather than appending
// in degree mode a radian call or callback is pasted as its _rad name, so that it reads back in radians
const pasted = (text: string) =>
  settings.angle === 'deg' ? radianCallsText(text, ownedNames(text, store.vars)) : text

function insert(name: string, form: PasteForm, replace = false) {
  cancelCommand()
  const cur = replace ? '' : readField()
  writeField(joinPaste(cur, form, pasted(pasteText(store.vars, name, form))))
  field.value?.focus()
}

// the element holds the text while an IME composes and the model lags behind it, so every read takes it from the element
function readField(): string {
  if (field.value) input.value = field.value.value
  return input.value
}

// every programmatic edit writes the element too: Vue does not patch an element that is composing
function writeField(text: string, caret = text.length) {
  input.value = text
  if (field.value) field.value.value = text
  setCaret(caret)
}

function cancelCommand() {
  cmd.value = null
}

// the paste menu opens above its chip and pastes the variable `name` in the form picked
interface PasteMenu {
  name: string
  x: number
  /** horizontal centre of the chip, where the callout triangle points */
  anchor: number
  bottom: number
  /** the chip that opened the menu; focus goes back to it when the menu closes */
  opener: HTMLElement
}
const menu = ref<PasteMenu | null>(null)
const pasteMenu = useTemplateRef('pasteMenu')
const LONG_PRESS_MS = 450
const MOVE_SLOP_PX = 6
let longPress: ReturnType<typeof setTimeout> | undefined
let pressStart = { x: 0, y: 0 }
// a long press opens the menu, and the click that ends it must not also insert
let swallowClick = false

function openMenu(name: string, chip: EventTarget | null) {
  if (!(chip instanceof HTMLElement)) return
  cancelCommand()
  const rect = chip.getBoundingClientRect()
  menu.value = {
    name,
    x: rect.left,
    anchor: rect.left + rect.width / 2,
    bottom: window.innerHeight - rect.top + 10,
    opener: chip,
  }
  void nextTick(() => pasteMenu.value?.querySelector('button')?.focus())
}

/** Closes the menu and leaves focus where it is, e.g. after a click elsewhere. */
function dismissMenu() {
  menu.value = null
}

/** Closes the menu and hands focus back to the chip that opened it, or to the input if it is gone. */
function leaveMenu() {
  const opener = menu.value?.opener
  dismissMenu()
  if (opener?.isConnected) opener.focus()
  else field.value?.focus()
}

function pickForm(form: PasteForm) {
  if (menu.value) insert(menu.value.name, form)
  leaveMenu()
}

function cancelLongPress() {
  clearTimeout(longPress)
  longPress = undefined
}

function onChipPointerDown(name: string, e: PointerEvent) {
  swallowClick = false
  if (e.pointerType !== 'touch') return
  cancelLongPress()
  pressStart = { x: e.clientX, y: e.clientY }
  const chip = e.currentTarget
  longPress = setTimeout(() => {
    longPress = undefined
    swallowClick = true
    openMenu(name, chip)
  }, LONG_PRESS_MS)
}

function onChipPointerMove(e: PointerEvent) {
  if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > MOVE_SLOP_PX) {
    cancelLongPress()
  }
}

// a keyboard activation is never a long press, so a flag left over from one must not eat it
function onChipKeyDown() {
  swallowClick = false
}

// a press that ended before the long-press timer fired is a tap, and its click must insert
function onChipPointerUp() {
  if (longPress !== undefined) swallowClick = false
  cancelLongPress()
}

// a click inserts the form chosen in Settings; Shift or Alt opens the menu instead
function onChipClick(name: string, e: MouseEvent) {
  if (swallowClick) {
    swallowClick = false
    return
  }
  if (e.shiftKey || e.altKey) openMenu(name, e.currentTarget)
  else insert(name, settings.pasteForm, e.ctrlKey || e.metaKey)
}

function onWindowPointerDown(e: PointerEvent) {
  const inMenu = e.target instanceof Element && e.target.closest('.pastemenu') !== null
  if (menu.value && !inMenu) dismissMenu()
}

function onWindowKeyDown(e: KeyboardEvent) {
  if (menu.value && e.key === 'Escape') leaveMenu()
}

watch(tab, () => {
  dismissMenu()
  cancelCommand()
})
onMounted(() => {
  window.addEventListener('pointerdown', onWindowPointerDown)
  window.addEventListener('keydown', onWindowKeyDown)
  document.addEventListener('selectionchange', trackCaret)
})
onUnmounted(() => {
  window.removeEventListener('pointerdown', onWindowPointerDown)
  window.removeEventListener('keydown', onWindowKeyDown)
  document.removeEventListener('selectionchange', trackCaret)
  cancelLongPress()
})

function setCaret(position: number) {
  void nextTick(() => {
    field.value?.setSelectionRange(position, position)
    trackCaret()
  })
}

function caretToEnd() {
  setCaret(input.value.length)
}

// the handles follow definition order over all variables, so they hold on the Graph tab too
const names = computed(() => Object.keys(store.vars))
const handleFor = (name: string) => handleOf(names.value.indexOf(name))

// the variable at `handle` pastes in `form` at the caret, replacing a selection; no variable pastes nothing
function pasteHandle(handle: string, form: PasteForm) {
  const name = nameAtHandle(names.value, handle)
  if (name === undefined) return
  const piece = pasted(pasteText(store.vars, name, form))
  editAtCaret((text, start, end) => pasteAt(text, start, end, form, piece))
}

// the edit goes in at the caret or over a selection, and the input is left with the caret where the edit puts it
function editAtCaret(edit: Insert) {
  const text = readField()
  const start = field.value?.selectionStart ?? text.length
  const end = field.value?.selectionEnd ?? text.length
  const next = edit(text, start, end)
  writeField(next.text, next.caret)
}

// a selection that reaches into the button is a drag that ended on it, and only selects
function selectedIn(target: EventTarget | null): boolean {
  const selection = window.getSelection()
  return (
    target instanceof Node &&
    selection !== null &&
    !selection.isCollapsed &&
    selection.containsNode(target, true)
  )
}

// Chromium does not start a text selection inside a button, so a mouse press that travels is a drag by its distance
const DRAG_SLOP_PX = 4
let pressedAt: { x: number; y: number } | undefined
function draggedFrom(e: MouseEvent): boolean {
  // a keyboard activation has no press, and its zero position must not count as a drag
  if (e.detail === 0 || pressedAt === undefined) return false
  return Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) > DRAG_SLOP_PX
}

// a tap inserts a past input or result
function tap(e: MouseEvent, insert: Insert) {
  if (selectedIn(e.currentTarget) || draggedFrom(e)) return
  cancelCommand()
  editAtCaret(insert)
  markRecalled()
  reset()
  field.value?.focus()
}

// touch and pen keep focus in the input, so the soft keyboard stays open; the press is kept to tell a drag from a tap
function pressHistory(e: PointerEvent) {
  pressedAt = { x: e.clientX, y: e.clientY }
  if (e.pointerType !== 'mouse') e.preventDefault()
}

// on the Calc tab, a lone operator in an empty input continues the last result
function ansLeadFor(before: string, after: string): TextEdit | undefined {
  if (!onCalc.value) return undefined
  return ansLead(before, after, { hasAns: Boolean(store.ans), leader: settings.activeLeader })
}

// a key goes in at the caret or over a selection, and the input keeps focus so the soft keyboard stays open
function press(key: MathKey) {
  const current = search.value
  if (current) return pressInSearch(current, key)
  cancelCommand()
  const text = readField()
  const typed = insertAtSelection(text, field.value, key)
  const edit = ansLeadFor(text, typed.text) ?? typed
  writeField(edit.text, edit.caret)
  reset()
  field.value?.focus()
}

// while the finder is open, a key edits its query and the search input keeps focus, so the finder stays open
function pressInSearch(current: NonNullable<typeof search.value>, key: MathKey) {
  const query = searchField.value
  const edit = insertAtSelection(current.query, query, key)
  current.query = edit.text
  current.skip = 0
  void nextTick(() => query?.setSelectionRange(edit.caret, edit.caret))
}

const hintParts = computed(() => dockHint(cmd.value, settings.activeLeader, settings.activeKeys))

function chipTitle(name: string) {
  const handle = handleFor(name)
  const via = handle ? `${settings.activeLeader}${settings.activeKeys.paste}${handle}; ` : ''
  return `Insert ${name} (${via}Shift, Alt or right-click: choose a form; Ctrl: replace the input)`
}

// the handle is in the label as well, since its visible span is hidden from screen readers
function chipLabel(name: string) {
  const handle = handleFor(name)
  return handle ? `Insert ${name}, handle ${handle}` : `Insert ${name}`
}

function runCommand(action: CmdAction) {
  switch (action.type) {
    case 'paste':
      return pasteHandle(action.handle, action.form ?? settings.pasteForm)
    case 'remove': {
      const name = nameAtHandle(names.value, action.handle)
      if (name !== undefined && confirm(`Delete ${name}?`)) store.remove(name)
      return
    }
    case 'search':
      cancelCommand()
      openSearch()
      void nextTick(() => searchField.value?.focus())
      return
    case 'clear':
      return clear()
  }
}

function advanceCommand(key: string) {
  const step = commandStep(cmd.value, key, settings.activeKeys)
  cmd.value = step.state
  if (step.action) runCommand(step.action)
}

// The leader's keys are read from beforeinput, not keydown: Android keyboards report keydown as
// 229, so the typed character is only known here. The leader's first keys are removed again.
function onBeforeInput(e: InputEvent) {
  const el = e.currentTarget as HTMLTextAreaElement
  const step = inputStep(
    {
      cmd: cmd.value,
      text: el.value,
      caret: el.selectionStart,
      selectionCollapsed: el.selectionEnd === el.selectionStart,
      inputType: e.inputType,
      data: e.data,
      isComposing: e.isComposing,
    },
    settings.activeKeys,
    settings.activeLeader,
  )
  cmd.value = step.cmd
  if (step.prevent) e.preventDefault()
  if (step.edit) writeField(step.edit.text, step.edit.caret)
  if (step.action) runCommand(step.action)
  const lead = step.cmd || step.prevent || step.edit ? undefined : typedLead(e, el)
  if (lead) {
    e.preventDefault()
    writeEdit(lead)
  }
}

// a typed operator goes through the same rule as the key row
function typedLead(e: InputEvent, el: HTMLTextAreaElement): TextEdit | undefined {
  if (e.inputType !== 'insertText' || e.data === null) return undefined
  const after = el.value.slice(0, el.selectionStart) + e.data + el.value.slice(el.selectionEnd)
  return ansLeadFor(el.value, after)
}

// Enter submits, Shift+Enter inserts a newline, Up/Down browse history from the first/last line
function onKey(e: KeyboardEvent) {
  if (cmd.value) return onCommandKey(e)
  readField()
  const result = handleKey(e)
  if (result.handled) {
    e.preventDefault()
    if (result.edit) writeEdit(result.edit)
    return
  }
  const el = e.currentTarget as HTMLTextAreaElement
  const action = editorKeyAction(e, {
    text: el.value,
    start: el.selectionStart,
    end: el.selectionEnd,
  })
  if (action.type === 'none') return
  e.preventDefault()
  if (action.type === 'submit') return submit()
  if (step(action.dir)) {
    writeField(input.value)
    markRecalled()
  }
}

// while a command waits, Enter and Escape are its keys; typed characters come by beforeinput
function onCommandKey(e: KeyboardEvent) {
  if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
  e.preventDefault()
  advanceCommand(e.key)
}

function onSearchKey(e: KeyboardEvent) {
  const action = finderKeyAction(e)
  if (action.type === 'none') return
  e.preventDefault()
  if (action.type === 'moveSearch') return moveSearch(action.dir)
  if (action.type === 'accept') acceptFinder()
  else closeSearch()
  field.value?.focus()
  caretToEnd()
}

const onGraph = computed(() => tab.value === 'Graph')

// name suggestions: the composable decides what shows; the field and the keys are wired here
const {
  shown: chips,
  chosen,
  trackSelection,
  setFocused,
  markRecalled,
  accept,
  handleKey,
} = useCompletion(
  input,
  () => poolFor(store.vars, Boolean(store.ans), onGraph.value ? 'graph' : 'calc'),
  () => cmd.value !== null || search.value !== null,
)
const chipRow = useTemplateRef('chipRow')

// the result of the input, shown before Enter; only on the Calc tab, with no command or finder open
const { shown: preview } = usePreview(input, {
  scope: () => store.scope(),
  wanted: () => onCalc.value && cmd.value === null && search.value === null,
  angle: () => settings.angle,
})

// the chosen chip is scrolled into the row, which scrolls sideways rather than wrapping
watch(chosen, (index) => {
  if (index === null) return
  void nextTick(() =>
    chipRow.value?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
  )
})

// with a selection the hint follows its moving end, the side the arrow keys move
const caret = ref(0)
const focused = ref(false)
// the finder and the suggestions take the place of the hint, so it is not computed while either shows
const argHint = computed(() =>
  onCalc.value &&
  focused.value &&
  cmd.value === null &&
  search.value === null &&
  chips.value.length === 0
    ? argumentHint(input.value, caret.value, store.vars)
    : undefined,
)

function trackCaret() {
  const el = field.value
  if (!el) return
  trackSelection(el.selectionStart, el.selectionEnd)
  caret.value = el.selectionDirection === 'backward' ? el.selectionStart : el.selectionEnd
}

// an accepted edit goes into the element too: a composing IME word has not reached the model yet
function writeEdit(edit: TextEdit) {
  writeField(edit.text, edit.caret)
  reset()
}

function acceptSuggestion(index: number) {
  readField()
  const edit = accept(index)
  if (edit) writeEdit(edit)
}

// read the text from the element: during an IME composition the model is not updated yet
function onInput() {
  readField()
  reset()
  trackCaret()
}

function onFocus() {
  setFocused(true)
  focused.value = true
  trackCaret()
}

function onBlur() {
  setFocused(false)
  focused.value = false
  cancelCommand()
}

function clear() {
  if (onGraph.value) graph.clear()
  else if (confirm('Clear the history? Variables are kept.')) store.clear()
}

// the Graph tab only offers what can be plotted
const shown = computed(() =>
  Object.entries(store.vars).filter(([name]) => !onGraph.value || funcOf(store.vars, name)),
)

function clearVars() {
  if (confirm('Delete all variables and functions? The history is kept.')) store.clearVars()
}

async function submit() {
  const text = readField()
  if (!text.trim()) return
  const done = onGraph.value ? graph.submit(text) : store.evaluate(text)
  writeField('')
  reset()
  await done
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

// a command's curves are drawn on the Graph tab, where its error shows too, with any shade or roots it has
function plotResult(entry: Entry) {
  graph.plotResult(entry.plot ?? [], { area: entry.area, roots: entry.roots })
  tab.value = 'Graph'
}

// newest entry sits at the bottom, like the TI home screen; Docs opens at the top so its help reads first
const toBottom = () =>
  nextTick(() => screen.value?.scrollTo(0, tab.value === 'Docs' ? 0 : screen.value.scrollHeight))
watch(() => [store.history.length, tab.value], toBottom)
onMounted(toBottom)

// a result that appears or grows while the panel is at its end stays in view; scrolled up, the panel stays put
watch(preview, (shownNow) => {
  const el = screen.value
  if (!shownNow || !el) return
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 2
  if (atBottom) void nextTick(toBottom)
})
onMounted(() => field.value?.focus())
</script>

<template>
  <div class="calc" :class="{ 'on-graph': onGraph }">
    <header>
      <div>
        <h1><img :src="logo" alt="" />Summelier</h1>
        <p class="tagline" lang="de">
          Nachgerechnet und originalverkorkst in Massachusetts (frei nach Loriot)
        </p>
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
    <SympyStatus />

    <nav role="tablist">
      <button
        v-for="t in tabs"
        :key="t.name"
        role="tab"
        :style="{ '--c': t.color }"
        :aria-selected="tab === t.name"
        :aria-label="t.name"
        :title="t.name"
        @click="tab = t.name"
      >
        <span aria-hidden="true">{{ t.icon }}</span>
        <template v-if="!t.iconOnly"> {{ t.name }}</template>
      </button>
    </nav>

    <section ref="screen" class="screen" role="tabpanel">
      <template v-if="tab === 'Calc'">
        <div v-for="(e, i) in store.history" :key="i" class="entry">
          <div v-if="e.error" class="error" :class="{ located: e.where }">
            <template v-if="e.where">
              <button
                type="button"
                class="src recall-input"
                :aria-label="`Insert ${e.input}`"
                @pointerdown="pressHistory"
                @click="tap($event, inputInsert(e.input))"
              >
                {{ e.where.before }}<mark>{{ e.where.at }}</mark
                >{{ e.where.after }}
              </button>
              <div class="arrow" :style="{ '--col': e.where.col }" />
              <div class="bubble">
                {{ e.error }}<small v-if="e.hint" class="hint">{{ e.hint }}</small>
              </div>
              <pre v-if="e.where.rest" class="src">{{ e.where.rest }}</pre>
            </template>
            <template v-else>
              <button
                type="button"
                class="src recall-input"
                :aria-label="`Insert ${e.input}`"
                @pointerdown="pressHistory"
                @click="tap($event, inputInsert(e.input))"
              >
                {{ e.input }}
              </button>
              {{ e.error }}<small v-if="e.hint" class="hint">{{ e.hint }}</small>
            </template>
          </div>
          <template v-else>
            <button
              type="button"
              class="in recall-input"
              :aria-label="`Insert ${e.input}`"
              @pointerdown="pressHistory"
              @click="tap($event, inputInsert(e.input))"
              v-html="renderFullSizeTex(e.inputTex)"
            />
            <div class="results">
              <template v-if="e.symbolicTex">
                <button
                  v-if="exactResultPiece(e)"
                  type="button"
                  class="out recall-result"
                  :aria-label="`Insert result ${exactResultPiece(e)}`"
                  @pointerdown="pressHistory"
                  @click="tap($event, resultInsert(pasted(exactResultPiece(e))))"
                  v-html="renderFullSizeTex(e.symbolicTex)"
                />
                <div v-else class="out" v-html="renderFullSizeTex(e.symbolicTex)" />
              </template>
              <button
                v-if="showsNumeric(e)"
                type="button"
                class="out num recall-numeric"
                :aria-label="`Insert ${e.numeric}`"
                @pointerdown="pressHistory"
                @click="tap($event, resultInsert(e.numeric))"
              >
                ≈ {{ e.numeric }}
              </button>
              <small v-if="e.hint" class="hint">{{ e.hint }}</small>
              <button
                v-if="e.plot"
                type="button"
                class="chip plot-result"
                :aria-label="`Plot ${e.plot.map(curveLabel).join(' and ')}`"
                @click="plotResult(e)"
              >
                Plot
              </button>
            </div>
          </template>
        </div>
      </template>
      <template v-else-if="tab === 'Docs'">
        <pre>
Try:
  x^2 + 2x + x^2
  sqrt(2)*3
  sin(pi/4)
  (x+1)^3

Results are simplified symbolically;
a numeric value is shown when the
expression has no free variables.
Units follow a number: 3 km, 90 min
to @h. A single-letter unit takes @,
as in 3 @m or 10 km/@h, since a bare
letter is a variable.
ans is the last result: ans*2. On an
empty line, + * / ^ start with ans.
Tap an input or result to insert it.
Each variable shows a handle. A body is
the right-hand side, e.g. 2 + 4 or x^2.

Commands, alone in the input:
  diff(x^2)              derivative
  expand((x+1)^2)        multiplied out
  factor(x^2-1)          factored
  integrate(x^2, x)      antiderivative
  limit(sin(x)/x, x, 0)  limit at a point
  solve(x^2 = 4)         its roots

Variables:
  click, tap        insert it, as set in
                    Settings (name, body or
                    definition)
  Shift, Alt,       choose name, body or
  right-click,      definition from a menu
  long-press
  Ctrl+click        replace the input with it

Graph:
  zeros, maxima, minima and
  crossings are marked; tap one,
  or Shift+Left/Right to step
  between them, for its x and y.
  A definite integral's area is
  shaded under its curve.
  Show, on the plot, hides the
  points, tangent and shading.

Keys:
  Enter             run (Shift+Enter: new line)
  Up / Down         browse inputs, or pick a
                    name suggestion
  Tab               accept a name suggestion
  Keyboard: type {{ settings.activeLeader }}, then a
            command key (see Settings → Keyboard).</pre>
        <section class="changelog">
          <h3>Changelog</h3>
          <div v-for="entry in changelog" :key="entry.pr ?? entry.title">
            <h4>
              {{ entry.title }}
              <template v-if="entry.pr">
                <a :href="`${REPO}/pull/${entry.pr}`" target="_blank" rel="noopener"
                  >#{{ entry.pr }}</a
                >
              </template>
            </h4>
            <ul>
              <li v-for="item in entry.items" :key="item">{{ item }}</li>
            </ul>
          </div>
        </section>
      </template>
      <template v-else-if="tab === 'Vars'">
        <p v-if="!Object.keys(store.vars).length" class="soon">No variables yet. Try x = 2+4</p>
        <div v-for="(expr, name) in store.vars" :key="name" v-html="varTex(name, expr)" />
      </template>
      <template v-else-if="tab === 'Settings'">
        <label class="setting">
          <input v-model="settings.storeSolutions" type="checkbox" />
          <span>
            <strong>Store solutions</strong>
            <small
              >A single solution also defines the unknown: <code>x+2 = 4</code> sets x to 2.</small
            >
          </span>
        </label>
        <label class="setting">
          <input v-model="settings.showHints" type="checkbox" />
          <span>
            <strong>Show hints</strong>
            <small
              >One line above the input that shows the leader key and, while a command is pending,
              its keys.</small
            >
          </span>
        </label>
        <label class="setting">
          <span>
            <strong>Paste a variable as</strong>
            <small>What a click or tap on a variable inserts.</small>
          </span>
          <select v-model="settings.pasteForm">
            <option v-for="option in PASTE_FORM_OPTIONS" :key="option.form" :value="option.form">
              {{ option.label }}
            </option>
          </select>
        </label>
        <label class="setting">
          <span>
            <strong>Angle unit</strong>
            <small>Whether sin, cos and tan read a typed number as radians or degrees.</small>
          </span>
          <select v-model="settings.angle">
            <option value="rad">Radians</option>
            <option value="deg">Degrees</option>
          </select>
        </label>
        <section class="keymap">
          <h3>Keyboard</h3>
          <label class="keyline">
            <span>Leader</span>
            <input
              v-model="settings.leader"
              maxlength="3"
              autocomplete="off"
              autocapitalize="off"
              autocorrect="off"
              spellcheck="false"
              :aria-invalid="!settings.leaderOk"
              aria-describedby="leader-help"
            />
            <small id="leader-help"
              >Typed in the input, then a command key; the leader itself is removed again. Two or
              three symbols, no letters, digits or spaces.</small
            >
          </label>
          <ul class="keymap-list">
            <li v-for="command in COMMANDS" :key="command.id">
              <span class="cmdlabel">{{ command.label }}</span>
              <code class="cmdseq"
                >{{ settings.leader }} <b>{{ settings.commandKeys[command.id] }}</b></code
              >
              <input
                v-model="settings.commandKeys[command.id]"
                class="cmdkey"
                maxlength="1"
                autocomplete="off"
                autocapitalize="off"
                autocorrect="off"
                spellcheck="false"
                :aria-label="`Key for ${command.label}`"
                :aria-invalid="settings.keyInvalid(command.id)"
              />
              <small class="cmdargs">{{ command.usage }}</small>
            </li>
          </ul>
          <button type="button" class="reset" @click="settings.resetKeyboard()">
            Reset keyboard
          </button>
          <small v-if="!settings.leaderOk || !settings.keysOk" class="keyerr" role="alert">
            An invalid setting is ignored until it is fixed.
          </small>
        </section>
      </template>
      <p v-else-if="tab !== 'Graph'" class="soon">{{ tab }} is coming soon.</p>
      <GraphTab v-show="tab === 'Graph'" />
      <div v-if="preview" class="preview" aria-hidden="true">
        <div class="in" v-html="renderFullSizeTex(preview.inputTex)" />
        <div v-if="preview.symbolicTex" class="results">
          <div class="out" v-html="renderFullSizeTex(preview.symbolicTex)" />
          <div v-if="showsNumeric(preview)" class="out num">≈ {{ preview.numeric }}</div>
        </div>
      </div>
    </section>

    <div class="varbar">
      <ul class="vars" aria-label="Variables">
        <li v-if="!shown.length" class="empty">
          {{ onGraph ? 'No functions yet, try f(x) = x^2' : 'No variables yet, try x = 2+4' }}
        </li>
        <li v-for="[name, expr] in shown" :key="name">
          <span v-if="handleFor(name)" class="handle" aria-hidden="true">{{
            handleFor(name)
          }}</span>
          <button
            type="button"
            class="chip"
            :aria-label="chipLabel(name)"
            :title="chipTitle(name)"
            @click="onChipClick(name, $event)"
            @keydown="onChipKeyDown"
            @contextmenu.prevent="openMenu(name, $event.currentTarget)"
            @pointerdown="onChipPointerDown(name, $event)"
            @pointermove="onChipPointerMove"
            @pointerup="onChipPointerUp"
            @pointercancel="cancelLongPress"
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
        v-if="!onGraph && Object.keys(store.vars).length"
        type="button"
        class="chip del clearvars"
        title="Delete all variables"
        @click="clearVars"
      >
        Clear all
      </button>
    </div>

    <div class="dock">
      <!-- the idle hint is static; only a pending command is announced -->
      <p v-if="settings.showHints" class="keyhint" :class="{ active: cmd }">
        <KeyHint v-if="!cmd" :parts="hintParts" />
        <span v-else role="status"><KeyHint :parts="hintParts" /></span>
      </p>
      <span v-else-if="cmd" class="sronly" role="status"><KeyHint :parts="hintParts" /></span>
      <div v-if="search" class="finder" role="search">
        <ul v-if="rows.length" ref="matchList" class="matches" role="listbox" aria-label="Matches">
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
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint="go"
            @input="search.skip = 0"
            @keydown="onSearchKey"
            @blur="closeSearch"
          />
          <small>{{ hits.length ? search.skip + 1 : 0 }}/{{ hits.length }}</small>
        </label>
      </div>
      <div v-else-if="chips.length" class="finder">
        <ul
          id="suggestions"
          ref="chipRow"
          role="listbox"
          aria-label="Name suggestions"
          class="chips"
        >
          <li
            v-for="(s, i) in chips"
            :id="`suggestion-${i}`"
            :key="`${s.kind}:${s.name}`"
            role="option"
            :aria-selected="i === chosen"
            :class="{ on: i === chosen }"
            @pointerdown.prevent
            @click="acceptSuggestion(i)"
          >
            <span class="name">{{ labelOf(s) }}</span>
          </li>
        </ul>
      </div>
      <div v-else-if="argHint" id="arghint" class="finder arghint">
        <code>
          <template v-for="(part, i) in argHint" :key="i">
            <mark v-if="part.current">{{ part.text }}</mark>
            <template v-else>{{ part.text }}</template>
          </template>
        </code>
      </div>

      <div class="keyrow" role="toolbar" aria-label="Math keys">
        <!-- pointerdown.prevent keeps focus in the textarea, so a tap does not close the soft keyboard -->
        <button
          v-for="k in KEYROW"
          :key="k.label"
          :class="{ italic: k.italic }"
          type="button"
          :title="k.title"
          :aria-label="k.title"
          @pointerdown.prevent
          @click="press(k)"
        >
          {{ k.label }}
        </button>
        <button
          type="button"
          title="Search history"
          aria-label="Search history"
          @pointerdown.prevent
          @click="runCommand({ type: 'search' })"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="16.5" y1="16.5" x2="21" y2="21" />
          </svg>
        </button>
      </div>

      <form @submit.prevent="submit">
        <label for="expr">Expression</label>
        <textarea
          id="expr"
          ref="field"
          v-model="input"
          rows="1"
          :placeholder="onGraph ? 'f(x) = x^2' : ''"
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="go"
          aria-autocomplete="list"
          :aria-controls="chips.length ? 'suggestions' : undefined"
          :aria-describedby="argHint ? 'arghint' : undefined"
          :aria-activedescendant="chosen === null ? undefined : `suggestion-${chosen}`"
          @input="onInput"
          @beforeinput="onBeforeInput"
          @keydown="onKey"
          @keyup="trackCaret"
          @click="trackCaret"
          @focus="onFocus"
          @blur="onBlur"
        />
        <button type="submit" aria-label="Enter" title="Enter (Shift+Enter for a new line)">
          ↵
        </button>
        <AngleToggle />
        <button
          type="button"
          class="clear"
          :aria-label="onGraph ? 'Clear plots' : 'Clear history'"
          :title="onGraph ? 'Clear plots' : 'Clear history'"
          :disabled="onGraph ? !graph.curves.length : !store.history.length"
          @click="clear"
        >
          ⌫
        </button>
      </form>
    </div>

    <div
      v-if="menu"
      ref="pasteMenu"
      class="pastemenu"
      role="group"
      aria-label="Paste as"
      :style="{
        left: 'var(--left)',
        bottom: `${menu.bottom}px`,
        '--left': `min(${menu.x}px, calc(100vw - 20.5rem - env(safe-area-inset-right)))`,
        '--anchor': `${menu.anchor}px`,
      }"
    >
      <button
        v-for="option in PASTE_FORM_OPTIONS"
        :key="option.form"
        type="button"
        @click="pickForm(option.form)"
      >
        {{ option.label }}
        <code>{{ pasted(pasteText(store.vars, menu.name, option.form)) }}</code>
      </button>
    </div>

    <div v-if="needRefresh" class="toast" role="status">
      New version available.
      <button @click="updateServiceWorker(true)">Reload</button>
    </div>
  </div>
</template>
