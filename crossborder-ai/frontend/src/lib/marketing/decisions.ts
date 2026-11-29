/** 营销决策中心的稳定展示文案与格式化规则。 */

const ACTION_LABELS: Record<string, string> = {
  scale: '建议放量',
  pause: '建议暂停',
  optimize_creative: '优化创意',
  collect_more_data: '继续收集数据',
  continue: '继续观察',
}

const SEVERITY_LABELS: Record<string, string> = {
  danger: '需立即处理',
  warning: '需要关注',
  opportunity: '增长机会',
  info: '一般信息',
}

const HEALTH_LABELS: Record<string, string> = {
  healthy: '数据正常',
  empty: '暂无数据',
  partial: '部分数据缺失',
  stale: '数据已过期',
  error: '数据加载失败',
}

export function decisionActionLabel(decisionType: string): string {
  return ACTION_LABELS[decisionType] || '待判断'
}

export function decisionSeverityLabel(severity: string): string {
  return SEVERITY_LABELS[severity] || '一般信息'
}

export function dataHealthLabel(status: string): string {
  return HEALTH_LABELS[status] || '状态待确认'
}

export function formatMarketingMetric(
  value: number,
  kind: 'money' | 'ratio' | 'percent' | 'integer',
): string {
  if (kind === 'money') {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value)
  }
  if (kind === 'ratio') return `${value.toFixed(2)}×`
  if (kind === 'percent') return `${value.toFixed(2)}%`
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(value)
}

