import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { Platform } from "react-native";

import { PREVIEW_MODE } from "@/api/client";
import { syncPushRegistrationIfGranted } from "@/features/notifications/push";
import { reportClientEvent } from "@/features/observability/client-events";
import { useAuthStore } from "@/stores/auth";
import {
  consumePendingDeepLink,
  navigateDeepLink,
  savePendingDeepLink,
} from "./deepLink";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export function NotificationBridge() {
  const token = useAuthStore((state) => state.token);
  const hydrated = useAuthStore((state) => state.hydrated);

  useEffect(() => {
    if (!hydrated || PREVIEW_MODE) return;
    const handleResponse = async (
      response: Notifications.NotificationResponse,
    ) => {
      const data = response.notification.request.content.data ?? {};
      const deepLink =
        typeof data.deep_link === "string" ? data.deep_link : null;
      if (!deepLink) return;
      if (token) {
        navigateDeepLink(deepLink);
      } else {
        await savePendingDeepLink(deepLink);
      }
    };
    const subscription =
      Notifications.addNotificationResponseReceivedListener(handleResponse);
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) void handleResponse(response);
      })
      .catch(() => undefined);
    return () => subscription.remove();
  }, [hydrated, token]);

  useEffect(() => {
    if (!hydrated || !token || PREVIEW_MODE) return;
    // 只同步已授权设备；首次开启由通知设置页中的明确按钮触发。
    void syncPushRegistrationIfGranted(token).catch(() => {
      reportClientEvent("client_error", "push_error", 1, "/notifications");
      // 推送注册失败不阻塞 App 使用。
    });
  }, [hydrated, token]);

  useEffect(() => {
    if (!hydrated || !token || PREVIEW_MODE) return;
    void consumePendingDeepLink().then((deepLink) => {
      if (deepLink) navigateDeepLink(deepLink);
    });
  }, [hydrated, token]);

  return null;
}
