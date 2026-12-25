import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('Agent 执行报价卡契约', () => {
  it('展示统一报价的计费方式、失败规则和平台副作用', () => {
    const component = readSource(
      'src/components/agent/AgentCostQuoteCard.tsx',
    )

    expect(component).toContain('execution_quote')
    expect(component).toContain('charge_mode_label')
    expect(component).toContain('refund_policy_label')
    expect(component).toContain('写入真实平台')
    expect(component).toContain('提交后不可直接撤销')
    expect(component).toContain('报价 5 分钟内有效')
  })

  it('高成本异步任务确认按钮明确说明会预留积分', () => {
    const component = readSource(
      'src/components/agent/AgentCostQuoteCard.tsx',
    )

    expect(component).toContain('reserve_and_settle')
    expect(component).toContain('确认并预留')
    expect(component).toContain('cannotConfirm')
    expect(component).toContain('已提交确认')
  })
})
