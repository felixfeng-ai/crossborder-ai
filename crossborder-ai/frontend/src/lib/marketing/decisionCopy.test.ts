import { describe, expect, it } from 'vitest'

import {
  decisionFocusCopy,
  profitAssumptionCopy,
} from './decisionCopy'

describe('营销决策卖家语言', () => {
  it('有待处理决策时先把判断放在首屏', () => {
    expect(
      decisionFocusCopy({
        pendingCount: 2,
        dataHealth: 'healthy',
      }),
    ).toMatchObject({
      tone: 'attention',
      title: '有 2 项决策等你判断',
    })
  })

  it('没有决策时区分数据为空和经营健康', () => {
    expect(
      decisionFocusCopy({ pendingCount: 0, dataHealth: 'empty' }),
    ).toMatchObject({
      tone: 'quiet',
      title: '还没有足够数据',
    })
    expect(
      decisionFocusCopy({ pendingCount: 0, dataHealth: 'healthy' }),
    ).toMatchObject({
      tone: 'clear',
      title: '今天没有待处理决策',
    })
  })

  it('利润说明不向卖家暴露内部公式版本', () => {
    const copy = profitAssumptionCopy('USD', 'profit-v1')

    expect(copy).toContain('USD')
    expect(copy).not.toContain('profit-v1')
    expect(copy).toContain('贡献利润')
  })

  it('后端给出真实质量警告时保留警告内容', () => {
    expect(profitAssumptionCopy('USD', 'profit-v1', '仍有 2 笔订单缺少成本')).toBe(
      '仍有 2 笔订单缺少成本',
    )
  })
})
