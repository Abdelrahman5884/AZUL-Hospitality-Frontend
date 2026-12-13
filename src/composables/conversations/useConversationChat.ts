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
      const res = await conversationsService.getMessagesWithStatus(id).catch(() => null)
      if (conversationId.value !== id) return
      if (res) {
        messages.value = res.messages
        if (res.handoff) {
          status.value = res.handoff
        } else {
          status.value = await conversationsService.getStatus(id).catch(() => null)
        }
      } else {
        messages.value = []
        status.value = null
      }
    } finally {
      if (conversationId.value === id) {
        isLoading.value = false
      }
    }
  }

  async function refreshChatSilently(): Promise<InboxMessageItem | null> {
    const id = conversationId.value
    if (!id || isLoading.value || isSending.value || isSilentRefreshing) return null

    isSilentRefreshing = true
    try {
      // Single ultra-light request fetching ONLY new messages (delta via after_id) + live handoff status
      const lastConfirmedId = messages.value.reduce(
        (max, m) => (m.id > 0 && m.id > max ? m.id : max),
        0,
      )

      const res = await conversationsService.getMessagesWithStatus(
        id,
        lastConfirmedId > 0 ? lastConfirmedId : undefined,
      ).catch(() => null)

      // Discard stale response if user switched conversations while polling
      if (conversationId.value !== id || !res) return null

      let newestMessage: InboxMessageItem | null = null

      if (lastConfirmedId > 0) {
        // Delta append: only new messages after lastConfirmedId
        if (res.messages.length > 0) {
          const existingIds = new Set(messages.value.map(m => m.id))
          const fresh = res.messages.filter(m => !existingIds.has(m.id))
          if (fresh.length > 0) {
            messages.value = [...messages.value, ...fresh]
            newestMessage = fresh[fresh.length - 1] || null
          }
        }
      } else if (messagesChanged(messages.value, res.messages)) {
        messages.value = res.messages
        newestMessage = res.messages[res.messages.length - 1] || null
      }

      if (res.handoff && statusChanged(status.value, res.handoff)) {
        status.value = res.handoff
      }

      return newestMessage
    } finally {
      isSilentRefreshing = false
    }
  }

  async function sendMessage() {
    const targetId = conversationId.value
    const text = newMessage.value.trim()
    if (!targetId || !text) return

    // Optimistic UI: show the staff bubble immediately (0ms!) and clear input
    const tempId = -Date.now()
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const optimisticMsg: InboxMessageItem = {
      id: tempId,
      sender_type: 'staff',
      text,
      time: nowTime,
      created_at: new Date().toISOString(),
      status: 'sending',
    }
    messages.value = [...messages.value, optimisticMsg]
    newMessage.value = ''

    isSending.value = true
    try {
      const sentMsg = await conversationsService.sendMessage(targetId, text)
      if (conversationId.value === targetId) {
        messages.value = messages.value.map(m => (m.id === tempId ? sentMsg : m))
      }
    } catch (err) {
      // Rollback optimistic message and restore input text on failure
      if (conversationId.value === targetId) {
        messages.value = messages.value.filter(m => m.id !== tempId)
        newMessage.value = text
      }
      throw err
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
