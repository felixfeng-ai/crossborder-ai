import { describe, expect, it } from 'vitest'
import {
  canReviewComplianceReport,
  complianceSubjectLabel,
  complianceStatusLabel,
  coverageLabel,
  findingSeverityLabel,
} from './compliance'

describe('合规工作台展示规则', () => {
  it('正确映射系统结论和人工处理状态', () => {
    expect(complianceStatusLabel('pass')).toBe('已通过')
    expect(complianceStatusLabel('needs_review')).toBe('待复核')
    expect(complianceStatusLabel('blocked')).toBe('已阻断')
    expect(complianceSubjectLabel('listing')).toBe('Listing')
    expect(complianceSubjectLabel('marketing_copy')).toBe('营销文案')
    expect(complianceSubjectLabel('manual_text')).toBe('直接输入')
  })

  it('只有待复核且没有硬阻断的报告允许确认', () => {
    expect(canReviewComplianceReport({
      status: 'needs_review',
      manual_review_status: 'pending',
    })).toBe(true)
    expect(canReviewComplianceReport({
      status: 'blocked',
      manual_review_status: 'pending',
    })).toBe(false)
    expect(canReviewComplianceReport({
      status: 'pass',
      manual_review_status: 'not_required',
    })).toBe(false)
  })

  it('风险和覆盖率使用用户可读中文', () => {
    expect(findingSeverityLabel('high')).toBe('高')
    expect(findingSeverityLabel('medium')).toBe('中')
    expect(coverageLabel('checked')).toBe('已检查')
    expect(coverageLabel('not_checked')).toBe('尚未检查')
    expect(coverageLabel('failed')).toBe('检查失败')
  })
})
