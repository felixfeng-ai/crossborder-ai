/** 合规报告在移动端的统一展示文案，避免页面自行解释内部枚举。 */

const STATUS_LABELS: Record<string, string> = {
  pass: "已通过",
  needs_review: "待复核",
  blocked: "已阻断",
};

const SEVERITY_LABELS: Record<string, string> = {
  high: "高",
  medium: "中",
  low: "低",
  info: "提示",
};

const SOURCE_LABELS: Record<string, string> = {
  listing_compliance: "Listing 规则",
  ip_risk: "IP 初筛",
  marketing_copy: "营销文案",
  manual_text: "直接输入",
  policy_sources: "平台政策",
};

export function complianceStatusLabel(status: string): string {
  return STATUS_LABELS[status] || "等待检查";
}

export function complianceSubjectLabel(subjectType: string): string {
  if (subjectType === "marketing_copy") return "营销文案";
  if (subjectType === "manual_text") return "直接输入";
  return "Listing";
}

export function complianceSeverityLabel(severity: string): string {
  return SEVERITY_LABELS[severity] || "提示";
}

export function complianceSourceLabel(source: string): string {
  return SOURCE_LABELS[source] || "合规规则";
}
