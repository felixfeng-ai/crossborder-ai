type VoiceFailure = {
  status?: number;
  message?: string;
  code?: string;
  retryable?: boolean;
};

export function describeVoiceFailure(reason: unknown) {
  const failure =
    reason && typeof reason === "object"
      ? (reason as VoiceFailure)
      : {};
  const message = String(failure.message ?? "");
  const code = String(failure.code ?? "");

  if (code === "NO_SPEECH") {
    return "没有听清，请靠近麦克风重新说一次。";
  }
  if (code === "AUDIO_INVALID") {
    return "录音格式无法识别，请重新录制一段语音。";
  }
  if (code === "AUDIO_TOO_LARGE") {
    return "语音过长或文件过大，请控制在 60 秒以内后重新录制。";
  }
  if (code === "ASR_NOT_CONFIGURED") {
    return "语音转写服务暂不可用，请联系管理员检查服务配置。";
  }
  if (code === "ASR_UNAVAILABLE" || code === "AUDIO_STORAGE_UNAVAILABLE") {
    return "语音转写服务暂时不可用，请稍后重试。";
  }
  if (code === "ASR_STREAM_UNAVAILABLE" || code === "STREAM_UNAVAILABLE") {
    return "流式语音暂时不可用，已尝试切换普通识别。";
  }
  if (code === "STREAM_TIMEOUT" || code === "ASR_STREAM_NOT_CONFIGURED") {
    return "流式语音暂时不可用，请稍后重试。";
  }
  if (code === "RATE_LIMITED") {
    return "语音发送过于频繁，请稍等片刻后重试。";
  }
  if (code === "TIMEOUT") {
    return "语音识别超时，请检查网络后重试。";
  }
  if (code === "CANCELLED") {
    return "已取消语音识别。";
  }

  if (failure.status === 401 || failure.status === 403) {
    return "登录状态已过期，请重新登录后再试。";
  }
  if (failure.status === 404) {
    return "语音服务与当前 App 版本不一致，请更新服务后重试。";
  }
  if (failure.status === 400) {
    return "录音格式无法识别，请重新录制一段语音。";
  }
  if (failure.status === 413) {
    return "语音过长或文件过大，请控制在 60 秒以内后重新录制。";
  }
  if (failure.status === 429) {
    return "语音发送过于频繁，请稍等片刻后重试。";
  }
  if (failure.status === 503 && message.includes("尚未配置")) {
    return "语音转写服务暂不可用，请联系管理员检查服务配置。";
  }
  if (failure.status !== undefined && failure.status >= 500) {
    return "语音转写服务暂时不可用，请稍后重试。";
  }
  return "语音发送失败，请检查网络后重新录制。";
}

export function isVoiceFailureRetryable(reason: unknown): boolean {
  if (!reason || typeof reason !== "object") return false;
  const failure = reason as VoiceFailure;
  if (typeof failure.retryable === "boolean") return failure.retryable;
  return (
    failure.code === "TIMEOUT" ||
    failure.status === 408 ||
    failure.status === 429 ||
    failure.status === 502 ||
    failure.status === 503 ||
    failure.status === 504
  );
}
