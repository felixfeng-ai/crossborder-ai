import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  analyzeManualTodo,
  cancelManualTodo,
  completeManualTodo,
  createManualTodo,
  getDailyPlan,
  getAgentTurn,
  getManualTodos,
  getTimeline,
  getWorkItem,
  reopenManualTodo,
  rescheduleManualTodo,
  submitAgentTurn,
  submitWorkItemCommand,
  transcribeAgentAudio,
  uploadAgentImage,
  updateManualTodo,
} from './api'
import type {
  ManualTodoCreateInput,
  ManualTodoListResponse,
  ManualTodoUpdateInput,
  WorkItemCommandInput,
} from './types'
import type { AgentTurnPayload } from './composer'
import { buildWorkItemCommand } from './work-item'
import type { WorkItemDetail } from './types'

export function useDailyPlanQuery(workspaceId: string | null) {
  return useQuery({
    queryKey: ['agent-work', 'daily-plan', workspaceId],
    enabled: Boolean(workspaceId),
    staleTime: 30_000,
    refetchInterval: () =>
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
        ? 60_000
        : false,
    queryFn: () => getDailyPlan(workspaceId!),
  })
}

export function useManualTodosQuery(
  workspaceId: string | null,
  scope: ManualTodoListResponse['scope'],
  enabled = true,
) {
  return useQuery({
    queryKey: ['agent-work', 'manual-todos', workspaceId, scope],
    enabled: Boolean(workspaceId && enabled),
    staleTime: 15_000,
    refetchInterval: () =>
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
        ? 60_000
        : false,
    queryFn: () => getManualTodos(workspaceId!, scope),
  })
}

async function invalidateManualTodoQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  workspaceId: string | null,
  workItemId?: string,
) {
  // 手动待办、今日计划和任务详情共享同一事实，任何写入后一起刷新。
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: ['agent-work', 'daily-plan', workspaceId],
    }),
    queryClient.invalidateQueries({
      queryKey: ['agent-work', 'manual-todos', workspaceId],
    }),
    workItemId
      ? queryClient.invalidateQueries({
          queryKey: ['agent-work', 'work-item', workspaceId, workItemId],
        })
      : Promise.resolve(),
  ])
}

export function useCreateManualTodoMutation(workspaceId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      payload: ManualTodoCreateInput
      idempotencyKey: string
    }) =>
      createManualTodo(
        workspaceId!,
        input.payload,
        input.idempotencyKey,
      ),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  })
}

export function useUpdateManualTodoMutation(workspaceId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      workItemId: string
      payload: ManualTodoUpdateInput
    }) =>
      updateManualTodo(workspaceId!, input.workItemId, input.payload),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  })
}

export function useCompleteManualTodoMutation(workspaceId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { workItemId: string; expectedVersion: number }) =>
      completeManualTodo(
        workspaceId!,
        input.workItemId,
        input.expectedVersion,
      ),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  })
}

export function useReopenManualTodoMutation(workspaceId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { workItemId: string; expectedVersion: number }) =>
      reopenManualTodo(
        workspaceId!,
        input.workItemId,
        input.expectedVersion,
      ),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  })
}

export function useRescheduleManualTodoMutation(workspaceId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      workItemId: string
      dueDate: string
      dueTime?: string | null
      reason?: string | null
      expectedVersion: number
    }) =>
      rescheduleManualTodo(workspaceId!, input.workItemId, {
        due_date: input.dueDate,
        due_time: input.dueTime,
        reason: input.reason,
        expected_version: input.expectedVersion,
      }),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  })
}

export function useCancelManualTodoMutation(workspaceId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { workItemId: string; expectedVersion: number }) =>
      cancelManualTodo(
        workspaceId!,
        input.workItemId,
        input.expectedVersion,
      ),
    onSuccess: (_, variables) =>
      invalidateManualTodoQueries(
        queryClient,
        workspaceId,
        variables.workItemId,
      ),
  })
}

export function useAnalyzeManualTodoMutation(workspaceId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (workItemId: string) =>
      analyzeManualTodo(workspaceId!, workItemId),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  })
}

export function useTimelineQuery(workspaceId: string | null) {
  return useQuery({
    queryKey: ['agent-work', 'timeline', workspaceId],
    enabled: Boolean(workspaceId),
    staleTime: 10_000,
    refetchInterval: () =>
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
        ? 15_000
        : false,
    queryFn: () => getTimeline(workspaceId!),
  })
}

export function useWorkItemQuery(
  workspaceId: string | null,
  workItemId: string,
) {
  return useQuery({
    queryKey: ['agent-work', 'work-item', workspaceId, workItemId],
    enabled: Boolean(workspaceId && workItemId),
    staleTime: 5_000,
    refetchInterval: () =>
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
        ? 10_000
        : false,
    queryFn: () => getWorkItem(workspaceId!, workItemId),
  })
}

export function useConfirmWorkItemMutation(
  workspaceId: string | null,
  item: WorkItemDetail | undefined,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: WorkItemCommandInput) => {
      if (!workspaceId || !item) {
        throw new Error('工作项尚未同步，不能提交操作')
      }
      return submitWorkItemCommand(
        workspaceId,
        item.id,
        buildWorkItemCommand(item, input),
      )
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['agent-work', 'timeline', workspaceId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['agent-work', 'daily-plan', workspaceId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['agent-work', 'work-item', workspaceId, item?.id],
        }),
      ])
    },
  })
}

export function createOperationIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function useUploadAgentImageMutation(workspaceId: string | null) {
  return useMutation({
    mutationFn: (file: File) => uploadAgentImage(workspaceId!, file),
  })
}

export function useTranscribeAgentAudioMutation(workspaceId: string | null) {
  return useMutation({
    mutationFn: (input: {
      file: File
      durationMs: number
      idempotencyKey: string
    }) =>
      transcribeAgentAudio(
        workspaceId!,
        input.file,
        input.durationMs,
        input.idempotencyKey,
      ),
  })
}

export function useSubmitAgentTurnMutation(workspaceId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      payload: AgentTurnPayload
      idempotencyKey: string
    }) => submitAgentTurn(workspaceId!, input.payload, input.idempotencyKey),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['agent-work', 'timeline', workspaceId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['agent-work', 'daily-plan', workspaceId],
        }),
      ])
    },
  })
}

export function useAgentTurnQuery(
  workspaceId: string | null,
  turnId: string | null,
) {
  return useQuery({
    queryKey: ['agent-work', 'agent-turn', workspaceId, turnId],
    enabled: Boolean(workspaceId && turnId),
    refetchInterval: (query) => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState !== 'visible'
      ) {
        return false
      }
      const status = query.state.data?.status
      return status && ['succeeded', 'failed', 'cancelled'].includes(status)
        ? false
        : 2_000
    },
    queryFn: () => getAgentTurn(workspaceId!, turnId!),
  })
}
