import { ref } from 'vue'
import type { ApprovalRequest, ApprovalResult } from '../../shared/delivery.ts'
import type { JarvisApi } from '../../shared/ipc-contracts.ts'

// Each mounted review is keyed to one immutable proposal.
export function useApproval(submit: JarvisApi['decideDraft']) {
  const busy = ref(false)
  const error = ref('')
  const receipt = ref<ApprovalResult | null>(null)
  async function decide(request: ApprovalRequest) {
    if (busy.value || receipt.value) return
    busy.value = true
    error.value = ''
    try {
      receipt.value = await submit(request)
    } catch (cause) {
      error.value =
        cause instanceof Error && cause.message.endsWith('Draft already published')
          ? '两个文件已存在，无法拒绝。核对后点击“批准写入”可补记审批结果，不会覆盖文件。'
          : '审批失败。请核对任务状态、工作区权限和输出目录后重试。'
    } finally {
      busy.value = false
    }
  }
  return { busy, error, receipt, decide }
}
