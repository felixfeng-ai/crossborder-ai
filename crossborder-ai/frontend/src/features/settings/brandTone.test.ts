import { describe, expect, it } from 'vitest'

import {
  BRAND_TONE_OPTIONS,
  brandToneLabel,
} from './brandTone'

describe('品牌默认语气', () => {
  it('保留后端协议值，同时只向卖家展示中文名称', () => {
    expect(BRAND_TONE_OPTIONS.map((option) => option.value)).toEqual([
      'professional',
      'casual',
      'luxury',
      'friendly',
      'persuasive',
      'humorous',
      'custom',
    ])

    for (const option of BRAND_TONE_OPTIONS) {
      expect(option.label).not.toBe(option.value)
      expect(option.label).toMatch(/[\u4e00-\u9fff]/)
      expect(option.description.length).toBeGreaterThan(6)
    }
  })

  it('把已有值稳定转换为中文并可兼容未知历史值', () => {
    expect(brandToneLabel('professional')).toBe('专业可信')
    expect(brandToneLabel('luxury')).toBe('高端克制')
    expect(brandToneLabel('persuasive')).toBe('有说服力')
    expect(brandToneLabel('legacy-tone')).toBe('专业可信')
  })
})
