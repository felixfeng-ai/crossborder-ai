import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  creativeReviewDecisionTone,
  creativeReviewDecisionTypeLabel,
  creativeReviewStatusLabel,
  isValidCreativeReviewRange,
  sortCreativeReviews,
  type CreativeReviewItem,
} from '@/features/marketing/creativeReview'

function review(
  overrides: Partial<CreativeReviewItem>,
): CreativeReviewItem {
  return {
    id: 'review-1',
    entity_type: 'creative_asset',
    entity_id: 'creative-1',
    marketing_campaign_id: null,
    decision_type: 'creative_next_test',
    severity: 'info',
    confidence: 'low',
    status: 'pending',
    title: '素材复盘',
    reason: '数据不足',
    recommended_action: '安排小预算测试',
    evidence: {
      period: { from: '2026-12-21', to: '2026-12-27' },
      data_quality: 'incomplete',
      metrics: {
        spend: 8,
        net_revenue: 12,
        contribution_profit: 2,
        roi: 0.25,
        roas: 1.5,
        order_count: 1,
      },
    },
    confirmed_at: null,
    created_at: '2026-12-28T04:00:00+00:00',
    updated_at: '2026-12-28T04:00:00+00:00',
    ...overrides,
  }
}

describe('creative review contract', () => {
  it('使用卖家可理解的建议类型和状态文案', () => {
    expect(creativeReviewDecisionTypeLabel('creative_continue')).toBe('继续投放')
    expect(creativeReviewDecisionTypeLabel('creative_rework')).toBe('重做素材')
    expect(creativeReviewDecisionTypeLabel('creative_next_test')).toBe(
      '下一轮测试',
    )
    expect(creativeReviewStatusLabel('pending')).toBe('待确认')
    expect(creativeReviewStatusLabel('accepted')).toBe('已接受')
    expect(creativeReviewDecisionTone('creative_rework')).toBe('destructive')
  })

  it('待确认建议优先，同状态优先展示亏损项', () => {
    const items = [
      review({
        id: 'accepted',
        status: 'accepted',
        severity: 'opportunity',
      }),
      review({
        id: 'small-sample',
        status: 'pending',
        severity: 'info',
      }),
      review({
        id: 'rework',
        status: 'pending',
        severity: 'danger',
      }),
      review({
        id: 'continue',
        status: 'pending',
        severity: 'opportunity',
      }),
    ]

    expect(sortCreativeReviews(items).map((item) => item.id)).toEqual([
      'rework',
      'continue',
      'small-sample',
      'accepted',
    ])
  })

  it('无有效日期时不发请求', () => {
    expect(isValidCreativeReviewRange('2026-12-21', '2026-12-27')).toBe(true)
    expect(isValidCreativeReviewRange('2026-12-28', '2026-12-27')).toBe(false)
    expect(isValidCreativeReviewRange('', '2026-12-27')).toBe(false)
  })

  it('面板接通复盘、接受和任务详情跳转', () => {
    const panelSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/components/marketing/CreativeReviewPanel.tsx',
      ),
      'utf8',
    )
    const pageSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/marketing/MarketingDecisionPage.tsx'),
      'utf8',
    )

    expect(panelSource).toContain("apiClient.get('/marketing/creative-reviews'")
    expect(panelSource).toContain(
      "apiClient.post('/marketing/creative-reviews/run'",
    )
    expect(panelSource).toContain(
      '`/marketing/creative-reviews/${recommendationId}/accept`',
    )
    expect(panelSource).toContain('navigate(`/app/tasks/${result.work_item_id}`)')
    expect(panelSource).toContain('不会自动调用图片、视频模型或扣除积分')
    expect(pageSource).toContain('<CreativeReviewPanel')
    expect(pageSource).toContain('baseCurrency={profit?.base_currency')
  })
})
