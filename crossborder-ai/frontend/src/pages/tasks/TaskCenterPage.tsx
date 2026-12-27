import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Loader2,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useWorkspaceContextStore } from '@/features/workspace-context/workspace-context-store'
import {
  formatTaskCenterTime,
  TASK_CENTER_SOURCE_OPTIONS,
  TASK_CENTER_STATUS_OPTIONS,
  taskCenterSourceLabel,
  taskCenterStatusLabel,
  taskCenterStatusVariant,
  type TaskCenterItem,
  type TaskCenterResponse,
} from '@/features/tasks/taskCenter'
import { toErrorMessage } from '@/utils/errorMessage'

function StatusIcon({ status }: { status: string }) {
  if (status === 'succeeded') {
    return <CheckCircle2 className="h-4 w-4 text-[var(--factory-success)]" />
  }
  if (status === 'failed' || status === 'blocked') {
    return <XCircle className="h-4 w-4 text-[var(--factory-coral)]" />
  }
  if (status === 'running') {
    return <Loader2 className="h-4 w-4 animate-spin text-[var(--factory-accent)]" />
  }
  return <Clock3 className="h-4 w-4 text-muted-foreground" />
}

export default function TaskCenterPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const workspaceId = useWorkspaceContextStore(
    (state) => state.activeWorkspaceId,
  )
  const initialProductId = searchParams.get('product_id') || ''
  const [status, setStatus] = useState('')
  const [sourceType, setSourceType] = useState('')
  const [page, setPage] = useState(1)
  const productId = initialProductId

  // 所有筛选条件都进入查询键，状态/来源切换会重新读取服务端真实结果。
  const query = useQuery<TaskCenterResponse>({
    queryKey: [
      'task-center',
      workspaceId,
      status,
      sourceType,
      productId,
      page,
    ],
    queryFn: async () => {
      const response = await apiClient.get('/task-center', {
        params: {
          ...(status ? { status } : {}),
          ...(sourceType ? { source_type: sourceType } : {}),
          ...(productId ? { product_id: productId } : {}),
          page,
          page_size: 30,
        },
      })
      return response.data
    },
  })

  // 重试只调用任务中心受控接口，计费类任务会在后端返回 409 或引导处理。
  const retryMutation = useMutation({
    mutationFn: async (item: TaskCenterItem) => {
      await apiClient.post(
        `/task-center/${item.source_type}/${item.source_id}/retry`,
      )
    },
    onSuccess: () => {
      void query.refetch()
    },
  })

  const items = query.data?.items ?? []
  const summary = query.data?.summary
  const total = query.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / 30))
  // 概览数字来自服务端状态汇总，不在前端根据当前分页数据自行推算。
  const summaryCards = useMemo(
    () => [
      ['执行中', summary?.running ?? 0, 'text-[var(--factory-accent)]'],
      [
        '等待确认',
        summary?.waiting_confirmation ?? 0,
        'text-[var(--factory-warning)]',
      ],
      ['失败/阻断', (summary?.failed ?? 0) + (summary?.blocked ?? 0), 'text-[var(--factory-coral)]'],
      ['已完成', summary?.succeeded ?? 0, 'text-[var(--factory-success)]'],
    ],
    [summary],
  )

  // 外部结果链接新开页面，内部结果进入对应工作台继续处理。
  const openItem = (item: TaskCenterItem) => {
    if (/^https?:\/\//.test(item.href)) {
      window.open(item.href, '_blank', 'noopener,noreferrer')
      return
    }
    navigate(item.href)
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6" data-task-center="true">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="page-title">任务中心</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
            图片、视频、Listing、合规、批量任务、发布和 Agent 执行统一在这里查看。
          </p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-label="刷新任务中心"
          title="刷新任务中心"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw className={`h-4 w-4 ${query.isFetching ? 'animate-spin' : ''}`} />
        </Button>
      </header>

      {/* 单个来源失败时保留其他来源，并明确展示降级原因。 */}
      {query.data?.partial_errors?.length ? (
        <div className="border border-[color:rgba(217,139,112,0.3)] bg-[color:rgba(217,139,112,0.08)] px-4 py-3 text-xs leading-5 text-[var(--factory-coral)]">
          {query.data.partial_errors.join('；')}
        </div>
      ) : null}

      {/* 从商品 360 传入的 product_id 作为可清除筛选，不在前端猜任务归属。 */}
      {productId ? (
        <div className="flex items-center justify-between gap-3 border border-border bg-[var(--factory-panel)] px-4 py-2.5 text-xs">
          <span className="text-muted-foreground">当前只显示指定商品的任务</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate('/app/task-center')}
          >
            清除商品筛选
          </Button>
        </div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-4" aria-label="任务概览">
        {summaryCards.map(([label, value, tone]) => (
          <div
            key={String(label)}
            className="border border-border bg-[var(--factory-panel)] p-4"
          >
            <p className="text-[11px] text-muted-foreground">{label}</p>
            <p className={`mt-2 text-2xl font-semibold ${tone}`}>{value}</p>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3 border-y border-border py-4 sm:flex-row sm:items-center">
        {/* 状态筛选使用统一枚举，切换时回到第一页避免页码错位。 */}
        <div className="flex flex-wrap gap-1 overflow-x-auto" role="tablist" aria-label="任务状态筛选">
          {TASK_CENTER_STATUS_OPTIONS.map((option) => (
            <button
              key={option.value || 'all'}
              type="button"
              role="tab"
              aria-selected={status === option.value}
              onClick={() => {
                setStatus(option.value)
                setPage(1)
              }}
              className={`min-h-9 whitespace-nowrap border px-3 text-xs transition-colors ${
                status === option.value
                  ? 'border-[var(--factory-accent)] bg-[var(--factory-accent)]/10 font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <select
          aria-label="任务来源筛选"
          value={sourceType}
          onChange={(event) => {
            setSourceType(event.target.value)
            setPage(1)
          }}
          className="h-9 w-full border border-border bg-background px-3 text-xs outline-none focus:ring-2 focus:ring-ring sm:ml-auto sm:w-40"
        >
          <option value="">全部来源</option>
          {TASK_CENTER_SOURCE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </section>

      {/* 加载失败与真实空数据分开呈现，不能把接口错误伪装成暂无任务。 */}
      {query.isLoading && !query.data ? (
        <div className="flex items-center justify-center border border-border py-20">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--factory-accent)]" />
        </div>
      ) : query.isError && !query.data ? (
        <div className="border border-border bg-[var(--factory-panel)] p-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 text-[var(--factory-coral)]" />
            <div>
              <h2 className="text-sm font-semibold">任务中心暂时无法同步</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                当前不会把接口失败显示成“暂无任务”。
              </p>
              <Button
                className="mt-4"
                size="sm"
                variant="outline"
                onClick={() => void query.refetch()}
              >
                重新加载
              </Button>
            </div>
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="border border-border bg-[var(--factory-panel)] py-16 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-muted-foreground/50" />
          <p className="mt-3 text-sm font-medium">当前筛选条件下没有任务</p>
          <p className="mt-1 text-xs text-muted-foreground">
            可以清除筛选项查看当前工作区的全部任务。
          </p>
        </div>
      ) : (
        <section className="border border-border bg-[var(--factory-panel)]">
          {items.map((item) => (
            <article
              key={`${item.source_type}-${item.id}`}
              className="grid gap-3 border-b border-border px-5 py-4 last:border-b-0 sm:grid-cols-[28px_minmax(0,1fr)_auto] sm:items-start"
            >
              <span className="mt-0.5 flex h-7 w-7 items-center justify-center border border-border bg-background">
                <StatusIcon status={item.status} />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[11px]">
                    {taskCenterSourceLabel(item.source_type)}
                  </Badge>
                  <Badge
                    variant={taskCenterStatusVariant(item.status)}
                    className="text-[11px]"
                  >
                    {taskCenterStatusLabel(item.status)}
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">
                    {formatTaskCenterTime(item.updated_at)}
                  </span>
                </div>
                <h2 className="mt-2 text-sm font-medium text-foreground">
                  {item.title}
                </h2>
                {item.product_title ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    关联商品：{item.product_title}
                  </p>
                ) : null}
                {item.progress != null ? (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    进度 {item.progress}%
                  </p>
                ) : null}
                {item.failure_reason ? (
                  <p className="mt-2 border-l-2 border-[var(--factory-coral)] pl-2 text-xs leading-5 text-[var(--factory-coral)]">
                    {item.failure_reason}
                  </p>
                ) : null}
                {retryMutation.isError ? (
                  <p className="mt-2 text-xs text-destructive">
                    {toErrorMessage(retryMutation.error, '重试失败，请稍后再试')}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2 sm:justify-end">
                {/* 只有后端明确标记可重试的任务显示重试，其余进入原工作台。 */}
                {item.retryable ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={retryMutation.isPending}
                    onClick={() => retryMutation.mutate(item)}
                  >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    {retryMutation.isPending ? '重试中' : '重试'}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant={item.retryable ? 'ghost' : 'outline'}
                  onClick={() => openItem(item)}
                >
                  {item.retryable ? '去处理' : '查看结果'}
                </Button>
              </div>
            </article>
          ))}
          {totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-muted-foreground">
              <span>
                第 {page} / {totalPages} 页 · 共 {total} 项
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                >
                  上一页
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                >
                  下一页
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      )}
    </div>
  )
}
