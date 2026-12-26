/** 统一合规工作台的纯展示规则，避免页面散落状态判断。 */

export type ComplianceStatus = 'pass' | 'needs_review' | 'blocked' | string

export interface ComplianceReviewState {
  status: ComplianceStatus
  manual_review_status: 'not_required' | 'pending' | 'approved' | 'rejected' | string
}

const STATUS_LABELS: Record<string, string> = {
  pass: '已通过',
  needs_review: '待复核',
  blocked: '已阻断',
  stale: '需要复检',
}

const SEVERITY_LABELS: Record<string, string> = {
  high: '高',
  medium: '中',
  low: '低',
  info: '提示',
}

const SUBJECT_LABELS: Record<string, string> = {
  listing: 'Listing',
  marketing_copy: '营销文案',
  manual_text: '直接输入',
}

const COVERAGE_LABELS: Record<string, string> = {
  checked: '已检查',
  not_checked: '尚未检查',
  failed: '检查失败',
  partial: '部分完成',
}

/** 系统结论使用面向卖家的中文，不直接暴露内部枚举。 */
export function complianceStatusLabel(status: string): string {
  return STATUS_LABELS[status] || '等待检查'
}

/** 检查对象统一中文标签，App 与 Web 都不暴露内部枚举。 */
export function complianceSubjectLabel(subjectType: string): string {
  return SUBJECT_LABELS[subjectType] || '合规对象'
}

/** 风险等级只用于提示，不替代系统阻断结论。 */
export function findingSeverityLabel(severity: string): string {
  return SEVERITY_LABELS[severity] || '提示'
}

/** 覆盖率必须如实展示，不能把未检查显示成通过。 */
export function coverageLabel(value: string): string {
  return COVERAGE_LABELS[value] || '尚未检查'
}

/** 只有待复核报告可以由人工确认，硬阻断必须先整改并复检。 */
export function canReviewComplianceReport(
  report: ComplianceReviewState,
): boolean {
  return (
    report.status === 'needs_review' &&
    report.manual_review_status === 'pending'
  )
}
