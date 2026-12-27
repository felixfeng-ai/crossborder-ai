import { describe, expect, it } from "vitest";

import { parseAppDeepLink } from "./deep-link-parse";

const workspaceId = "99999999-9999-4999-8999-999999999999";
const taskId = "11111111-1111-4111-8111-111111111111";
const validationId = "22222222-2222-4222-8222-222222222222";

describe("App 深链解析", () => {
  it("解析任务深链并保留工作区", () => {
    expect(
      parseAppDeepLink(`/t/${taskId}?workspaceId=${workspaceId}`),
    ).toEqual({
      kind: "task",
      workItemId: taskId,
      workspaceId,
    });
  });

  it("计划与通知深链保留工作区", () => {
    expect(
      parseAppDeepLink(`/plan?workspaceId=${workspaceId}`),
    ).toEqual({ kind: "plan", workspaceId });
    expect(
      parseAppDeepLink(`/activity?workspaceId=${workspaceId}`),
    ).toEqual({ kind: "activity", workspaceId });
  });

  it("验证详情和投放状态深链进入对应 App 页面", () => {
    expect(
      parseAppDeepLink(
        `/validation/${validationId}?workspaceId=${workspaceId}`,
      ),
    ).toEqual({
      kind: "validation",
      experimentId: validationId,
      workspaceId,
    });
    expect(
      parseAppDeepLink(`/advertising?workspaceId=${workspaceId}`),
    ).toEqual({ kind: "advertising", workspaceId });
  });

  it("拒绝无效工作区和未知路径", () => {
    expect(
      parseAppDeepLink(`/t/${taskId}?workspaceId=../../etc`),
    ).toEqual({ kind: "task", workItemId: taskId });
    expect(parseAppDeepLink("/unknown")).toBeNull();
  });

  it("解析 Web 通知使用的 /app 白名单路由", () => {
    expect(
      parseAppDeepLink(`/app/today?workspaceId=${workspaceId}`),
    ).toEqual({ kind: "today", workspaceId });
    expect(
      parseAppDeepLink(
        `/app/tasks/${taskId}?workspaceId=${workspaceId}`,
      ),
    ).toEqual({
      kind: "task",
      workItemId: taskId,
      workspaceId,
    });
    expect(parseAppDeepLink("/app/releases/v1.4.23")).toEqual({
      kind: "release",
      version: "v1.4.23",
    });
    expect(parseAppDeepLink("/app/validations")).toEqual({
      kind: "validations",
    });
    expect(parseAppDeepLink("/app/advertising")).toEqual({
      kind: "advertising",
    });
    expect(parseAppDeepLink("/app/compliance")).toEqual({
      kind: "compliance",
    });
  });

  it("拒绝未列入白名单的版本号和嵌套路径", () => {
    expect(parseAppDeepLink("/app/releases/latest")).toBeNull();
    expect(parseAppDeepLink("/app/settings/password")).toBeNull();
    expect(parseAppDeepLink("/app/tasks/not-a-uuid")).toBeNull();
  });
});
