import type { AgentStep } from '@/types'

/**
 * 将 Agent 步骤拆成不同展示区域。
 * 营销方案与选品报告共用 steps[]，但必须走不同组件，避免结构串台。
 */
export function splitAgentMessageSteps(steps: AgentStep[] = []) {
  const planSteps = steps.filter((step) => {
    if (
      step.action !== 'create_marketing_campaign_plan' &&
      step.presentation?.kind !== 'marketing_plan'
    ) {
      return false
    }
    const plan = step.data?.plan
    return (
      plan != null &&
      typeof plan === 'object' &&
      Boolean((plan as { title?: unknown }).title)
    )
  })
  const videoPlanSteps = steps.filter((step) => {
    if (
      step.action !== 'create_marketing_video_plan' &&
      step.presentation?.kind !== 'marketing_video_plan'
    ) {
      return false
    }
    return Boolean(step.data?.project_id || step.data?.title)
  })
  const reportSteps = steps.filter(
    (step) =>
      step.action !== 'create_marketing_campaign_plan' &&
      step.action !== 'create_marketing_video_plan' &&
      (step.data?.structured != null ||
        ['product_report', 'category_report', 'source_supplier_report'].includes(
          step.presentation?.kind || '',
        )),
  )
  const policySteps = steps.filter(
    (step) =>
      (step.action === 'search_platform_policies' ||
        step.presentation?.kind === 'policy_evidence') &&
      Array.isArray(step.data?.items),
  )
  const creativeTrendSteps = steps.filter(
    (step) =>
      (step.action === 'analyze_facebook_creative_trends' ||
        step.presentation?.kind === 'creative_trend_report') &&
      step.data?.creative_trends != null,
  )
  const quoteSteps = steps.filter((step) => {
    if (step.status !== 'success') return false
    if (
      step.action === 'create_marketing_video_plan' ||
      step.presentation?.kind === 'marketing_video_plan'
    ) {
      return false
    }
    return (
      step.presentation?.kind === 'cost_quote' ||
      (step.data?.requires_confirmation === true &&
        typeof step.data?.estimated_credits === 'number')
    )
  })
  const plainSteps = steps.filter(
    (step) =>
      step.data?.structured == null &&
      !step.presentation &&
      step.action !== 'search_platform_policies' &&
      step.action !== 'create_marketing_campaign_plan' &&
      step.action !== 'analyze_facebook_creative_trends' &&
      step.action !== 'create_marketing_video_plan' &&
      !quoteSteps.includes(step),
  )
  const hasStructuredResults = Boolean(
    planSteps.length ||
    videoPlanSteps.length ||
    reportSteps.length ||
    policySteps.length ||
    creativeTrendSteps.length ||
    quoteSteps.length,
  )

  return {
    planSteps,
    videoPlanSteps,
    reportSteps,
    policySteps,
    creativeTrendSteps,
    quoteSteps,
    plainSteps,
    hasStructuredResults,
  }
}

/** 结构化成功结果默认折叠原始长文；失败、补充信息和待确认内容必须保持可见。 */
export function shouldCollapseAgentText(
  content: string,
  steps: AgentStep[] = [],
): boolean {
  if (!content.trim()) return false
  const needsVisibleText = steps.some(
    (step) =>
      step.status === 'failed' ||
      step.status === 'needs_input' ||
      (step.data?.requires_confirmation === true &&
        step.presentation?.kind !== 'cost_quote'),
  )
  if (needsVisibleText) return false
  return splitAgentMessageSteps(steps).hasStructuredResults
}
