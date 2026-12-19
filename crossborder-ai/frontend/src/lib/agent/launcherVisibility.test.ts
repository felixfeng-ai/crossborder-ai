import { describe, expect, it } from 'vitest'

import { shouldHideAgentLauncher } from './launcherVisibility'

describe('全局 AI 入口可见性', () => {
  it('已有行内入口或完整输入区的页面不显示悬浮入口', () => {
    const pagesWithInlineEntry = [
      '/app/today',
      '/app/dashboard',
      '/app/validation',
      '/app/videos',
      '/app/advertising',
      '/app/tutorial',
      '/app/agent',
      '/app/marketing-agent',
      '/app/marketing',
    ]

    for (const pathname of pagesWithInlineEntry) {
      expect(shouldHideAgentLauncher(pathname)).toBe(true)
    }
  })

  it('没有行内入口的页面保留一个全局入口', () => {
    expect(shouldHideAgentLauncher('/app/products')).toBe(false)
    expect(shouldHideAgentLauncher('/app/catalog')).toBe(false)
    expect(shouldHideAgentLauncher('/app/images')).toBe(false)
    expect(shouldHideAgentLauncher('/app/marketing')).toBe(true)
    expect(shouldHideAgentLauncher('/app/settings')).toBe(false)
  })

  it('子路由沿用所属页面的入口规则', () => {
    expect(shouldHideAgentLauncher('/app/tasks/work-item-1')).toBe(false)
    expect(shouldHideAgentLauncher('/app/agent/conversation-1')).toBe(true)
    expect(shouldHideAgentLauncher('/app/videos/marketing')).toBe(true)
  })
})
