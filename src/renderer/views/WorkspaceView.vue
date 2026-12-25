<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { templateLabels, templateIds, type TemplateId } from '../../shared/agent-templates'
import type { ConsentState } from '../../shared/consent'
import { getConsentStatus, grantConsent, revokeConsent } from '../api/consent'
import { listWorkspaces, selectWorkspace } from '../api/workspaces'
import ApiKeySettings from '../components/ApiKeySettings.vue'
import PrivacyModal from '../components/PrivacyModal.vue'
import { useConsent } from '../composables/use-consent'
import {
  createTask as createTaskApi,
  listTaskEvents as listTaskEventsApi,
  listTasks as listTasksApi,
  onTaskChanged,
  startTask as startTaskApi
} from '../api/tasks'
import { useTasks } from '../composables/use-tasks'
import { useWorkspaces } from '../composables/use-workspaces'
import TimelineView from '../components/TimelineView.vue'

const { workspaces, pending, error, load, add } = useWorkspaces({
  listWorkspaces,
  selectWorkspace
})
const {
  states,
  reviewing,
  pending: consentPending,
  error: consentError,
  load: loadConsent,
  review,
  cancel,
  confirm,
  revoke
} = useConsent({ getConsentStatus, grantConsent, revokeConsent })

const reviewLabels: Record<Exclude<ConsentState, 'granted'>, string> = {
  missing: '授权发送',
  outdated: '发送范围有变化，重新授权',
  revoked: '已撤销，重新授权'
}
const reviewLabel = (workspaceId: string) => {
  const state = states.value[workspaceId]
  return state && state !== 'granted' ? reviewLabels[state] : ''
}
const reviewingPath = computed(
  () => workspaces.value.find((workspace) => workspace.id === reviewing.value)?.path ?? ''
)

const tasksApi = useTasks({
  listTasks: listTasksApi,
  createTask: createTaskApi,
  listTaskEvents: listTaskEventsApi,
  startTask: startTaskApi
})
const activeWorkspaceId = ref('')
const activeWorkspace = computed(
  () => workspaces.value.find((workspace) => workspace.id === activeWorkspaceId.value) ?? null
)
const template = ref<TemplateId>('weekly_report')
const taskRequest = ref('')

const submitTask = () => {
  if (!activeWorkspace.value || taskRequest.value.trim() === '') return
  tasksApi
    .submit(activeWorkspace.value.id, template.value, taskRequest.value.trim())
    .catch(() => undefined)
}
const unsubscribe = onTaskChanged((taskId) => {
  if (activeWorkspace.value)
    tasksApi.refresh(taskId, activeWorkspace.value.id).catch(() => undefined)
})

onMounted(load)
onUnmounted(unsubscribe)
watch(activeWorkspaceId, (id) => {
  taskRequest.value = ''
  if (id) tasksApi.load(id).catch(() => undefined)
})
watch(workspaces, (list) => {
  if (!list.some((workspace) => workspace.id === activeWorkspaceId.value)) {
    activeWorkspaceId.value = list[0]?.id ?? ''
  }
  return loadConsent(list.map((workspace) => workspace.id))
})
</script>

<template>
  <main>
    <header>
      <h1>工作区</h1>
      <button type="button" :disabled="pending" @click="add">选择目录</button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <ul v-else-if="workspaces.length" class="workspace-list" aria-label="已授权目录">
      <li v-for="workspace in workspaces" :key="workspace.id">
        <span>{{ workspace.path }}</span>
        <span v-if="states[workspace.id] === 'granted'" class="consent">
          已授权发送
          <button type="button" :disabled="consentPending" @click="revoke(workspace.id)">
            撤销
          </button>
        </span>
        <span v-else-if="states[workspace.id]" class="consent">
          <button type="button" :disabled="consentPending" @click="review(workspace.id)">
            {{ reviewLabel(workspace.id) }}
          </button>
        </span>
      </li>
    </ul>
    <p v-else-if="pending" role="status">正在读取工作区…</p>
    <p v-else>选择一个本地目录，将其添加为工作区。</p>
    <p v-if="consentError && !reviewing" role="alert">{{ consentError }}</p>
    <PrivacyModal
      v-if="reviewing"
      :workspace-path="reviewingPath"
      :pending="consentPending"
      :error="consentError"
      @confirm="confirm"
      @cancel="cancel"
    />
    <ApiKeySettings />
    <label v-if="workspaces.length">
      当前工作区
      <select v-model="activeWorkspaceId">
        <option v-for="workspace in workspaces" :key="workspace.id" :value="workspace.id">
          {{ workspace.path }}
        </option>
      </select>
    </label>
    <section v-if="activeWorkspace" aria-label="提交任务">
      <h2>任务</h2>
      <div class="task-form">
        <label>
          模板
          <select v-model="template">
            <option v-for="id in templateIds" :key="id" :value="id">
              {{ templateLabels[id] }}
            </option>
          </select>
        </label>
        <label class="grow">
          任务描述
          <input
            v-model="taskRequest"
            type="text"
            maxlength="4000"
            placeholder="例如：整理本月的项目进展"
          />
        </label>
        <button
          type="button"
          :disabled="tasksApi.pending.value || tasksApi.starting.value || taskRequest.trim() === ''"
          @click="submitTask"
        >
          提交任务
        </button>
      </div>
      <p v-if="tasksApi.error.value" role="alert">{{ tasksApi.error.value }}</p>
      <nav v-if="tasksApi.tasks.value.length > 1" aria-label="任务列表" class="task-list">
        <button
          v-for="task in tasksApi.tasks.value"
          :key="task.id"
          type="button"
          :aria-current="task.id === tasksApi.selected.value?.id ? 'true' : undefined"
          @click="tasksApi.select(task.id)"
        >
          {{ task.template === 'weekly_report' ? '周报' : '会议' }} ·
          {{ new Date(task.createdAt).toLocaleString() }}
        </button>
      </nav>
      <button
        v-if="
          tasksApi.selected.value?.status === 'PENDING' && tasksApi.selected.value.request.trim()
        "
        type="button"
        :disabled="tasksApi.starting.value"
        @click="tasksApi.start(tasksApi.selected.value.id)"
      >
        启动任务
      </button>
      <p
        v-if="
          tasksApi.selected.value?.status === 'PENDING' && !tasksApi.selected.value.request.trim()
        "
      >
        旧版任务缺少描述，请重新提交。
      </p>
      <TimelineView :timeline="tasksApi.timeline.value" :pending="tasksApi.pending.value" />
    </section>
  </main>
</template>

<style>
:root {
  font-family: system-ui, sans-serif;
  color-scheme: light dark;
}
body {
  margin: 0;
}
main {
  max-width: 48rem;
  margin: 0 auto;
  padding: 2rem;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
h1 {
  font-size: 1.75rem;
}
h2 {
  font-size: 1.25rem;
  margin-block-start: 2.5rem;
}
button {
  font: inherit;
  padding: 0.5rem 0.8rem;
}
ul {
  padding-inline-start: 1.25rem;
}
.workspace-list > li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-block: 0.4rem;
  overflow-wrap: anywhere;
}
.task-form,
.task-list {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-block: 0.75rem;
}
.task-form label {
  display: grid;
  gap: 0.25rem;
}
.grow {
  flex: 1 1 16rem;
}
select,
input {
  font: inherit;
  padding: 0.5rem;
  max-width: 100%;
  box-sizing: border-box;
}
.task-list [aria-current] {
  outline: 2px solid currentColor;
}
.consent {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
}
</style>
