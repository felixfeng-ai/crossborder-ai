import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('决策依据组件接入契约', () => {
  it('统一展示来源、置信度、更新时间、样本量和限制', () => {
    const component = readSource(
      'src/components/decision/DecisionEvidencePanel.tsx',
    )

    expect(component).toContain('data-decision-evidence="true"')
    expect(component).toContain('模型估算')
    expect(component).toContain('更新时间')
    expect(component).toContain('sampleLabel')
    expect(component).toContain('口径与限制')
  })

  it('选品、营销、利润和验证决策使用同一套依据表达', () => {
    const productReport = readSource('src/components/agent/ProductReportCard.tsx')
    const marketing = readSource('src/pages/marketing/MarketingDecisionPage.tsx')
    const validation = readSource('src/pages/validation/MarketValidationPage.tsx')

    expect(productReport).toContain('<DecisionEvidencePanel')
    expect(productReport).toContain('选品判断口径')
    expect(productReport).toContain('平台未提供实时市场校验源')
    expect(marketing).toContain('<DecisionEvidencePanel')
    expect(marketing).toContain('利润口径')
    expect(marketing).toContain('决策依据')
    expect(marketing).not.toContain('CONFIDENCE_LABELS')
    expect(validation).toContain('<DecisionEvidencePanel')
    expect(validation).toContain('验证决策依据')
    expect(validation).toContain('规则版本')
  })
})
