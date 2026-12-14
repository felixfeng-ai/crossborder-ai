import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('marketing decision page', () => {
  it('首屏以待处理决策、效果汇总和数据健康为主', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/marketing/MarketingDecisionPage.tsx'),
      'utf8',
    )

    expect(source).toContain('营销决策')
    expect(source).toContain('待处理决策')
    expect(source).toContain('营销效果')
    expect(source).toContain('数据健康')
    expect(source).toContain('接受建议')
    expect(source).toContain('/marketing/profit/overview')
    expect(source).toContain('贡献利润')
    expect(source).toContain('投放 ROI')
    expect(source).toContain('MarketingProfitControls')
    expect(source).toContain('/marketing/profit/decisions')
  })

  it('利润口径支持费用、汇率、SKU 成本和广告报表同步', () => {
    const source = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/components/marketing/MarketingProfitControls.tsx',
      ),
      'utf8',
    )
    expect(source).toContain('/marketing/profit/settings')
    expect(source).toContain('/marketing/profit/fx-rates')
    expect(source).toContain('/marketing/profit/costs')
    expect(source).toContain('/ad-launches/youtube/sync-metrics')
    expect(source).toContain('/marketing/profit/materialize')
  })

  it('营销决策路由位于受保护应用壳层', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8',
    )

    expect(source).toContain(
      "const MarketingDecisionPage = lazyWithRetry(() => import('@/pages/marketing/MarketingDecisionPage'))",
    )
    expect(source).toContain(
      '<Route path="marketing" element={<MarketingDecisionPage />} />',
    )
  })
})

