<script setup lang="ts">
import type { TimelineView } from '../composables/timeline'

defineProps<{ timeline: TimelineView | null; pending: boolean }>()
</script>

<template>
  <section aria-label="任务时间线">
    <h2>时间线</h2>
    <p v-if="pending" role="status">正在读取时间线…</p>
    <p v-else-if="!timeline">提交任务后，这里会显示计划、执行步骤、工具调用与引用。</p>
    <template v-else>
      <p class="summary">
        {{ timeline.templateLabel }} ·
        <strong>{{ timeline.status }}</strong>
      </p>
      <section v-if="timeline.plan.length" aria-label="任务计划">
        <h3>任务计划</h3>
        <ol>
          <li v-for="item in timeline.plan" :key="item">
            {{ item }}
          </li>
        </ol>
      </section>
      <ol class="entries">
        <li
          v-for="entry in timeline.entries"
          :key="entry.key"
          :class="['entry', entry.kind, { failed: entry.ok === false }]"
        >
          <span class="title">{{ entry.title }}</span>
          <span v-if="entry.detail" class="detail">{{ entry.detail }}</span>
        </li>
      </ol>
      <details v-if="timeline.draft" :key="timeline.taskId">
        <summary>查看草稿</summary>
        <p class="detail">{{ timeline.draft.report }}</p>
      </details>
      <div v-if="timeline.citations.length" class="citations">
        <h3>引用</h3>
        <ul>
          <li v-for="citation in timeline.citations" :key="JSON.stringify(citation)">
            {{ citation.path }}
            <span v-if="citation.end > citation.start">
              {{ citation.kind === 'line' ? 'L' : 'P' }}{{ citation.start }}–{{
                citation.kind === 'line' ? 'L' : 'P'
              }}{{ citation.end }}
            </span>
            <span v-else>{{ citation.kind === 'line' ? 'L' : 'P' }}{{ citation.start }}</span>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>

<style scoped>
.entries {
  list-style: none;
  padding: 0;
  margin: 0;
  position: relative;
  border-inline-start: 2px solid color-mix(in srgb, currentColor 20%, transparent);
}
.entry {
  display: grid;
  gap: 0.15rem;
  padding: 0.35rem 0 0.35rem 0.9rem;
}
.entry::before {
  content: '';
  position: absolute;
  margin-inline-start: -1.15rem;
  margin-block-start: 0.45rem;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: color-mix(in srgb, currentColor 35%, transparent);
}
.entry.status::before {
  background: color-mix(in srgb, currentColor 70%, transparent);
}
.entry.guard::before,
.entry.failed::before {
  background: #c2410c;
}
.title {
  font-weight: 600;
}
.detail {
  font-size: 0.85rem;
  opacity: 0.85;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
details {
  margin-block: 1rem;
}
.citations ul {
  padding-inline-start: 1.25rem;
  font-size: 0.9rem;
}
.summary {
  font-size: 0.9rem;
  opacity: 0.85;
}
</style>
