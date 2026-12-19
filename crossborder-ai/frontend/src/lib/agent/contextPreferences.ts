const CONTEXT_COLLAPSED_PREFIX = 'veyaship.agent.context.collapsed'

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** 按账号、工作区、Agent 模式和活动隔离上下文栏折叠偏好。 */
export function agentContextPreferenceKey({
  userId,
  workspaceId,
  mode,
  campaignId,
}: {
  userId?: string | null
  workspaceId?: string | null
  mode: string
  campaignId?: string | null
}): string {
  const parts = [
    userId || 'anonymous',
    workspaceId || 'workspace',
    mode || 'general',
    campaignId || 'temporary',
  ].map((part) => encodeURIComponent(part))
  return `${CONTEXT_COLLAPSED_PREFIX}:${parts.join(':')}`
}

/** 读取折叠状态；存储不可用或内容损坏时回退默认值。 */
export function readContextCollapsed(
  key: string,
  fallback = true,
  storage: StorageLike | null = typeof window === 'undefined'
    ? null
    : window.localStorage,
): boolean {
  if (!storage) return fallback
  const raw = storage.getItem(key)
  if (raw === '1') return true
  if (raw === '0') return false
  return fallback
}

/** 保存折叠状态；隐私模式等写入异常不能阻断页面操作。 */
export function writeContextCollapsed(
  key: string,
  collapsed: boolean,
  storage: StorageLike | null = typeof window === 'undefined'
    ? null
    : window.localStorage,
): void {
  if (!storage) return
  try {
    storage.setItem(key, collapsed ? '1' : '0')
  } catch {
    // 存储失败只影响下次默认值，不影响本次折叠。
  }
}
