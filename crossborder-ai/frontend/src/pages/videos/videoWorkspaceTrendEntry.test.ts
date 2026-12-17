import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

describe('video workspace creative trend entry', () => {
  it('视频生成页直接渲染并复用 Facebook 创意趋势结果', () => {
    const pageSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/videos/MarketingVideosPage.tsx'),
      'utf8',
    )
    const panelSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/components/videos/CreativeTrendInlinePanel.tsx',
      ),
      'utf8',
    )

    expect(pageSource).toContain('<CreativeTrendInlinePanel')
    expect(pageSource).toContain('buildVideoIdeaFromCreativeTrend')
    expect(panelSource).toContain('Facebook 创意趋势')
    expect(panelSource).toContain('应用到创意方案')
    expect(panelSource).not.toContain('/app/marketing-agent')
  })

  it('视频工作台直接承接验证实验上下文并生成验证投放素材', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/videos/MarketingVideosPage.tsx'),
      'utf8',
    )

    expect(source).toContain('validation_experiment_id')
    expect(source).toContain('用于出海验证')
    expect(source).not.toContain('/app/marketing-agent')
  })
})
