/** 首页到今日 Agent 之间的一次性输入草稿，不把用户内容放进 URL。 */

export const PENDING_AGENT_PROMPT_KEY = 'veyaship.pending-agent-prompt'

export interface PromptStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

function sessionStore(): PromptStorage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

function normalizePrompt(value: string): string {
  return value.trim().slice(0, 8000)
}

export function savePendingAgentPrompt(
  value: string,
  storage: PromptStorage | null = sessionStore(),
): void {
  const normalized = normalizePrompt(value)
  if (!normalized) {
    storage?.removeItem(PENDING_AGENT_PROMPT_KEY)
    return
  }
  storage?.setItem(PENDING_AGENT_PROMPT_KEY, normalized)
}

export function readPendingAgentPrompt(
  storage: PromptStorage | null = sessionStore(),
): string {
  try {
    return normalizePrompt(storage?.getItem(PENDING_AGENT_PROMPT_KEY) || '')
  } catch {
    return ''
  }
}

export function clearPendingAgentPrompt(
  storage: PromptStorage | null = sessionStore(),
): void {
  storage?.removeItem(PENDING_AGENT_PROMPT_KEY)
}
