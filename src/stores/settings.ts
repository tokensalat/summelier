import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { isAngle, type Angle } from '../degrees.ts'
import type { PasteForm } from '../recall.ts'
import {
  COMMANDS,
  DEFAULT_LEADER,
  defaultKeys,
  invalidKey,
  isKey,
  validKeys,
  validLeader,
  type CommandId,
} from '../commands.ts'

const KEY = 'summelier:settings'
const LEGACY_KEY = 'sumeral:settings' // the app's former name: still read so settings survive

const isPasteForm = (value: unknown): value is PasteForm =>
  value === 'name' || value === 'body' || value === 'def'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const leaderFrom = (value: unknown) =>
  typeof value === 'string' && validLeader(value) ? value : DEFAULT_LEADER

// each command keeps its saved key when that is a single character; unknown ids are dropped
const keysFrom = (value: unknown): Record<CommandId, string> => {
  const saved: Partial<Record<CommandId, unknown>> = isRecord(value) ? value : {}
  const defaults = defaultKeys()
  const rebuilt = { ...defaults }
  for (const { id } of COMMANDS) {
    const key = saved[id]
    if (isKey(key)) rebuilt[id] = key
  }
  return validKeys(rebuilt) ? rebuilt : defaults
}

export const useSettingsStore = defineStore('settings', () => {
  let saved: {
    storeSolutions?: boolean
    pasteForm?: unknown
    showHints?: unknown
    angle?: unknown
    leader?: unknown
    commandKeys?: unknown
  } = {}
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY) ?? '{}')
  } catch {
    // corrupt value: fall back to defaults
  }
  const storeSolutions = ref<boolean>(saved.storeSolutions ?? false)
  const pasteForm = ref<PasteForm>(isPasteForm(saved.pasteForm) ? saved.pasteForm : 'name')
  // only an explicit false hides the hints; any other saved value is the default
  const showHints = ref<boolean>(saved.showHints !== false)
  // radians unless degrees were saved: an unknown angle falls back to the default
  const angle = ref<Angle>(isAngle(saved.angle) ? saved.angle : 'rad')
  // the live edits from Settings; an invalid one is ignored (see activeLeader, activeKeys)
  const leader = ref<string>(leaderFrom(saved.leader))
  const commandKeys = ref<Record<CommandId, string>>(keysFrom(saved.commandKeys))

  const leaderOk = computed(() => validLeader(leader.value))
  const keysOk = computed(() => validKeys(commandKeys.value))
  const activeLeader = computed(() => (leaderOk.value ? leader.value : DEFAULT_LEADER))
  const activeKeys = computed(() => (keysOk.value ? commandKeys.value : defaultKeys()))
  const keyInvalid = (id: CommandId) => invalidKey(commandKeys.value, id)

  function toggleAngle() {
    angle.value = angle.value === 'rad' ? 'deg' : 'rad'
  }

  function resetKeyboard() {
    leader.value = DEFAULT_LEADER
    commandKeys.value = defaultKeys()
  }

  watch(
    [storeSolutions, pasteForm, showHints, angle, leader, commandKeys],
    () =>
      localStorage.setItem(
        KEY,
        JSON.stringify({
          storeSolutions: storeSolutions.value,
          pasteForm: pasteForm.value,
          showHints: showHints.value,
          angle: angle.value,
          leader: leader.value,
          commandKeys: commandKeys.value,
        }),
      ),
    { deep: true },
  )

  return {
    storeSolutions,
    pasteForm,
    showHints,
    angle,
    toggleAngle,
    leader,
    commandKeys,
    leaderOk,
    keysOk,
    activeLeader,
    activeKeys,
    keyInvalid,
    resetKeyboard,
  }
})
