import type { AgentWorkspaceMode } from './workspace'

const SENSITIVE_FACT_PATTERN =
  /(authorization|bearer|password|secret|token|api[_-]?key)/i

export interface AgentHandoffInput {
  mode: AgentWorkspaceMode
  productId?: string | null
  productTitle?: string | null
  listingId?: string | null
  complianceReportId?: string | null
  workItemId?: string | null
  assetIds?: string[]
  goal?: string | null
  facts?: string[]
  autoSend?: boolean
  forceNew?: boolean
}

export interface ComplianceHandoffInput {
  productId?: string | null
  listingId?: string | null
}

function cleanValue(value: unknown, maxLength: number): string {
  return String(value || '').trim().slice(0, maxLength)
}

function cleanFacts(facts: string[] | undefined): string[] {
  return (facts || [])
    .flatMap((fact) => String(fact || '').split(/\r?\n/))
    .map((fact) => fact.trim())
    .filter((fact) => fact && !SENSITIVE_FACT_PATTERN.test(fact))
    .map((fact) => fact.slice(0, 240))
    .filter((fact, index, items) => items.indexOf(fact) === index)
    .slice(0, 6)
}

function cleanIds(values: string[] | undefined): string[] {
  // 只保留脱敏后的内部资源 ID，并限制数量，避免 URL 过长或传入正文。
  return Array.from(
    new Set(
      (values || [])
        .map((value) => cleanValue(value, 120))
        .filter(Boolean),
    ),
  ).slice(0, 8)
}

/**
 * 生成 Agent 模式交接链接。
 *
 * 只传递当前商品、明确目标和少量脱敏事实，不把完整对话或凭据塞进 URL。
 * 自动发送的任务仍明确要求先给方案与报价，避免交接时直接产生扣费。
 */
export function buildAgentHandoffHref(input: AgentHandoffInput): string {
  // 不同专业模式复用同一套参数契约，由目标模式重新读取服务端事实。
  const path =
    input.mode === 'marketing'
      ? '/app/marketing-agent'
      : input.mode === 'compliance'
        ? '/app/compliance-agent'
        : '/app/agent'
  const productId = cleanValue(input.productId, 80)
  const productTitle = cleanValue(input.productTitle, 120)
  const listingId = cleanValue(input.listingId, 120)
  const complianceReportId = cleanValue(input.complianceReportId, 120)
  const workItemId = cleanValue(input.workItemId, 120)
  const assetIds = cleanIds(input.assetIds)
  const subject = productTitle ? `商品「${productTitle}」` : '当前商品'
  const goal =
    cleanValue(input.goal, 300) ||
    (input.mode === 'marketing'
      ? '基于当前商品制定营销活动方案'
      : input.mode === 'compliance'
        ? '检查当前商品的 Listing、合规和 IP 风险并给出整改建议'
      : '继续诊断当前商品并给出下一步执行建议')
  const facts = cleanFacts(input.facts)
  const prompt = [
    goal,
    '',
    `上下文：${subject}。`,
    facts.length ? `已知事实：\n${facts.map((fact) => `- ${fact}`).join('\n')}` : '',
    '',
    '请沿用当前商品上下文继续处理；需要生成素材、发布或扣费前，先给出方案和积分报价，不要直接生成或扣费。',
  ]
    .filter((line, index, lines) => line || lines[index - 1])
    .join('\n')
    .slice(0, 1800)

  const params = new URLSearchParams({ prompt })
  // 保留同一商品任务链路上的引用，不传完整聊天记录或登录令牌。
  if (productId) params.set('product_id', productId)
  if (productTitle) params.set('product_title', productTitle)
  if (listingId) params.set('listing_id', listingId)
  if (complianceReportId) params.set('compliance_report_id', complianceReportId)
  if (workItemId) params.set('work_item_id', workItemId)
  if (assetIds.length > 0) params.set('asset_ids', assetIds.join(','))
  if (input.autoSend !== false) params.set('autosend', '1')
  if (input.forceNew !== false) params.set('new', '1')
  return `${path}?${params.toString()}`
}

/** 合规工作台只接收商品与 Listing 引用，由页面重新读取真实报告。 */
export function buildComplianceHandoffHref(
  input: ComplianceHandoffInput,
): string {
  const params = new URLSearchParams()
  const productId = cleanValue(input.productId, 80)
  const listingId = cleanValue(input.listingId, 80)
  if (productId) params.set('product_id', productId)
  if (listingId) params.set('listing', listingId)
  const query = params.toString()
  return query ? `/app/compliance?${query}` : '/app/compliance'
}
