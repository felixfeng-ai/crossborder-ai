export type JourneyStageStatus =
  | 'completed'
  | 'current'
  | 'pending'
  | 'attention'
  | 'blocked'

export interface JourneyStage {
  id: string
  label: string
  status: JourneyStageStatus
  detail: string
  completed_at: string | null
  href: string | null
}

export interface JourneyNextAction {
  id: string
  kind: 'decision' | 'agent' | 'wait' | 'monitor'
  title: string
  reason: string
  priority: number
  href: string
  capability: string
  estimated_credits: number | null
  blocking: boolean
  product_id: string | null
  product_title: string | null
  expected_outcome?: string | null
  risk_note?: string | null
  decision_prompt?: string | null
}

export interface ProductJourney {
  product_id: string
  product_title: string
  completion_percent: number
  stages: JourneyStage[]
  missing_items: string[]
  next_action: JourneyNextAction | null
  next_actions: JourneyNextAction[]
  launch_task: ProductLaunchTaskSummary | null
  generated_at: string
}

export interface ProductLaunchTaskSummary {
  id: string
  status: string
  current_step: string
  version: number
  href: string
  updated_at: string
}

export interface ProductLaunchAgentTask {
  task_id: string
  status: string
  summary: string
  error: string | null
  recorded_at?: string
}

export interface ProductLaunchSnapshot {
  product_id: string
  product_title: string
  completion_percent: number
  current_stage: string
  stages: JourneyStage[]
  missing_items: string[]
  next_action: JourneyNextAction | null
  next_actions: JourneyNextAction[]
  last_agent_task?: ProductLaunchAgentTask | null
}

/** 严格校验最小快照结构，避免任务详情把任意 result JSON 当作商品任务展示。 */
export function parseProductLaunchSnapshot(
  result: Record<string, unknown> | null | undefined,
): ProductLaunchSnapshot | null {
  if (
    !result ||
    typeof result.product_id !== 'string' ||
    typeof result.product_title !== 'string' ||
    !Array.isArray(result.stages)
  ) {
    return null
  }
  return result as unknown as ProductLaunchSnapshot
}
