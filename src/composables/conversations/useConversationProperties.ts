import { ref, watch, type Ref } from 'vue'
import { conversationsService } from '@/services/conversationsService'
import type { InboxConversationDetail } from '@/types/entities/conversation'

export function useConversationProperties(conversationId: Ref<number | null>) {
  const details = ref<InboxConversationDetail | null>(null)
  const isLoading = ref(false)
  let isSilentRefreshing = false

  async function loadDetails(id: number) {
    isLoading.value = true
    try {
      const data = await conversationsService.getConversation(id).catch(() => null)
      if (conversationId.value === id) {
        details.value = data
      }
    } finally {
      if (conversationId.value === id) {
        isLoading.value = false
      }
    }
  }

  async function refreshDetailsSilently() {
    const id = conversationId.value
    if (!id || isLoading.value || isSilentRefreshing) return
    isSilentRefreshing = true
    try {
      const data = await conversationsService.getConversation(id).catch(() => null)
      if (conversationId.value === id && data) {
        details.value = data
      }
    } finally {
      isSilentRefreshing = false
    }
  }

  watch(conversationId, (newId) => {
    if (newId) {
      loadDetails(newId)
    } else {
      details.value = null
    }
  }, { immediate: true })

  return {
    details,
    isLoading,
    loadDetails,
    refreshDetailsSilently,
  }
}
