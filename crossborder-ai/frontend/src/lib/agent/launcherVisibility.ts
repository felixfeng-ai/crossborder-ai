/**
 * 已有行内 Agent 入口或完整输入区的页面不再展示全局悬浮入口，
 * 避免重复入口与移动端遮挡核心内容。
 */
const INLINE_AGENT_ENTRY_PREFIXES = [
  '/app/today',
  '/app/dashboard',
  '/app/validation',
  '/app/videos',
  '/app/advertising',
  '/app/tutorial',
  '/app/agent',
  '/app/marketing-agent',
  '/app/marketing',
] as const

export function shouldHideAgentLauncher(pathname: string): boolean {
  const normalized = pathname.split('?')[0].replace(/\/+$/, '') || '/'
  return INLINE_AGENT_ENTRY_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  )
}
