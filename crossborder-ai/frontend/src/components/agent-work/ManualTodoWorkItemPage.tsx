import { useState } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Loader2,
  Pencil,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import ConfirmDialog from '@/components/common/ConfirmDialog'
import { ManualTodoDialog } from '@/components/agent-work/ManualTodoDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  useAnalyzeManualTodoMutation,
  useCancelManualTodoMutation,
  useCompleteManualTodoMutation,
  useManualTodosQuery,
  useReopenManualTodoMutation,
  useUpdateManualTodoMutation,
} from '@/features/agent-work/queries'
import type {
  ManualTodoCreateInput,
  ManualTodoSummary,
} from '@/features/agent-work/types'
import {
  manualTodoAnalysisProviderLabel,
  manualTodoCategoryLabel,
  manualTodoDueLabel,
  manualTodoPriorityLabel,
} from '@/lib/agent/manualTodos'
import { toErrorMessage } from '@/utils/errorMessage'

type Props = {
  workspaceId: string | null
  workItemId: string
}

function statusVariant(todo: ManualTodoSummary) {
  if (todo.status === 'succeeded') return 'success' as const
  if (todo.is_overdue) return 'destructive' as const
  if (todo.priority === 'urgent') return 'warning' as const
  return 'outline' as const
}

export function ManualTodoWorkItemPage({ workspaceId, workItemId }: Props) {
  const navigate = useNavigate()
  const query = useManualTodosQuery(workspaceId, 'all')
  const todo = query.data?.items.find((item) => item.id === workItemId) || null
  const updateMutation = useUpdateManualTodoMutation(workspaceId)
  const completeMutation = useCompleteManualTodoMutation(workspaceId)
  const reopenMutation = useReopenManualTodoMutation(workspaceId)
  const analyzeMutation = useAnalyzeManualTodoMutation(workspaceId)
  const cancelMutation = useCancelManualTodoMutation(workspaceId)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [error, setError] = useState('')

  if (query.isLoading && !todo) {
    return (
      <div className="flex min-h-[420px] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--factory-accent)]" />
      </div>
    )
  }
  if (!todo) {
    return (
      <div className="mx-auto max-w-2xl border border-border bg-[var(--factory-panel)] p-6">
        <h1 className="text-lg font-semibold">这条待办暂时无法读取</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          待办可能已删除，或当前工作区已经切换。
        </p>
        <Button
          className="mt-4"
          variant="outline"
          onClick={() => navigate('/app/today')}
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          返回今日工作
        </Button>
      </div>
    )
  }

  const run = async (operation: () => Promise<unknown>) => {
    setError('')
    try {
      await operation()
    } catch (reason) {
      setError(toErrorMessage(reason, '操作没有完成，请刷新后重试'))
    }
  }

  const saveEdit = async (input: ManualTodoCreateInput) => {
    await run(async () => {
      await updateMutation.mutateAsync({
        workItemId: todo.id,
        payload: { ...input, expected_version: todo.version },
      })
      setDialogOpen(false)
    })
  }

  const analysis = todo.analysis
  const analysisReady = analysis?.status === 'completed'
  const pending =
    updateMutation.isPending ||
    completeMutation.isPending ||
    reopenMutation.isPending ||
    analyzeMutation.isPending

  return (
    <div className="mx-auto max-w-5xl space-y-6" data-manual-todo-detail="true">
      <header className="border-b border-border pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2"
            onClick={() => navigate('/app/today')}
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            今日工作
          </Button>
          <div className="flex items-center gap-2">
            <Badge variant={statusVariant(todo)}>
              {todo.status === 'succeeded'
                ? '已完成'
                : todo.is_overdue
                  ? '已逾期'
                  : '待处理'}
            </Badge>
            <span className="font-mono text-[11px] text-muted-foreground">
              V{todo.version}
            </span>
          </div>
        </div>
        <h1 className="page-title mt-5 max-w-3xl">{todo.title}</h1>
        <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm leading-7 text-muted-foreground">
          {todo.notes || '没有补充说明'}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Clock3 className="h-3.5 w-3.5" />
            {manualTodoDueLabel(todo)}
          </span>
          <span>{manualTodoPriorityLabel(todo.priority)}优先级</span>
        </div>
      </header>

      {error && (
        <p
          role="alert"
          className="border border-destructive/30 bg-destructive/8 px-4 py-3 text-xs text-destructive"
        >
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
        <section className="border border-border bg-[var(--factory-panel)]">
          <header className="border-b border-border px-5 py-4">
            <h2 className="section-title">待办内容</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              到日期后会自动出现在今日工作，逾期未完成会继续结转。
            </p>
          </header>
          <div className="space-y-4 p-5">
            <div className="border border-border bg-background p-4">
              <p className="text-[11px] font-medium text-muted-foreground">
                补充说明
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6">
                {todo.notes || '没有填写补充说明。'}
              </p>
            </div>
            {analysisReady ? (
              <div className="border border-border bg-background p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--factory-accent)]" />
                    {manualTodoAnalysisProviderLabel(analysis)}
                  </p>
                  <Badge variant="outline" className="text-[11px]">
                    {manualTodoCategoryLabel(analysis?.category)}
                  </Badge>
                </div>
                <p className="mt-2 text-sm leading-6">{analysis?.summary}</p>
                {(analysis?.checklist || []).length > 0 && (
                  <ol className="mt-3 space-y-2">
                    {(analysis?.checklist || []).map((item) => (
                      <li
                        key={item}
                        className="flex gap-2 text-xs leading-5 text-muted-foreground"
                      >
                        <span className="mt-2 h-1 w-1 shrink-0 bg-[var(--factory-accent)]" />
                        {item}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ) : (
              <p className="text-xs leading-5 text-muted-foreground">
                还没有智能分析。分析只会提供建议，不会自动修改或执行。
              </p>
            )}
          </div>
        </section>

        <section className="border border-border bg-[var(--factory-panel)] p-5">
          <h2 className="section-title">下一步</h2>
          <div className="mt-4 space-y-2">
            {todo.status === 'succeeded' ? (
              <Button
                className="w-full"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  void run(() =>
                    reopenMutation.mutateAsync({
                      workItemId: todo.id,
                      expectedVersion: todo.version,
                    }),
                  )
                }
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                重新打开
              </Button>
            ) : (
              <Button
                className="w-full"
                disabled={pending}
                onClick={() =>
                  void run(() =>
                    completeMutation.mutateAsync({
                      workItemId: todo.id,
                      expectedVersion: todo.version,
                    }),
                  )
                }
              >
                <CheckCircle2 className="mr-2 h-4 w-4" />
                标记完成
              </Button>
            )}
            <Button
              className="w-full"
              variant="outline"
              disabled={pending}
              onClick={() => setDialogOpen(true)}
            >
              <Pencil className="mr-2 h-4 w-4" />
              编辑或延期
            </Button>
            {!analysisReady && todo.status !== 'succeeded' && (
              <Button
                className="w-full"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  void run(() =>
                    analyzeMutation.mutateAsync(todo.id),
                  )
                }
              >
                <Sparkles className="mr-2 h-4 w-4" />
                让 Veya 分析
              </Button>
            )}
            {analysis?.suggested_agent_prompt && (
              <Button
                className="w-full"
                variant="outline"
                onClick={() =>
                  navigate(
                    `/app/agent?prompt=${encodeURIComponent(
                      analysis.suggested_agent_prompt || '',
                    )}`,
                  )
                }
              >
                交给小 Veya
              </Button>
            )}
            <Button
              className="w-full"
              variant="ghost"
              disabled={pending}
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              删除待办
            </Button>
          </div>
        </section>
      </div>

      <ManualTodoDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        todo={todo}
        pending={updateMutation.isPending}
        onAnalyze={() =>
          run(async () => {
            await analyzeMutation.mutateAsync(todo.id)
          })
        }
        onSubmit={saveEdit}
        onOpenAgent={(prompt) => {
          setDialogOpen(false)
          navigate(`/app/agent?prompt=${encodeURIComponent(prompt)}`)
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        title="删除这条待办？"
        description="删除后不会再出现在今日工作，历史操作仍保留审计记录。"
        confirmLabel="删除待办"
        pending={cancelMutation.isPending}
        destructive
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() =>
          void run(async () => {
            await cancelMutation.mutateAsync({
              workItemId: todo.id,
              expectedVersion: todo.version,
            })
            setDeleteOpen(false)
            navigate('/app/today')
          })
        }
      />
    </div>
  )
}
