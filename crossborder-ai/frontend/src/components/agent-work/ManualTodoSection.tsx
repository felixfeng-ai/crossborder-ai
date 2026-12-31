import {
  CalendarClock,
  Check,
  ChevronDown,
  Circle,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { ManualTodoSummary } from '@/features/agent-work/types'
import {
  manualTodoCategoryLabel,
  manualTodoDueLabel,
  manualTodoPriorityLabel,
} from '@/lib/agent/manualTodos'

type Props = {
  items: ManualTodoSummary[]
  upcomingItems: ManualTodoSummary[]
  upcomingCount: number
  showUpcoming: boolean
  upcomingLoading: boolean
  pendingIds?: Set<string>
  onCreate: () => void
  onToggleUpcoming: () => void
  onEdit: (todo: ManualTodoSummary) => void
  onComplete: (todo: ManualTodoSummary) => void
  onReopen: (todo: ManualTodoSummary) => void
  onDelete: (todo: ManualTodoSummary) => void
}

function priorityVariant(priority: ManualTodoSummary['priority']) {
  if (priority === 'urgent') return 'destructive' as const
  if (priority === 'attention') return 'warning' as const
  return 'outline' as const
}

function ManualTodoRow({
  todo,
  pending,
  onEdit,
  onComplete,
  onReopen,
  onDelete,
}: {
  todo: ManualTodoSummary
  pending: boolean
  onEdit: (todo: ManualTodoSummary) => void
  onComplete: (todo: ManualTodoSummary) => void
  onReopen: (todo: ManualTodoSummary) => void
  onDelete: (todo: ManualTodoSummary) => void
}) {
  const completed = todo.status === 'succeeded'
  const analysisReady = todo.analysis?.status === 'completed'
  return (
    <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-start gap-3 border-b border-border py-4 last:border-b-0">
      <button
        type="button"
        aria-label={completed ? `重新打开${todo.title}` : `完成${todo.title}`}
        disabled={pending}
        onClick={() => (completed ? onReopen(todo) : onComplete(todo))}
        className="mt-0.5 flex h-8 w-8 items-center justify-center border border-border bg-background text-muted-foreground transition-colors hover:border-foreground hover:text-foreground disabled:opacity-50"
      >
        {completed ? (
          <Check className="h-4 w-4" />
        ) : (
          <Circle className="h-4 w-4" />
        )}
      </button>

      <button
        type="button"
        onClick={() => onEdit(todo)}
        className="min-w-0 text-left"
      >
        <span className="flex flex-wrap items-center gap-2">
          <span
            className={
              completed
                ? 'text-sm font-medium text-muted-foreground line-through'
                : 'text-sm font-medium text-foreground'
            }
          >
            {todo.title}
          </span>
          {todo.is_overdue && !completed && (
            <Badge variant="destructive" className="h-5 text-[11px]">
              已逾期
            </Badge>
          )}
          <Badge
            variant={priorityVariant(todo.priority)}
            className="h-5 text-[11px]"
          >
            {manualTodoPriorityLabel(todo.priority)}
          </Badge>
        </span>
        {todo.notes && (
          <span className="mt-1 block text-xs leading-5 text-muted-foreground">
            {todo.notes}
          </span>
        )}
        {analysisReady && (
          <span className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-5 text-muted-foreground">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--factory-accent)]" />
            <span>
              {manualTodoCategoryLabel(todo.analysis.category)} ·{' '}
              {todo.analysis.summary}
            </span>
          </span>
        )}
      </button>

      <div className="flex items-center gap-1">
        <span className="hidden whitespace-nowrap text-[11px] text-muted-foreground sm:inline">
          {manualTodoDueLabel(todo)}
        </span>
        <button
          type="button"
          aria-label={`编辑${todo.title}`}
          title="编辑待办"
          onClick={() => onEdit(todo)}
          className="flex h-9 w-9 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label={`删除${todo.title}`}
          title="删除待办"
          disabled={pending}
          onClick={() => onDelete(todo)}
          className="flex h-9 w-9 items-center justify-center text-muted-foreground transition-colors hover:text-destructive disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

export function ManualTodoSection({
  items,
  upcomingItems,
  upcomingCount,
  showUpcoming,
  upcomingLoading,
  pendingIds = new Set(),
  onCreate,
  onToggleUpcoming,
  onEdit,
  onComplete,
  onReopen,
  onDelete,
}: Props) {
  return (
    <section className="border border-border bg-[var(--factory-panel)]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <h2 className="section-title">今天要做</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            你自己记录的待办与 Agent 工作分开显示。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={onCreate}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            添加待办
          </Button>
          {upcomingCount > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={onToggleUpcoming}
              aria-expanded={showUpcoming}
            >
              <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
              未来 {upcomingCount}
              <ChevronDown
                className={`ml-1 h-3.5 w-3.5 transition-transform ${
                  showUpcoming ? 'rotate-180' : ''
                }`}
              />
            </Button>
          )}
        </div>
      </header>

      <div className="px-5">
        {items.length > 0 ? (
          items.map((todo) => (
            <ManualTodoRow
              key={todo.id}
              todo={todo}
              pending={pendingIds.has(todo.id)}
              onEdit={onEdit}
              onComplete={onComplete}
              onReopen={onReopen}
              onDelete={onDelete}
            />
          ))
        ) : (
          <div className="py-7 text-xs text-muted-foreground">
            今天没有手动待办
          </div>
        )}

        {showUpcoming && (
          <div className="border-t border-border py-4">
            <h3 className="text-xs font-medium text-muted-foreground">
              未来待办
            </h3>
            {upcomingLoading ? (
              <p className="mt-3 text-xs text-muted-foreground">
                正在读取未来安排
              </p>
            ) : upcomingItems.length > 0 ? (
              upcomingItems.map((todo) => (
                <ManualTodoRow
                  key={todo.id}
                  todo={todo}
                  pending={pendingIds.has(todo.id)}
                  onEdit={onEdit}
                  onComplete={onComplete}
                  onReopen={onReopen}
                  onDelete={onDelete}
                />
              ))
            ) : (
              <p className="mt-3 text-xs text-muted-foreground">
                还没有未来安排
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
