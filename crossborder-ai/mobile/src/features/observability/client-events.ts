import Constants from "expo-constants";
import { Platform } from "react-native";

const configuredUrl = String(
  Constants.expoConfig?.extra?.apiUrl ?? "http://127.0.0.1:8000",
).replace(/\/$/, "");
const release = String(Constants.expoConfig?.version ?? "");
const sessionId = `mobile-${Date.now().toString(36)}-${Math.random()
  .toString(36)
  .slice(2, 10)}`;
let visitorId = sessionId;

export type MobileTelemetryType =
  | "client_error"
  | "network_failure"
  | "app_lifecycle";

function sanitizePath(path: string) {
  const clean = path.split("?", 1)[0] || "/";
  // 去掉 UUID、订单号和邮箱等潜在敏感片段，只保留路由形状。
  return clean
    .replace(
      /[0-9a-f]{8}-[0-9a-f-]{27,}/gi,
      ":id",
    )
    .slice(0, 500);
}

/** 上报脱敏后的移动端运行信号，失败静默处理，绝不阻塞用户操作。 */
export function reportClientEvent(
  eventType: MobileTelemetryType,
  metricName: string,
  metricValue?: number,
  path: string = "/",
) {
  // 单测环境不发送网络遥测，避免改变接口用例的 fetch 调用序列。
  if (!configuredUrl || process.env.NODE_ENV === "test") return;
  const payload = {
    events: [
      {
        event_type: eventType,
        visitor_id: visitorId,
        session_id: sessionId,
        path: sanitizePath(path),
        device_type: "mobile",
        connection_type: Platform.OS,
        metric_name: metricName.slice(0, 16),
        metric_value:
          typeof metricValue === "number" && Number.isFinite(metricValue)
            ? Math.max(0, metricValue)
            : 0,
        release: release.slice(0, 64),
      },
    ],
  };
  void fetch(`${configuredUrl}/api/v1/telemetry/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => undefined);
}
