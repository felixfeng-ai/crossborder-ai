import { describe, expect, it } from 'vitest'

import {
  DEFAULT_MOBILE_APP_DOWNLOAD_URL,
  DEFAULT_MOBILE_APP_WEB_URL,
  MOBILE_APP_BUILD_LABEL,
  MOBILE_APP_WEB_LABEL,
  resolveMobileDownloadUrl,
  resolveMobileWebUrl,
} from './mobileDownload'

describe('mobile download configuration', () => {
  it('publishes the current build through the stable HTTPS download endpoint', () => {
    expect(DEFAULT_MOBILE_APP_DOWNLOAD_URL).toBe(
      'https://veyaship.com/downloads/veyaship-1.0.0-24.apk?source=web-download',
    )
    expect(MOBILE_APP_BUILD_LABEL).toBe('Android 内测版 · 1.0.0 (24)')
  })

  it('publishes the mobile web app through the stable Expo HTTPS endpoint', () => {
    expect(DEFAULT_MOBILE_APP_WEB_URL).toBe('https://veyaship-agent.expo.app')
    expect(MOBILE_APP_WEB_LABEL).toBe('手机网页版 · 与 Web 实时同步')
  })

  it('uses the configured HTTPS download URL', () => {
    expect(
      resolveMobileDownloadUrl(' https://cdn.veyaship.com/app/veyaship-v6.apk '),
    ).toBe('https://cdn.veyaship.com/app/veyaship-v6.apk')
  })

  it('rejects invalid or non-HTTPS URLs and falls back to the current build', () => {
    expect(resolveMobileDownloadUrl('http://veyaship.com/app.apk')).toBe(
      DEFAULT_MOBILE_APP_DOWNLOAD_URL,
    )
    expect(resolveMobileDownloadUrl('not-a-url')).toBe(
      DEFAULT_MOBILE_APP_DOWNLOAD_URL,
    )
  })

  it('uses HTTPS for the mobile web URL and rejects unsafe overrides', () => {
    expect(resolveMobileWebUrl(' https://m.veyaship.com/app ')).toBe(
      'https://m.veyaship.com/app',
    )
    expect(resolveMobileWebUrl('http://m.veyaship.com/app')).toBe(
      DEFAULT_MOBILE_APP_WEB_URL,
    )
    expect(resolveMobileWebUrl('not-a-url')).toBe(DEFAULT_MOBILE_APP_WEB_URL)
  })
})
