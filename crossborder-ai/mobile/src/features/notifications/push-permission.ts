export type PushPermissionStatus =
  | "granted"
  | "denied"
  | "undetermined"
  | "unavailable";

/**
 * 区分“尚未申请”和“用户明确拒绝”。
 * Android 13 新装 App 可能返回 denied，但 canAskAgain 仍为 true。
 */
export function resolvePushPermissionStatus(
  status: string,
  canAskAgain: boolean,
  requestedBefore: boolean,
): PushPermissionStatus {
  if (status === "granted") return "granted";
  if (status === "undetermined") return "undetermined";
  if (status === "denied" && canAskAgain && !requestedBefore) {
    return "undetermined";
  }
  if (status === "denied") return "denied";
  return "unavailable";
}
