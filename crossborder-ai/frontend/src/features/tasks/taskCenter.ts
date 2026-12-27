export type TaskCenterSource =
  | 'agent'
  | 'image'
  | 'video'
  | 'marketing_video'
  | 'batch'
  | 'listing'
  | 'compliance'
  | 'publication'
  | 'product_launch'

export type TaskCenterStatus =
  | 'queued'
  | 'running'
  | 'waiting_confirmation'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'blocked'
  | 'partial'

export interface TaskCenterItem {
  id: string
  source_type: TaskCenterSource
  source_id: string
  title: string
  product_id: string | null
  product_title: string | null
  status: TaskCenterStatus
  raw_status: string
  progress: number | null
  failure_reason: string | null
  retryable: boolean
  href: string
  created_at: string
  updated_at: string
}

export interface TaskCenterResponse {
  items: TaskCenterItem[]
  total: number
  page: number
  page_size: number
  summary: Record<TaskCenterStatus, number>
  partial_errors: string[]
}

export const TASK_CENTER_SOURCE_OPTIONS: Array<{
  value: TaskCenterSource
  label: string
}> = [
  { value: 'agent', label: 'AI 任务' },
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'marketing_video', label: '营销成片' },
  { value: 'batch', label: '批量' },
  { value: 'listing', label: 'Listing' },
  { value: 'compliance', label: '合规' },
  { value: 'publication', label: '发布' },
  { value: 'product_launch', label: '商品上架' },
]

export const TASK_CENTER_STATUS_OPTIONS: Array<{
  value: TaskCenterStatus | ''
  label: string
}> = [
  { value: '', label: '全部' },
  { value: 'queued', label: '排队中' },
  { value: 'running', label: '执行中' },
  { value: 'waiting_confirmation', label: '等待确认' },
  { value: 'failed', label: '失败' },
  { value: 'blocked', label: '已阻断' },
  { value: 'succeeded', label: '已完成' },
]

const SOURCE_LABELS: Record<TaskCenterSource, string> = {
  agent: 'AI 任务',
  image: '图片',
  video: '视频',
  marketing_video: '营销成片',
  batch: '批量',
  listing: 'Listing',
  compliance: '合规',
  publication: '发布',
  product_launch: '商品上架',
}

// 前端只负责展示统一状态，真实状态和失败原因始终来自后端聚合结果。
const STATUS_LABELS: Record<TaskCenterStatus, string> = {
  queued: '排队中',
  running: '执行中',
  waiting_confirmation: '等待确认',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
  blocked: '已阻断',
  partial: '部分完成',
}

export function taskCenterSourceLabel(source: string): string {
  return SOURCE_LABELS[source as TaskCenterSource] || source
}

export function taskCenterStatusLabel(status: string): string {
  return STATUS_LABELS[status as TaskCenterStatus] || status
}

export function taskCenterStatusVariant(
  status: string,
): 'success' | 'destructive' | 'warning' | 'outline' | 'secondary' {
  // 失败和阻断使用强提示，进行中/等待确认保持中性，不制造虚假成功感。
  if (status === 'succeeded') return 'success'
  if (status === 'failed' || status === 'blocked') return 'destructive'
  if (status === 'waiting_confirmation' || status === 'partial') {
    return 'warning'
  }
  if (status === 'running') return 'secondary'
  return 'outline'
}

export function formatTaskCenterTime(value: string): string {
  // 时间格式异常时显示“时间未知”，避免把无效时间伪装成当前时间。
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '时间未知'
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
