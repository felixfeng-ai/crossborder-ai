import { router, type Href } from "expo-router";

import { deleteSecureItem, getSecureItem, setSecureItem } from "@/security/storage";
import { useWorkspaceStore } from "@/stores/workspace";
import { parseAppDeepLink } from "./deep-link-parse";

export const PENDING_DEEP_LINK_KEY = "veyaship_pending_deep_link";

export function navigateDeepLink(deepLink: string) {
  const target = parseAppDeepLink(deepLink);
  if (!target) return false;
  if (target.kind !== "release" && target.workspaceId) {
    // 先同步 store，确保目标页面首次查询就使用通知所属工作区。
    void useWorkspaceStore
      .getState()
      .setActiveWorkspaceId(target.workspaceId);
  }
  if (target.kind === "task") {
    router.push({
      pathname: "/task/[workItemId]",
      params: {
        workItemId: target.workItemId,
        workspaceId: target.workspaceId ?? "",
      },
    });
    return true;
  }
  if (target.kind === "today") {
    router.push("/" as Href);
    return true;
  }
  if (target.kind === "plan") {
    router.push("/plan");
    return true;
  }
  if (target.kind === "activity") {
    router.push("/activity");
    return true;
  }
  if (target.kind === "validations") {
    router.push("/validations" as Href);
    return true;
  }
  if (target.kind === "validation") {
    router.push(
      {
        pathname: "/validation/[experimentId]",
        params: {
          experimentId: target.experimentId,
          workspaceId: target.workspaceId ?? "",
        },
      } as unknown as Href,
    );
    return true;
  }
  if (target.kind === "advertising") {
    router.push("/advertising" as Href);
    return true;
  }
  if (target.kind === "compliance") {
    router.push("/compliance" as Href);
    return true;
  }
  if (target.kind === "release") {
    router.push(
      {
        pathname: "/releases/[version]",
        params: { version: target.version },
      } as unknown as Href,
    );
    return true;
  }
  return false;
}

export async function savePendingDeepLink(deepLink: string) {
  await setSecureItem(PENDING_DEEP_LINK_KEY, deepLink);
}

export async function consumePendingDeepLink() {
  const deepLink = await getSecureItem(PENDING_DEEP_LINK_KEY);
  if (deepLink) {
    await deleteSecureItem(PENDING_DEEP_LINK_KEY);
    return deepLink;
  }
  return null;
}
