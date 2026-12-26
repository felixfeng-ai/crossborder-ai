import { describe, expect, it } from 'vitest'

import {
  confidenceLabel,
  confidenceVariant,
  evidenceOriginLabel,
  formatEvidenceTimestamp,
  normalizeEvidenceConfidence,
} from './decision-evidence'

describe('决策证据口径', () => {
  it('明确区分平台事实、用户输入和模型估算', () => {
    expect(evidenceOriginLabel('platform')).toBe('平台数据')
    expect(evidenceOriginLabel('user')).toBe('用户填写')
    expect(evidenceOriginLabel('model')).toBe('模型估算')
    expect(evidenceOriginLabel('derived')).toBe('规则推导')
    expect(evidenceOriginLabel('unknown')).toBe('来源待确认')
  })

  it('未知或缺失置信度不会被展示成高置信度', () => {
    expect(normalizeEvidenceConfidence(undefined)).toBe('unknown')
    expect(normalizeEvidenceConfidence('unexpected')).toBe('unknown')
    expect(confidenceLabel('high')).toBe('高置信度')
    expect(confidenceLabel(null)).toBe('置信度待确认')
    expect(confidenceVariant('high')).toBe('success')
    expect(confidenceVariant('low')).toBe('warning')
    expect(confidenceVariant('medium')).toBe('outline')
  })

  it('缺失或非法时间不会伪造更新时间', () => {
    expect(formatEvidenceTimestamp(null)).toBe('时间未记录')
    expect(formatEvidenceTimestamp('not-a-date')).toBe('时间格式无法识别')
    expect(formatEvidenceTimestamp('2026-12-25T12:00:00Z')).toContain('2026')
  })
})
