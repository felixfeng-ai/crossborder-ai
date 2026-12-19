import { describe, expect, it } from 'vitest'

import {
  agentContextPreferenceKey,
  readContextCollapsed,
  writeContextCollapsed,
} from './contextPreferences'


function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem(key: string) {
      return values.get(key) ?? null
    },
    setItem(key: string, value: string) {
      values.set(key, value)
    },
  }
}


describe('agent context collapse preferences', () => {
  it('按账号、工作区、模式和活动隔离折叠状态', () => {
    const first = agentContextPreferenceKey({
      userId: 'user-a',
      workspaceId: 'workspace-1',
      mode: 'marketing',
      campaignId: 'campaign-1',
    })
    const second = agentContextPreferenceKey({
      userId: 'user-a',
      workspaceId: 'workspace-1',
      mode: 'marketing',
      campaignId: 'campaign-2',
    })

    expect(first).not.toBe(second)
    expect(first).toContain('user-a')
    expect(first).toContain('workspace-1')
    expect(first).toContain('campaign-1')
  })

  it('无存储值时使用默认值，写入后能够恢复', () => {
    const storage = memoryStorage()
    const key = agentContextPreferenceKey({
      userId: 'user-a',
      workspaceId: 'workspace-1',
      mode: 'marketing',
      campaignId: '',
    })

    expect(readContextCollapsed(key, true, storage)).toBe(true)
    writeContextCollapsed(key, false, storage)
    expect(readContextCollapsed(key, true, storage)).toBe(false)
  })

  it('存储损坏时安全回退，不阻断页面渲染', () => {
    const storage = memoryStorage()
    storage.setItem('broken', 'not-a-boolean')

    expect(readContextCollapsed('broken', true, storage)).toBe(true)
  })
})
