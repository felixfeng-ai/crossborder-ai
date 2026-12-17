import { describe, expect, it } from 'vitest'
import {
  clearPendingAgentPrompt,
  PENDING_AGENT_PROMPT_KEY,
  readPendingAgentPrompt,
  savePendingAgentPrompt,
  type PromptStorage,
} from './pendingPrompt'

function memoryStorage(): PromptStorage {
  const values = new Map<string, string>()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value)
    },
    removeItem: (key) => {
      values.delete(key)
    },
  }
}

describe('首页 Agent 草稿', () => {
  it('保存、恢复并清理输入内容', () => {
    const storage = memoryStorage()

    savePendingAgentPrompt('  分析一下智能宠物饮水机  ', storage)
    expect(storage.getItem(PENDING_AGENT_PROMPT_KEY)).toBe(
      '分析一下智能宠物饮水机',
    )
    expect(readPendingAgentPrompt(storage)).toBe('分析一下智能宠物饮水机')

    clearPendingAgentPrompt(storage)
    expect(readPendingAgentPrompt(storage)).toBe('')
  })

  it('拒绝把空内容写成待恢复草稿', () => {
    const storage = memoryStorage()
    savePendingAgentPrompt('原有内容', storage)

    savePendingAgentPrompt('   ', storage)

    expect(readPendingAgentPrompt(storage)).toBe('')
  })
})
