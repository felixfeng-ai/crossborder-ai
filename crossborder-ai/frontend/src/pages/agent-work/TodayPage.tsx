import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Loader2,
  Lightbulb,
  Megaphone,
  PackagePlus,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CrossSurfaceComposer } from '@/components/agent-work/CrossSurfaceComposer'
import { ManualTodoDialog } from '@/components/agent-work/ManualTodoDialog'
import { ManualTodoSection } from '@/components/agent-work/ManualTodoSection'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import { AssistantMark } from '@/components/brand/AssistantMark'
import { useWorkspaceContextStore } from '@/features/workspace-context/workspace-context-store'
import {
  createOperationIdempotencyKey,
  useAnalyzeManualTodoMutation,
  useCancelManualTodoMutation,
  useCompleteManualTodoMutation,
  useCreateManualTodoMutation,
  useDailyPlanQuery,
  useManualTodosQuery,
  useReopenManualTodoMutation,
  useTimelineQuery,
  useUpdateManualTodoMutation,
} from '@/features/agent-work/queries'
import {
  workItemNeedsAttention,
  workItemStatusMeta,
} from '@/features/agent-work/work-item'
import type {
  DailyPlanItem,
  JourneyNextAction,
  ManualTodoCreateInput,
  ManualTodoSummary,
  TimelineItem,
} from '@/features/agent-work/types'
import { toErrorMessage } from '@/utils/errorMessage'

const PLAN_CATEGORY_LABELS: Record<string, string> = {
  decision: '待决定',
  auto: '自动执行',
  monitor: '需关注',
  carryover: '结转',
}

const ACTION_KIND_LABELS: Record<string, string> = {
  decision: '需要你决定',
  agent: 'Agent 可继续',
  wait: '等待任务完成',
  monitor: '持续观察',
}

// 空工作区必须给出可执行的起点，不能只显示“暂无事项”让用户无处下手。
const EMPTY_START_ACTIONS = [
  {
    id: 'import-product',
    label: '导入商品',
    description: '粘贴 1688 链接或录入自有货源',
    href: '/app/products',
    icon: PackagePlus,
  },
  {
    id: 'validate-idea',
    label: '验证一个想法',
    description: '用低成本实验检查需求和卖点',
    href: '/app/validation',
    icon: Lightbulb,
  },
  {
    id: 'inspect-main-image',
    label: '检查主图',
    description: '查看商品主图、白底图和平台尺寸',
    href: '/app/images',
    icon: ImageIcon,
  },
  {
    id: 'review-recent-activity',
    label: '分析最近活动',
    description: '查看最近营销活动和效果数据',
    href: '/app/marketing',
    icon: Megaphone,
  },
] as const

function categoryTone(category: string) {
  if (category === 'decision') return 'warning' as const
  if (category === 'monitor') return 'destructive' as const
  if (category === 'auto') return 'success' as const
  return 'secondary' as const
}

function greetingForHour(hour: number): string {
  if (hour < 6) return '夜深了'
  if (hour < 12) return '早上好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

function formatToday(): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date())
}

function PlanRow({
  item,
  onOpen,
}: {
  item: DailyPlanItem
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group grid w-full gap-3 border-b border-border py-4 text-left transition-colors last:border-b-0 hover:bg-accent/45 sm:grid-cols-[92px_minmax(0,1fr)_auto] sm:items-start"
    >
      <Badge
        variant={categoryTone(item.category)}
        className="w-fit text-[11px]"
      >
        {PLAN_CATEGORY_LABELS[item.category] ?? item.category}
      </Badge>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">
          {item.title}
        </span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
          {item.reason}
        </span>
        {item.expected_action && (
          <span className="mt-1.5 block text-[11px] text-[var(--factory-accent)]">
            {item.expected_action}
          </span>
        )}
      </span>
      <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
        {item.status}
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </span>
    </button>
  )
}

function TimelineRow({
  item,
  onOpen,
}: {
  item: TimelineItem
  onOpen: () => void
}) {
  const status = workItemStatusMeta(item.status)
  const needsAttention = workItemNeedsAttention(item)

  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid w-full gap-3 border-b border-border py-4 text-left last:border-b-0 hover:bg-accent/45 sm:grid-cols-[28px_minmax(0,1fr)_auto]"
    >
      <span className="mt-0.5 flex h-6 w-6 items-center justify-center border border-border bg-background">
        {status.tone === 'success' ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--factory-success)]" />
        ) : needsAttention ? (
          <AlertCircle className="h-3.5 w-3.5 text-[var(--factory-coral)]" />
        ) : (
          <Clock3 className="h-3.5 w-3.5 text-muted-foreground" />
        )}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{item.title}</span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
          {item.summary}
        </span>
      </span>
      <Badge
        variant={
          status.tone === 'success'
            ? 'success'
            : status.tone === 'danger'
              ? 'destructive'
              : status.tone === 'warning'
                ? 'warning'
                : 'outline'
        }
        className="h-fit w-fit text-[11px]"
      >
        {status.label}
      </Badge>
    </button>
  )
}

function SyncNotice({
  onRetry,
  retrying,
}: {
  onRetry: () => void
  retrying: boolean
}) {
  return (
    <div
      role="status"
      className="flex flex-col gap-3 border border-[color:rgba(217,139,112,0.32)] bg-[color:rgba(217,139,112,0.08)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex items-start gap-2 text-xs leading-5 text-[var(--factory-coral)]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        部分今日数据暂时未同步，页面会保留最近一次成功结果。
      </p>
      <Button
        size="sm"
        variant="ghost"
        className="w-fit text-[var(--factory-coral)]"
        onClick={onRetry}
      >
        <RefreshCw
          className={`mr-2 h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`}
        />
        重试同步
      </Button>
    </div>
  )
}

function UnavailableBlock({
  title,
  onRetry,
}: {
  title: string
  onRetry: () => void
}) {
  return (
    <div className="px-5 py-8">
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        当前没有把它显示成空数据，已有任务不会因这次同步失败被删除。
      </p>
      <Button
        size="sm"
        variant="outline"
        className="mt-4"
        onClick={onRetry}
      >
        <RefreshCw className="mr-2 h-3.5 w-3.5" />
        重新加载
      </Button>
    </div>
  )
}

function NextActionSuggestion({
  action,
  onOpen,
}: {
  action: JourneyNextAction
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-start justify-between gap-4 border-b border-border px-5 py-3 text-left last:border-b-0 hover:bg-accent/40"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium">{action.title}</span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
          {action.product_title ? `${action.product_title} · ` : ''}
          {action.reason}
        </span>
        {action.decision_prompt && (
          <span className="mt-1 block text-[11px] leading-5 text-foreground">
            需要你决定：{action.decision_prompt}
          </span>
        )}
      </span>
      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
    </button>
  )
}

function EmptyStartState({
  onOpen,
}: {
  onOpen: (href: string) => void
}) {
  return (
    <section className="border-y border-border py-10" aria-label="今日起点">
      <div className="text-center">
        <ShieldCheck className="mx-auto h-8 w-8 text-[var(--factory-success)]" />
        <p className="mt-3 text-sm font-medium">今天暂时没有待处理工作</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          从下面选择一个起点开始，系统会把每一步保存在同一任务上下文里。
        </p>
      </div>
      <div className="mx-auto mt-6 grid max-w-4xl gap-3 px-4 sm:grid-cols-2">
        {EMPTY_START_ACTIONS.map((action) => {
          const Icon = action.icon
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => onOpen(action.href)}
              className="group flex min-h-[78px] items-start gap-3 border border-border bg-[var(--factory-panel)] p-4 text-left transition-colors hover:border-[var(--factory-accent)]"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-border bg-background text-[var(--factory-accent)]">
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">
                  {action.label}
                </span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  {action.description}
                </span>
              </span>
              <ArrowRight className="ml-auto mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </button>
          )
        })}
      </div>
    </section>
  )
}

export default function TodayPage() {
  const navigate = useNavigate()
  const workspaceId = useWorkspaceContextStore(
    (state) => state.activeWorkspaceId,
  )
  const workspaceDisplayName = useWorkspaceContextStore(
    (state) => state.displayName,
  )
  const activeWorkspace = useWorkspaceContextStore((state) =>
    state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId),
  )
  const plan = useDailyPlanQuery(workspaceId)
  const timeline = useTimelineQuery(workspaceId)
  const upcomingTodos = useManualTodosQuery(workspaceId, 'upcoming')
  const createTodoMutation = useCreateManualTodoMutation(workspaceId)
  const updateTodoMutation = useUpdateManualTodoMutation(workspaceId)
  const completeTodoMutation = useCompleteManualTodoMutation(workspaceId)
  const reopenTodoMutation = useReopenManualTodoMutation(workspaceId)
  const cancelTodoMutation = useCancelManualTodoMutation(workspaceId)
  const analyzeTodoMutation = useAnalyzeManualTodoMutation(workspaceId)
  const [todoDialogOpen, setTodoDialogOpen] = useState(false)
  const [editingTodo, setEditingTodo] = useState<ManualTodoSummary | null>(null)
  const [todoError, setTodoError] = useState('')
  const [manualActionError, setManualActionError] = useState('')
  const [showUpcoming, setShowUpcoming] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ManualTodoSummary | null>(null)
  const createKey = useRef('')
  const planItems = plan.data?.items ?? []
  const manualItems = plan.data?.manual_items ?? []
  const upcomingItems = upcomingTodos.data?.items ?? []
  const upcomingCount = upcomingTodos.data?.upcoming_count ?? 0
  const rawNextActions = plan.data?.next_actions ?? []
  // product.create_first 只是空工作区的起点提示，不能伪装成已有商品的经营动作。
  const nextActions = rawNextActions.filter(
    (action) => action.id !== 'product.create_first',
  )
  // 最佳动作卡片把结果、风险和用户决策并排展示，避免只给一个模糊按钮。
  const bestNextAction = nextActions[0]
  const secondaryNextActions = nextActions.slice(1, 3)
  const timelineItems = timeline.data?.items ?? []
  const planUnavailable = Boolean(plan.error && !plan.data)
  const timelineUnavailable = Boolean(timeline.error && !timeline.data)
  const hasSyncError = Boolean(plan.error || timeline.error)
  const planPending = Boolean(!plan.data && plan.isLoading)
  const timelinePending = Boolean(!timeline.data && timeline.isLoading)
  const loading = planPending || timelinePending
  const retrying = plan.isFetching || timeline.isFetching
  const allEmpty =
    !loading &&
    !planUnavailable &&
    !timelineUnavailable &&
    planItems.length === 0 &&
    nextActions.length === 0 &&
    timelineItems.length === 0
  const metrics = [
    ['待你决定', plan.data?.decision_count],
    ['Agent 执行', plan.data?.auto_count],
    ['需要关注', plan.data?.monitor_count],
    ['昨日结转', plan.data?.carryover_count],
  ] as const
  const metricTotal = metrics.reduce(
    (sum, [, value]) => sum + Number(value ?? 0),
    0,
  )
  const leadPlan = planItems[0]
  const leadTimeline = timelineItems[0]
  const greeting = greetingForHour(new Date().getHours())
  const refresh = () => {
    void Promise.allSettled([plan.refetch(), timeline.refetch()])
  }

  const openCreateTodo = () => {
    setEditingTodo(null)
    setTodoError('')
    createKey.current = ''
    setTodoDialogOpen(true)
  }

  const openEditTodo = (todo: ManualTodoSummary) => {
    setEditingTodo(todo)
    setTodoError('')
    setTodoDialogOpen(true)
  }

  const submitTodo = async (input: ManualTodoCreateInput) => {
    if (!workspaceId) return
    setTodoError('')
    try {
      if (editingTodo) {
        const updated = await updateTodoMutation.mutateAsync({
          workItemId: editingTodo.id,
          payload: {
            ...input,
            expected_version: editingTodo.version,
          },
        })
        setEditingTodo(updated)
        setTodoDialogOpen(false)
      } else {
        if (!createKey.current) {
          createKey.current = createOperationIdempotencyKey()
        }
        const created = await createTodoMutation.mutateAsync({
          payload: input,
          idempotencyKey: createKey.current,
        })
        createKey.current = ''
        setTodoDialogOpen(false)
        // 待办先成功保存，再异步补充 AI 建议，模型失败不影响记录。
        void analyzeTodoMutation.mutateAsync(created.id).catch(() => undefined)
      }
    } catch (reason) {
      setTodoError(toErrorMessage(reason, '待办保存失败，请稍后重试'))
    }
  }

  const applyTodoAnalysis = async () => {
    if (!editingTodo || !editingTodo.analysis.suggested_priority) return
    try {
      const updated = await updateTodoMutation.mutateAsync({
        workItemId: editingTodo.id,
        payload: {
          expected_version: editingTodo.version,
          priority: editingTodo.analysis.suggested_priority,
          ...(editingTodo.analysis.related_product_id
            ? { product_id: editingTodo.analysis.related_product_id }
            : {}),
          ...(editingTodo.analysis.related_campaign_id
            ? { campaign_id: editingTodo.analysis.related_campaign_id }
            : {}),
        },
      })
      setEditingTodo(updated)
    } catch (reason) {
      setTodoError(toErrorMessage(reason, '建议暂时无法采用'))
    }
  }

  const analyzeEditingTodo = async () => {
    if (!editingTodo) return
    try {
      const updated = await analyzeTodoMutation.mutateAsync(editingTodo.id)
      setEditingTodo(updated)
    } catch (reason) {
      setTodoError(toErrorMessage(reason, '智能分析暂时不可用'))
    }
  }

  const completeTodo = async (todo: ManualTodoSummary) => {
    setManualActionError('')
    try {
      await completeTodoMutation.mutateAsync({
        workItemId: todo.id,
        expectedVersion: todo.version,
      })
    } catch (reason) {
      setManualActionError(toErrorMessage(reason, '待办状态没有更新，请刷新后重试'))
    }
  }

  const reopenTodo = async (todo: ManualTodoSummary) => {
    setManualActionError('')
    try {
      await reopenTodoMutation.mutateAsync({
        workItemId: todo.id,
        expectedVersion: todo.version,
      })
    } catch (reason) {
      setManualActionError(toErrorMessage(reason, '待办状态没有更新，请刷新后重试'))
    }
  }

  const confirmDeleteTodo = async () => {
    if (!deleteTarget) return
    try {
      await cancelTodoMutation.mutateAsync({
        workItemId: deleteTarget.id,
        expectedVersion: deleteTarget.version,
      })
      setDeleteTarget(null)
    } catch (reason) {
      setDeleteTarget(null)
      setManualActionError(toErrorMessage(reason, '待办删除失败，请稍后重试'))
    }
  }

  const pendingTodoIds = new Set<string>()
  for (const mutation of [
    completeTodoMutation,
    reopenTodoMutation,
    analyzeTodoMutation,
  ]) {
    const workItemId = (mutation.variables as { workItemId?: string } | undefined)
      ?.workItemId
    if (mutation.isPending && workItemId) pendingTodoIds.add(workItemId)
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6" data-agent-today="true">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4 text-[var(--factory-accent)]" />
              {formatToday()}
            </span>
            <span>{activeWorkspace?.name ?? '当前工作区'}</span>
          </div>
          <h1 className="page-title mt-3">
            {greeting}，{workspaceDisplayName || '老板'}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
            {plan.data?.overview ||
              (planUnavailable
                ? '今日计划暂时未同步，最近工作流仍会继续显示。'
                : '小 Veya 会先处理明确工作，需要你判断的事情会留在这里。')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={openCreateTodo}>
            <Plus className="mr-2 h-4 w-4" />
            添加待办
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="刷新今日工作"
            title="刷新今日工作"
            onClick={refresh}
          >
            <RefreshCw
              className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`}
            />
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate('/app/agent')}
          >
            <AssistantMark className="mr-2 h-4 w-4" />
            完整对话
          </Button>
        </div>
      </header>

      {hasSyncError && (
        <SyncNotice onRetry={refresh} retrying={retrying} />
      )}
      {manualActionError && (
        <p
          role="alert"
          className="border border-destructive/30 bg-destructive/8 px-4 py-3 text-xs text-destructive"
        >
          {manualActionError}
        </p>
      )}

      {metricTotal > 0 && (
            <section
              className="flex flex-wrap items-center gap-x-8 gap-y-3 border-y border-border py-3"
              aria-label="今日工作概览"
            >
              {metrics.map(([label, value]) => (
                <span
                  key={label}
                  className="inline-flex items-baseline gap-2 text-xs text-muted-foreground"
                >
                  <span className="metric-number text-lg font-semibold text-foreground">
                    {value ?? '—'}
                  </span>
                  {label}
                </span>
              ))}
            </section>
          )}

          {bestNextAction ? (
            <button
              type="button"
              onClick={() => navigate(bestNextAction.href)}
              data-next-best-action="true"
              className="group grid w-full gap-5 border border-[color:rgba(216,181,109,0.32)] bg-[var(--factory-side)] p-5 text-left transition-colors hover:border-[var(--factory-accent)] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:p-6"
            >
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--factory-accent)]">
                  <Sparkles className="h-4 w-4" />
                  下一步最佳动作
                  <Badge variant="outline" className="h-5 text-[11px]">
                    {ACTION_KIND_LABELS[bestNextAction.kind] || bestNextAction.kind}
                  </Badge>
                </span>
                <span className="mt-3 block text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
                  {bestNextAction.title}
                </span>
                <span className="mt-3 block max-w-3xl text-sm leading-6 text-muted-foreground">
                  {bestNextAction.reason}
                </span>
                {(bestNextAction.expected_outcome ||
                  bestNextAction.risk_note) && (
                  <span className="mt-4 grid gap-3 text-left sm:grid-cols-2">
                    {bestNextAction.expected_outcome && (
                      <span className="border border-border bg-background/60 p-3">
                        <span className="block text-[11px] font-medium text-[var(--factory-accent)]">
                          预计结果
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-foreground">
                          {bestNextAction.expected_outcome}
                        </span>
                      </span>
                    )}
                    {bestNextAction.risk_note && (
                      <span className="border border-border bg-background/60 p-3">
                        <span className="block text-[11px] font-medium text-[var(--factory-coral)]">
                          风险提示
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-foreground">
                          {bestNextAction.risk_note}
                        </span>
                      </span>
                    )}
                  </span>
                )}
                {bestNextAction.decision_prompt && (
                  <span className="mt-3 block border-l-2 border-[var(--factory-accent)] pl-3 text-xs leading-5 text-foreground">
                    需要你决定：{bestNextAction.decision_prompt}
                  </span>
                )}
                {bestNextAction.product_title && (
                  <span className="mt-3 block text-xs font-medium text-foreground">
                    关联商品：{bestNextAction.product_title}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-3 text-sm font-medium text-foreground">
                {bestNextAction.estimated_credits != null
                  ? `预计 ${bestNextAction.estimated_credits} 积分`
                  : '继续处理'}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
            </button>
          ) : leadPlan ? (
            <button
              type="button"
              onClick={() => navigate(`/app/tasks/${leadPlan.work_item_id}`)}
              className="group grid w-full gap-5 border border-[color:rgba(216,181,109,0.32)] bg-[var(--factory-side)] p-5 text-left transition-colors hover:border-[var(--factory-accent)] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:p-6"
            >
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-xs text-[var(--factory-accent)]">
                  <Sparkles className="h-4 w-4" />
                  今天最重要
                </span>
                <span className="mt-3 block text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
                  {leadPlan.title}
                </span>
                <span className="mt-3 block max-w-3xl text-sm leading-6 text-muted-foreground">
                  {leadPlan.reason}
                </span>
              </span>
              <span className="flex items-center gap-3 text-sm font-medium text-foreground">
                处理这件事
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
            </button>
          ) : leadTimeline && !timelineUnavailable ? (
            <button
              type="button"
              onClick={() => navigate(`/app/tasks/${leadTimeline.id}`)}
              className="group flex w-full items-center justify-between gap-4 border border-border bg-[var(--factory-panel)] px-5 py-4 text-left hover:border-[var(--factory-accent)]"
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium">
                  {leadTimeline.title}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {leadTimeline.summary}
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1" />
            </button>
          ) : null}

          {secondaryNextActions.length > 0 && (
            <section className="border border-border bg-[var(--factory-panel)]">
              <header className="border-b border-border px-5 py-3">
                <h2 className="text-sm font-medium">其他推荐动作</h2>
              </header>
              {secondaryNextActions.map((action) => (
                <NextActionSuggestion
                  key={`${action.product_id || 'workspace'}-${action.id}`}
                  action={action}
                  onOpen={() => navigate(action.href)}
                />
              ))}
            </section>
          )}

          {workspaceId && <CrossSurfaceComposer workspaceId={workspaceId} />}

          {!loading &&
            !planUnavailable &&
            (manualItems.length > 0 || upcomingCount > 0 || showUpcoming) && (
              <ManualTodoSection
                items={manualItems}
                upcomingItems={upcomingItems}
                upcomingCount={upcomingCount}
                showUpcoming={showUpcoming}
                upcomingLoading={upcomingTodos.isLoading}
                pendingIds={pendingTodoIds}
                onCreate={openCreateTodo}
                onToggleUpcoming={() => setShowUpcoming((value) => !value)}
                onEdit={openEditTodo}
                onComplete={(todo) => void completeTodo(todo)}
                onReopen={(todo) => void reopenTodo(todo)}
                onDelete={setDeleteTarget}
              />
            )}

          {loading ? (
            <section className="border-y border-border py-10 text-center">
              <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--factory-accent)]" />
              <p className="mt-3 text-sm font-medium">正在同步今天的工作</p>
              <p className="mt-1 text-xs text-muted-foreground">
                输入区已经可以使用，不需要等待列表加载完成。
              </p>
            </section>
          ) : allEmpty ? (
            <EmptyStartState onOpen={(href) => navigate(href)} />
          ) : (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1.08fr)_minmax(360px,0.92fr)]">
              <section className="border border-border bg-[var(--factory-panel)]">
                <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
                  <div>
                    <h2 className="section-title">今天的计划</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      需要你决定的工作排在自动执行和巡检之前。
                    </p>
                  </div>
                  <Badge variant="outline">{planItems.length} 项</Badge>
                </header>
                {planUnavailable ? (
                  <UnavailableBlock
                    title="今日计划暂时无法同步"
                    onRetry={() => void plan.refetch()}
                  />
                ) : (
                  <div className="px-5">
                    {planItems.length ? (
                      planItems.map((item) => (
                        <PlanRow
                          key={item.id}
                          item={item}
                          onOpen={() =>
                            navigate(`/app/tasks/${item.work_item_id}`)
                          }
                        />
                      ))
                    ) : (
                      <div className="py-10 text-center text-xs text-muted-foreground">
                        暂无需要你决定的计划
                      </div>
                    )}
                  </div>
                )}
              </section>

              <section className="border border-border bg-[var(--factory-panel)]">
                <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
                  <div>
                    <h2 className="section-title">最近工作流</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      执行、失败和等待确认的状态会与 App 保持一致。
                    </p>
                  </div>
                  <Badge variant="outline">{timelineItems.length} 项</Badge>
                </header>
                {timelineUnavailable ? (
                  <UnavailableBlock
                    title="工作流暂时无法同步"
                    onRetry={() => void timeline.refetch()}
                  />
                ) : (
                  <div className="px-5">
                    {timelineItems.length ? (
                      timelineItems
                        .slice(0, 12)
                        .map((item) => (
                          <TimelineRow
                            key={item.id}
                            item={item}
                            onOpen={() => navigate(`/app/tasks/${item.id}`)}
                          />
                        ))
                    ) : (
                      <div className="py-10 text-center text-xs text-muted-foreground">
                        今天还没有工作记录
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}
      <ManualTodoDialog
        open={todoDialogOpen}
        onOpenChange={(nextOpen) => {
          setTodoDialogOpen(nextOpen)
          if (!nextOpen) {
            setEditingTodo(null)
            setTodoError('')
          }
        }}
        todo={editingTodo}
        pending={createTodoMutation.isPending || updateTodoMutation.isPending}
        analysisPending={analyzeTodoMutation.isPending}
        error={todoError}
        onSubmit={submitTodo}
        onAnalyze={analyzeEditingTodo}
        onApplyAnalysis={applyTodoAnalysis}
        onOpenAgent={(prompt) => {
          setTodoDialogOpen(false)
          navigate(`/app/agent?prompt=${encodeURIComponent(prompt)}`)
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除这条待办？"
        description="删除后不会再出现在今日工作，历史操作仍保留审计记录。"
        confirmLabel="删除待办"
        pending={cancelTodoMutation.isPending}
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDeleteTodo()}
      />
    </div>
  )
}
