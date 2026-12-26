/**
 * 把任意请求异常压成一句「可以直接显示给卖家」的中文提示。
 *
 * 后端 detail 有四种形态：字符串、{code, message} 对象、FastAPI 422 的
 * 对象数组、以及压根没有 detail（502 / 超时 / 断网）。
 * 直接把 detail 塞进 JSX，遇到对象或数组会抛
 * "Objects are not valid as a React child"，把整页顶成 ErrorBoundary 的报错页 ——
 * 所以显示前必须在这里拍平成字符串。
 *
 * 只放行含中文的文案：axios 自己的 message（"Network Error"、
 * "Request failed with status code 500"）和 Pydantic 的英文校验信息都不外露。
 */

const CJK_RE = /[一-鿿]/

interface DetailLike {
  message?: unknown
  msg?: unknown
}

/** 取第一个含中文的候选文案，全都不合格时返回 undefined */
function pickChinese(...candidates: unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() && CJK_RE.test(candidate)) {
      return candidate
    }
  }
  return undefined
}

export function toErrorMessage(err: unknown, fallback = '操作失败，请稍后重试'): string {
  const requestError = err as {
    code?: unknown
    message?: unknown
    response?: {
      status?: unknown
      data?: { detail?: unknown }
    }
  } | null
  const response = requestError?.response
  const detail = response?.data?.detail

  const fromDetailObject =
    detail && typeof detail === 'object' && !Array.isArray(detail)
      ? (detail as DetailLike).message
      : undefined

  const fromDetailArray = Array.isArray(detail)
    ? detail
        .map((item) => (item as DetailLike)?.message ?? (item as DetailLike)?.msg)
        .filter((msg): msg is string => typeof msg === 'string')
    : []

  const detailMessage = pickChinese(
    typeof detail === 'string' ? detail : undefined,
    fromDetailObject,
    ...fromDetailArray,
    requestError?.message,
  )
  if (detailMessage) return detailMessage

  // Axios 的英文网络错误不直接展示给卖家，转换成可直接行动的中文说明。
  const code = typeof requestError?.code === 'string' ? requestError.code : ''
  const message =
    typeof requestError?.message === 'string' ? requestError.message : ''
  const status =
    typeof response?.status === 'number' ? response.status : undefined
  if (
    code === 'ECONNABORTED' ||
    code === 'ETIMEDOUT' ||
    /timeout/i.test(message)
  ) {
    return '请求超时，请稍后重试'
  }
  if (code === 'ERR_NETWORK' || /network error/i.test(message)) {
    return '网络连接失败，请检查网络后重试'
  }
  if (status !== undefined && status >= 500) {
    return '服务暂时不可用，请稍后重试'
  }
  if (status === 429) {
    return '操作过于频繁，请稍后重试'
  }
  if (status === 403) {
    return '当前账号没有操作权限'
  }
  if (status === 404) {
    return '请求的内容不存在或已下架'
  }
  return fallback
}
