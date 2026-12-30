<script setup lang="ts">
import { computed } from 'vue'
import { citedLines } from '../composables/cited-text'

const props = defineProps<{ text: string; headings?: boolean }>()
const emit = defineEmits<{ locate: [label: string] }>()
const lines = computed(() => citedLines(props.text, props.headings))
</script>

<template>
  <component
    :is="line.heading ? 'h4' : 'p'"
    v-for="line in lines"
    :key="line.key"
    :class="{ bullet: line.bullet }"
  >
    <template v-for="part in line.parts" :key="part.key">
      <button
        v-if="part.target"
        type="button"
        :aria-label="`查看引用 ${part.target}`"
        @click="emit('locate', part.target)"
      >
        {{ part.text }}
      </button>
      <strong v-else-if="part.style === 'strong'">{{ part.text }}</strong>
      <code v-else-if="part.style === 'code'">{{ part.text }}</code>
      <template v-else>{{ part.text }}</template>
    </template>
  </component>
</template>

<style scoped>
p,
h4 {
  margin: 0;
  white-space: pre-wrap;
  line-height: 1.65;
  font-size: 0.95rem;
}
h4 {
  margin-block-start: 0.8rem;
}
.bullet {
  display: list-item;
  margin-inline-start: 1.25rem;
}
code {
  background: color-mix(in srgb, currentColor 7%, transparent);
  padding: 0.08rem 0.25rem;
  border-radius: 0.25rem;
}
button {
  padding: 0 0.25rem;
  border: 0;
  border-radius: 0.25rem;
  background: color-mix(in srgb, currentColor 8%, transparent);
  color: light-dark(#135da4, #99ceff);
  font:
    0.8rem/1.6 ui-monospace,
    monospace;
  cursor: pointer;
  text-align: start;
  overflow-wrap: anywhere;
  max-width: 100%;
}
button:hover {
  text-decoration: underline;
}
</style>
