import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { MarketingCampaignBar } from '@/components/agent/MarketingCampaignBar'
import { useWorkspaceContextStore } from '@/features/workspace-context/workspace-context-store'
import { useAuthStore } from '@/stores/authStore'
import {
  agentContextPreferenceKey,
  readContextCollapsed,
  writeContextCollapsed,
} from '@/lib/agent/contextPreferences'

/** 营销 Agent 顶部上下文：折叠后只保留活动摘要和入口。 */
export function AgentContextHeader({
  campaignId,
  onCampaignChange,
  conversationControl,
}: {
  campaignId: string
  onCampaignChange: (campaignId: string) => void
  conversationControl?: ReactNode
}) {
  const userId = useAuthStore((state) => state.user?.id)
  const workspaceId = useWorkspaceContextStore((state) => state.activeWorkspaceId)
  const storageKey = useMemo(
    () =>
      agentContextPreferenceKey({
        userId: userId == null ? '' : String(userId),
        workspaceId,
        mode: 'marketing',
        campaignId,
      }),
    [campaignId, userId, workspaceId],
  )
  const [collapsed, setCollapsed] = useState(() =>
    readContextCollapsed(storageKey, true),
  )

  useEffect(() => {
    setCollapsed(readContextCollapsed(storageKey, true))
  }, [storageKey])

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current
      writeContextCollapsed(storageKey, next)
      return next
    })
  }

  return (
    <MarketingCampaignBar
      campaignId={campaignId}
      onCampaignChange={onCampaignChange}
      collapsed={collapsed}
      onToggleCollapsed={toggleCollapsed}
      conversationControl={conversationControl}
    />
  )
}
