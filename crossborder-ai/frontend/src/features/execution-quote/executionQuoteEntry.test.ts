import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('统一执行报价入口契约', () => {
  it('图片与直出视频入口先取服务端报价并携带报价头', () => {
    const images = readSource('src/pages/images/ImagesPage.tsx')
    const videos = readSource('src/pages/videos/VideosPage.tsx')

    expect(images).toContain("capability: 'media.generate_image'")
    expect(images).toContain('X-Execution-Quote-Id')
    expect(videos).toContain("capability: 'media.generate_direct_video'")
    expect(videos).toContain('X-Execution-Quote-Id')
  })

  it('营销成片和专业分镜共用成片渲染报价', () => {
    const marketing = readSource(
      'src/pages/videos/MarketingVideosPage.tsx',
    )
    const storyboard = readSource(
      'src/pages/videos/ProfessionalStoryboardPage.tsx',
    )

    expect(marketing).toContain("capability: 'marketing.video_render'")
    expect(marketing).toContain('X-Execution-Quote-Id')
    expect(storyboard).toContain("capability: 'marketing.video_render'")
    expect(storyboard).toContain('X-Execution-Quote-Id')
  })

  it('批量任务与今日输入复用统一报价流程', () => {
    const batch = readSource('src/pages/batch/BatchPage.tsx')
    const composer = readSource(
      'src/components/agent-work/CrossSurfaceComposer.tsx',
    )

    expect(batch).toContain("capability: 'batch.ai_listing'")
    expect(batch).toContain('X-Execution-Quote-Id')
    expect(composer).toContain("capability: 'agent.turn'")
    expect(composer).toContain('execution_quote_id: quoteId')
    expect(composer).not.toContain('/agent/quote')
  })

  it('报价请求失败时给出全局错误提示，避免点击后无反馈', () => {
    const hook = readSource(
      'src/features/execution-quote/useExecutionQuoteFlow.ts',
    )

    expect(hook).toContain("title: '获取执行报价失败'")
    expect(hook).toContain("title: '报价确认失败'")
    expect(hook).toContain("title: '报价已确认，但任务提交失败'")
    expect(hook).toContain("variant: 'error'")
  })
})
