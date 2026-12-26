const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type AppDeepLink =
  | { kind: "task"; workItemId: string; workspaceId?: string }
  | {
      kind:
        | "today"
        | "plan"
        | "activity"
        | "validations"
        | "advertising"
        | "compliance";
      workspaceId?: string;
    }
  | { kind: "release"; version: string }
  | { kind: "validation"; experimentId: string; workspaceId?: string };

function validUuid(value: string | null | undefined) {
  const normalized = String(value || "").trim();
  return UUID_PATTERN.test(normalized) ? normalized : undefined;
}

/** 只接受 App 已知路由，并过滤不可信工作区参数。 */
export function parseAppDeepLink(value: string): AppDeepLink | null {
  let url: URL;
  try {
    url = new URL(value, "https://veyaship.local");
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  const workspaceId = validUuid(url.searchParams.get("workspaceId"));
  if (parts[0] === "t" && parts[1]) {
    const workItemId = validUuid(decodeURIComponent(parts[1]));
    if (!workItemId) return null;
    return workspaceId
      ? { kind: "task", workItemId, workspaceId }
      : { kind: "task", workItemId };
  }
  if (parts[0] === "plan" && parts.length === 1) {
    return workspaceId
      ? { kind: "plan", workspaceId }
      : { kind: "plan" };
  }
  if (parts[0] === "activity" && parts.length === 1) {
    return workspaceId
      ? { kind: "activity", workspaceId }
      : { kind: "activity" };
  }
  if (parts[0] === "validations" && parts.length === 1) {
    return workspaceId
      ? { kind: "validations", workspaceId }
      : { kind: "validations" };
  }
  if (parts[0] === "advertising" && parts.length === 1) {
    return workspaceId
      ? { kind: "advertising", workspaceId }
      : { kind: "advertising" };
  }
  if (parts[0] === "validation" && parts[1]) {
    const experimentId = validUuid(decodeURIComponent(parts[1]));
    if (!experimentId) return null;
    return workspaceId
      ? { kind: "validation", experimentId, workspaceId }
      : { kind: "validation", experimentId };
  }
  if (parts[0] === "app") {
    if (parts[1] === "today" && parts.length === 2) {
      return workspaceId
        ? { kind: "today", workspaceId }
        : { kind: "today" };
    }
    if (parts[1] === "tasks" && parts[2] && parts.length === 3) {
      const workItemId = validUuid(decodeURIComponent(parts[2]));
      if (!workItemId) return null;
      return workspaceId
        ? { kind: "task", workItemId, workspaceId }
        : { kind: "task", workItemId };
    }
    if (parts[1] === "releases" && parts[2] && parts.length === 3) {
      const version = decodeURIComponent(parts[2]);
      if (!/^v\d+\.\d+\.\d+$/.test(version)) return null;
      return { kind: "release", version };
    }
    if (parts[1] === "validations" && parts.length === 2) {
      return workspaceId
        ? { kind: "validations", workspaceId }
        : { kind: "validations" };
    }
    if (parts[1] === "advertising" && parts.length === 2) {
      return workspaceId
        ? { kind: "advertising", workspaceId }
        : { kind: "advertising" };
    }
    if (parts[1] === "compliance" && parts.length === 2) {
      return workspaceId
        ? { kind: "compliance", workspaceId }
        : { kind: "compliance" };
    }
  }
  return null;
}
