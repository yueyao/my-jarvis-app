<script setup lang="ts">
import { onMounted } from 'vue'
import { listWorkspaces, selectWorkspace } from '../api/workspaces'
import ApiKeySettings from '../components/ApiKeySettings.vue'
import { useWorkspaces } from '../composables/use-workspaces'

const { workspaces, pending, error, load, add } = useWorkspaces({
  listWorkspaces,
  selectWorkspace
})

onMounted(load)
</script>

<template>
  <main>
    <header>
      <h1>工作区</h1>
      <button type="button" :disabled="pending" @click="add">选择目录</button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <ul v-else-if="workspaces.length" aria-label="已授权目录">
      <li v-for="workspace in workspaces" :key="workspace.id">{{ workspace.path }}</li>
    </ul>
    <p v-else-if="pending" role="status">正在读取工作区…</p>
    <p v-else>选择一个本地目录，将其添加为工作区。</p>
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
li {
  padding-block: 0.4rem;
  overflow-wrap: anywhere;
}
</style>
