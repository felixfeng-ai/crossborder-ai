/** 浏览器标签页长期停留时，检测 index.html 是否已经指向新的构建入口。 */

const MODULE_SCRIPT_PATTERN =
  /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*>/i

/** 从服务端返回的 HTML 中提取 Vite 模块入口。 */
export function extractModuleEntry(html: string): string {
  return html.match(MODULE_SCRIPT_PATTERN)?.[1] || ''
}

/** 读取当前页面正在运行的模块入口，用于判断标签页是否落后于生产构建。 */
export function currentModuleEntry(documentRef: Document = document): string {
  return (
    documentRef
      .querySelector<HTMLScriptElement>('script[type="module"][src]')
      ?.getAttribute('src') || ''
  )
}

/**
 * 页面重新可见或定时检查时，发现入口 chunk 已变化就刷新一次。
 * 入口 chunk 使用构建哈希命名，因此可可靠区分新旧生产版本。
 */
export function installClientVersionRefresh(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined
  }

  const runningEntry = currentModuleEntry(document)
  if (!runningEntry) return () => undefined

  let checking = false
  let reloading = false
  const check = async () => {
    if (checking || reloading || document.visibilityState === 'hidden') return
    checking = true
    try {
      const response = await fetch(`/index.html?version_check=${Date.now()}`, {
        cache: 'no-store',
        headers: { Accept: 'text/html' },
      })
      if (!response.ok) return
      const latestEntry = extractModuleEntry(await response.text())
      if (latestEntry && latestEntry !== runningEntry) {
        reloading = true
        window.location.reload()
      }
    } catch {
      // 网络短暂不可用时保持当前页面，下一次聚焦会再次检查。
    } finally {
      checking = false
    }
  }

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') void check()
  }

  window.addEventListener('focus', check)
  document.addEventListener('visibilitychange', handleVisibility)
  const intervalId = window.setInterval(check, 5 * 60 * 1000)

  return () => {
    window.removeEventListener('focus', check)
    document.removeEventListener('visibilitychange', handleVisibility)
    window.clearInterval(intervalId)
  }
}
