import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  LANDING_CORE_PILLARS,
  LANDING_SUPPORT_MODULES,
} from './content'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('公开首页内容与生产级视觉契约', () => {
  it('首屏以选品决策和营销增长为双主线', () => {
    const landing = readSource('src/pages/landing/LandingPage.tsx')

    expect(landing).toContain('data-landing-hero')
    expect(landing).toContain('先判断值不值得做')
    expect(landing).toContain('再让 AI 把营销跑起来')
    expect(landing).toContain('输入商品链接、品类、市场想法或营销目标')
    expect(landing).toContain('做选品决策')
    expect(landing).toContain('生成营销方案')
    expect(landing).not.toContain('从选品判断到合规上架')
    expect(landing).not.toContain('自动完成市场判断、利润测算')
  })

  it('首页分区将核心主线与支持模块明确区分', () => {
    const landing = readSource('src/pages/landing/LandingPage.tsx')

    expect(landing).toContain('data-landing-core-pillars')
    expect(landing).toContain('data-landing-marketing')
    expect(landing).toContain('data-landing-support-modules')
    expect(landing).toContain('data-landing-app-mode')
    expect(landing).not.toContain('LANDING_STATS.map')
    expect(LANDING_CORE_PILLARS.map((item) => item.id)).toEqual([
      'selection',
      'marketing',
    ])
  })

  it('首屏预览同时展示选品结论和营销下一步', () => {
    const preview = readSource(
      'src/components/landing/LandingDecisionPreview.tsx',
    )

    expect(preview).toContain('选品结论')
    expect(preview).toContain('营销下一步')
    expect(preview).toContain('示例')
    expect(preview).toContain('用这张商品图生成营销视频')
    expect(preview).not.toContain('查看示例决策工作流')
    expect(preview).not.toContain('可进入验证')
  })

  it('创意趋势、出海验证、投放和营销决策归位为支持模块', () => {
    const text = LANDING_SUPPORT_MODULES
      .map((item) => `${item.title} ${item.desc}`)
      .join(' ')

    expect(LANDING_SUPPORT_MODULES).toHaveLength(5)
    expect(text).toContain('创意趋势')
    expect(text).toContain('Facebook')
    expect(text).toContain('出海验证')
    expect(text).toContain('YouTube')
    expect(text).toContain('Meta')
    expect(text).toContain('营销决策')
    expect(text).toContain('素材')
    expect(text).toContain('合规')
  })

  it('保留石墨品牌方向并收敛公开导航与排印', () => {
    const landing = readSource('src/pages/landing/LandingPage.tsx')
    const footer = readSource('src/components/legal/PublicLegalFooter.tsx')
    const design = readSource('../DESIGN.md')

    expect(landing).toContain('<ThemeSwitcher compact')
    expect(landing).toContain('overflow-x-clip')
    expect(landing).not.toContain('overflow-hidden bg-[var(--factory-ground)]')
    expect(landing).not.toContain('text-[10px]')
    expect(footer).toContain('AI 出海工作台')
    expect(design).toContain('VeyaShip 是 AI 出海工作台')
    expect(design).toContain('选品决策与营销增长')
  })
})
