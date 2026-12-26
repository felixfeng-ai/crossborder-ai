import apiClient from '@/api/client'
import type {
  DailyPlanResponse,
  TimelineResponse,
} from '@/features/agent-work/types'

import type { WorkspaceBootstrap } from './workspace-context'

export interface InitialWorkbenchResponse {
  bootstrap: WorkspaceBootstrap
  workspace_id: string | null
  daily_plan: DailyPlanResponse | null
  timeline: TimelineResponse | null
}

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'
}

/**
 * App 与 Web 共用同一套 Agent 工作区运行面。
 * Web 通过独立 baseURL 访问，认证和工作区请求头仍由统一 axios 客户端注入。
 */
export async function getWorkspaceBootstrap(): Promise<WorkspaceBootstrap> {
  const response = await apiClient.get<WorkspaceBootstrap>(
    '/api/mobile/v1/bootstrap',
    {
      baseURL: '',
    },
  )
  return response.data
}

/** Web 工作台首屏聚合：工作区、今日计划和最近工作流一次返回。 */
export async function getWorkbenchInitial(
  preferredWorkspaceId?: string | null,
): Promise<InitialWorkbenchResponse> {
  const response = await apiClient.get<InitialWorkbenchResponse>(
    '/api/mobile/v1/workbench/initial',
    {
      baseURL: '',
      params: {
        timezone: browserTimeZone(),
        ...(preferredWorkspaceId
          ? { workspace_id: preferredWorkspaceId }
          : {}),
      },
    },
  )
  return response.data
}
