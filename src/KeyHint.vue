<script setup lang="ts">
import type { HintPart } from './commands'

defineProps<{ parts: readonly HintPart[] }>()
</script>

<template>
  <template v-for="(part, i) in parts" :key="i"
    ><kbd v-if="typeof part !== 'string'">{{ part.key }}</kbd
    ><template v-else>{{ part }}</template></template
  >
</template>
