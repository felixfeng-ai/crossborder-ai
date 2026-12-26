import { useRef, useState } from 'react'
import apiClient from '@/api/client'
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
      setError(toErrorMessage(reason, '暂时无法获取执行报价，请稍后重试'))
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
      const callback = confirmedCallback.current
      setQuote(null)
      confirmedCallback.current = null
      if (callback) await callback(quote.id)
    } catch (reason) {
      setError(toErrorMessage(reason, '报价确认失败，请重新获取报价'))
    } finally {
      setConfirming(false)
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
