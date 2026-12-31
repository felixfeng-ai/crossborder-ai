export type WorkspaceSummary = {
  id: string;
  name: string;
  type: "personal" | "team";
  role: "owner" | "admin" | "operator" | "viewer";
};

export type UserProfile = {
  id: string;
  email: string;
  username: string | null;
  credits: number;
  plan: string;
  created_at: string;
  avatar_url: string | null;
  is_admin: boolean;
};

export type BootstrapResponse = {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  workspaces: WorkspaceSummary[];
  contract_version: string;
};

export type CommerceStore = {
  channel_type: string;
  channel_id: string;
  name: string;
  status: string;
};

export type MarketingCampaign = {
  id: string;
  title: string;
  objective: string;
  platform: string;
  market: string;
  language: string;
  status: string;
  budget_credits: number;
  spent_credits: number;
  updated_at: string | null;
};

/**
 * 交易类事实。amount 是字符串：金额用 float 传会丢精度，
 * currency 必须和它同行，否则前端只能瞎猜该拼 ¥ 还是 $。
 */
export type TimelineCommerce = {
  amount: string | null;
  currency: string | null;
  order_count: number | null;
  thumbnails: string[];
};

export type TimelineItem = {
  id: string;
  kind: string;
  title: string;
  summary: string;
  status: string;
  priority: "urgent" | "attention" | "normal" | string;
  current_step: string;
  requires_action: string;
  version: number;
  due_at: string | null;
  occurred_at: string;
  commerce?: TimelineCommerce | null;
};

export type TimelineResponse = {
  business_date: string;
  timezone?: string;
  items: TimelineItem[];
  next_cursor: string | null;
};

export type AvailableAction = {
  id: string;
  kind: "confirm" | "choose" | "input" | "retry";
  label: string;
  risk: "low" | "medium" | "high";
  expires_at: string | null;
};

export type ActionRunSummary = {
  id: string;
  action_id: string;
  platform: string;
  target_type: string;
  target_id: string;
  status:
    | "planned"
    | "preflight"
    | "awaiting_confirmation"
    | "queued"
    | "executing"
    | "verifying"
    | "succeeded"
    | "retryable_failed"
    | "blocked"
    | "cancelled"
    | "compensated"
    | string;
  risk_level: "low" | "medium" | "high" | string;
  autonomy_level: "suggest" | "confirm" | "auto" | string;
  policy_reason?: string | null;
  requires_dual_approval?: boolean;
  attempt: number;
  external_id: string | null;
  error_code: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export type ActionPreview = {
  action_id: string;
  platform: string;
  target_type: string;
  target_id: string;
  title: string;
  description: string;
  risk: "low" | "medium" | "high" | string;
  fields: {
    label: string;
    value: string;
    emphasis?: boolean;
  }[];
  warning: string | null;
};

export type WorkItemDetail = {
  id: string;
  version: number;
  kind: string;
  title: string;
  summary: string;
  status: string;
  priority: string;
  current_step: string;
  requires_action: string;
  available_actions: AvailableAction[];
  action_runs: ActionRunSummary[];
  action_preview?: ActionPreview | null;
  result: Record<string, unknown> | null;
  customer_context: {
    thread_id: string;
    subject: string | null;
    customer_message: string | null;
    draft_id: string | null;
    draft_version: number | null;
    draft_text: string | null;
    draft_status: string | null;
    language: string | null;
    intent: string | null;
    risk_level: string | null;
    auto_reply_candidate: boolean;
    requires_human: boolean;
    assigned_to_me: boolean;
    attachments: {
      id: string;
      file_name: string;
      content_type: string;
      file_size: number;
      url: string;
    }[];
    order: {
      order_name: string | null;
      financial_status: string | null;
      fulfillment_status: string | null;
      tracking_company: string | null;
      tracking_number: string | null;
      tracking_url: string | null;
    } | null;
    order_candidates: {
      shopify_channel_id: string | null;
      external_order_id: string;
      order_name: string | null;
      financial_status: string | null;
      fulfillment_status: string | null;
      order_created_at: string | null;
      tracking_company: string | null;
      tracking_number: string | null;
      tracking_url: string | null;
      // 后端可按订单回填商品名与金额；缺失时前端降级只显示现有字段。
      product_title?: string | null;
      total_price?: string | null;
      currency?: string | null;
    }[];
  } | null;
  media_result: {
    media_type: "image" | "video" | string;
    task_id: string;
    task_status: string;
    prompt: string | null;
    reference_assets: {
      id: string;
      name: string;
      url: string;
    }[];
    images: string[];
    video_url: string | null;
    error: string | null;
    can_retry: boolean;
  } | null;
  due_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CommandResponse = {
  command_id: string;
  work_item_id: string;
  status: string;
  action_run_id: string | null;
  accepted_at: string;
};

export type ReplyDraft = {
  id: string;
  thread_id: string;
  version: number;
  language: string;
  source_language: string | null;
  body_text: string;
  status: string;
};

export type AgentTurnResponse = {
  agent_turn_id: string;
  status: string;
  conversation_id: string;
  created_work_item_ids: string[];
  stream_url: string | null;
  contract_version: string;
};

export type AgentQuote = {
  action: string;
  feature: string;
  estimated_credits: number;
  available_credits: number;
  reserved_credits: number;
  plan: string;
  entitled: boolean;
  sufficient_credits: boolean;
  can_execute: boolean;
  blocking_code: string | null;
  blocking_reason: string | null;
};

export type AgentTurnControl = {
  agent_turn_id: string;
  task_id: string | null;
  status: string;
  task_status: string | null;
};

export type AgentPolicy = {
  id: string;
  action_id: string;
  autonomy_level: "suggest" | "confirm" | "auto";
  conditions: Record<string, number | boolean>;
  enabled: boolean;
  version: number;
};

export type AgentControl = {
  paused: boolean;
  frozen_action_count: number;
  policies: AgentPolicy[];
};

export type ImageCategory = "product" | "scene" | "photography" | "other";

export type ImageAsset = {
  id: string;
  name: string;
  url: string;
  content_type: string;
  width: number;
  height: number;
  file_size: number;
  sort_order: number;
  category: ImageCategory;
  created_at: string;
  updated_at: string;
};

export type CustomerTakeoverResponse = {
  thread_id: string;
  assigned_user_id: string;
  assigned_to_me: boolean;
  status: string;
  priority: string;
};

export type CustomerOrderSelectionResponse = {
  status: string;
  order: {
    order_name: string | null;
    financial_status: string | null;
    fulfillment_status: string | null;
    tracking_company: string | null;
    tracking_number: string | null;
    tracking_url: string | null;
  } | null;
  work_item_status: string | null;
  requires_action: string | null;
};

export type VoiceTranscriptionResponse = {
  asset_id: string;
  transcript: string;
  language: string;
  duration_ms: number;
  expires_at: string;
  // 服务端回传实际转写通道，豆包降级到 Qwen 时可准确排查。
  provider: string;
  model: string;
};

export type VoiceStreamTicketResponse = {
  ticket: string;
  ws_path: string;
  subprotocol: string;
  expires_at: string;
  sample_rate: number;
  channels: number;
  encoding: string;
  chunk_ms: number;
  max_duration_ms: number;
};

export type SourcingSourceItem = {
  item_id: string;
  title: string;
  url: string;
  image_url?: string | null;
  price?: string | null;
  price_min_cny?: number | null;
  price_max_cny?: number | null;
  moq?: number | null;
  sale_quantity?: number | null;
  shop_name?: string | null;
  location?: string | null;
  is_factory?: boolean;
  factory_inspection?: boolean;
  service_tags?: string[];
};

export type SourcingSearchReport = {
  keyword: string;
  provider: string;
  search_mode: "text" | "image";
  image_search_used: boolean;
  image_fallback_reason?: string | null;
  provider_fallback_reason?: string | null;
  total_count?: number | null;
  observed_at: string;
  items: SourcingSourceItem[];
  limitations: string[];
};

export type AgentStep = {
  label: string;
  status: string;
  action?: string | null;
  duration_ms?: number | null;
  structured?: SourcingSearchReport | null;
  summary?: string | null;
  error?: string | null;
  data?: {
    structured?: SelectionReport | SourcingSearchReport | null;
    [key: string]: unknown;
  };
  links?: { label: string; href: string }[];
};

export type SelectionMarketMetrics = {
  sample_size?: number | null;
  avg_price_usd?: number | null;
  median_price_usd?: number | null;
  price_min_usd?: number | null;
  price_max_usd?: number | null;
  median_monthly_units?: number | null;
  median_purchase_volume_min?: number | null;
  purchase_volume_coverage_pct?: number | null;
  median_reviews?: number | null;
  head_concentration?: number | null;
  data_completeness_pct?: number | null;
};

export type SelectionSegment = {
  key: string;
  label_zh: string;
  keyword: string;
  status: string;
  score: number;
  metrics?: SelectionMarketMetrics;
};

export type SelectionReport = {
  market?: SelectionMarketMetrics;
  segments?: SelectionSegment[];
  recommendation?: {
    top_pick?: string;
    verdict?: string;
    score?: number | null;
    reasons?: string[];
    risks?: string[];
    entry_advice?: string;
  };
  data_quality?: {
    provider?: string;
    sample_size?: number;
    completeness_pct?: number;
    missing_fields?: string[];
    limitations?: string[];
  };
};

export type AgentTurnDetail = {
  agent_turn_id: string;
  status: string;
  input_type: string;
  text: string | null;
  conversation_id: string | null;
  task_status: string | null;
  result_summary: string | null;
  error: string | null;
  task_id?: string | null;
  can_cancel?: boolean;
  can_retry?: boolean;
  steps: AgentStep[];
  created_work_item_ids: string[];
};

export type DailyPlanItem = {
  id: string;
  work_item_id: string;
  title: string;
  category: "decision" | "auto" | "monitor" | "carryover" | string;
  priority_score: number;
  reason: string;
  expected_action: string | null;
  status: string;
};

export type DailyPlanResponse = {
  business_date: string;
  timezone?: string;
  status: string;
  overview: string;
  decision_count: number;
  auto_count: number;
  monitor_count: number;
  carryover_count: number;
  manual_count?: number;
  manual_overdue_count?: number;
  items: DailyPlanItem[];
  manual_items?: ManualTodoSummary[];
};

export type ManualTodoPriority = "normal" | "attention" | "urgent";

export type ManualTodoAnalysis = {
  status: string;
  provider?: string | null;
  summary?: string | null;
  category?: string | null;
  suggested_priority?: ManualTodoPriority | null;
  related_product_id?: string | null;
  related_product_title?: string | null;
  related_campaign_id?: string | null;
  related_campaign_title?: string | null;
  checklist?: string[];
  suggested_agent_prompt?: string | null;
  confidence?: number | null;
  analyzed_at?: string | null;
  error?: string | null;
};

export type ManualTodoSummary = {
  id: string;
  work_item_id: string;
  title: string;
  notes?: string | null;
  status: string;
  priority: ManualTodoPriority;
  current_step: string;
  due_at?: string | null;
  due_date?: string | null;
  due_time?: string | null;
  due_precision?: "date" | "datetime" | null;
  timezone: string;
  is_overdue: boolean;
  completed_at?: string | null;
  version: number;
  analysis: ManualTodoAnalysis;
  created_at: string;
  updated_at: string;
};

export type ManualTodoListResponse = {
  business_date: string;
  timezone: string;
  scope: "today" | "upcoming" | "unscheduled" | "all";
  manual_count: number;
  overdue_count: number;
  upcoming_count: number;
  unscheduled_count: number;
  items: ManualTodoSummary[];
};

export type MobileAppConfig = {
  minimum_version: string;
  recommended_version: string;
  force_update_below: string;
  download_url: string;
};

export type ReleaseSection = {
  kind: "new" | "improved" | "fixed" | string;
  title: string;
  items: string[];
};

export type ReleaseDetail = {
  id: string;
  version: string;
  released_at: string;
  title: string;
  summary: string;
  sections: ReleaseSection[];
};

export type NotificationItem = {
  id: string;
  notification_type: string;
  title: string;
  body: string;
  deep_link: string;
  work_item_id: string | null;
  status: string;
  created_at: string;
  read_at: string | null;
};

export type NotificationPreferences = {
  morning_brief: boolean;
  day_closeout: boolean;
  needs_action: boolean;
  action_failed: boolean;
  authorization_expired: boolean;
  quiet_start_hour: number | null;
  quiet_end_hour: number | null;
  timezone: string;
};

export type ValidationSummary = {
  id: string;
  product_name: string;
  product_type: string;
  market: string;
  language: string;
  status: string;
  hypothesis: string;
  evidence_target: string;
  test_budget: number;
  test_budget_currency: string;
  landing_page_status: string | null;
  latest_decision: string | null;
  latest_decision_rationale: string | null;
  updated_at: string;
};

export type ValidationListResponse = {
  total: number;
  items: ValidationSummary[];
};

export type ValidationEvidenceSummary = {
  total_events: number;
  qualified_events: number;
  unverified_events: number;
  by_type: Record<string, number>;
  by_level: Record<string, number>;
  highest_level: string;
  target_level: string;
  target_met: boolean;
  target_count: number;
  required_count: number;
  budget_limit: number;
  budget_spent: number;
  committed_budget: number;
  available_budget: number;
  budget_remaining: number;
  budget_currency: string;
  exhausted: boolean;
  rules_version: string;
};

export type ValidationDeliverySummary = {
  experiment_id: string;
  campaign_id: string | null;
  budget_currency: string;
  test_budget: number;
  linked_draft_count: number;
  active_draft_count: number;
  paused_ready_count: number;
  committed_budget: number;
  provider_spend: number;
  impressions: number;
  clicks: number;
  remaining_budget: number;
  landing_page_published: boolean;
  public_path: string | null;
  drafts: {
    id: string;
    channel: string;
    status: string;
    provider_status: string | null;
    daily_budget: number;
    duration_days: number;
    total_budget: number;
    currency: string;
    error: string | null;
  }[];
};

export type ValidationDecision = {
  id: string;
  experiment_id: string;
  decision: string;
  rationale: string;
  summary: Record<string, unknown>;
  rules_version: string;
  created_at: string;
};

export type ValidationEvidenceItem = {
  id: string;
  event_type: string;
  level: string;
  source: string;
  occurred_at: string;
  value_amount: number;
  currency: string | null;
  cost_amount: number;
  cost_currency: string | null;
  verification_status: string;
  created_at: string;
};

export type ValidationDetail = Omit<
  ValidationSummary,
  "latest_decision" | "latest_decision_rationale"
> & {
  latest_decision_rationale: string | null;
  price_amount: number;
  price_currency: string;
  target_customer: string;
  primary_channel: string;
  plan: Record<string, unknown>;
  result: Record<string, unknown>;
  product_image_url: string | null;
  landing_page: {
    id: string;
    status: string;
    public_path: string;
    published_at: string | null;
  } | null;
  delivery: ValidationDeliverySummary;
  evidence_summary: ValidationEvidenceSummary;
  latest_decision: ValidationDecision | null;
  recent_evidence: ValidationEvidenceItem[];
};

export type MobileAdLaunchDraft = {
  id: string;
  title: string;
  channel: string;
  status: string;
  provider_status: string | null;
  market: string;
  language: string;
  daily_budget: number;
  total_budget: number;
  currency: string;
  duration_days: number;
  validation_experiment_id: string | null;
  validation_product_name: string | null;
  validation_status: string | null;
  latest_action_status: string | null;
  pending_work_item_id: string | null;
  can_pause: boolean;
  status_synced_at: string | null;
  error: string | null;
  updated_at: string;
};

export type AdLaunchDraftListResponse = {
  total: number;
  items: MobileAdLaunchDraft[];
};

export type ComplianceFinding = {
  id: string;
  code: string;
  category: string;
  severity: string;
  status: string;
  title: string;
  detail: string;
  remediation: string;
  source: string;
  source_ref_id: string | null;
  evidence: Record<string, unknown>;
  created_at: string | null;
};

export type CompliancePolicySource = {
  id: string;
  title: string;
  platform: string;
  market: string;
  version: string;
  source_url: string;
};

export type ComplianceReview = {
  id: string;
  decision: "approve" | "request_changes" | string;
  note: string;
  reviewer_user_id: string | null;
  created_at: string | null;
};

export type ComplianceReportSummary = {
  id: string;
  subject_type: "listing" | "marketing_copy" | string;
  subject_id: string;
  subject_version: number;
  title: string;
  status: string;
  risk_level: string;
  ruleset_version: string;
  policy_manifest_version: string | null;
  policy_sources: CompliancePolicySource[];
  coverage: Record<string, string>;
  finding_count: number;
  blocking_count: number;
  manual_review_status: string;
  manual_review_note: string | null;
  reviewed_at: string | null;
  is_current: boolean;
  is_stale: boolean;
  checked_at: string | null;
  recheck_due_at: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type ComplianceReportDetail = ComplianceReportSummary & {
  findings: ComplianceFinding[];
  reviews: ComplianceReview[];
};

export type ComplianceReportListResponse = {
  total: number;
  items: ComplianceReportSummary[];
};
