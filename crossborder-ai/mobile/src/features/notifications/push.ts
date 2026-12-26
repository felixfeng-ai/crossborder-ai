import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Linking, Platform } from "react-native";

import {
  PREVIEW_MODE,
  registerDevice as registerDeviceApi,
} from "@/api/client";
import { getSecureItem, setSecureItem } from "@/security/storage";
import { rememberPushDevice } from "./device";
import {
  resolvePushPermissionStatus,
  type PushPermissionStatus,
} from "./push-permission";

export type { PushPermissionStatus } from "./push-permission";

const PUSH_PERMISSION_REQUESTED_KEY =
  "veyaship.mobile.push_permission_requested";

/** 只读取系统权限状态，不触发系统弹窗。 */
export async function getPushPermissionStatus(): Promise<PushPermissionStatus> {
  if (Platform.OS === "web" || PREVIEW_MODE) return "unavailable";
  try {
    const permission = await Notifications.getPermissionsAsync();
    const requestedBefore = Boolean(
      await getSecureItem(PUSH_PERMISSION_REQUESTED_KEY).catch(
        () => null,
      ),
    );
    return resolvePushPermissionStatus(
      permission.status,
      permission.canAskAgain,
      requestedBefore,
    );
  } catch {
    return "unavailable";
  }
}

async function registerCurrentPushToken(token: string) {
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } })
      .easConfig?.projectId;
  // 没有 EAS projectId 时仍可接收站内通知，避免注册虚假的推送令牌。
  if (!projectId) return;
  const pushToken = await Notifications.getExpoPushTokenAsync({
    projectId,
  });
  const registered = await registerDeviceApi(token, {
    expo_push_token: pushToken.data,
    platform:
      Platform.OS === "ios"
        ? "ios"
        : Platform.OS === "android"
          ? "android"
          : "web",
  });
  await rememberPushDevice(registered.id);
}

/** 登录后仅在用户已经授权时同步设备，不自动申请权限。 */
export async function syncPushRegistrationIfGranted(token: string) {
  const status = await getPushPermissionStatus();
  if (status !== "granted") return status;
  await registerCurrentPushToken(token);
  return status;
}

/** 用户主动点击“开启系统通知”后才调用系统权限申请。 */
export async function requestAndRegisterPush(token: string) {
  if (Platform.OS === "web" || PREVIEW_MODE) return "unavailable" as const;
  await setSecureItem(PUSH_PERMISSION_REQUESTED_KEY, "1").catch(
    () => undefined,
  );
  const current = await Notifications.getPermissionsAsync();
  let permission = current;
  if (!current.granted) {
    permission = await Notifications.requestPermissionsAsync();
  }
  const status: PushPermissionStatus = permission.granted
    ? "granted"
    : "denied";
  if (status === "granted") {
    try {
      await registerCurrentPushToken(token);
    } catch {
      // 系统通知权限已经生效；模拟器、无 Google 服务或网络波动导致的
      // 推送令牌注册失败不应当被误报成“权限未开启”。
    }
  }
  return status;
}

/** 权限被拒绝后跳到系统设置，由用户自行恢复。 */
export async function openPushSystemSettings() {
  if (Platform.OS === "web") return;
  await Linking.openSettings();
}
