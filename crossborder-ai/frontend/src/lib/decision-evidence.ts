export type EvidenceOrigin =
  | 'platform'
  | 'user'
  | 'model'
  | 'derived'
  | 'mixed'
  | 'unknown'

export type EvidenceConfidence = 'high' | 'medium' | 'low' | 'unknown'

export interface EvidenceSourceItem {
  label: string
  origin: EvidenceOrigin
  detail?: string | null
}

export function normalizeEvidenceConfidence(
  value?: string | null,
): EvidenceConfidence {
  const normalized = String(value || '').trim().toLowerCase()
  if (normalized === 'high' || normalized === 'medium' || normalized === 'low') {
    return normalized
  }
  return 'unknown'
}

export function evidenceOriginLabel(origin?: EvidenceOrigin | string | null): string {
  switch (origin) {
    case 'platform':
      return '平台数据'
    case 'user':
      return '用户填写'
    case 'model':
      return '模型估算'
    case 'derived':
      return '规则推导'
    case 'mixed':
      return '混合口径'
    default:
      return '来源待确认'
  }
}

export function confidenceLabel(value?: string | null): string {
  switch (normalizeEvidenceConfidence(value)) {
    case 'high':
      return '高置信度'
    case 'medium':
      return '中置信度'
    case 'low':
      return '低置信度'
    default:
      return '置信度待确认'
  }
}

export function confidenceVariant(
  value?: string | null,
): 'success' | 'warning' | 'outline' {
  switch (normalizeEvidenceConfidence(value)) {
    case 'high':
      return 'success'
    case 'low':
      return 'warning'
    default:
      return 'outline'
  }
}

export function formatEvidenceTimestamp(value?: string | null): string {
  if (!value) return '时间未记录'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '时间格式无法识别'
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed)
}
