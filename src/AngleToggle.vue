<script setup lang="ts">
import { computed } from 'vue'
import { useSettingsStore } from './stores/settings.ts'

const settings = useSettingsStore()
const unit = computed(() => (settings.angle === 'deg' ? 'degrees' : 'radians'))
</script>

<template>
  <button
    type="button"
    class="angle"
    :aria-label="`Angle unit: ${unit}`"
    :title="`Angle unit: ${unit}`"
    @click="settings.toggleAngle()"
  >
    {{ settings.angle === 'deg' ? 'DEG' : 'RAD' }}
  </button>
</template>
