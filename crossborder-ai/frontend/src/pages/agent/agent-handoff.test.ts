import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('Agent 页面上下文交接契约', () => {
  it('从 URL 读取商品并合并为安全页面上下文', () => {
    const page = readSource('src/pages/agent/AgentPage.tsx')

    expect(page).toContain("searchParams.get('product_id')")
    expect(page).toContain("searchParams.get('product_title')")
    expect(page).toContain('normalizeAgentPageContext')
    expect(page).toContain('effectivePageContext')
    expect(page).toContain('page_context = effectivePageContext')
    expect(page).toContain('buildAgentHandoffHref')
    expect(page).toContain("searchParams.get('work_item_id')")
    expect(page).toContain("searchParams.get('listing_id')")
    expect(page).toContain("searchParams.get('compliance_report_id')")
    expect(page).toContain("searchParams.get('asset_ids')")
  })

  it('AI 决策助手与营销 Agent 之间提供双向交接入口', () => {
    const page = readSource('src/pages/agent/AgentPage.tsx')

    expect(page).toContain('交给营销 Agent')
    expect(page).toContain('交给 AI 决策助手')
    expect(page).toContain('交给合规 Agent')
    expect(page).toContain('productIdFromQuery')
    expect(readSource('src/App.tsx')).toContain('mode="compliance"')
  })
})
