<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { Workspace } from '../../shared/domain-types'
import { listWorkspaces, selectWorkspace } from '../api/workspaces'

const workspaces = ref<Workspace[]>([])
const pending = ref(true)
const error = ref('')

onMounted(async () => {
  try {
    workspaces.value = await listWorkspaces()
  } catch {
    error.value = '读取工作区失败。'
  } finally {
    pending.value = false
  }
})

async function addWorkspace() {
  pending.value = true
  error.value = ''
  try {
    const workspace = await selectWorkspace()
    if (workspace) workspaces.value = await listWorkspaces()
  } catch {
    error.value = '保存工作区失败，请重新选择目录。'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <main>
    <header>
      <h1>工作区</h1>
      <button type="button" :disabled="pending" @click="addWorkspace">选择目录</button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <ul v-else-if="workspaces.length" aria-label="已授权目录">
      <li v-for="workspace in workspaces" :key="workspace.id">{{ workspace.path }}</li>
    </ul>
    <p v-else-if="pending" role="status">正在读取工作区…</p>
    <p v-else>选择一个本地目录，将其添加为工作区。</p>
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
button {
  font: inherit;
  padding: 0.5rem 0.8rem;
}
ul {
  padding-inline-start: 1.25rem;
}
li {
  padding-block: 0.4rem;
  overflow-wrap: anywhere;
}
</style>
