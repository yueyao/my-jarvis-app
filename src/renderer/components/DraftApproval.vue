<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  actionHeaders,
  outputFolder,
  spreadsheetText,
  type ApprovalRequest
} from '../../shared/delivery'
import type { TimelineView } from '../composables/timeline'
import { useApproval } from '../composables/use-approval'
import { decideDraft } from '../api/tasks'
import CitedText from './CitedText.vue'

const props = defineProps<{ timeline: TimelineView }>()
const emit = defineEmits<{ locate: [label: string] }>()
const source = ref(false)
const { busy, error, receipt, decide } = useApproval(decideDraft)
const status = computed(() => receipt.value?.status ?? props.timeline.taskStatus)
const directory = computed(() =>
  receipt.value?.status === 'COMPLETED' ? receipt.value.directory : props.timeline.outputDirectory
)
const actions = computed(() =>
  props.timeline.actionItems.map((item) => ({
    key: item.key,
    task: spreadsheetText(item.task),
    owner: spreadsheetText(item.owner),
    due: spreadsheetText(item.due)
  }))
)
function submit(decision: ApprovalRequest['decision']) {
  const { taskId, draftSequence } = props.timeline
  if (status.value !== 'AWAITING_APPROVAL') return
  return decide({ taskId, draftSequence, decision })
}
</script>

<template>
  <div v-if="timeline.draft" class="artifacts">
    <div class="toolbar">
      <h3>报告.md</h3>
      <div class="switch" role="group" aria-label="报告视图">
        <button type="button" :aria-pressed="!source" @click="source = false">预览</button>
        <button type="button" :aria-pressed="source" @click="source = true">源码</button>
      </div>
    </div>
    <pre v-if="source" tabindex="0">{{ timeline.draft.report }}</pre>
    <div v-else class="report">
      <CitedText :text="timeline.draft.report" headings @locate="emit('locate', $event)" />
    </div>
    <h3 class="csv">
      行动清单.csv <span>{{ actions.length }} 项</span>
    </h3>
    <div class="table-wrap">
      <table aria-label="行动清单.csv">
        <thead>
          <tr>
            <th v-for="name in actionHeaders" :key="name" scope="col">{{ name }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in actions" :key="item.key">
            <td><CitedText :text="item.task" @locate="emit('locate', $event)" /></td>
            <td>{{ item.owner }}</td>
            <td>{{ item.due }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="!actions.length" class="empty">没有行动项，CSV 仅包含表头。</p>
    </div>
    <slot />
    <div v-if="status === 'AWAITING_APPROVAL'" class="decision">
      <div>
        <strong>将两个文件保存到当前工作区</strong>
        <code>{{ outputFolder }}/{{ timeline.taskId }}/</code>
      </div>
      <div class="buttons">
        <button type="button" :disabled="busy" @click="submit('reject')">拒绝写入</button>
        <button type="button" class="primary" :disabled="busy" @click="submit('approve')">
          批准写入
        </button>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
    <div v-else-if="status === 'COMPLETED' && directory" class="decision" role="status">
      <div>
        <strong>已保存两个文件</strong><code>{{ directory }}/</code>
      </div>
    </div>
    <div v-else-if="status === 'REJECTED'" class="decision" role="status">
      <strong>已拒绝，未写入文件。</strong>
    </div>
  </div>
</template>

<style scoped>
.artifacts {
  --line: color-mix(in srgb, currentColor 14%, transparent);
  --secondary: light-dark(#536477, #b5c4d6);
  --paper: light-dark(#fff, #202329);
  --active: light-dark(#145ab2, #98c5ff);
}
.toolbar,
.decision,
.buttons,
.switch {
  display: flex;
  align-items: center;
  gap: 0.55rem;
}
.toolbar,
.decision {
  flex-wrap: wrap;
  justify-content: space-between;
}
h3 {
  font-size: 1.02rem;
  margin: 0;
}
.csv {
  margin: 1.4rem 0 0.65rem;
}
.csv span {
  font-size: 0.83rem;
  font-weight: 400;
  color: var(--secondary);
  margin-left: 0.35rem;
}
button {
  color: inherit;
  cursor: pointer;
  font-size: 0.9rem;
  font-weight: 500;
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 0.45rem;
  padding: 0.55rem 0.95rem;
}
button:disabled {
  opacity: 0.55;
  cursor: wait;
}
button:hover:not(:disabled) {
  border-color: var(--active);
}
.switch {
  gap: 0.12rem;
  background: color-mix(in srgb, currentColor 6%, transparent);
  border-radius: 0.55rem;
  padding: 0.18rem;
}
.switch button {
  padding: 0.27rem 0.78rem;
  background: transparent;
  border: 1px solid transparent;
  color: var(--secondary);
  font-size: 0.84rem;
}
.switch [aria-pressed='true'] {
  background: var(--paper);
  color: var(--active);
  box-shadow: 0 1px 3px #0002;
}
.report,
pre,
.table-wrap {
  border-radius: 0.55rem;
  border: 1px solid var(--line);
  background: var(--paper);
}
.report,
pre {
  margin: 0.65rem 0 0;
  padding: 1rem 1.12rem;
}
.report :deep(h4:first-child) {
  margin-top: 0;
}
pre,
code {
  font:
    0.83rem/1.65 ui-monospace,
    monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.table-wrap {
  overflow: hidden;
}
table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 0.91rem;
}
th,
td {
  padding: 0.65rem 0.8rem;
  text-align: left;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
th {
  color: var(--secondary);
  background: color-mix(in srgb, currentColor 6%, transparent);
  font-size: 0.84rem;
  font-weight: 500;
}
td {
  border-top: 1px solid var(--line);
}
th:first-child {
  width: 50%;
}
.empty {
  margin: 0.8rem;
  color: var(--secondary);
}
.decision {
  margin-top: 1rem;
  border-top: 1px solid var(--line);
  padding-top: 1rem;
  font-size: 0.9rem;
  gap: 1rem;
}
code {
  display: block;
  color: var(--secondary);
  user-select: text;
  margin-top: 0.28rem;
  font-size: 0.8rem;
}
.primary {
  color: light-dark(#fff, #12263e);
  background: var(--active);
  border-color: var(--active);
}
.primary:hover:not(:disabled) {
  filter: brightness(1.12);
}
[role='alert'] {
  margin: 0;
  color: light-dark(#a4321b, #ffb3aa);
}
@media (max-width: 580px) {
  th,
  td {
    padding: 0.55rem 0.35rem;
  }
  th:first-child {
    width: 42%;
  }
  .buttons {
    margin-left: auto;
  }
}
</style>
