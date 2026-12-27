import { describe, expect, it } from 'vitest'

import { sanitizeAgentReply } from './userFacingReply'

describe('Agent 用户可见回答净化', () => {
  it('把经营预警的英文等级转换为中文并移除主键和内部路由', () => {
    const raw = [
      '| 优先级 | 事项 | 状态 | 建议动作 |',
      '| --- | --- | --- | --- |',
      '| 🔴 error | Listing 合规阻断（Amazon） | 命中合规规则 | 修改违规 Listing 后重新执行合规审查 |',
      '- 商品 ID：46e5ddf2-b7f3-4af9-9519-c2980585144b',
      '- 详情链接：/app/products/46e5ddf2-b7f3-4af9-9519-c2980585144b',
      '无 critical 和 warning 级预警。需要我现在处理吗？',
    ].join('\n')

    const text = sanitizeAgentReply(raw)

    expect(text).toContain('🔴 需立即处理')
    expect(text).toContain('目前没有其他需要立即处理或关注的事项。')
    expect(text).not.toMatch(/\b(?:critical|error|warning|info)\b/i)
    expect(text).not.toContain('46e5ddf2-b7f3-4af9-9519-c2980585144b')
    expect(text).not.toContain('/app/')
    expect(text).not.toContain('商品 ID')
    expect(text).not.toContain('详情链接')
  })

  it('保留卖家可读的业务结论', () => {
    expect(sanitizeAgentReply('库存可以支撑 18 天，建议先补货。')).toBe(
      '库存可以支撑 18 天，建议先补货。',
    )
  })
})
