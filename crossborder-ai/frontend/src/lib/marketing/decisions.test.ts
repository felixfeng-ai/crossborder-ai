import { describe, expect, it } from 'vitest'
import {
  decisionActionLabel,
  decisionSeverityLabel,
  dataHealthLabel,
  formatMarketingMetric,
} from './decisions'

describe('marketing decision helpers', () => {
  it('把规则决策转换成明确动作', () => {
    expect(decisionActionLabel('scale')).toBe('建议放量')
    expect(decisionActionLabel('pause')).toBe('建议暂停')
    expect(decisionActionLabel('collect_more_data')).toBe('继续收集数据')
  })

  it('数据缺失不会伪装成正常结果', () => {
    expect(dataHealthLabel('empty')).toBe('暂无数据')
    expect(dataHealthLabel('partial')).toBe('部分数据缺失')
    expect(dataHealthLabel('stale')).toBe('数据已过期')
  })

  it('决策严重程度使用可读中文', () => {
    expect(decisionSeverityLabel('danger')).toBe('需立即处理')
    expect(decisionSeverityLabel('warning')).toBe('需要关注')
  })

  it('比率与金额有稳定格式', () => {
    expect(formatMarketingMetric(2.17, 'ratio')).toBe('2.17×')
    expect(formatMarketingMetric(1250, 'money')).toBe('$1,250.00')
  })
})

