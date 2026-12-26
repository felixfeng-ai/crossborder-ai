import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('工作台视觉一致性契约', () => {
  it('Agent 使用实心白瓷机器人，而不是品牌 V 或线条图标', () => {
    const mark = readSource('src/components/brand/AssistantMark.tsx')
    const mobileAvatar = readSource('../mobile/src/components/AgentAvatar.tsx')
    const sidecar = readSource('src/components/agent/AgentSidecar.tsx')
    const agentPage = readSource('src/pages/agent/AgentPage.tsx')

    expect(mark).toContain('viewBox="0 0 256 256"')
    expect(mark).toContain('aria-label="VeyaShip 小 Veya"')
    expect(mark).toContain('fill="#F3F2ED"')
    expect(mark).toContain('fill="#151615"')
    expect(mark).toContain('fill="#D8B56D"')
    expect(mark).not.toContain('<rect')
    expect(mark).not.toContain('stroke=')
    expect(mark).not.toContain('M31 28')
    expect(mobileAvatar).toContain('viewBox="0 0 256 256"')
    expect(mobileAvatar).toContain('fill={colors.robotShell}')
    expect(mobileAvatar).not.toContain('M31 28 L46 60')
    expect(mobileAvatar).not.toContain('stroke={colors.white}')
    expect(mobileAvatar).toContain('backgroundColor: "transparent"')
    expect(sidecar).not.toContain('bg-[#151615]')
    expect(agentPage).not.toContain('bg-[#151615]')
  })

  it('公司品牌标不内嵌黑底，V 与底线跟随页面文字色', () => {
    const mark = readSource('src/components/brand/BrandMark.tsx')
    const mobileAssets = readSource('../mobile/src/design/assets.ts')

    expect(mark).not.toContain('<circle')
    expect(mark).not.toContain('fill="#0B0E12"')
    expect(mark).not.toContain('stroke="#FFFFFF"')
    expect(mark).toContain('stroke="currentColor"')
    expect(mark).toContain('fill="#E7A33A"')
    // Metro 会根据基础文件名自动选择 @2x/@3x，显式写 @3x 会破坏 Expo Web 解析。
    expect(mobileAssets).toContain('brand/sign-in-mark.png')
    expect(mobileAssets).not.toContain('brand/sign-in-mark@3x.png')
    expect(mobileAssets).not.toContain('brand/star-ark.png')
  })

  it('全局 AI 入口使用安静的小尺寸图标并遵守页面可见性规则', () => {
    const launcher = readSource('src/components/agent/AgentSidecar.tsx')

    expect(launcher).toContain('shouldHideAgentLauncher')
    expect(launcher).toContain('h-14 w-14')
    expect(launcher).toContain('hidden h-14 w-14')
    expect(launcher).not.toContain('h-[72px] w-[72px]')
    expect(launcher).not.toContain('问 AI')
  })

  it('移动端可从顶栏工具菜单打开小 Veya，避免悬浮按钮遮挡内容', () => {
    const header = readSource('src/components/layout/header.tsx')

    expect(header).toContain('useAgentSidecarStore')
    expect(header).toContain('打开小 Veya')
    expect(header).toContain('<AssistantMark')
  })

  it('中文优先系统字体，缺失系统中文的平台按需加载 Noto', () => {
    const css = readSource('src/styles/globals.css')
    const html = readSource('index.html')
    const noto = readSource('public/fonts/noto-sans-sc.css')

    expect(html).toContain('hasSystemCjk')
    expect(html).toContain("link.href = '/fonts/noto-sans-sc.css'")
    expect(noto).toContain("font-family: 'Noto Sans SC'")
    expect(css).toContain(
      '--font-cjk: "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC"',
    )
    expect(css).not.toContain('@import url("/fonts/noto-sans-sc.css")')
  })

  it('核心菜单页统一使用 PageHeader 标题骨架', () => {
    const pages = [
      'src/pages/products/ProductsPage.tsx',
      'src/pages/catalog/CatalogPage.tsx',
      'src/pages/images/ImagesPage.tsx',
      'src/pages/videos/VideoWorkspacePage.tsx',
      'src/pages/assets/MaterialsPage.tsx',
      'src/pages/operations/OperationsPage.tsx',
      'src/pages/settings/SettingsPage.tsx',
      'src/pages/feedback/FeedbackPage.tsx',
      'src/pages/billing/BillingPage.tsx',
    ]

    expect(readSource('src/components/layout/PageHeader.tsx')).toContain(
      'page-title',
    )
    for (const page of pages) {
      expect(readSource(page)).toContain('<PageHeader')
    }

    for (const legacy of [
      'src/pages/products/ProductsPage.tsx',
      'src/pages/settings/SettingsPage.tsx',
      'src/pages/feedback/FeedbackPage.tsx',
    ]) {
      expect(readSource(legacy)).not.toContain('font-bold tracking-tight')
    }
    expect(readSource('src/pages/billing/BillingPage.tsx')).not.toContain(
      'text-[26px]',
    )
  })

  it('视频工作台模式切换使用无滚动条的三项分段控件', () => {
    const source = readSource('src/pages/videos/VideoWorkspacePage.tsx')

    expect(source).toContain(
      'grid h-auto w-full grid-cols-3 items-stretch gap-1 overflow-visible',
    )
    expect(source).not.toContain('overflow-x-auto')
    expect(source).toContain(
      'data-[state=active]:bg-[color-mix(in_srgb,var(--factory-ink)_9%,var(--factory-panel))]',
    )
  })

  it('商品图生视频的双栏预览保持内容高度，不拉伸成上下双色背景', () => {
    const source = readSource('src/pages/videos/VideosPage.tsx')

    expect(source).toContain(
      'grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_370px]',
    )
    expect(source).toContain(
      'items-center justify-center bg-[var(--factory-ground)] p-4 sm:min-h-[560px]',
    )
  })

  it('AI 决策助手空态使用专属开场而不是普通聊天气泡', () => {
    const agentPage = readSource('src/pages/agent/AgentPage.tsx')
    const workspace = readSource('src/lib/agent/workspace.ts')

    expect(agentPage).toContain('<AgentWelcome')
    expect(workspace).toContain('emptyTitle')
    expect(workspace).toContain('capabilities')
  })
})
