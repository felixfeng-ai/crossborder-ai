import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('商品 360 工作区契约', () => {
  it('把商品资料、验证、Listing、图片、合规与发布集中为一个上下文入口', () => {
    const page = readSource('src/pages/products/ProductDetailPage.tsx')

    expect(page).toContain('aria-label="商品 360 工作区"')
    expect(page).toContain('useAgentPageContext(agentContext)')
    expect(page).toContain('buildImageWorkbenchHref(product.id, product.title)')
    expect(page).toContain('问 AI 诊断')
    expect(page).toContain('/journey')
    expect(page).toContain('商品出海进度')
    expect(page).toContain('next_action')
    expect(page).toContain('journey.launch_task')
    expect(page).toContain('查看任务详情')
    expect(page).toContain('/app/task-center?product_id=')
    expect(page).toContain('/app/validation?product_id=')
    expect(page).toContain('/app/content?product=')
    expect(page).toContain('/app/compliance')
    expect(page).toContain('buildAgentHandoffHref')
    expect(page).toContain('buildComplianceHandoffHref')
    expect(page).toContain('/app/stores')
  })

  it('商品详情只把安全元数据注册给全局助手', () => {
    const page = readSource('src/pages/products/ProductDetailPage.tsx')

    expect(page).toContain("page: '商品 360'")
    expect(page).toContain('product_id: id')
    expect(page).not.toContain('localStorage')
    expect(page).not.toContain('Authorization')
  })
})
