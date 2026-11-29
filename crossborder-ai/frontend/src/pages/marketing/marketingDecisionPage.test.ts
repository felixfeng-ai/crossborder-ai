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

