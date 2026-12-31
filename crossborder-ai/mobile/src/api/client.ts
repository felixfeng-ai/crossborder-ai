import Constants from "expo-constants";
import { Platform } from "react-native";

import { shouldApplyJsonContentType } from "./request-body";
import { shouldRetryIdempotentUpload } from "../features/media/upload-retry";
import { reportClientEvent } from "../features/observability/client-events";
import { appendUploadFile, type UploadFileSource } from "./upload-file";
import type {
  BootstrapResponse,
  AgentControl,
  AgentQuote,
  AgentTurnControl,
  AgentTurnResponse,
  AgentTurnDetail,
  CommandResponse,
  DailyPlanResponse,
  CustomerTakeoverResponse,
  CustomerOrderSelectionResponse,
  CommerceStore,
  ImageAsset,
  ImageCategory,
  ManualTodoListResponse,
  ManualTodoSummary,
  MarketingCampaign,
  NotificationItem,
  NotificationPreferences,
  MobileAppConfig,
  ReleaseDetail,
  ComplianceReportDetail,
  ComplianceReportListResponse,
  ReplyDraft,
  TimelineResponse,
  VoiceTranscriptionResponse,
  VoiceStreamTicketResponse,
  WorkItemDetail,
  UserProfile,
  AdLaunchDraftListResponse,
  ValidationDecision,
  ValidationDetail,
  ValidationListResponse,
} from "./types";

const configuredUrl = String(
  Constants.expoConfig?.extra?.apiUrl ?? "http://127.0.0.1:8000",
).replace(/\/$/, "");

// 预览只由构建环境显式开启，生产构建不会设置此变量。
export const PREVIEW_MODE = Boolean(Constants.expoConfig?.extra?.previewMode);

function resolveBaseUrl() {
  if (Platform.OS === "android" && configuredUrl.includes("127.0.0.1")) {
    return configuredUrl.replace("127.0.0.1", "10.0.2.2");
  }
  return configuredUrl;
}

export const API_BASE_URL = resolveBaseUrl();

export type AuthTokens = {
  access_token: string;
  // 兼容尚未升级到会话轮换接口的旧生产服务。
  refresh_token?: string | null;
  token_type: string;
  expires_in?: number;
  session_id?: string;
};

export class ApiError extends Error {
  status: number;
  code?: string;
  retryable?: boolean;

  constructor(
    message: string,
    status: number,
    code?: string,
    retryable?: boolean,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
  allowRefresh = true,
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (
    shouldApplyJsonContentType(options.body) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch (error) {
    reportClientEvent("network_failure", "api_failure", 0, path);
    throw error;
  }

  if (!response.ok) {
    reportClientEvent(
      "client_error",
      `http_${Math.floor(response.status / 100)}xx`,
      response.status,
      path,
    );
    if (response.status === 401 && token && allowRefresh) {
      const { useAuthStore } = await import("@/stores/auth");
      const refreshedToken = await useAuthStore
        .getState()
        .refreshSession();
      if (refreshedToken) {
        return request<T>(path, options, refreshedToken, false);
      }
    }
    // Nginx 会在请求进入 FastAPI 前直接返回 HTML 413，需兜底成可操作提示。
    let message =
      response.status === 413
        ? "上传文件超过服务器允许大小，请压缩后重试。"
        : "请求失败，请稍后重试";
    let code: string | undefined;
    let retryable: boolean | undefined;
    try {
      const payload = await response.json();
      const detail = payload.detail;
      if (typeof detail === "string") {
        message = detail;
      } else if (detail && typeof detail === "object") {
        message =
          detail.message || payload.error?.message || message;
        code = detail.code || payload.error?.code;
        retryable =
          typeof detail.retryable === "boolean"
            ? detail.retryable
            : undefined;
      } else {
        message = payload.error?.message || message;
        code = payload.error?.code;
      }
    } catch {
      // Keep the user-safe fallback.
    }
    throw new ApiError(message, response.status, code, retryable);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function login(email: string, password: string) {
  return request<AuthTokens>(
    "/api/v1/auth/login",
    {
      method: "POST",
      body: JSON.stringify({ email, password }),
    },
  );
}

export async function register(
  email: string,
  username: string,
  password: string,
) {
  return request<AuthTokens>(
    "/api/v1/auth/register",
    {
      method: "POST",
      body: JSON.stringify({ email, username, password }),
    },
  );
}

export async function checkUsernameAvailability(username: string) {
  return request<{ username: string; available: boolean }>(
    `/api/v1/auth/username-availability?username=${encodeURIComponent(username)}`,
  );
}

export async function uploadUserAvatar(
  token: string,
  source: UploadFileSource,
) {
  const form = new FormData();
  await appendUploadFile(form, "file", source);
  return request<UserProfile>(
    "/api/v1/users/me/avatar",
    {
      method: "PUT",
      body: form,
    },
    token,
  );
}

export async function createShopifyConnectUrl(token: string, shop: string) {
  return request<{ auth_url: string; expires_in: number }>(
    "/api/v1/shopify/connect",
    {
      method: "POST",
      body: JSON.stringify({ shop }),
    },
    token,
  );
}

export async function createAmazonConnectUrl(token: string) {
  return request<{ auth_url: string; expires_in: number }>(
    "/api/v1/platforms/amazon/connect-url",
    { method: "POST" },
    token,
  );
}

export async function createTemuConnectUrl(token: string, region = "global") {
  return request<{ auth_url: string; expires_in: number; region: string }>(
    "/api/v1/platforms/temu/connect-url",
    {
      method: "POST",
      body: JSON.stringify({ region }),
    },
    token,
  );
}

export async function refreshAuthSession(refreshToken: string) {
  return request<AuthTokens>(
    "/api/v1/auth/refresh",
    {
      method: "POST",
      body: JSON.stringify({ refresh_token: refreshToken }),
    },
    null,
    false,
  );
}

export async function requestPasswordReset(email: string) {
  return request<{ message: string; reset_token?: string | null }>(
    "/api/v1/auth/password-reset/request",
    {
      method: "POST",
      body: JSON.stringify({ email }),
    },
    null,
    false,
  );
}

export async function deleteAccount(token: string, password: string) {
  return request<{
    status?: string;
    message?: string;
    workspace_data_preserved?: boolean;
  }>(
    "/api/v1/auth/delete-account",
    {
      method: "POST",
      body: JSON.stringify({
        password,
        confirmation: "注销账号",
      }),
    },
    token,
    false,
  );
}

export async function confirmPasswordReset(
  token: string,
  newPassword: string,
) {
  return request<void>(
    "/api/v1/auth/password-reset/confirm",
    {
      method: "POST",
      body: JSON.stringify({
        token,
        new_password: newPassword,
      }),
    },
    null,
    false,
  );
}

export async function changePassword(
  token: string,
  currentPassword: string,
  newPassword: string,
) {
  return request<AuthTokens>(
    "/api/v1/auth/change-password",
    {
      method: "POST",
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    },
    token,
    false,
  );
}

export async function logoutSession(token: string, deviceId?: string) {
  const query = deviceId
    ? `?device_id=${encodeURIComponent(deviceId)}`
    : "";
  return request<void>(
    `/api/v1/auth/logout${query}`,
    { method: "POST" },
    token,
    false,
  );
}

export async function logoutAllSessions(token: string) {
  return request<void>(
    "/api/v1/auth/logout-all",
    { method: "POST" },
    token,
    false,
  );
}

export async function getBootstrap(token: string) {
  return request<BootstrapResponse>("/api/mobile/v1/bootstrap", {}, token);
}

export async function getTimeline(
  token: string,
  workspaceId: string,
  businessDate?: string,
  timezone?: string,
  channelType?: string,
  channelId?: string,
) {
  const query = new URLSearchParams();
  if (businessDate) query.set("date", businessDate);
  if (timezone) query.set("timezone", timezone);
  if (channelType) query.set("channel_type", channelType);
  if (channelId) query.set("channel_id", channelId);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return request<TimelineResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/timeline${suffix}`,
    {},
    token,
  );
}

export async function getWorkItem(
  token: string,
  workspaceId: string,
  workItemId: string,
) {
  return request<WorkItemDetail>(
    `/api/mobile/v1/workspaces/${workspaceId}/work-items/${workItemId}`,
    {},
    token,
  );
}

export async function getDailyPlan(
  token: string,
  workspaceId: string,
  timezone?: string,
  channelType?: string,
  channelId?: string,
) {
  const query = new URLSearchParams();
  if (timezone) query.set("timezone", timezone);
  if (channelType) query.set("channel_type", channelType);
  if (channelId) query.set("channel_id", channelId);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return request<DailyPlanResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/daily-plan${suffix}`,
    {},
    token,
  );
}

export async function getManualTodos(
  token: string,
  workspaceId: string,
  scope: ManualTodoListResponse["scope"],
) {
  return request<ManualTodoListResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/manual-todos?scope=${scope}`,
    {},
    token,
  );
}

export async function createManualTodo(
  token: string,
  workspaceId: string,
  payload: {
    title: string;
    notes?: string | null;
    due_date?: string | null;
    due_time?: string | null;
    priority: ManualTodoSummary["priority"];
  },
  idempotencyKey: string,
) {
  return request<ManualTodoSummary>(
    `/api/mobile/v1/workspaces/${workspaceId}/manual-todos`,
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function updateManualTodo(
  token: string,
  workspaceId: string,
  workItemId: string,
  payload: Record<string, unknown>,
) {
  return request<ManualTodoSummary>(
    `/api/mobile/v1/workspaces/${workspaceId}/manual-todos/${workItemId}`,
    { method: "PATCH", body: JSON.stringify(payload) },
    token,
  );
}

export async function completeManualTodo(
  token: string,
  workspaceId: string,
  workItemId: string,
  expectedVersion: number,
) {
  return request<ManualTodoSummary>(
    `/api/mobile/v1/workspaces/${workspaceId}/manual-todos/${workItemId}/complete`,
    {
      method: "POST",
      body: JSON.stringify({ expected_version: expectedVersion }),
    },
    token,
  );
}

export async function reopenManualTodo(
  token: string,
  workspaceId: string,
  workItemId: string,
  expectedVersion: number,
) {
  return request<ManualTodoSummary>(
    `/api/mobile/v1/workspaces/${workspaceId}/manual-todos/${workItemId}/reopen`,
    {
      method: "POST",
      body: JSON.stringify({ expected_version: expectedVersion }),
    },
    token,
  );
}

export async function rescheduleManualTodo(
  token: string,
  workspaceId: string,
  workItemId: string,
  payload: {
    due_date: string;
    due_time?: string | null;
    reason?: string | null;
    expected_version: number;
  },
) {
  return request<ManualTodoSummary>(
    `/api/mobile/v1/workspaces/${workspaceId}/manual-todos/${workItemId}/reschedule`,
    { method: "POST", body: JSON.stringify(payload) },
    token,
  );
}

export async function cancelManualTodo(
  token: string,
  workspaceId: string,
  workItemId: string,
  expectedVersion: number,
) {
  return request<void>(
    `/api/mobile/v1/workspaces/${workspaceId}/manual-todos/${workItemId}?expected_version=${expectedVersion}`,
    { method: "DELETE" },
    token,
  );
}

export async function analyzeManualTodo(
  token: string,
  workspaceId: string,
  workItemId: string,
) {
  return request<ManualTodoSummary>(
    `/api/mobile/v1/workspaces/${workspaceId}/manual-todos/${workItemId}/analyze`,
    { method: "POST" },
    token,
  );
}

export async function getAgentTurn(
  token: string,
  workspaceId: string,
  turnId: string,
) {
  return request<AgentTurnDetail>(
    `/api/mobile/v1/workspaces/${workspaceId}/agent-turns/${turnId}`,
    {},
    token,
  );
}

export async function getAgentQuote(
  token: string,
  workspaceId: string,
) {
  return request<AgentQuote>(
    `/api/mobile/v1/workspaces/${workspaceId}/agent-quote`,
    { method: "POST" },
    token,
  );
}

export async function cancelAgentTurn(
  token: string,
  workspaceId: string,
  turnId: string,
) {
  return request<AgentTurnControl>(
    `/api/mobile/v1/workspaces/${workspaceId}/agent-turns/${turnId}/cancel`,
    { method: "POST" },
    token,
  );
}

export async function retryAgentTurn(
  token: string,
  workspaceId: string,
  turnId: string,
  idempotencyKey: string,
) {
  return request<AgentTurnResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/agent-turns/${turnId}/retry`,
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
    },
    token,
  );
}

/** 无需登录读取服务端最低版本策略。 */
export async function getMobileAppConfig() {
  return request<MobileAppConfig>("/api/mobile/v1/app-config", {});
}

/** 读取 App 原生版本公告内容。 */
export async function getReleaseDetail(token: string, version: string) {
  return request<ReleaseDetail>(
    `/api/v1/releases/${encodeURIComponent(version)}`,
    {},
    token,
  );
}

export async function getAgentControl(
  token: string,
  workspaceId: string,
) {
  return request<AgentControl>(
    `/api/mobile/v1/workspaces/${workspaceId}/agent-control`,
    {},
    token,
  );
}

export async function setAgentPaused(
  token: string,
  workspaceId: string,
  paused: boolean,
) {
  return request<AgentControl>(
    `/api/mobile/v1/workspaces/${workspaceId}/agent-control`,
    {
      method: "PATCH",
      body: JSON.stringify({ paused }),
    },
    token,
  );
}

export async function registerDevice(
  token: string,
  payload: {
    expo_push_token: string;
    platform: "ios" | "android" | "web";
    device_name?: string;
  },
) {
  return request<{ id: string; status: string }>(
    "/api/mobile/v1/devices",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function unregisterDevice(token: string, deviceId: string) {
  return request<{ id: string; status: string }>(
    `/api/mobile/v1/devices/${deviceId}`,
    { method: "DELETE" },
    token,
  );
}

export async function getNotifications(
  token: string,
  workspaceId: string,
  channelType?: string,
  channelId?: string,
) {
  const query = new URLSearchParams();
  if (channelType) query.set("channel_type", channelType);
  if (channelId) query.set("channel_id", channelId);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return request<NotificationItem[]>(
    `/api/mobile/v1/workspaces/${workspaceId}/notifications${suffix}`,
    {},
    token,
  );
}

export async function getCommerceStores(
  token: string,
  workspaceId: string,
) {
  return request<CommerceStore[]>(
    `/api/mobile/v1/workspaces/${workspaceId}/commerce-stores`,
    {},
    token,
  );
}

export async function getMarketingCampaigns(
  token: string,
  workspaceId: string,
) {
  return request<MarketingCampaign[]>(
    `/api/mobile/v1/workspaces/${workspaceId}/campaigns`,
    {},
    token,
  );
}

export async function getValidations(
  token: string,
  workspaceId: string,
) {
  return request<ValidationListResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/validations`,
    {},
    token,
  );
}

export async function getValidationDetail(
  token: string,
  workspaceId: string,
  experimentId: string,
) {
  return request<ValidationDetail>(
    `/api/mobile/v1/workspaces/${workspaceId}/validations/${experimentId}`,
    {},
    token,
  );
}

export async function generateValidationDecision(
  token: string,
  workspaceId: string,
  experimentId: string,
) {
  return request<ValidationDecision>(
    `/api/mobile/v1/workspaces/${workspaceId}/validations/${experimentId}/decisions`,
    { method: "POST" },
    token,
  );
}

export async function getAdLaunchDrafts(
  token: string,
  workspaceId: string,
) {
  return request<AdLaunchDraftListResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/ad-launch-drafts`,
    {},
    token,
  );
}

/** 读取当前工作区最新统一合规报告，使用主 Web API 和显式工作区头。 */
export async function getComplianceReports(
  token: string,
  workspaceId: string,
) {
  return request<ComplianceReportListResponse>(
    "/api/v1/compliance/reports",
    { headers: { "X-Workspace-Id": workspaceId } },
    token,
  );
}

/** 读取单份合规报告详情，包含发现项和人工复核记录。 */
export async function getComplianceReportDetail(
  token: string,
  workspaceId: string,
  reportId: string,
) {
  return request<ComplianceReportDetail>(
    `/api/v1/compliance/reports/${reportId}`,
    { headers: { "X-Workspace-Id": workspaceId } },
    token,
  );
}

export async function pauseAdLaunchDraft(
  token: string,
  workspaceId: string,
  draftId: string,
  idempotencyKey: string,
) {
  return request<{
    action_run_id: string;
    work_item_id: string;
    status: string;
    action_id: string;
  }>(
    `/api/v1/ad-launches/${draftId}/actions`,
    {
      method: "POST",
      headers: {
        "X-Workspace-Id": workspaceId,
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        action: "pause",
        budget_confirmed: true,
        audience_confirmed: true,
        confirm: true,
      }),
    },
    token,
  );
}

export async function getNotificationPreferences(
  token: string,
  workspaceId: string,
) {
  return request<NotificationPreferences>(
    `/api/mobile/v1/workspaces/${workspaceId}/notification-preferences`,
    {},
    token,
  );
}

export async function updateNotificationPreferences(
  token: string,
  workspaceId: string,
  payload: Partial<NotificationPreferences>,
) {
  return request<NotificationPreferences>(
    `/api/mobile/v1/workspaces/${workspaceId}/notification-preferences`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function markAllNotificationsRead(
  token: string,
  workspaceId: string,
) {
  return request<{ marked: number; read_at: string }>(
    `/api/mobile/v1/workspaces/${workspaceId}/notifications/read-all`,
    { method: "POST" },
    token,
  );
}

export async function markNotificationRead(
  token: string,
  workspaceId: string,
  notificationId: string,
) {
  return request<{ id: string; read_at: string }>(
    `/api/mobile/v1/workspaces/${workspaceId}/notifications/${notificationId}/read`,
    { method: "POST" },
    token,
  );
}

export async function submitWorkItemCommand(
  token: string,
  workspaceId: string,
  workItemId: string,
  payload: {
    action: "confirm" | "choose" | "input" | "retry";
    action_id: string;
    expected_version: number;
    payload: Record<string, unknown>;
  },
  idempotencyKey: string,
) {
  return request<CommandResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/work-items/${workItemId}/commands`,
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function saveGeneratedMediaToLibrary(
  token: string,
  workspaceId: string,
  workItemId: string,
) {
  return request<{ asset_ids: string[] }>(
    `/api/mobile/v1/workspaces/${workspaceId}/work-items/${workItemId}/media/save-to-library`,
    { method: "POST" },
    token,
  );
}

export async function regenerateGeneratedMedia(
  token: string,
  workspaceId: string,
  workItemId: string,
  payload: {
    expected_version: number;
    prompt: string;
    reference_asset_ids: string[];
  },
  idempotencyKey: string,
) {
  return request<{
    action_run_id: string;
    status: string;
    work_item_version: number;
  }>(
    `/api/mobile/v1/workspaces/${workspaceId}/work-items/${workItemId}/media/regenerate`,
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function submitAgentTurn(
  token: string,
  workspaceId: string,
  payload: {
    input_type: "text" | "voice" | "image" | "link";
    text?: string;
    source_url?: string;
    asset_ids?: string[];
    audio_asset_id?: string;
    work_item_id?: string;
    conversation_id?: string;
    campaign_id?: string;
  },
  idempotencyKey: string,
) {
  return request<AgentTurnResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/agent-turns`,
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function saveReplyDraft(
  token: string,
  workspaceId: string,
  threadId: string,
  payload: {
    mode: "edit" | "translate";
    body_text?: string;
    seller_instruction?: string;
    language?: string;
    target_language?: string;
  },
) {
  return request<ReplyDraft>(
    `/api/mobile/v1/workspaces/${workspaceId}/customer-threads/${threadId}/reply-drafts`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function takeoverCustomerThread(
  token: string,
  workspaceId: string,
  threadId: string,
) {
  return request<CustomerTakeoverResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/customer-threads/${threadId}/takeover`,
    { method: "POST" },
    token,
  );
}

export async function linkCustomerOrder(
  token: string,
  workspaceId: string,
  threadId: string,
  payload: {
    shopify_channel_id: string;
    external_order_id: string;
  },
) {
  return request<CustomerOrderSelectionResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/customer-threads/${threadId}/orders/link`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function uploadImageAsset(
  token: string,
  workspaceId: string,
  source: UploadFileSource,
) {
  const form = new FormData();
  await appendUploadFile(form, "file", source);
  return request<ImageAsset>(
    `/api/mobile/v1/workspaces/${workspaceId}/assets/images`,
    {
      method: "POST",
      body: form,
    },
    token,
  );
}

export async function getImageAssets(
  token: string,
  workspaceId: string,
  category?: ImageCategory,
) {
  const query = category ? `?category=${category}` : "";
  return request<ImageAsset[]>(
    `/api/mobile/v1/workspaces/${workspaceId}/assets/images${query}`,
    {},
    token,
  );
}

export async function updateImageAssetCategory(
  token: string,
  workspaceId: string,
  assetId: string,
  category: ImageCategory,
) {
  return request<ImageAsset>(
    `/api/mobile/v1/workspaces/${workspaceId}/assets/images/${assetId}/category`,
    {
      method: "PATCH",
      body: JSON.stringify({ category }),
    },
    token,
  );
}

export type FeedbackTicketInput = {
  type: "bug" | "feature" | "billing" | "content" | "performance" | "other";
  title: string;
  content: string;
  page_path?: string;
  page_title?: string;
  browser_info?: Record<string, unknown>;
};

export type FeedbackTicket = {
  id: string;
  type: string;
  title: string;
  content: string;
  page_path: string;
  page_title: string;
  status: string;
  priority: string;
  created_at: string;
};

// 站内工单：移动端的「联系支持」走平台自己的反馈通道，不跳外部客服。
export async function createFeedback(
  token: string,
  payload: FeedbackTicketInput,
) {
  return request<FeedbackTicket>(
    "/api/v1/feedback",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function reorderImageAssets(
  token: string,
  workspaceId: string,
  assetIds: string[],
) {
  return request<ImageAsset[]>(
    `/api/mobile/v1/workspaces/${workspaceId}/assets/images/reorder`,
    {
      method: "PUT",
      body: JSON.stringify({ asset_ids: assetIds }),
    },
    token,
  );
}

export async function deleteImageAsset(
  token: string,
  workspaceId: string,
  assetId: string,
) {
  return request<{ deleted: boolean }>(
    `/api/mobile/v1/workspaces/${workspaceId}/assets/images/${assetId}`,
    { method: "DELETE" },
    token,
  );
}

export async function replaceImageAsset(
  token: string,
  workspaceId: string,
  assetId: string,
  source: UploadFileSource,
) {
  const form = new FormData();
  await appendUploadFile(form, "file", source);
  return request<ImageAsset>(
    `/api/mobile/v1/workspaces/${workspaceId}/assets/images/${assetId}/replace`,
    {
      method: "POST",
      body: form,
    },
    token,
  );
}

type UploadAudioSource = UploadFileSource & {
  durationMs: number;
};

export async function transcribeVoiceAsset(
  token: string,
  workspaceId: string,
  source: UploadAudioSource,
  idempotencyKey: string,
  options: {
    campaignId?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
) {
  const buildForm = async () => {
    const form = new FormData();
    form.append(
      "duration_ms",
      String(Math.max(0, Math.round(source.durationMs))),
    );
    if (options.campaignId) {
      form.append("campaign_id", options.campaignId);
    }
    if (Platform.OS === "web" && !source.file) {
      const audioResponse = await fetch(source.uri);
      if (!audioResponse.ok) {
        throw new ApiError("无法读取录制的语音", 0);
      }
      form.append("file", await audioResponse.blob(), source.name);
    } else {
      await appendUploadFile(form, "file", source);
    }
    return form;
  };

  for (let attempt = 0; ; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      Math.max(1_000, options.timeoutMs ?? 45_000),
    );
    const abortFromCaller = () => controller.abort();
    if (options.signal?.aborted) controller.abort();
    else {
      options.signal?.addEventListener("abort", abortFromCaller, {
        once: true,
      });
    }
    try {
      // 每次重试重新创建 FormData，避免原生文件体被首次请求消费。
      return await request<VoiceTranscriptionResponse>(
        `/api/mobile/v1/workspaces/${workspaceId}/audio/transcriptions`,
        {
          method: "POST",
          headers: { "Idempotency-Key": idempotencyKey },
          signal: controller.signal,
          body: await buildForm(),
        },
        token,
      );
    } catch (error) {
      if (controller.signal.aborted) {
        if (options.signal?.aborted) {
          throw new ApiError("已取消语音识别", 0, "CANCELLED", false);
        }
        throw new ApiError(
          "语音识别超时，请稍后重试",
          0,
          "TIMEOUT",
          false,
        );
      }
      if (!shouldRetryIdempotentUpload(error, attempt)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abortFromCaller);
    }
  }
}

export async function createVoiceStreamTicket(
  token: string,
  workspaceId: string,
  campaignId?: string,
) {
  const query = campaignId
    ? `?campaign_id=${encodeURIComponent(campaignId)}`
    : "";
  return request<VoiceStreamTicketResponse>(
    `/api/mobile/v1/workspaces/${workspaceId}/audio/stream-tickets${query}`,
    { method: "POST" },
    token,
  );
}

export function resolveVoiceStreamUrl(wsPath: string) {
  const base = new URL(API_BASE_URL);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  const path = wsPath.startsWith("/") ? wsPath : `/${wsPath}`;
  return `${base.protocol}//${base.host}${path}`;
}
