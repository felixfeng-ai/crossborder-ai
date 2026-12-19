import { describe, expect, it } from 'vitest'

import type { AgentStep } from '@/types'

import {
  shouldCollapseAgentText,
  splitAgentMessageSteps,
} from './messageSteps'

function step(
  action: string,
  data?: AgentStep['data'],
): AgentStep {
  return {
    action,
    status: 'success',
    data,
  }
}

describe('agent message step routing', () => {
  it('keeps marketing plans separate from product reports', () => {
    const marketingPlan = step('create_marketing_campaign_plan', {
      plan: { title: '宠物智能床营销方案' },
    })
    const selectionReport = step('select_products', {
      structured: {
        market: { active_listings: 20 },
        products: [],
      },
    })

    const result = splitAgentMessageSteps([
      marketingPlan,
      selectionReport,
      step('generate_product_video'),
    ])

    expect(result.planSteps).toEqual([marketingPlan])
    expect(result.reportSteps).toEqual([selectionReport])
    expect(result.plainSteps.map((item) => item.action)).toEqual([
      'generate_product_video',
    ])
  })

  it('keeps policy evidence out of plain execution steps', () => {
    const policy = step('search_platform_policies', {
      items: [{ title: 'Policy' }],
    })

    const result = splitAgentMessageSteps([policy])

    expect(result.policySteps).toEqual([policy])
    expect(result.plainSteps).toEqual([])
  })

  it('keeps creative trend results out of plain execution steps', () => {
    const trend = step('analyze_facebook_creative_trends', {
      creative_trends: {
        status: 'completed',
        keyword: 'portable cleaner',
      },
    })

    const result = splitAgentMessageSteps([trend])

    expect(result.creativeTrendSteps).toEqual([trend])
    expect(result.plainSteps).toEqual([])
    expect(result.hasStructuredResults).toBe(true)
  })

  it('keeps video plans and pending quotes in dedicated result groups', () => {
    const videoPlan = step('create_marketing_video_plan', {
      project_id: 'project-1',
      title: '车载保温杯营销视频',
      estimated_credits: 30,
      render_started: false,
    })
    const quote = step('generate_image_asset', {
      requires_confirmation: true,
      estimated_credits: 8,
      mode: 'product_scene',
    })

    const result = splitAgentMessageSteps([videoPlan, quote])

    expect(result.videoPlanSteps).toEqual([videoPlan])
    expect(result.quoteSteps).toEqual([quote])
    expect(result.plainSteps).toEqual([])
    expect(result.hasStructuredResults).toBe(true)
  })

  it('structured success folds raw markdown while failures and confirmations stay visible', () => {
    const plan = step('create_marketing_campaign_plan', {
      plan: { title: '营销方案' },
    })
    const quote = step('generate_image_asset', {
      requires_confirmation: true,
      estimated_credits: 8,
    })
    const structuredQuote = {
      ...quote,
      presentation: {
        kind: 'cost_quote',
        headline: '图片任务预计消耗 8 积分，待确认',
      },
    }
    const failure = {
      ...plan,
      status: 'failed' as const,
    }

    expect(shouldCollapseAgentText('完整方案说明', [plan])).toBe(true)
    expect(shouldCollapseAgentText('请确认积分', [quote])).toBe(false)
    expect(shouldCollapseAgentText('已由报价卡展示', [structuredQuote])).toBe(true)
    expect(shouldCollapseAgentText('执行失败原因', [failure])).toBe(false)
    expect(shouldCollapseAgentText('普通回答', [step('answer')])).toBe(false)
  })
})
