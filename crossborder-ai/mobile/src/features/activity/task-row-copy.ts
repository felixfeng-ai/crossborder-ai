import { relativePast } from "../time/relative";

/** 去掉摘要末尾句号后再接相对时间，避免出现「已写好。 · 4 小时前」。 */
export function buildQuietTaskRowCopy(
  detail: string,
  occurredAt?: string,
  now?: number,
  includeRelativeTime = true,
) {
  const time = includeRelativeTime ? relativePast(occurredAt, now) : null;
  const detailText = [detail.replace(/[。.]\s*$/, ""), time]
    .filter(Boolean)
    .join(" · ");
  return { detailText, time };
}
