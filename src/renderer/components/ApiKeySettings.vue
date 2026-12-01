<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { clearApiKey, getApiKeyStatus, saveApiKey } from '../api/settings'
import { useApiKey } from '../composables/use-api-key'

const { status, draft, pending, error, load, save, clear } = useApiKey({
  getApiKeyStatus,
  saveApiKey,
  clearApiKey
})

const summary = computed(() => {
  switch (status.value?.state) {
    case 'configured':
      return `已配置，末 4 位 ${status.value.lastFour}。`
    case 'missing':
      return '尚未配置。'
    case 'unreadable':
      return '已保存的 API Key 无法解密，请重新输入。'
    case 'unavailable':
      return '系统未提供加密存储，无法保存 API Key。'
    default:
      return '正在读取…'
  }
})
const canSave = computed(() => status.value !== null && status.value.state !== 'unavailable')

onMounted(load)
</script>

<template>
  <section aria-labelledby="api-key-title">
    <h2 id="api-key-title">DeepSeek API Key</h2>
    <p role="status">{{ summary }}</p>
    <form v-if="canSave" @submit.prevent="save">
      <label for="api-key-input">API Key</label>
      <input
        id="api-key-input"
        v-model="draft"
        type="password"
        autocomplete="off"
        spellcheck="false"
        :disabled="pending"
      />
      <button type="submit" :disabled="pending || !draft">保存</button>
      <button
        v-if="status?.state === 'configured' || status?.state === 'unreadable'"
        type="button"
        :disabled="pending"
        @click="clear"
      >
        清除
      </button>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <p class="hint">API Key 经系统钥匙串加密后保存在本机，不会写入配置文件或日志。</p>
  </section>
</template>

<style scoped>
form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
input {
  font: inherit;
  flex: 1 1 16rem;
  min-width: 0;
  padding: 0.45rem 0.6rem;
}
.hint {
  font-size: 0.875rem;
  opacity: 0.75;
}
</style>
