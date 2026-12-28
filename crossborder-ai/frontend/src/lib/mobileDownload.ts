const MOBILE_APP_VERSION = '1.0.0'
const MOBILE_APP_BUILD_NUMBER = '24'
const MOBILE_APP_WEB_PRODUCTION_URL = 'https://veyaship-agent.expo.app'

/**
 * 当前可用的 Android 内测包。
 * 安装包同步到官网静态目录，避免 EAS 临时构建产物过期后二维码失效。
 */
export const DEFAULT_MOBILE_APP_DOWNLOAD_URL =
  `https://veyaship.com/downloads/veyaship-${MOBILE_APP_VERSION}-${MOBILE_APP_BUILD_NUMBER}.apk?source=web-download`

export const DEFAULT_MOBILE_APP_WEB_URL = MOBILE_APP_WEB_PRODUCTION_URL

export const MOBILE_APP_BUILD_LABEL =
  `Android 内测版 · ${MOBILE_APP_VERSION} (${MOBILE_APP_BUILD_NUMBER})`

export const MOBILE_APP_WEB_LABEL = '手机网页版 · 与 Web 实时同步'

function resolveHttpsUrl(configured: string | undefined, fallback: string): string {
  const value = configured?.trim()
  if (!value) return fallback

  try {
    const url = new URL(value)
    // 手机版和安装包都必须通过 HTTPS 分发，避免内网地址或明文链接进入二维码。
    return url.protocol === 'https:' ? url.toString() : fallback
  } catch {
    return fallback
  }
}

export function resolveMobileDownloadUrl(configured?: string): string {
  return resolveHttpsUrl(configured, DEFAULT_MOBILE_APP_DOWNLOAD_URL)
}

export function resolveMobileWebUrl(configured?: string): string {
  return resolveHttpsUrl(configured, DEFAULT_MOBILE_APP_WEB_URL)
}

export const MOBILE_APP_DOWNLOAD_URL = resolveMobileDownloadUrl(
  import.meta.env.VITE_MOBILE_APP_DOWNLOAD_URL,
)

export const MOBILE_APP_WEB_URL = resolveMobileWebUrl(
  import.meta.env.VITE_MOBILE_APP_WEB_URL,
)
