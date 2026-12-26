import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

describe('agent page scroll layout', () => {
  it('keeps the composer fixed and scrolls only the message history', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/agent/AgentPage.tsx'),
      'utf8',
    )

    expect(source).not.toContain('h-[calc(100vh-6rem)]')
    expect(source).toContain('max-w-4xl xl:max-w-[1180px]')
    expect(source).toContain('<AgentContextHeader')
    expect(source).toContain('shouldCollapseAgentText')
    expect(source).toContain('hasStructuredResults')
    expect(source).toContain('data-agent-result-start="true"')
    expect(source).toContain('historyScrollPendingRef')
    expect(source).toContain('min-h-0 flex-1 overflow-y-auto')
    expect(source).toContain('shrink-0 border-t')
  })

  it('removes the floating-launcher bottom reserve on full agent pages', () => {
    const source = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/components/layout/root-layout.tsx',
      ),
      'utf8',
    )

    expect(source).toContain('isAgentFullPage(location.pathname)')
    expect(source).toContain(
      'flex min-h-0 flex-1 flex-col overflow-hidden p-4 pb-4 md:p-6 md:pb-6 lg:px-6 lg:py-5',
    )
    expect(source).toContain(
      'flex-1 overflow-y-auto p-4 pb-28 md:p-6 md:pb-28 lg:p-8 lg:pb-28',
    )
  })

  it('对话历史使用紧凑控制并支持非营销 Agent', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/agent/AgentPage.tsx'),
      'utf8',
    )
    const control = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/components/agent/AgentConversationControl.tsx',
      ),
      'utf8',
    )

    expect(source).toContain('AgentConversationControl')
    expect(control).toContain('aria-label="选择 Agent 对话"')
    expect(control).toContain('aria-label="新对话"')
    expect(source).not.toContain('选择 Agent 对话')
  })
})
