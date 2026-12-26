import { useRef, useState } from 'react'
import apiClient from '@/api/client'
import { toast } from '@/stores/toastStore'
import type { ExecutionQuote } from '@/types/executionQuote'
import { toErrorMessage } from '@/utils/errorMessage'

interface QuoteRequestInput {
  capability: string
  targetId?: string
  parameters?: Record<string, unknown>
  idempotencyKey?: string
  onConfirmed: (quoteId: string) => void | Promise<void>
}

export function useExecutionQuoteFlow() {
  const [quote, setQuote] = useState<ExecutionQuote | null>(null)
  const [requesting, setRequesting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const confirmedCallback = useRef<QuoteRequestInput['onConfirmed'] | null>(null)

  const requestQuote = async (input: QuoteRequestInput) => {
    if (requesting) return
    setRequesting(true)
    setError('')
    try {
      const response = await apiClient.post<ExecutionQuote>(
        '/execution-quotes',
        {
          capability: input.capability,
          target_id: input.targetId || '',
          parameters: input.parameters || {},
          idempotency_key: input.idempotencyKey || null,
        },
      )
      confirmedCallback.current = input.onConfirmed
      setQuote(response.data)
    } catch (reason) {
      const message = toErrorMessage(
        reason,
        '暂时无法获取执行报价，请稍后重试',
      )
      setError(message)
      toast({
        key: 'execution-quote-request-error',
        title: '获取执行报价失败',
        description: message,
        variant: 'error',
      })
    } finally {
      setRequesting(false)
    }
  }

  const confirmQuote = async () => {
    if (!quote || confirming) return
    setConfirming(true)
    setError('')
    try {
      await apiClient.post(`/execution-quotes/${quote.id}/confirm`)
    } catch (reason) {
      const message = toErrorMessage(reason, '报价确认失败，请重新获取报价')
      setError(message)
      toast({
        key: 'execution-quote-confirm-error',
        title: '报价确认失败',
        description: message,
        variant: 'error',
      })
      return
    } finally {
      setConfirming(false)
    }
    const quoteId = quote.id
    const callback = confirmedCallback.current
    setQuote(null)
    confirmedCallback.current = null
    if (!callback) return
    try {
      await callback(quoteId)
    } catch (reason) {
      // 报价已确认但业务提交失败时，提示用户重试当前动作，避免误以为报价无效。
      toast({
        key: 'execution-quote-callback-error',
        title: '报价已确认，但任务提交失败',
        description: toErrorMessage(reason, '请稍后重试当前操作'),
        variant: 'error',
      })
    }
  }

  const cancelQuote = () => {
    if (confirming) return
    setQuote(null)
    setError('')
    confirmedCallback.current = null
  }

  return {
    quote,
    requesting,
    confirming,
    error,
    requestQuote,
    confirmQuote,
    cancelQuote,
    setError,
  }
}
