import { describe, expect, it } from 'vitest'

import {
  agentQuoteOptionLabels,
  agentResultActionLabel,
  agentVideoStatusLabel,
} from './resultLabels'


describe('agent result labels', () => {
  it('将内部视频状态转换为用户可读中文', () => {
    expect(agentVideoStatusLabel('brief_ready')).toBe('方案已就绪')
    expect(agentVideoStatusLabel('rendering')).toBe('渲染中')
    expect(agentVideoStatusLabel('succeeded')).toBe('已完成')
    expect(agentVideoStatusLabel('failed')).toBe('执行失败')
  })

  it('将报价模式和质量档转换为中文标签', () => {
    expect(
      agentQuoteOptionLabels({
        mode: 'product_scene',
        quality_tier: 'standard',
        aspect_ratio: '1:1',
      }),
    ).toEqual(['场景营销图', '标准质量', '1:1'])
  })

  it('用用户语言描述图片任务，不暴露资产或枚举名', () => {
    expect(
      agentResultActionLabel('generate_image_asset', {
        mode: 'product_scene',
      }),
    ).toBe('生成场景营销图')
    expect(
      agentResultActionLabel('generate_image_asset', {
        mode: 'platform_white',
      }),
    ).toBe('生成平台白底图')
    expect(agentResultActionLabel('create_marketing_video_plan', {})).toBe(
      '营销视频方案',
    )
  })
})
