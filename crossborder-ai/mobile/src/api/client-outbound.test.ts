import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {
        apiUrl: "http://api.test",
        previewMode: false,
      },
    },
  },
}));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
}));

// Mock 必须先注册，才能在模块初始化时替换 Expo 配置与平台实现。
// eslint-disable-next-line import/first
import {
  generateValidationDecision,
  getAdLaunchDrafts,
  getValidationDetail,
  getValidations,
  pauseAdLaunchDraft,
} from "./client";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("mobile outbound API contract", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("验证列表和详情读取移动薄接口", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ total: 0, items: [] }))
      .mockResolvedValueOnce(jsonResponse({ id: "validation-1" }));

    await getValidations("token", "workspace-1");
    await getValidationDetail("token", "workspace-1", "validation-1");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "http://api.test/api/mobile/v1/workspaces/workspace-1/validations",
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "http://api.test/api/mobile/v1/workspaces/workspace-1/validations/validation-1",
    );
  });

  it("生成验证结论与读取投放状态复用稳定路径", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ id: "decision-1" }, 201))
      .mockResolvedValueOnce(jsonResponse({ total: 0, items: [] }));

    await generateValidationDecision("token", "workspace-1", "validation-1");
    await getAdLaunchDrafts("token", "workspace-1");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "http://api.test/api/mobile/v1/workspaces/workspace-1/validations/validation-1/decisions",
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "http://api.test/api/mobile/v1/workspaces/workspace-1/ad-launch-drafts",
    );
  });

  it("紧急暂停复用 Web 受控 ActionRun 接口并携带工作区与幂等键", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        jsonResponse({ action_run_id: "run-1", work_item_id: "item-1" }, 202),
      );

    await pauseAdLaunchDraft(
      "token",
      "workspace-1",
      "draft-1",
      "pause-key-1",
    );

    const [url, options] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(
      "http://api.test/api/v1/ad-launches/draft-1/actions",
    );
    const headers = new Headers(options?.headers);
    expect(headers.get("X-Workspace-Id")).toBe("workspace-1");
    expect(headers.get("Idempotency-Key")).toBe("pause-key-1");
    expect(JSON.parse(String(options?.body))).toMatchObject({
      action: "pause",
      budget_confirmed: true,
      audience_confirmed: true,
      confirm: true,
    });
  });
});
