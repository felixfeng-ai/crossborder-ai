import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('market validation entry', () => {
  it('提供创建验证、证据等级和停止条件', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/validation/MarketValidationPage.tsx'),
      'utf8',
    )

    expect(source).toContain('新建验证')
    expect(source).toContain('证据等级')
    expect(source).toContain('停止条件')
    expect(source).toContain('apiClient.get(`/products/${productFromQuery}`)')
  })

  it('商品详情可以带入当前商品创建验证', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/products/ProductDetailPage.tsx'),
      'utf8',
    )

    expect(source).toContain('/app/validation?product_id=${product.id}')
    expect(source).toContain('验证市场')
  })

  it('出海验证路由位于受保护应用壳层', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8',
    )

    expect(source).toContain(
      "const MarketValidationPage = lazyWithRetry(() => import('@/pages/validation/MarketValidationPage'))",
    )
    expect(source).toContain(
      '<Route path="validation" element={<MarketValidationPage />} />',
    )
    expect(source).toContain('<Toaster />')
  })

  it('验证页发布结果通过全局 Toast 即时反馈并回读真实状态', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/validation/MarketValidationPage.tsx'),
      'utf8',
    )

    expect(source).toContain("key: 'validation-landing-status'")
    expect(source).toContain("title: '验证页已发布'")
    expect(source).toContain("'验证页发布失败'")
    expect(source).toContain('label: \'复制公开链接\'')
    expect(source).toContain('onSettled: async')
    expect(source).toContain(
      "refreshed?.landing_page?.status === 'published'",
    )
    expect(source).toContain("landingPage.status === 'published' ?")
    expect(source).toContain('发布后可访问')
  })

  it('验证工作台提供五步闭环、计划编辑和投放准备', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/validation/MarketValidationPage.tsx'),
      'utf8',
    )

    expect(source).toContain('id="validation-delivery"')
    expect(source).toContain('/campaign')
    expect(source).toContain('apiClient.patch(')
    expect(source).toContain('调整实验配置')
    expect(source).toContain('目标证据和预算已锁定')
  })

  it('验证工作台展示关联投放和视频工作台直出入口', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/validation/MarketValidationPage.tsx'),
      'utf8',
    )

    expect(source).toContain('生成验证视频')
    expect(source).toContain('linked_draft_count')
    expect(source).toContain('provider_spend')
    expect(source).toContain('remaining_budget')
  })
})

