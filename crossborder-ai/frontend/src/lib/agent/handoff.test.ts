import { describe, expect, it } from 'vitest'

import {
  buildAgentHandoffHref,
  buildComplianceHandoffHref,
} from './handoff'

describe('Agent 与合规模式交接', () => {
  it('显式携带商品、目标和脱敏事实，不复制完整对话或凭据', () => {
    const href = buildAgentHandoffHref({
      mode: 'marketing',
      productId: 'product-1',
      productTitle: '便携咖啡杯',
      goal: '制定营销活动方案',
      facts: [
        '商品进度 25%',
        'Authorization: Bearer top-secret-token',
        '当前缺少 Listing',
      ],
    })
    const url = new URL(href, 'https://veyaship.local')

    expect(url.pathname).toBe('/app/marketing-agent')
    expect(url.searchParams.get('product_id')).toBe('product-1')
    expect(url.searchParams.get('product_title')).toBe('便携咖啡杯')
    expect(url.searchParams.get('autosend')).toBe('1')
    expect(url.searchParams.get('new')).toBe('1')
    const prompt = url.searchParams.get('prompt') || ''
    expect(prompt).toContain('制定营销活动方案')
    expect(prompt).toContain('商品进度 25%')
    expect(prompt).toContain('不要直接生成或扣费')
    expect(prompt).not.toContain('top-secret-token')
  })

  it('合规交接只携带商品与 Listing 引用', () => {
    const href = buildComplianceHandoffHref({
      productId: 'product-1',
      listingId: 'listing-2',
    })
    const url = new URL(href, 'https://veyaship.local')

    expect(url.pathname).toBe('/app/compliance')
    expect(url.searchParams.get('product_id')).toBe('product-1')
    expect(url.searchParams.get('listing')).toBe('listing-2')
  })

  it('统一 Agent 交接保留工作项、合规报告和素材引用', () => {
    const href = buildAgentHandoffHref({
      mode: 'compliance',
      productId: 'product-1',
      productTitle: '保温杯',
      listingId: 'listing-1',
      complianceReportId: 'report-1',
      workItemId: 'work-item-1',
      assetIds: ['asset-1', 'asset-2'],
    })
    const url = new URL(href, 'https://veyaship.local')

    expect(url.pathname).toBe('/app/compliance-agent')
    expect(url.searchParams.get('listing_id')).toBe('listing-1')
    expect(url.searchParams.get('compliance_report_id')).toBe('report-1')
    expect(url.searchParams.get('work_item_id')).toBe('work-item-1')
    expect(url.searchParams.get('asset_ids')).toBe('asset-1,asset-2')
  })
})
