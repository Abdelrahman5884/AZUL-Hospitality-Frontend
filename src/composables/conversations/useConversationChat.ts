import { ref, watch, type Ref } from 'vue'
import { conversationsService } from '@/services/conversationsService'
import type { InboxMessageItem, ConversationStatusResponse } from '@/types/entities/conversation'

export function useConversationChat(conversationId: Ref<number | null>) {
  const messages = ref<InboxMessageItem[]>([])
  const status = ref<ConversationStatusResponse | null>(null)

  const isLoading = ref(false)
  const isSending = ref(false)
  const newMessage = ref('')
  let isSilentRefreshing = false

  function messagesChanged(prev: InboxMessageItem[], next: InboxMessageItem[]): boolean {
    if (prev.length !== next.length) return true
    for (let i = 0; i < next.length; i++) {
      const a = prev[i]
      const b = next[i]
      if (
        !a ||
        !b ||
        a.id !== b.id ||
        a.text !== b.text ||
        a.status !== b.status ||
        a.sender_type !== b.sender_type
      ) {
        return true
      }
    }
    return false
  }

  function statusChanged(
    prev: ConversationStatusResponse | null,
    next: ConversationStatusResponse | null,
  ): boolean {
    if (!prev && !next) return false
    if (!prev || !next) return true
    return (
      prev.conversation_id !== next.conversation_id ||
      prev.handoff_status !== next.handoff_status ||
      prev.is_ai_paused !== next.is_ai_paused ||
      prev.is_ai_active !== next.is_ai_active
    )
  }

  async function loadMessages(id: number) {
    isLoading.value = true
    try {
      const [msgs, stat] = await Promise.all([
        conversationsService.getMessages(id).catch(() => []),
        conversationsService.getStatus(id).catch(() => null),
      ])
      if (conversationId.value !== id) return
      messages.value = msgs
      status.value = stat
    } finally {
      if (conversationId.value === id) {
        isLoading.value = false
      }
    }
  }

  async function refreshChatSilently() {
    const id = conversationId.value
    if (!id || isLoading.value || isSending.value || isSilentRefreshing) return

    isSilentRefreshing = true
    try {
      const [msgs, stat] = await Promise.all([
        conversationsService.getMessages(id).catch(() => null),
        conversationsService.getStatus(id).catch(() => null),
      ])

      // Discard stale response if user switched conversations while polling
      if (conversationId.value !== id) return

      if (msgs && messagesChanged(messages.value, msgs)) {
        messages.value = msgs
      }
      if (stat && statusChanged(status.value, stat)) {
        status.value = stat
      }
    } finally {
      isSilentRefreshing = false
    }
  }

  async function sendMessage() {
    if (!conversationId.value || !newMessage.value.trim()) return

    isSending.value = true
    try {
      const sentMsg = await conversationsService.sendMessage(conversationId.value, newMessage.value)
      if (!messages.value.some(m => m.id === sentMsg.id)) {
        messages.value.push(sentMsg)
      }
      newMessage.value = ''
    } finally {
      isSending.value = false
    }
  }

  async function toggleHandoff() {
    if (!conversationId.value || !status.value) return

    isSending.value = true
    try {
      if (status.value.is_ai_paused) {
        await conversationsService.resumeAi(conversationId.value)
      } else {
        await conversationsService.handoff(conversationId.value)
      }
      status.value = await conversationsService.getStatus(conversationId.value)
    } finally {
      isSending.value = false
    }
  }

  watch(conversationId, (newId) => {
    if (newId) {
      loadMessages(newId)
    } else {
      messages.value = []
      status.value = null
    }
  }, { immediate: true })

  return {
    messages,
    status,
    isLoading,
    isSending,
    newMessage,
    sendMessage,
    toggleHandoff,
    loadMessages,
    refreshChatSilently,
  }
}
