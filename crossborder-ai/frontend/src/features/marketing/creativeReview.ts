/** 营销素材再生成前复盘的稳定数据契约与展示规则。 */

export type CreativeReviewDecisionType =
  | 'creative_continue'
  | 'creative_rework'
  | 'creative_next_test'

export type CreativeReviewStatus = 'pending' | 'accepted' | 'expired'

export interface CreativeReviewMetrics {
  spend: number | null
  net_revenue: number | null
  contribution_profit: number | null
  roi: number | null
  roas: number | null
  order_count: number | null
}

export interface CreativeReviewEvidence {
  period?: {
    from: string
    to: string
  }
  creative_id?: string
  campaign_id?: string | null
  metrics?: CreativeReviewMetrics
  data_quality?: string
  overall_data_quality?: {
    status?: string
    warnings?: string[]
  }
  formula_version?: string
}

export interface CreativeReviewItem {
  id: string
  entity_type: string
  entity_id: string
  marketing_campaign_id: string | null
  decision_type: CreativeReviewDecisionType | string
  severity: string
  confidence: string
  status: CreativeReviewStatus | string
  title: string
  reason: string
  recommended_action: string
  evidence: CreativeReviewEvidence
  confirmed_at: string | null
  created_at: string
  updated_at: string
}

export interface CreativeReviewListResponse {
  total: number
  items: CreativeReviewItem[]
  period: {
    from: string
    to: string
  }
}

export interface CreativeReviewRunResult {
  created: number
  updated: number
  expired: number
}

export interface CreativeReviewAcceptResult extends CreativeReviewItem {
  work_item_id: string
  handoff_href: string
}

const DECISION_LABELS: Record<string, string> = {
  creative_continue: '继续投放',
  creative_rework: '重做素材',
  creative_next_test: '下一轮测试',
}

const STATUS_LABELS: Record<string, string> = {
  pending: '待确认',
  accepted: '已接受',
  expired: '已失效',
}

const STATUS_ORDER: Record<string, number> = {
  pending: 0,
  accepted: 1,
  expired: 2,
}

const SEVERITY_ORDER: Record<string, number> = {
  danger: 0,
  warning: 1,
  opportunity: 2,
  info: 3,
}

export function creativeReviewDecisionTypeLabel(type: string): string {
  return DECISION_LABELS[type] || '待判断'
}

export function creativeReviewStatusLabel(status: string): string {
  return STATUS_LABELS[status] || '状态待确认'
}

export function creativeReviewDecisionTone(
  type: string,
): 'success' | 'destructive' | 'warning' | 'outline' {
  if (type === 'creative_continue') return 'success'
  if (type === 'creative_rework') return 'destructive'
  if (type === 'creative_next_test') return 'warning'
  return 'outline'
}

export function creativeReviewStatusTone(
  status: string,
): 'success' | 'warning' | 'outline' {
  if (status === 'accepted') return 'success'
  if (status === 'pending') return 'warning'
  return 'outline'
}

/** 日期范围无效时直接阻断请求，避免把后端校验错误伪装成空列表。 */
export function isValidCreativeReviewRange(from: string, to: string): boolean {
  return Boolean(from && to && from <= to)
}

/**
 * 待确认建议优先展示；同级优先处理亏损项，再按生成时间倒序。
 * 保留已接受与失效记录，帮助卖家理解同一周期发生过什么。
 */
export function sortCreativeReviews(
  items: CreativeReviewItem[],
): CreativeReviewItem[] {
  return [...items].sort((left, right) => {
    const statusDiff =
      (STATUS_ORDER[left.status] ?? 99) - (STATUS_ORDER[right.status] ?? 99)
    if (statusDiff !== 0) return statusDiff

    const severityDiff =
      (SEVERITY_ORDER[left.severity] ?? 99) -
      (SEVERITY_ORDER[right.severity] ?? 99)
    if (severityDiff !== 0) return severityDiff

    return right.created_at.localeCompare(left.created_at)
  })
}
