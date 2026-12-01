<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import type { ConsentState } from '../../shared/consent'
import { getConsentStatus, grantConsent, revokeConsent } from '../api/consent'
import { listWorkspaces, selectWorkspace } from '../api/workspaces'
import ApiKeySettings from '../components/ApiKeySettings.vue'
import PrivacyModal from '../components/PrivacyModal.vue'
import { useConsent } from '../composables/use-consent'
import { useWorkspaces } from '../composables/use-workspaces'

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

onMounted(load)
watch(workspaces, (list) => loadConsent(list.map((workspace) => workspace.id)))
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
.consent {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
}
</style>
