<script setup lang="ts">
// Show the fields sent to DeepSeek and request consent.
import { onMounted, useTemplateRef } from 'vue'
import { disclosure } from '../../shared/consent'

defineProps<{ workspacePath: string; pending: boolean; error: string }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()

const dialog = useTemplateRef<HTMLDialogElement>('dialog')
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" aria-labelledby="privacy-title" @cancel.prevent="emit('cancel')">
    <h2 id="privacy-title">发送前确认</h2>
    <p>
      在工作区 <strong>{{ workspacePath }}</strong> 中运行任务时，以下内容会发送给
      {{ disclosure.recipient }}：
    </p>
    <ul aria-label="会发送的内容">
      <li v-for="item in disclosure.sent" :key="item">{{ item }}</li>
    </ul>
    <p>不会发送：</p>
    <ul aria-label="不会发送的内容">
      <li v-for="item in disclosure.notSent" :key="item">{{ item }}</li>
    </ul>
    <p>授权只对这个工作区有效，可以随时撤销。发送内容范围变化时会再次请你确认。</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="actions">
      <button type="button" :disabled="pending" @click="emit('cancel')">取消</button>
      <button type="button" :disabled="pending" @click="emit('confirm')">同意并授权</button>
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  max-width: 32rem;
  padding: 1.5rem;
  overflow-wrap: anywhere;
}
h2 {
  margin-block-start: 0;
}
li {
  padding-block: 0.2rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
