import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  PREVIEW_MODE,
  getBootstrap,
  getAgentQuote,
  getAgentControl,
  cancelAgentTurn,
  getMobileAppConfig,
  getReleaseDetail,
  getAdLaunchDrafts,
  getDailyPlan,
  getManualTodos,
  getImageAssets,
  getCommerceStores,
  getComplianceReportDetail,
  getComplianceReports,
  getMarketingCampaigns,
  getValidationDetail,
  getValidations,
  generateValidationDecision,
  getAgentTurn,
  getNotifications,
  getNotificationPreferences,
  getTimeline,
  getWorkItem,
  linkCustomerOrder,
  regenerateGeneratedMedia,
  saveGeneratedMediaToLibrary,
  saveReplyDraft,
  pauseAdLaunchDraft,
  setAgentPaused,
  retryAgentTurn,
  submitAgentTurn,
  submitWorkItemCommand,
  analyzeManualTodo,
  cancelManualTodo,
  completeManualTodo,
  createManualTodo,
  reopenManualTodo,
  rescheduleManualTodo,
  updateManualTodo,
  takeoverCustomerThread,
  updateNotificationPreferences,
} from "./client";
import {
  getPreviewBootstrap,
  getPreviewDailyPlan,
  getPreviewAgentTurn,
  getPreviewNotifications,
  getPreviewTimeline,
  getPreviewWorkItem,
  previewCommand,
} from "./preview";
import type {
  AdLaunchDraftListResponse,
  CommerceStore,
  NotificationItem,
  NotificationPreferences,
  ComplianceReportDetail,
  ComplianceReportListResponse,
  ValidationDetail,
  ValidationListResponse,
  ManualTodoSummary,
  ManualTodoListResponse,
} from "./types";
import type { ChannelSelection } from "@/features/commerce/channel-selection";
import {
  buildOfflineCacheKey,
  buildSessionCacheKey,
} from "@/storage/offline-cache";
import {
  fetchWithOfflineCache,
  fetchWithOfflineCacheValue,
  type OfflineQueryResult,
} from "./offlineQueries";

const PREVIEW_VALIDATION_ID = "33333333-3333-4333-8333-333333333333";
const PREVIEW_VALIDATION_TASK_ID = "44444444-4444-4444-8444-444444444444";
const PREVIEW_COMPLIANCE_ID = "67676767-6767-4767-8767-676767676767";

function previewOfflineCached() {
  const search = (
    globalThis as { location?: { search?: string } }
  ).location?.search;
  return (
    PREVIEW_MODE &&
    typeof search === "string" &&
    /[?&]offline=1/.test(search)
  );
}

function previewOfflineResult<T>(value: T): OfflineQueryResult<T> {
  const cached = previewOfflineCached();
  return {
    value,
    cached,
    cachedAt: cached ? "2026-12-18T06:40:00.000Z" : null,
  };
}

const previewValidationList: ValidationListResponse = {
  total: 2,
  items: [
    {
      id: PREVIEW_VALIDATION_ID,
      product_name: "便携式咖啡萃取器",
      product_type: "hardware",
      market: "US",
      language: "en",
      status: "running",
      hypothesis: "通勤人群愿意为稳定浓缩咖啡体验付费",
      evidence_target: "refundable_reservation",
      test_budget: 1200,
      test_budget_currency: "USD",
      landing_page_status: "published",
      latest_decision: "adjust",
      latest_decision_rationale: "已有初步兴趣，继续优化卖点后再验证。",
      updated_at: "2026-12-18T07:30:00.000Z",
    },
    {
      id: "55555555-5555-4555-8555-555555555555",
      product_name: "Terra Body Oil",
      product_type: "beauty",
      market: "US",
      language: "en",
      status: "completed",
      hypothesis: "节日礼赠场景能形成可退款预订",
      evidence_target: "refundable_reservation",
      test_budget: 800,
      test_budget_currency: "USD",
      landing_page_status: "published",
      latest_decision: "continue",
      latest_decision_rationale: "已达到目标证据门槛，建议进入下一阶段。",
      updated_at: "2026-12-17T12:00:00.000Z",
    },
  ],
};

// 合规预览覆盖待复核与已阻断两种真实状态，避免 Expo 预览只剩空页面。
const previewComplianceReports: ComplianceReportListResponse = {
  total: 2,
  items: [
    {
      id: PREVIEW_COMPLIANCE_ID,
      subject_type: "listing",
      subject_id: "77777777-7777-4777-8777-777777777777",
      subject_version: 3,
      title: "AMAZON · 便携式咖啡萃取器",
      status: "needs_review",
      risk_level: "medium",
      ruleset_version: "compliance-v1|ip-2026-11-13.1|policy-2026-11-13",
      policy_manifest_version: "2026-11-13",
      policy_sources: [
        {
          id: "policy-amazon-claims",
          title: "Amazon 商品宣称与认证要求",
          platform: "amazon",
          market: "US",
          version: "2026-11-13",
          source_url: "https://sellercentral.amazon.com/help/hub/reference/",
        },
      ],
      coverage: {
        listing_text: "checked",
        ip_text: "checked",
        ip_image: "not_checked",
        policy_reference: "matched",
      },
      finding_count: 1,
      blocking_count: 0,
      manual_review_status: "pending",
      manual_review_note: null,
      reviewed_at: null,
      is_current: true,
      is_stale: false,
      checked_at: "2026-12-19T02:10:00.000Z",
      recheck_due_at: "2026-12-26T02:10:00.000Z",
      created_at: "2026-12-19T02:10:00.000Z",
      updated_at: "2026-12-19T02:10:00.000Z",
    },
    {
      id: "88888888-8888-4888-8888-888888888888",
      subject_type: "marketing_copy",
      subject_id: "99999999-9999-4999-8999-999999999999",
      subject_version: 2,
      title: "TIKTOK A · 营销文案",
      status: "blocked",
      risk_level: "high",
      ruleset_version: "compliance-v1|marketing_copy|policy-2026-11-13",
      policy_manifest_version: "2026-11-13",
      policy_sources: [],
      coverage: {
        marketing_copy_text: "checked",
        policy_reference: "not_found",
      },
      finding_count: 1,
      blocking_count: 1,
      manual_review_status: "not_required",
      manual_review_note: null,
      reviewed_at: null,
      is_current: true,
      is_stale: false,
      checked_at: "2026-12-18T13:20:00.000Z",
      recheck_due_at: "2026-12-25T13:20:00.000Z",
      created_at: "2026-12-18T13:20:00.000Z",
      updated_at: "2026-12-18T13:20:00.000Z",
    },
  ],
};

const previewComplianceDetail: ComplianceReportDetail = {
  ...previewComplianceReports.items[0],
  findings: [
    {
      id: "finding-certification",
      code: "CERTIFICATION_CLAIM_WITHOUT_EVIDENCE",
      category: "certification",
      severity: "medium",
      status: "open",
      title: "认证声明缺少证据",
      detail: "Listing 中出现了 CE 认证宣称，但还没有登记对应凭证。",
      remediation: "补充证书编号、发证机构和有效期，或移除认证表达后复检。",
      source: "ip_risk",
      source_ref_id: null,
      evidence: { claim: "CE certified" },
      created_at: "2026-12-19T02:10:00.000Z",
    },
  ],
  reviews: [],
};

const previewValidationDetail: ValidationDetail = {
  ...previewValidationList.items[0],
  price_amount: 129,
  price_currency: "USD",
  target_customer: "每天通勤、但不想放弃手冲咖啡的上班族",
  primary_channel: "both",
  plan: {},
  result: {},
  product_image_url: null,
  landing_page: {
    id: "66666666-6666-4666-8666-666666666666",
    status: "published",
    public_path: "/v/coffee-preview",
    published_at: "2026-12-17T10:00:00.000Z",
  },
  delivery: {
    experiment_id: PREVIEW_VALIDATION_ID,
    campaign_id: "77777777-7777-4777-8777-777777777777",
    budget_currency: "USD",
    test_budget: 1200,
    linked_draft_count: 1,
    active_draft_count: 1,
    paused_ready_count: 0,
    committed_budget: 300,
    provider_spend: 86,
    impressions: 12840,
    clicks: 214,
    remaining_budget: 900,
    landing_page_published: true,
    public_path: "/v/coffee-preview",
    drafts: [],
  },
  evidence_summary: {
    total_events: 23,
    qualified_events: 22,
    unverified_events: 1,
    by_type: { page_view: 18, cta_click: 4, lead: 1 },
    by_level: { E0: 18, E1: 4, E2: 1, E3: 0, E4: 0 },
    highest_level: "E2",
    target_level: "E3",
    target_met: false,
    target_count: 0,
    required_count: 1,
    budget_limit: 1200,
    budget_spent: 86,
    committed_budget: 300,
    available_budget: 814,
    budget_remaining: 1114,
    budget_currency: "USD",
    exhausted: false,
    rules_version: "validation-v1",
  },
  latest_decision: {
    id: "88888888-8888-4888-8888-888888888888",
    experiment_id: PREVIEW_VALIDATION_ID,
    decision: "adjust",
    rationale: "已经出现点击和留资，但尚未形成可退款预订，建议调整卖点后继续验证。",
    summary: {},
    rules_version: "validation-v1",
    created_at: "2026-12-18T07:30:00.000Z",
  },
  recent_evidence: [
    {
      id: "99999999-9999-4999-8999-999999999998",
      event_type: "lead",
      level: "E2",
      source: "public_page",
      occurred_at: "2026-12-18T06:40:00.000Z",
      value_amount: 0,
      currency: null,
      cost_amount: 0,
      cost_currency: null,
      verification_status: "recorded",
      created_at: "2026-12-18T06:40:00.000Z",
    },
  ],
};

const previewAdLaunchDrafts: AdLaunchDraftListResponse = {
  total: 2,
  items: [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      title: "咖啡萃取器 · 美国需求验证",
      channel: "youtube",
      status: "active",
      provider_status: "ENABLED",
      market: "US",
      language: "en",
      daily_budget: 25,
      total_budget: 100,
      currency: "USD",
      duration_days: 4,
      validation_experiment_id: PREVIEW_VALIDATION_ID,
      validation_product_name: "便携式咖啡萃取器",
      validation_status: "running",
      latest_action_status: "succeeded",
      pending_work_item_id: null,
      can_pause: true,
      status_synced_at: "2026-12-18T07:20:00.000Z",
      error: null,
      updated_at: "2026-12-18T07:20:00.000Z",
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      title: "Terra Body Oil · 节日礼赠",
      channel: "youtube",
      status: "paused_ready",
      provider_status: "PAUSED",
      market: "US",
      language: "en",
      daily_budget: 20,
      total_budget: 80,
      currency: "USD",
      duration_days: 4,
      validation_experiment_id: "55555555-5555-4555-8555-555555555555",
      validation_product_name: "Terra Body Oil",
      validation_status: "completed",
      latest_action_status: "awaiting_confirmation",
      pending_work_item_id: PREVIEW_VALIDATION_TASK_ID,
      can_pause: false,
      status_synced_at: "2026-12-18T06:50:00.000Z",
      error: null,
      updated_at: "2026-12-18T06:50:00.000Z",
    },
  ],
};

export function useBootstrapQuery(token: string | null) {
  return useQuery({
    queryKey: ["mobile", "bootstrap", token],
    enabled: Boolean(token),
    staleTime: 30_000,
    queryFn: async () =>
      PREVIEW_MODE
        ? getPreviewBootstrap()
        : fetchWithOfflineCacheValue(
            buildSessionCacheKey("bootstrap"),
            () => getBootstrap(token!),
            7 * 24 * 60 * 60 * 1000,
          ),
  });
}

export function useAgentControlQuery(
  token: string | null,
  workspaceId: string | null,
) {
  return useQuery({
    queryKey: ["mobile", "agent-control", workspaceId],
    enabled: Boolean(token && workspaceId),
    staleTime: 15_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return {
          paused: false,
          frozen_action_count: 0,
          policies: [],
        };
      }
      return getAgentControl(token!, workspaceId!);
    },
  });
}

export function useSetAgentPausedMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (paused: boolean) => {
      if (PREVIEW_MODE) {
        return {
          paused,
          frozen_action_count: paused ? 1 : 0,
          policies: [],
        };
      }
      return setAgentPaused(token!, workspaceId!, paused);
    },
    onSuccess: async (data) => {
      queryClient.setQueryData(
        ["mobile", "agent-control", workspaceId],
        data,
      );
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "timeline", workspaceId],
      });
    },
  });
}

export function useTimelineQuery(
  token: string | null,
  workspaceId: string | null,
  channel?: ChannelSelection | null,
) {
  return useQuery({
    queryKey: [
      "mobile",
      "timeline",
      workspaceId,
      channel?.channelType,
      channel?.channelId,
    ],
    enabled: Boolean(token && workspaceId),
    staleTime: 10_000,
    // SSE 断线时仍保留低频回退刷新，避免任务状态永久停留在旧版本。
    refetchInterval: PREVIEW_MODE ? false : 15_000,
    queryFn: async () => {
      if (PREVIEW_MODE) return getPreviewTimeline();
      const channelScope = [
        channel?.channelType || "all",
        channel?.channelId || "all",
      ].join("-");
      return fetchWithOfflineCacheValue(
        buildOfflineCacheKey(
          workspaceId!,
          `timeline:${channelScope}`,
        ),
        () =>
          getTimeline(
            token!,
            workspaceId!,
            undefined,
            undefined,
            channel?.channelType,
            channel?.channelId,
          ),
        7 * 24 * 60 * 60 * 1000,
      );
    },
  });
}

export function useWorkItemQuery(
  token: string | null,
  workspaceId: string | null,
  workItemId: string,
) {
  return useQuery({
    queryKey: ["mobile", "work-item", workspaceId, workItemId],
    enabled: Boolean(token && workspaceId && workItemId),
    staleTime: 5_000,
    refetchInterval: PREVIEW_MODE ? false : 10_000,
    queryFn: async () =>
      PREVIEW_MODE
        ? getPreviewWorkItem(workItemId)
        : await getWorkItem(token!, workspaceId!, workItemId),
  });
}

export function useDailyPlanQuery(
  token: string | null,
  workspaceId: string | null,
  channel?: ChannelSelection | null,
) {
  return useQuery({
    queryKey: [
      "mobile",
      "daily-plan",
      workspaceId,
      channel?.channelType,
      channel?.channelId,
    ],
    enabled: Boolean(token && workspaceId),
    staleTime: 30_000,
    refetchInterval: PREVIEW_MODE ? false : 60_000,
    queryFn: async () => {
      if (PREVIEW_MODE) return getPreviewDailyPlan();
      const channelScope = [
        channel?.channelType || "all",
        channel?.channelId || "all",
      ].join("-");
      return fetchWithOfflineCacheValue(
        buildOfflineCacheKey(
          workspaceId!,
          `daily-plan:${channelScope}`,
        ),
        () =>
          getDailyPlan(
            token!,
            workspaceId!,
            undefined,
            channel?.channelType,
            channel?.channelId,
          ),
        7 * 24 * 60 * 60 * 1000,
      );
    },
  });
}

export function useManualTodosQuery(
  token: string | null,
  workspaceId: string | null,
  scope: "today" | "upcoming" | "unscheduled" | "all",
  enabled = true,
) {
  return useQuery<ManualTodoListResponse>({
    queryKey: ["mobile", "manual-todos", workspaceId, scope],
    enabled: Boolean(token && workspaceId && enabled),
    staleTime: 15_000,
    refetchInterval: PREVIEW_MODE ? false : 60_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        const plan = getPreviewDailyPlan();
        const items = plan.manual_items ?? [];
        return {
          business_date: plan.business_date,
          timezone: plan.timezone ?? "Asia/Shanghai",
          scope,
          manual_count: items.filter((item) => item.status === "waiting_user")
            .length,
          overdue_count: items.filter((item) => item.is_overdue).length,
          upcoming_count: 0,
          unscheduled_count: 0,
          items: scope === "upcoming" ? [] : items,
        } satisfies ManualTodoListResponse;
      }
      return getManualTodos(token!, workspaceId!, scope);
    },
  });
}

async function invalidateManualTodoQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  workspaceId: string | null,
  workItemId?: string,
) {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: ["mobile", "daily-plan", workspaceId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["mobile", "manual-todos", workspaceId],
    }),
    workItemId
      ? queryClient.invalidateQueries({
          queryKey: ["mobile", "work-item", workspaceId, workItemId],
        })
      : Promise.resolve(),
  ]);
}

export function useCreateManualTodoMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      payload: {
        title: string;
        notes?: string | null;
        due_date?: string | null;
        due_time?: string | null;
        priority: ManualTodoSummary["priority"];
      };
      idempotencyKey: string;
    }) => {
      if (PREVIEW_MODE) {
        return {
          ...input.payload,
          id: "preview-manual-todo",
          work_item_id: "preview-manual-todo",
          status: "waiting_user",
          current_step: "待处理",
          timezone: "Asia/Shanghai",
          is_overdue: false,
          version: 1,
          analysis: { status: "not_requested" },
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        } satisfies ManualTodoSummary;
      }
      return createManualTodo(
        token!,
        workspaceId!,
        input.payload,
        input.idempotencyKey,
      );
    },
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  });
}

export function useUpdateManualTodoMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      workItemId: string;
      payload: Record<string, unknown>;
    }) =>
      updateManualTodo(
        token!,
        workspaceId!,
        input.workItemId,
        input.payload,
      ),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  });
}

export function useCompleteManualTodoMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { workItemId: string; expectedVersion: number }) =>
      completeManualTodo(
        token!,
        workspaceId!,
        input.workItemId,
        input.expectedVersion,
      ),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  });
}

export function useReopenManualTodoMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { workItemId: string; expectedVersion: number }) =>
      reopenManualTodo(
        token!,
        workspaceId!,
        input.workItemId,
        input.expectedVersion,
      ),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  });
}

export function useRescheduleManualTodoMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      workItemId: string;
      dueDate: string;
      dueTime?: string | null;
      reason?: string | null;
      expectedVersion: number;
    }) =>
      rescheduleManualTodo(token!, workspaceId!, input.workItemId, {
        due_date: input.dueDate,
        due_time: input.dueTime,
        reason: input.reason,
        expected_version: input.expectedVersion,
      }),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  });
}

export function useCancelManualTodoMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { workItemId: string; expectedVersion: number }) =>
      cancelManualTodo(
        token!,
        workspaceId!,
        input.workItemId,
        input.expectedVersion,
      ),
    onSuccess: (_, variables) =>
      invalidateManualTodoQueries(
        queryClient,
        workspaceId,
        variables.workItemId,
      ),
  });
}

export function useAnalyzeManualTodoMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (workItemId: string) =>
      analyzeManualTodo(token!, workspaceId!, workItemId),
    onSuccess: (item) =>
      invalidateManualTodoQueries(queryClient, workspaceId, item.id),
  });
}

export function useNotificationsQuery(
  token: string | null,
  workspaceId: string | null,
  channel?: ChannelSelection | null,
) {
  return useQuery({
    queryKey: [
      "mobile",
      "notifications",
      workspaceId,
      channel?.channelType,
      channel?.channelId,
    ],
    enabled: Boolean(token && workspaceId),
    staleTime: 15_000,
    refetchInterval: PREVIEW_MODE ? false : 30_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        // 预览里用 ?empty=1 / ?loading=1 造空态与加载态，方便逐页对照截图。
        const search =
          (globalThis as { location?: { search?: string } }).location?.search ??
          "";
        if (/[?&]empty=1/.test(search)) return [];
        if (/[?&]loading=1/.test(search)) {
          return new Promise<NotificationItem[]>(() => {});
        }
        return getPreviewNotifications();
      }
      const channelScope = [
        channel?.channelType || "all",
        channel?.channelId || "all",
      ].join("-");
      return fetchWithOfflineCacheValue(
        buildOfflineCacheKey(
          workspaceId!,
          `notifications:${channelScope}`,
        ),
        () =>
          getNotifications(
            token!,
            workspaceId!,
            channel?.channelType,
            channel?.channelId,
          ),
        7 * 24 * 60 * 60 * 1000,
      );
    },
  });
}

export function useCommerceStoresQuery(
  token: string | null,
  workspaceId: string | null,
) {
  return useQuery({
    queryKey: ["mobile", "commerce-stores", workspaceId],
    enabled: Boolean(token && workspaceId),
    staleTime: 60_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return [
          {
            channel_type: "shopify",
            channel_id: "preview-shopify",
            name: "Felix Store",
            status: "active",
          },
          {
            channel_type: "amazon",
            channel_id: "preview-amazon",
            name: "Amazon US",
            status: "active",
          },
        ] satisfies CommerceStore[];
      }
      return getCommerceStores(token!, workspaceId!);
    },
  });
}

export function useMarketingCampaignsQuery(
  token: string | null,
  workspaceId: string | null,
) {
  return useQuery({
    queryKey: ["mobile", "marketing-campaigns", workspaceId],
    enabled: Boolean(token && workspaceId),
    staleTime: 30_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return [
          {
            id: "99999999-9999-4999-8999-999999999999",
            title: "夏日收纳上新",
            objective: "conversion",
            platform: "tiktok",
            market: "US",
            language: "en",
            status: "planning",
            budget_credits: 120,
            spent_credits: 18,
            updated_at: new Date().toISOString(),
          },
        ];
      }
      return getMarketingCampaigns(token!, workspaceId!);
    },
  });
}

export function useValidationsQuery(
  token: string | null,
  workspaceId: string | null,
) {
  return useQuery<OfflineQueryResult<ValidationListResponse>>({
    queryKey: ["mobile", "validations", workspaceId],
    enabled: Boolean(token && workspaceId),
    staleTime: 20_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return previewOfflineResult(previewValidationList);
      }
      const cacheKey = buildOfflineCacheKey(workspaceId!, "validations");
      return fetchWithOfflineCache(cacheKey, () =>
        getValidations(token!, workspaceId!),
      );
    },
  });
}

export function useValidationDetailQuery(
  token: string | null,
  workspaceId: string | null,
  experimentId: string | null,
) {
  return useQuery<OfflineQueryResult<ValidationDetail>>({
    queryKey: ["mobile", "validation", workspaceId, experimentId],
    enabled: Boolean(token && workspaceId && experimentId),
    staleTime: 15_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return previewOfflineResult(previewValidationDetail);
      }
      const cacheKey = buildOfflineCacheKey(
        workspaceId!,
        `validation-${experimentId}`,
      );
      return fetchWithOfflineCache(cacheKey, () =>
        getValidationDetail(token!, workspaceId!, experimentId!),
      );
    },
  });
}

export function useGenerateValidationDecisionMutation(
  token: string | null,
  workspaceId: string | null,
  experimentId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (PREVIEW_MODE) {
        return previewValidationDetail.latest_decision;
      }
      return generateValidationDecision(
        token!,
        workspaceId!,
        experimentId!,
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["mobile", "validation", workspaceId, experimentId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["mobile", "validations", workspaceId],
        }),
      ]);
    },
  });
}

/** 合规报告列表支持当前离线回看；401/403/404 不返回旧缓存。 */
export function useComplianceReportsQuery(
  token: string | null,
  workspaceId: string | null,
) {
  return useQuery<OfflineQueryResult<ComplianceReportListResponse>>({
    queryKey: ["mobile", "compliance-reports", workspaceId],
    enabled: Boolean(token && workspaceId),
    staleTime: 20_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return previewOfflineResult(previewComplianceReports);
      }
      const cacheKey = buildOfflineCacheKey(workspaceId!, "compliance-reports");
      return fetchWithOfflineCache(cacheKey, () =>
        getComplianceReports(token!, workspaceId!),
      );
    },
  });
}

/** 合规详情只缓存已经脱敏的报告、发现项和复核说明。 */
export function useComplianceReportDetailQuery(
  token: string | null,
  workspaceId: string | null,
  reportId: string | null,
) {
  return useQuery<OfflineQueryResult<ComplianceReportDetail>>({
    queryKey: ["mobile", "compliance-report", workspaceId, reportId],
    enabled: Boolean(token && workspaceId && reportId),
    staleTime: 15_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return previewOfflineResult(previewComplianceDetail);
      }
      const cacheKey = buildOfflineCacheKey(
        workspaceId!,
        `compliance-${reportId}`,
      );
      return fetchWithOfflineCache(cacheKey, () =>
        getComplianceReportDetail(token!, workspaceId!, reportId!),
      );
    },
  });
}

export function useAdLaunchDraftsQuery(
  token: string | null,
  workspaceId: string | null,
) {
  return useQuery<OfflineQueryResult<AdLaunchDraftListResponse>>({
    queryKey: ["mobile", "ad-launch-drafts", workspaceId],
    enabled: Boolean(token && workspaceId),
    staleTime: 20_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return previewOfflineResult(previewAdLaunchDrafts);
      }
      const cacheKey = buildOfflineCacheKey(workspaceId!, "ad-launch-drafts");
      return fetchWithOfflineCache(cacheKey, () =>
        getAdLaunchDrafts(token!, workspaceId!),
      );
    },
  });
}

export function usePauseAdLaunchDraftMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      draftId: string;
      idempotencyKey: string;
    }) => {
      if (PREVIEW_MODE) {
        return {
          action_run_id: "preview-action-run",
          work_item_id: PREVIEW_VALIDATION_TASK_ID,
          status: "queued",
          action_id: "ads.campaign.pause",
        };
      }
      return pauseAdLaunchDraft(
        token!,
        workspaceId!,
        input.draftId,
        input.idempotencyKey,
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["mobile", "ad-launch-drafts", workspaceId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["mobile", "timeline", workspaceId],
        }),
      ]);
    },
  });
}

export function useImageAssetsQuery(
  token: string | null,
  workspaceId: string | null,
) {
  return useQuery({
    queryKey: ["mobile", "image-assets", workspaceId],
    enabled: Boolean(token && workspaceId),
    staleTime: 15_000,
    queryFn: async () => {
      if (PREVIEW_MODE) return [];
      return getImageAssets(token!, workspaceId!);
    },
  });
}

export function useNotificationPreferencesQuery(
  token: string | null,
  workspaceId: string | null,
) {
  return useQuery({
    queryKey: ["mobile", "notification-preferences", workspaceId],
    enabled: Boolean(token && workspaceId),
    staleTime: 30_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return {
          morning_brief: true,
          day_closeout: true,
          needs_action: true,
          action_failed: true,
          authorization_expired: true,
          quiet_start_hour: 22,
          quiet_end_hour: 8,
          timezone: "Asia/Shanghai",
        } satisfies NotificationPreferences;
      }
      return getNotificationPreferences(token!, workspaceId!);
    },
  });
}

export function useUpdateNotificationPreferencesMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<NotificationPreferences>) => {
      if (PREVIEW_MODE) {
        const current =
          queryClient.getQueryData<NotificationPreferences>([
            "mobile",
            "notification-preferences",
            workspaceId,
          ]);
        return { ...(current as NotificationPreferences), ...payload };
      }
      return updateNotificationPreferences(token!, workspaceId!, payload);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(
        ["mobile", "notification-preferences", workspaceId],
        data,
      );
    },
  });
}

export function useAgentTurnQuery(
  token: string | null,
  workspaceId: string | null,
  turnId: string,
) {
  return useQuery({
    queryKey: ["mobile", "agent-turn", workspaceId, turnId],
    enabled: Boolean(token && workspaceId && turnId),
    staleTime: 1_000,
    refetchInterval: PREVIEW_MODE ? false : 3_000,
    queryFn: async () =>
      PREVIEW_MODE
        ? getPreviewAgentTurn(turnId)
        : await getAgentTurn(token!, workspaceId!, turnId),
  });
}

export function useAgentQuoteMutation(
  token: string | null,
  workspaceId: string | null,
) {
  return useMutation({
    mutationFn: async () => {
      if (PREVIEW_MODE) {
        return {
          action: "agent_run",
          feature: "agent",
          estimated_credits: 1,
          available_credits: 6,
          reserved_credits: 0,
          plan: "standard",
          entitled: true,
          sufficient_credits: true,
          can_execute: true,
          blocking_code: null,
          blocking_reason: null,
        } as const;
      }
      return getAgentQuote(token!, workspaceId!);
    },
  });
}

export function useCancelAgentTurnMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (turnId: string) => {
      if (PREVIEW_MODE) {
        return {
          agent_turn_id: turnId,
          task_id: "preview-task",
          status: "cancelled",
          task_status: "cancelled",
        };
      }
      return cancelAgentTurn(token!, workspaceId!, turnId);
    },
    onSuccess: async (_data, turnId) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["mobile", "agent-turn", workspaceId, turnId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["mobile", "timeline", workspaceId],
        }),
      ]);
    },
  });
}

export function useRetryAgentTurnMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      turnId: string;
      idempotencyKey: string;
    }) => {
      if (PREVIEW_MODE) {
        return {
          agent_turn_id: "55555555-5555-4555-8555-555555555555",
          status: "pending",
          conversation_id: "88888888-8888-4888-8888-888888888888",
          created_work_item_ids: [
            "11111111-1111-4111-8111-111111111111",
          ],
          stream_url: null,
          contract_version: "1",
        };
      }
      return retryAgentTurn(
        token!,
        workspaceId!,
        input.turnId,
        input.idempotencyKey,
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "timeline", workspaceId],
      });
    },
  });
}

export function useMobileAppConfigQuery() {
  return useQuery({
    queryKey: ["mobile", "app-config"],
    staleTime: 5 * 60_000,
    queryFn: async () =>
      PREVIEW_MODE
        ? {
            minimum_version: "1.0.0",
            recommended_version: "1.0.0",
            force_update_below: "1.0.0",
            download_url: "https://veyaship.com/#download",
          }
        : getMobileAppConfig(),
  });
}

export function useReleaseQuery(
  token: string | null,
  version: string,
) {
  return useQuery({
    queryKey: ["mobile", "release", version],
    enabled: Boolean(token && version),
    staleTime: 10 * 60_000,
    queryFn: async () => {
      if (PREVIEW_MODE) {
        return {
          id: version,
          version,
          released_at: "2026-12-19",
          title: `VeyaShip ${version} 版本更新`,
          summary: "本次版本聚焦随身 Agent 的可靠性、离线恢复与账号安全。",
          sections: [
            {
              kind: "new",
              title: "新增",
              items: ["Agent 提交前展示积分报价并确认。"],
            },
          ],
        };
      }
      return getReleaseDetail(token!, version);
    },
  });
}

export function useConfirmWorkItemMutation(
  token: string | null,
  workspaceId: string | null,
  workItemId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      action: "confirm" | "choose" | "input" | "retry";
      actionId: string;
      expectedVersion: number;
      payload?: Record<string, unknown>;
      idempotencyKey: string;
    }) => {
      if (PREVIEW_MODE) return previewCommand();
      return submitWorkItemCommand(
        token!,
        workspaceId!,
        workItemId,
        {
          action: input.action,
          action_id: input.actionId,
          expected_version: input.expectedVersion,
          payload: input.payload ?? {},
        },
        input.idempotencyKey,
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "timeline", workspaceId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "work-item", workspaceId, workItemId],
      });
    },
  });
}

export function useSubmitAgentTurnMutation(
  token: string | null,
  workspaceId: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      input_type: "text" | "voice" | "image" | "link";
      text?: string;
      source_url?: string;
      asset_ids?: string[];
      audio_asset_id?: string;
      work_item_id?: string;
      conversation_id?: string;
      campaign_id?: string;
      idempotencyKey: string;
    }) => {
      if (PREVIEW_MODE) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        return {
          agent_turn_id: "55555555-5555-4555-8555-555555555555",
          status: "pending",
          conversation_id: "88888888-8888-4888-8888-888888888888",
          created_work_item_ids: [
            "11111111-1111-4111-8111-111111111111",
          ],
          stream_url: null,
          contract_version: "1",
        };
      }
      const { idempotencyKey, ...payload } = input;
      return submitAgentTurn(
        token!,
        workspaceId!,
        payload,
        idempotencyKey,
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "timeline", workspaceId],
      });
    },
  });
}

export function useSaveGeneratedMediaMutation(
  token: string | null,
  workspaceId: string | null,
  workItemId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (PREVIEW_MODE) {
        return { asset_ids: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"] };
      }
      return saveGeneratedMediaToLibrary(token!, workspaceId!, workItemId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "image-assets", workspaceId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "work-item", workspaceId, workItemId],
      });
    },
  });
}

export function useRegenerateGeneratedMediaMutation(
  token: string | null,
  workspaceId: string | null,
  workItemId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      expectedVersion: number;
      prompt: string;
      referenceAssetIds: string[];
      idempotencyKey: string;
    }) => {
      if (PREVIEW_MODE) {
        return {
          action_run_id: "preview-regenerate",
          status: "queued",
          work_item_version: input.expectedVersion + 1,
        };
      }
      return regenerateGeneratedMedia(
        token!,
        workspaceId!,
        workItemId,
        {
          expected_version: input.expectedVersion,
          prompt: input.prompt,
          reference_asset_ids: input.referenceAssetIds,
        },
        input.idempotencyKey,
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "work-item", workspaceId, workItemId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "timeline", workspaceId],
      });
    },
  });
}

export function useSaveReplyDraftMutation(
  token: string | null,
  workspaceId: string | null,
  workItemId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      threadId: string;
      mode: "edit" | "translate";
      bodyText?: string;
      sellerInstruction?: string;
      language?: string;
      targetLanguage?: string;
    }) => {
      if (PREVIEW_MODE) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return {
          id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
          thread_id: input.threadId,
          version: 2,
          language: input.targetLanguage ?? "en",
          source_language: input.mode === "translate" ? "zh" : null,
          body_text:
            input.bodyText ??
            "Your parcel is expected to arrive within two days.",
          status: "ready",
        };
      }
      return saveReplyDraft(token!, workspaceId!, input.threadId, {
        mode: input.mode,
        body_text: input.bodyText,
        seller_instruction: input.sellerInstruction,
        language: input.language,
        target_language: input.targetLanguage,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "work-item", workspaceId, workItemId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "timeline", workspaceId],
      });
    },
  });
}

export function useTakeoverCustomerThreadMutation(
  token: string | null,
  workspaceId: string | null,
  workItemId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (threadId: string) => {
      if (PREVIEW_MODE) {
        return {
          thread_id: threadId,
          assigned_user_id: "preview-user",
          assigned_to_me: true,
          status: "waiting_user",
          priority: "urgent",
        };
      }
      return takeoverCustomerThread(token!, workspaceId!, threadId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "work-item", workspaceId, workItemId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "timeline", workspaceId],
      });
    },
  });
}

export function useLinkCustomerOrderMutation(
  token: string | null,
  workspaceId: string | null,
  workItemId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      threadId: string;
      shopifyChannelId: string;
      externalOrderId: string;
    }) => {
      if (PREVIEW_MODE) {
        return {
          status: "linked",
          order: {
            order_name: "#1001",
            financial_status: "paid",
            fulfillment_status: "fulfilled",
            tracking_company: "UPS",
            tracking_number: "1Z999",
            tracking_url: "https://tracking.example.com/1Z999",
          },
          work_item_status: "running",
          requires_action: "none",
        };
      }
      return linkCustomerOrder(
        token!,
        workspaceId!,
        input.threadId,
        {
          shopify_channel_id: input.shopifyChannelId,
          external_order_id: input.externalOrderId,
        },
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "work-item", workspaceId, workItemId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["mobile", "timeline", workspaceId],
      });
    },
  });
}
