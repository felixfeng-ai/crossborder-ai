import type {
  ManualTodoAnalysis,
  ManualTodoPriority,
  ManualTodoSummary,
  WorkItemDetail,
} from '@/features/agent-work/types'

const PRIORITY_LABELS: Record<ManualTodoPriority, string> = {
  normal: '普通',
  attention: '需要关注',
  urgent: '紧急',
}

const CATEGORY_LABELS: Record<string, string> = {
  supplier: '供应商与打样',
  inventory: '库存与补货',
  order: '订单与履约',
  marketing: '营销与投放',
  compliance: '合规与资料',
  product: '商品与上架',
  other: '其他工作',
}

export function manualTodoPriorityLabel(priority?: string | null): string {
  return PRIORITY_LABELS[priority as ManualTodoPriority] || '普通'
}

export function manualTodoCategoryLabel(category?: string | null): string {
  return CATEGORY_LABELS[category || ''] || '其他工作'
}

export function manualTodoAnalysisProviderLabel(
  analysis?: ManualTodoAnalysis | null,
): string {
  if (analysis?.provider === 'deepseek') return '小 Veya 分析'
  return '规则建议'
}

function workspaceDateKey(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value)
  const byType = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  )
  return `${byType.year}-${byType.month}-${byType.day}`
}

function dueDateLabel(dueDate?: string | null): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate || '')
  if (!match) return ''
  return `${Number(match[2])}月${Number(match[3])}日`
}

/** 把手动待办日期转换成今日工作里可快速扫读的中文时间。 */
export function manualTodoDueLabel(
  todo: Pick<
    ManualTodoSummary,
    | 'status'
    | 'is_overdue'
    | 'due_date'
    | 'due_time'
    | 'due_precision'
    | 'timezone'
  >,
  now = new Date(),
): string {
  if (todo.status === 'succeeded') return '已完成'
  if (todo.status === 'cancelled') return '已删除'
  if (!todo.due_date) return '未安排'
  if (todo.is_overdue) return '已逾期'
  const today = workspaceDateKey(now, todo.timezone || 'Asia/Shanghai')
  const day =
    todo.due_date === today ? '今天' : dueDateLabel(todo.due_date)
  if (todo.due_precision === 'datetime' && todo.due_time) {
    return `${day} ${todo.due_time}`
  }
  return day
}

/**
 * 从 WorkItem 详情恢复手动待办扩展信息，供直接打开任务详情时使用。
 * result_json 是持久快照，非手动待办返回 null。
 */
export function manualTodoFromWorkItem(
  item: WorkItemDetail,
): {
  notes: string
  dueDate: string | null
  dueTime: string | null
  duePrecision: 'date' | 'datetime' | null
  timezone: string
  analysis: ManualTodoAnalysis | null
} | null {
  if (item.kind !== 'manual_todo') return null
  const result = item.result as Record<string, unknown> | null
  const raw = result?.manual_todo
  if (!raw || typeof raw !== 'object') {
    return {
      notes: item.summary || '',
      dueDate: null,
      dueTime: null,
      duePrecision: null,
      timezone: 'Asia/Shanghai',
      analysis: null,
    }
  }
  const meta = raw as Record<string, unknown>
  const analysis =
    meta.analysis && typeof meta.analysis === 'object'
      ? (meta.analysis as ManualTodoAnalysis)
      : null
  const duePrecision =
    meta.due_precision === 'datetime' || meta.due_precision === 'date'
      ? meta.due_precision
      : null
  return {
    notes: typeof meta.notes === 'string' ? meta.notes : item.summary || '',
    dueDate: typeof meta.due_date === 'string' ? meta.due_date : null,
    dueTime: typeof meta.due_time === 'string' ? meta.due_time : null,
    duePrecision,
    timezone:
      typeof meta.timezone === 'string' ? meta.timezone : 'Asia/Shanghai',
    analysis,
  }
}
