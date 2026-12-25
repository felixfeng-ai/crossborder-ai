const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

/**
 * 仅用于带幂等键的上传。第二次仍失败时交给用户决定，避免无限重试。
 */
export function shouldRetryIdempotentUpload(
  error: unknown,
  attempt: number,
) {
  if (attempt >= 1) return false;
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;
  const retryable = (error as { retryable?: unknown }).retryable;
  if (typeof retryable === "boolean") return retryable;
  const status = (error as { status?: unknown }).status;
  return (
    typeof status === "number" &&
    RETRYABLE_STATUSES.has(status)
  );
}
