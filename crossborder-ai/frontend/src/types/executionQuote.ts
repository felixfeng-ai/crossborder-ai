export interface ExecutionQuoteAction {
  action_id: string
  title: string
  summary: string
  platform: string
  target_type: string
  target_id: string
  kind: string
  writes_external_platform: boolean
  uses_external_provider: boolean
  irreversible: boolean
  requires_permission: boolean
  risk_level: string
  credit_cost: number
}

export interface ExecutionQuote {
  id: string
  quote_id: string
  capability: string
  target_id: string
  status: string
  title: string
  summary: string
  total_credits: number
  available_credits: number
  sufficient_credits: boolean
  charge_mode: string
  charge_mode_label: string
  refund_policy: string
  refund_policy_label: string
  actions: ExecutionQuoteAction[]
  warnings: string[]
  blocking_reasons: string[]
  expires_at: string | null
  created_at: string | null
}
