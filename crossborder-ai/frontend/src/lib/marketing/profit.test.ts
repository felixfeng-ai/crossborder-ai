import { describe, expect, it } from 'vitest'
import {
  defaultProfitDateRange,
  formatProfitMetric,
  profitQualityLabel,
} from './profit'

describe('marketing profit helpers', () => {
  it('默认查询最近 7 天且有界', () => {
    const range = defaultProfitDateRange(new Date('2026-12-13T12:00:00Z'))
    expect(range).toEqual({
      from: '2026-12-07',
      to: '2026-12-13',
    })
  })

  it('未知利润不能显示为零', () => {
    expect(formatProfitMetric(null, 'USD')).toBe('待补全')
    expect(formatProfitMetric(23.4, 'USD')).toContain('23.40')
  })

  it('数据质量状态使用明确卖家文案', () => {
    expect(profitQualityLabel('ready')).toBe('数据完整')
    expect(profitQualityLabel('incomplete')).toBe('利润待补全')
    expect(profitQualityLabel('partial')).toBe('部分数据缺失')
    expect(profitQualityLabel('stale')).toBe('数据已过期')
  })
})
