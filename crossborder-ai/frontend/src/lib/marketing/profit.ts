/** 营销贡献利润的稳定日期、金额和质量文案。 */

export interface ProfitDateRange {
  from: string
  to: string
}

const QUALITY_LABELS: Record<string, string> = {
  ready: '数据完整',
  complete: '数据完整',
  empty: '暂无数据',
  syncing: '正在同步',
  partial: '部分数据缺失',
  stale: '数据已过期',
  incomplete: '利润待补全',
  permission_lost: '授权已失效',
}

function isoDate(value: Date): string {
  const year = value.getFullYear()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** 默认最近 7 天，首尾都包含。 */
export function defaultProfitDateRange(now = new Date()): ProfitDateRange {
  const end = new Date(now)
  const start = new Date(now)
  start.setDate(start.getDate() - 6)
  return {
    from: isoDate(start),
    to: isoDate(end),
  }
}

/** 利润未知必须显示待补全，不能与真实零利润混淆。 */
export function formatProfitMetric(
  value: number | null | undefined,
  currency: string,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '待补全'
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

export function profitQualityLabel(status: string): string {
  return QUALITY_LABELS[status] || '状态待确认'
}
