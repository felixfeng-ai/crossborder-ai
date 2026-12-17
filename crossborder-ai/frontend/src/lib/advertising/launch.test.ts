import { describe, expect, it } from 'vitest'
import {
  adLaunchActionLabel,
  adLaunchStatusLabel,
  audienceSummary,
  missingRequirementLabels,
  totalAdBudget,
} from './launch'

describe('ad launch helpers', () => {
  it('按日预算和投放天数计算总预算', () => {
    expect(totalAdBudget(35, 7)).toBe(245)
    expect(totalAdBudget(0, 7)).toBe(0)
  })

  it('把受众配置转换成可确认的摘要', () => {
    expect(
      audienceSummary({
        country_codes: ['US'],
        age_min: 18,
        age_max: 45,
        languages: ['en'],
        interests: ['beauty', 'wellness'],
        exclusions: [],
      }),
    ).toBe('美国 · 18-45 岁 · 英语 · beauty、wellness')
  })

  it('明确展示草稿缺失的素材和上传条件', () => {
    expect(missingRequirementLabels(['creative', 'video_upload'])).toEqual([
      '待选择已完成视频',
      '待上传 YouTube 视频',
    ])
  })

  it('投放状态不使用虚假的成功文案', () => {
    expect(adLaunchStatusLabel('draft')).toBe('投放草稿')
    expect(adLaunchStatusLabel('submitting')).toBe('正在提交渠道')
    expect(adLaunchStatusLabel('failed')).toBe('提交失败')
    expect(adLaunchStatusLabel('paused_ready')).toBe('暂停草稿已创建')
    expect(adLaunchStatusLabel('activation_pending')).toBe('启用确认中')
    expect(adLaunchStatusLabel('activation_failed')).toBe('启用待核对')
  })

  it('启用、暂停和改预算的动作文案明确', () => {
    expect(adLaunchActionLabel('activate')).toBe('确认并启用')
    expect(adLaunchActionLabel('pause')).toBe('暂停投放')
    expect(adLaunchActionLabel('update_budget')).toBe('修改日预算')
  })
})

