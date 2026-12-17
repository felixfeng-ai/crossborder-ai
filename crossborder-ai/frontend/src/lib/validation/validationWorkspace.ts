/** 出海验证工作台的默认文案和枚举映射。 */

import {
  getDefaultCtaLabel,
  getMarketDisplayName,
  getPublicValidationCopy,
  resolveValidationLocale,
  type ValidationLocale,
} from './publicValidationI18n'

export interface LandingExperimentSeed {
  product_name: string
  market: string
  language: string
  target_customer: string
  hypothesis: string
  evidence_target: string
  product_image_url?: string | null
  plan: { primary_action: string }
}

export interface ValidationWorkflowInput {
  experiment_id?: string
  product_name: string
  status: string
  landing_page: { status: string } | null
  campaign_id?: string | null
  evidence_summary?: {
    target_met?: boolean
    total_events?: number
    required_count?: number
  } | null
  latest_decision?: { decision: string } | null
}

export interface ValidationWorkflowStep {
  id: string
  label: string
  detail: string
  state: 'done' | 'current' | 'pending'
}

export interface ValidationWorkflowAction {
  label: string
  target: string
}

export const MANUAL_EVIDENCE_OPTIONS = [
  { value: 'lead', label: '留资或明确咨询意向（E2）' },
  { value: 'consultation_request', label: '预约咨询（E3）' },
  { value: 'sample_request', label: '样品申请（E3）' },
  { value: 'trial_activation', label: '试用激活（E3）' },
  { value: 'refundable_reservation', label: '可退款预订（E3）' },
  { value: 'preorder', label: '真实预购（E3）' },
  { value: 'purchase', label: '真实购买（E4）' },
] as const

const TARGET_TO_EVENT: Record<string, string> = {
  interest: 'lead',
  lead: 'lead',
  refundable_reservation: 'refundable_reservation',
  sample_request: 'sample_request',
  trial_activation: 'trial_activation',
  consultation: 'consultation_request',
  preorder: 'preorder',
  purchase: 'purchase',
}

const EVENT_LABELS: Record<string, string> = {
  page_view: '页面浏览（E0）',
  cta_click: 'CTA 点击（E1）',
  lead: '留资意向（E2）',
  consultation_request: '预约咨询（E3）',
  sample_request: '样品申请（E3）',
  trial_activation: '试用激活（E3）',
  refundable_reservation: '可退款预订（E3）',
  preorder: '真实预购（E3）',
  purchase: '真实购买（E4）',
}

const DECISION_LABELS: Record<string, string> = {
  insufficient_data: '证据不足',
  continue: '建议继续',
  adjust: '建议调整',
  stop: '建议停止',
}

export function defaultManualEventType(evidenceTarget: string): string {
  return TARGET_TO_EVENT[evidenceTarget] || 'lead'
}

export function validationEventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] || eventType
}

export function validationDecisionLabel(decision: string): string {
  return DECISION_LABELS[decision] || '待确认'
}

export function validationConfigLocked(status: string): boolean {
  // 目标证据和测试预算只在计划态允许修改。

  return status !== 'planned'
}

export function buildValidationWorkflowSteps(
  input: ValidationWorkflowInput,
): ValidationWorkflowStep[] {
  // 按业务事实生成五步验证工作流状态。

  const pageExists = Boolean(input.landing_page)
  const pagePublished = input.landing_page?.status === 'published'
  const campaignReady = Boolean(input.campaign_id)
  const evidenceMet = Boolean(input.evidence_summary?.target_met)
  const decisionReady = Boolean(input.latest_decision)

  return [
    {
      id: 'validation-overview',
      label: '定义实验',
      detail: `证据门槛 · ${input.product_name}`,
      state: 'done',
    },
    {
      id: 'validation-landing',
      label: '素材与验证页',
      detail: pagePublished
        ? '公开链接已生效'
        : pageExists
          ? '页面已生成，等待发布'
          : '尚未生成客户页面',
      state: pagePublished ? 'done' : pageExists ? 'current' : 'pending',
    },
    {
      id: 'validation-delivery',
      label: '投放准备',
      detail: campaignReady
        ? '已关联营销活动，可进入创意与投放'
        : pagePublished
          ? '等待关联营销活动'
          : '发布验证页后准备投放',
      state:
        campaignReady && pagePublished
          ? 'done'
          : campaignReady || pageExists
            ? 'current'
            : 'pending',
    },
    {
      id: 'validation-evidence',
      label: '证据回收',
      detail: evidenceMet
        ? '已达到目标证据门槛'
        : `${input.evidence_summary?.total_events || 0} 条事件，目标 ${input.evidence_summary?.required_count || 1} 条`,
      state: evidenceMet
        ? 'done'
        : pagePublished
          ? 'current'
          : 'pending',
    },
    {
      id: 'validation-decision',
      label: '决策结论',
      detail: decisionReady
        ? validationDecisionLabel(input.latest_decision?.decision || '')
        : evidenceMet
          ? '可以生成决策快照'
          : '证据达标后生成',
      state: decisionReady
        ? 'done'
        : evidenceMet
          ? 'current'
          : 'pending',
    },
  ]
}

export function nextValidationWorkflowAction(
  input: ValidationWorkflowInput,
): ValidationWorkflowAction {
  // 按推进顺序返回当前最值得执行的下一步。

  if (!input.landing_page) {
    return { label: '生成验证页', target: 'validation-landing' }
  }
  if (input.landing_page.status !== 'published') {
    return { label: '发布验证页', target: 'validation-landing' }
  }
  if (!input.campaign_id) {
    return { label: '准备营销活动', target: 'validation-delivery' }
  }
  if (!input.evidence_summary?.target_met) {
    return { label: '回收目标证据', target: 'validation-evidence' }
  }
  if (!input.latest_decision) {
    return { label: '生成决策快照', target: 'validation-decision' }
  }
  return { label: '查看决策', target: 'validation-decision' }
}

export function buildDefaultLandingPagePayload(
  experiment: LandingExperimentSeed,
) {
  const locale = resolveValidationLocale(experiment.language)
  const copy = getPublicValidationCopy(experiment.language)
  const marketLabel = getMarketDisplayName(
    experiment.market,
    experiment.language,
  )
  const productName = experiment.product_name.trim() || copy.productSnapshot
  const headline = landingHeadline(locale, productName)
  const description = landingDescription(locale, productName, marketLabel)
  return {
    title: productName,
    headline,
    description,
    cta_label: getDefaultCtaLabel(
      experiment.language,
      experiment.evidence_target,
    ),
    cta_type: experiment.evidence_target,
    privacy_note: copy.privacyFallback,
    hero_image_url: experiment.product_image_url || '',
    content: {
      product_name: productName,
      market: experiment.market,
      evidence_target: experiment.evidence_target,
      language: experiment.language,
      hero_image_url: experiment.product_image_url || '',
    },
  }
}

function landingHeadline(
  locale: ValidationLocale,
  productName: string,
): string {
  switch (locale) {
    case 'zh':
      return `抢先了解 ${productName}`
    case 'de':
      return `Früher Zugang zu ${productName}`
    case 'ja':
      return `${productName} の先行案内を受け取る`
    case 'fr':
      return `Découvrez ${productName} en avant-première`
    case 'es':
      return `Conoce ${productName} antes que nadie`
    default:
      return `Get early access to ${productName}`
  }
}

function landingDescription(
  locale: ValidationLocale,
  productName: string,
  marketName: string,
): string {
  switch (locale) {
    case 'zh':
      return `${productName} 正在面向${marketName}市场准备首批体验。留下联系方式后，我们会先与你确认价格、交付时间和相关条款，再决定是否继续。`
    case 'de':
      return `${productName} wird für einen frühen Marktstart im Markt ${marketName} vorbereitet. Hinterlassen Sie Ihre Daten; wir bestätigen Preis, Zeitplan und Bedingungen, bevor Sie sich entscheiden.`
    case 'ja':
      return `${productName} は${marketName}市場での先行提供を準備しています。ご連絡先をお知らせいただければ、価格・提供時期・条件を確認したうえでご案内します。`
    case 'fr':
      return `${productName} se prépare pour une première disponibilité sur le marché ${marketName}. Laissez vos coordonnées : nous confirmerons le prix, le délai et les conditions avant tout engagement.`
    case 'es':
      return `${productName} se está preparando para un lanzamiento inicial en el mercado de ${marketName}. Déjanos tus datos y confirmaremos precio, plazo y condiciones antes de que decidas.`
    default:
      return `${productName} is being prepared for an early release in the ${marketName} market. Leave your details and we will confirm price, timing, and terms before you commit.`
  }
}
