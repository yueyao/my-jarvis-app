<script setup lang="ts">
import CitationDrawer from './CitationDrawer.vue'
import { ref, useTemplateRef, watch } from 'vue'
import CitedText from './CitedText.vue'
import type { TimelineView } from '../composables/timeline'

const props = defineProps<{ timeline: TimelineView | null; pending: boolean }>()

const selectedSource = ref<string | null>(null)
watch(
  () => props.timeline?.taskId,
  () => {
    selectedSource.value = null
  }
)
const sources = useTemplateRef<HTMLDetailsElement[]>('sources')
function showSource(label: string) {
  const source = sources.value?.find((element) => element.dataset.label === label)
  if (!source) return
  selectedSource.value = label
  source.open = true
  source.querySelector('summary')?.focus({ preventScroll: true })
  source.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <section aria-label="任务时间线" @keydown.esc="selectedSource = null">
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
      <section v-if="timeline.draft" :key="timeline.taskId" class="review" aria-label="草稿与引用">
        <h3>报告草稿</h3>
        <CitedText :text="timeline.draft.report" headings @locate="showSource" />
        <template v-if="timeline.actionItems.length">
          <h3>行动清单</h3>
          <ul class="actions">
            <li v-for="action in timeline.actionItems" :key="action.key">
              <CitedText :text="action.task" @locate="showSource" />
              <span class="meta"
                >{{ action.owner ?? '负责人待定' }} · {{ action.due ?? '日期待定' }}</span
              >
            </li>
          </ul>
        </template>
        <template v-if="timeline.sources.length">
          <CitationDrawer
            v-if="selectedSource"
            :key="selectedSource"
            :task-id="timeline.taskId"
            :label="selectedSource"
            :excerpt="
              timeline.sources.find((source) => source.label === selectedSource)?.excerpt ?? null
            "
            @close="selectedSource = null"
          />
          <h3>引用原文</h3>
          <p class="hint">展开查看任务执行时保存的片段。</p>
          <details
            v-for="source in timeline.sources"
            :key="source.label"
            ref="sources"
            :data-label="source.label"
            class="source"
          >
            <summary>
              <code>{{ source.label }}</code>
              <span v-if="source.excerpt === null" class="missing">缺少记录</span>
            </summary>
            <blockquote v-if="source.excerpt !== null">{{ source.excerpt }}</blockquote>
            <p v-else class="hint">此任务的工具记录中没有完整的引用片段。</p>
          </details>
        </template>
      </section>
      <details :key="`history-${timeline.taskId}`" class="history" :open="!timeline.draft">
        <summary>执行记录（{{ timeline.entries.length }}）</summary>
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
      </details>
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
.review {
  background: color-mix(in srgb, currentColor 3%, transparent);
  border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
  border-radius: 0.8rem;
  padding: 1.2rem;
  margin-block: 1.2rem;
  overflow-wrap: anywhere;
}
.review h3 {
  margin: 1.3rem 0 0.5rem;
  font-size: 1rem;
}
.review h3:first-child {
  margin-top: 0;
}
blockquote {
  white-space: pre-wrap;
  line-height: 1.65;
  font-size: 0.95rem;
  margin: 0;
}
.actions {
  margin: 0;
}
.actions li + li {
  margin-top: 0.6rem;
}
.meta,
.hint {
  display: block;
  margin: 0.2rem 0 0.6rem;
  font-size: 0.85rem;
  opacity: 0.78;
}
summary {
  cursor: pointer;
  padding-block: 0.65rem;
  font-weight: 600;
}
.source {
  border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
}
.source[open] {
  background-color: color-mix(in srgb, light-dark(#1667aa, #99ceff) 6%, transparent);
  padding-inline: 0.65rem;
  padding-block-end: 0.2rem;
}
.source summary {
  color: light-dark(#135da4, #99ceff);
}
.missing {
  color: light-dark(#9a3412, #fdba74);
  margin-inline-start: 0.65rem;
  font-size: 0.85rem;
}
blockquote {
  border-inline-start: 3px solid light-dark(#2679bd, #99ceff);
  margin-block: 0.1rem 0.8rem;
  padding-inline-start: 0.8rem;
  max-height: 18rem;
  overflow: auto;
}
.history > summary {
  margin-bottom: 0.6rem;
}
.summary {
  font-size: 0.9rem;
  opacity: 0.85;
}
</style>
