<script setup lang="ts">
import { locateSource } from '../api/tasks'
import { nextTick, onMounted, ref, useTemplateRef } from 'vue'
import type { SourcePreview } from '../../shared/ipc-contracts'

const props = defineProps<{ taskId: string; label: string; excerpt: string | null }>()
const emit = defineEmits<{ close: [] }>()
const source = ref<SourcePreview | null>(null)
const container = useTemplateRef<HTMLElement>('container')
onMounted(async () => {
  try {
    source.value = await locateSource(props.taskId, props.label)
  } catch {
    source.value = { status: 'missing', rows: [] }
  }
  await nextTick()
  container.value?.querySelector('mark')?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <Teleport to="body">
    <aside aria-label="当前原文" @keydown.esc="emit('close')">
      <header>
        <div>
          <span>当前原文</span>
          <h2>{{ label }}</h2>
        </div>
        <button type="button" aria-label="关闭原文" @click="emit('close')">关闭</button>
      </header>
      <p v-if="!source" role="status">正在读取工作区文件…</p>
      <p v-else-if="source.status === 'missing'" role="status">
        无法定位当前原文，文件可能已移动或内容已删除。
      </p>
      <template v-else>
        <p v-if="source.status === 'changed'" class="changed" role="status">原文已更改</p>
        <div ref="container" class="document" tabindex="0" aria-label="文件内容">
          <component
            :is="row.selected ? 'mark' : 'div'"
            v-for="row in source.rows"
            :key="row.position"
            class="row"
          >
            <span class="position">{{ /:P\d/.test(label) ? 'P' : 'L' }}{{ row.position }}</span>
            <span>{{ row.text }}</span>
          </component>
        </div>
      </template>
      <section v-if="excerpt">
        <h3>任务保存的片段</h3>
        <p>{{ excerpt }}</p>
      </section>
    </aside>
  </Teleport>
</template>

<style scoped>
aside {
  position: fixed;
  z-index: 10;
  inset: 0 0 0 auto;
  width: min(27rem, 96vw);
  box-sizing: border-box;
  background: light-dark(#fff, #1c1e23);
  border-left: 1px solid color-mix(in srgb, currentColor 15%, transparent);
  box-shadow: -10px 0 42px #0002;
  padding: 1.4rem;
  overflow: auto;
  overflow-wrap: anywhere;
  font-size: 0.93rem;
  line-height: 1.6;
}
header {
  margin-bottom: 1.2rem;
}
header span,
.position {
  color: light-dark(#52647a, #b5c2d4);
  font-size: 0.8rem;
}
h2 {
  margin: 0.1rem 0;
  font:
    600 1rem/1.6 ui-monospace,
    monospace;
}
button {
  cursor: pointer;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  background: transparent;
  color: inherit;
  border-radius: 0.5rem;
}
.document {
  max-height: 55vh;
  overflow: auto;
  border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
  border-radius: 0.6rem;
}
.row {
  display: grid;
  grid-template-columns: 3rem 1fr;
  padding: 0.55rem 0.75rem;
  white-space: pre-wrap;
}
.position {
  font-family: ui-monospace, monospace;
}
mark {
  background: light-dark(#e2f1ff, #183956);
  color: inherit;
  box-shadow: inset 3px 0 light-dark(#256cac, #80c5fe);
}
.changed {
  color: light-dark(#95430a, #ffc382);
}
section {
  margin-top: 1.5rem;
  border-top: 1px solid color-mix(in srgb, currentColor 15%, transparent);
}
h3 {
  font-size: 0.95rem;
  margin: 1rem 0 0.4rem;
}
section p {
  margin: 0;
  white-space: pre-wrap;
}
</style>
