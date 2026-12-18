export function adChannelLabel(channel: string) {
  switch (channel) {
    case "youtube":
      return "YouTube";
    case "meta":
      return "Meta";
    default:
      return channel.toUpperCase();
  }
}

export function adLaunchStatusLabel(
  status: string,
  providerStatus?: string | null,
) {
  if (providerStatus === "ENABLED" || status === "active") return "投放中";
  switch (status) {
    case "draft":
      return "草稿";
    case "paused_ready":
      return "暂停草稿";
    case "paused":
      return "已暂停";
    case "activation_pending":
      return "启用中";
    case "activation_failed":
      return "启用失败";
    case "removed":
      return "已移除";
    default:
      return "状态待确认";
  }
}

export function canPauseAdLaunch(input: {
  channel: string;
  status: string;
  provider_status?: string | null;
}) {
  return (
    input.channel === "youtube" &&
    (input.status === "active" || input.provider_status === "ENABLED")
  );
}
