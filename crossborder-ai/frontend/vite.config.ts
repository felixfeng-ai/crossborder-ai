import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

function assetSourceText(source: string | Uint8Array): string {
  return typeof source === 'string'
    ? source
    : Buffer.from(source).toString('utf8')
}

/**
 * 把应用 CSS 内联到最终 HTML，消除慢网下阻塞首屏的外部样式请求。
 * CSS 资源仍保留在产物和 manifest 中，构建预算继续按原体积保守计算。
 */
function inlineCriticalCss(): Plugin {
  return {
    name: 'inline-critical-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['index.html']
      if (!htmlAsset || htmlAsset.type !== 'asset') return
      let html = assetSourceText(htmlAsset.source)
      const links = Array.from(
        html.matchAll(
          /<link\b(?=[^>]*\brel="stylesheet")(?=[^>]*\bhref="\/([^"]+\.css)")[^>]*>/gi,
        ),
      )
      for (const match of links) {
        const fileName = match[1]
        const asset = Object.values(bundle).find(
          (item) => item.type === 'asset' && item.fileName === fileName,
        )
        if (!asset || asset.type !== 'asset') continue
        html = html.replace(
          match[0],
          `<style data-inlined-critical-css>${assetSourceText(asset.source)}</style>`,
        )
      }
      htmlAsset.source = html
    },
  }
}

/**
 * 只有真实进入 /app/* 时才预加载工作台 Shell 及其静态依赖，
 * 不影响公开首页首屏，同时消除 RootLayout 的第二波脚本等待。
 */
function injectAppShellPreload(): Plugin {
  return {
    name: 'inject-app-shell-preload',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['index.html']
      if (!htmlAsset || htmlAsset.type !== 'asset') return
      const chunks = Object.values(bundle).filter(
        (item): item is Extract<typeof item, { type: 'chunk' }> =>
          item.type === 'chunk',
      )
      const entry = chunks.find((chunk) => chunk.isEntry)
      const isTarget = (chunk: (typeof chunks)[number], suffix: string) =>
        (chunk.facadeModuleId || '').replace(/\\/g, '/').endsWith(suffix)
      const roots = chunks.filter(
        (chunk) =>
          isTarget(chunk, '/src/components/layout/root-layout.tsx') ||
          isTarget(chunk, '/src/pages/agent-work/TodayPage.tsx'),
      )
      if (!entry || roots.length === 0) return

      const queued = [...roots.map((chunk) => chunk.fileName)]
      const visited = new Set<string>()
      while (queued.length > 0) {
        const fileName = queued.shift()!
        if (visited.has(fileName)) continue
        visited.add(fileName)
        const chunk = chunks.find((item) => item.fileName === fileName)
        if (!chunk) continue
        for (const imported of chunk.imports) {
          if (imported !== entry.fileName) queued.push(imported)
        }
      }
      visited.delete(entry.fileName)
      const files = Array.from(visited).filter((file) => file.endsWith('.js'))
      if (files.length === 0) return

      const script = `<script data-app-shell-preload>(()=>{if(!location.pathname.startsWith('/app'))return;for(const href of ${JSON.stringify(
        files.map((file) =>
          file.startsWith('assets/') ? `/${file}` : `/assets/${file}`,
        ),
      )}){const link=document.createElement('link');link.rel='modulepreload';link.crossOrigin='anonymous';link.href=href;document.head.appendChild(link)}})()</script>`
      let html = assetSourceText(htmlAsset.source)
      if (html.includes('data-app-shell-preload')) return
      const moduleIndex = html.search(/<script\b[^>]*\btype="module"/i)
      html =
        moduleIndex >= 0
          ? `${html.slice(0, moduleIndex)}${script}\n    ${html.slice(moduleIndex)}`
          : html.replace('</head>', `${script}\n  </head>`)
      htmlAsset.source = html
    },
  }
}

function manualChunks(id: string): string | undefined {
  const normalized = id.replace(/\\/g, '/')
  if (
    normalized.includes('/node_modules/react/') ||
    normalized.includes('/node_modules/react-dom/') ||
    normalized.includes('/node_modules/react-router/') ||
    normalized.includes('/node_modules/react-router-dom/') ||
    normalized.includes('/node_modules/@remix-run/router/') ||
    normalized.includes('/node_modules/scheduler/')
  ) {
    return 'vendor'
  }
  if (normalized.includes('/node_modules/lucide-react/')) return 'icons'
  if (normalized.includes('/node_modules/@tanstack/')) return 'query-core'
  if (
    normalized.includes('/node_modules/axios/') ||
    normalized.includes('/node_modules/zustand/') ||
    normalized.includes('/node_modules/i18next/') ||
    normalized.includes('/node_modules/i18next-browser-languagedetector/') ||
    normalized.includes('/node_modules/react-i18next/') ||
    normalized.includes('/node_modules/html-parse-stringify/')
  ) {
    return 'data-core'
  }
  return undefined
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // 本地后端未启动时可把代理切到生产 HTTPS，避免浏览器跨域登录失败。
  const apiProxyTarget = env.VITE_DEV_API_PROXY_TARGET || 'http://localhost:8000'

  return {
    plugins: [
      react(),
      inlineCriticalCss(),
      injectAppShellPreload(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    preview: {
      port: 5173,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    build: {
      outDir: 'dist',
      manifest: true,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        output: {
          manualChunks,
        },
      },
    },
  }
})
