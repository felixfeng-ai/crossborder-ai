import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('frontend performance contract', () => {
  it('lazy-loads every route and suspends while chunks load', () => {
    const app = readSource('src/App.tsx')

    expect(app).toContain('lazyWithRetry(')
    expect(app).toContain('<Suspense')
    expect(app).toContain("import('@/pages/landing/LandingPage')")
    expect(app).toContain("import('@/pages/images/ImagesPage')")
    expect(app).not.toContain("import LandingPage from '@/pages/landing/LandingPage'")
    expect(app).not.toContain("import ImagesPage from '@/pages/images/ImagesPage'")
  })

  it('keeps old hashed chunks available during a production release', () => {
    const deploy = readSource('../deploy/veyaship/cicd-deploy.sh')

    expect(deploy).not.toContain('rm -rf "$WEB_ROOT"/*')
    expect(deploy).toContain('index.html.tmp')
    expect(deploy).toContain('-mtime +14')
  })

  it('defers below-fold paint and lazy-loads the demo image', () => {
    const landing = readSource('src/pages/landing/LandingPage.tsx')

    expect(landing).toContain('loading="lazy"')
    expect(landing).toContain('decoding="async"')
    expect((landing.match(/deferred-section/g) || []).length).toBeGreaterThan(5)
  })

  it('serves an immediate static startup shell before React loads', () => {
    const html = readSource('index.html')

    expect(html).toContain('data-app-boot')
    expect(html).toContain('正在加载')
  })

  it('keeps hidden Agent and download UI out of the authenticated first load', () => {
    const sidecar = readSource('src/components/agent/AgentSidecar.tsx')
    const header = readSource('src/components/layout/header.tsx')

    expect(sidecar).not.toContain("import AgentPage from '@/pages/agent/AgentPage'")
    expect(sidecar).toContain(
      "lazy(() => import('@/pages/agent/AgentPage'))",
    )
    expect(header).not.toContain(
      "import { DownloadAppDialog } from '@/components/layout/DownloadAppDialog'",
    )
    expect(header).toContain(
      "import('@/components/layout/DownloadAppDialog')",
    )
    expect(header).toContain('secondaryReady')
  })

  it('paints the shell before workspace data and uses one initial BFF request', () => {
    const rootLayout = readSource('src/components/layout/root-layout.tsx')
    const workspaceGate = readSource(
      'src/components/layout/workspace-gate.tsx',
    )

    expect(rootLayout.indexOf('data-app-shell')).toBeLessThan(
      rootLayout.indexOf('<WorkspaceGate>'),
    )
    expect(workspaceGate).toContain('getWorkbenchInitial')
    expect(workspaceGate).toContain('setQueryData')
    expect(workspaceGate).toContain("['agent-work', 'daily-plan'")
    expect(workspaceGate).toContain("['agent-work', 'timeline'")
  })

  it('loads CJK and code fonts only when the current platform needs them', () => {
    const html = readSource('index.html')
    const globals = readSource('src/styles/globals.css')

    expect(html).not.toContain(
      'rel="preload" href="/fonts/jetbrains-mono-latin.woff2"',
    )
    expect(html).not.toContain(
      'rel="preload" href="/fonts/noto-sans-sc.css"',
    )
    expect(html).toContain('hasSystemCjk')
    expect(globals).toContain(
      '"PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC"',
    )
  })

  it('loads non-default locales on demand instead of bundling all languages', () => {
    const i18n = readSource('src/i18n/index.ts')

    expect(i18n).not.toContain("import ja from './locales/ja.json'")
    expect(i18n).not.toContain("import ru from './locales/ru.json'")
    expect(i18n).toContain("import('./locales/ja.json')")
    expect(i18n).toContain("import('./locales/ru.json')")
  })

  it('pauses workbench polling while the page is hidden', () => {
    const workQueries = readSource('src/features/agent-work/queries.ts')
    const notifications = readSource('src/features/notifications/queries.ts')

    expect(workQueries).toContain('document.visibilityState')
    expect(notifications).toContain('document.visibilityState')
  })

  it('keeps public legal metadata separate from full legal documents', () => {
    const footer = readSource('src/components/legal/PublicLegalFooter.tsx')
    const legalMeta = readSource('src/lib/legalMeta.ts')

    expect(footer).toContain('@/lib/legalMeta')
    expect(footer).not.toContain("from '@/lib/legal'")
    expect(legalMeta).toContain('PUBLIC_LEGAL_LINKS')
    expect(legalMeta).not.toContain('LEGAL_DOCUMENTS')
  })

  it('caches fonts and demo assets separately while limiting streaming buffering to Agent APIs', () => {
    const nginx = readSource('../deploy/veyaship-hk/deploy-nginx.sh')

    expect(nginx).toContain('location /fonts/')
    expect(nginx).toContain('location /demo/')
    expect(nginx).toContain('location ^~ /api/v1/agent/')
    expect(nginx).toContain('location ^~ /api/')
    expect(nginx).toContain('proxy_ignore_headers Cache-Control Expires Set-Cookie;')
    expect(nginx).toContain('proxy_cache_valid      200 60s;')
    expect(nginx).toContain('proxy_buffering on;')
  })

  it('keeps origin nginx upload limit aligned with mobile media uploads', () => {
    const deploy = readSource('../deploy/veyaship/cicd-deploy.sh')

    expect(deploy).toContain('/etc/nginx/conf.d/veyaship-upload-limit.conf')
    expect(deploy).toContain('client_max_body_size 50m;')
    expect(deploy).toContain('systemctl reload nginx')
  })

  it('inlines application CSS and preloads the authenticated shell only for app routes', () => {
    const vite = readSource('vite.config.ts')

    expect(vite).toContain('inlineCriticalCss')
    expect(vite).toContain('injectAppShellPreload')
    expect(vite).toContain('data-inlined-critical-css')
    expect(vite).toContain('data-app-shell-preload')
    expect(vite).toContain("startsWith('/app')")
    expect(vite).toContain("'data-core'")
    expect(vite).toContain("'query-core'")
  })

  it('serves public SPA HTML with short stale-while-revalidate caching', () => {
    const nginx = readSource('../deploy/veyaship-hk/deploy-nginx.sh')

    expect(nginx).toContain(
      'add_header Cache-Control "public, max-age=30, stale-while-revalidate=60" always;',
    )
    expect(nginx).toContain('proxy_cache_valid      200 60s;')
    expect(nginx).toContain('proxy_hide_header Cache-Control;')
  })

  it('enforces an initial bundle budget after production builds', () => {
    const pkg = JSON.parse(readSource('package.json'))
    const budgetScript = readSource('scripts/check-bundle-size.mjs')

    expect(pkg.scripts['check:bundle']).toBe(
      'node scripts/check-bundle-size.mjs',
    )
    expect(budgetScript).toContain('MAX_INITIAL_GZIP_BYTES')
    expect(budgetScript).toContain('MAX_WORKBENCH_INITIAL_GZIP_BYTES')
    expect(budgetScript).toContain('data-inlined-critical-css')
    expect(budgetScript).toContain('data-app-shell-preload')
  })
})
