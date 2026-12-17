import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('advertising center entry', () => {
  it('同时提供 Meta 与 YouTube，并要求确认预算和受众', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/advertising/AdvertisingPage.tsx'),
      'utf8',
    )

    expect(source).toContain('Meta 广告')
    expect(source).toContain('YouTube 广告')
    expect(source).toContain('确认预算')
    expect(source).toContain('确认受众')
    expect(source).toContain('adLaunchStatusLabel(draft.status)')
    expect(source).toContain('未重复创建')
    expect(source).toContain('保存连接选择')
    expect(source).toContain('打开 Google Ads')
    expect(source).toContain('/ad-launches/youtube/refresh')
    expect(source).not.toContain('placeholder="Customer ID"')
  })

  it('完成视频可以直接带入投放中心并预选素材', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/videos/MarketingVideosPage.tsx'),
      'utf8',
    )

    expect(source).toContain(
      '/app/advertising?channel=youtube&project=${project.id}',
    )
  })

  it('投放中心接入验证上下文、动作确认和状态同步', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/advertising/AdvertisingPage.tsx'),
      'utf8',
    )

    expect(source).toContain('validation_experiment_id')
    expect(source).toContain('/actions')
    expect(source).toContain('/sync-status')
    expect(source).toContain('确认并启用')
    expect(source).toContain('同步状态')
    expect(source).toContain('预算上限')
    expect(source).toContain('latest_action')
  })

  it('投放中心路由挂载在受保护的应用壳层内', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8',
    )

    expect(source).toContain(
      "const AdvertisingPage = lazyWithRetry(() => import('@/pages/advertising/AdvertisingPage'))",
    )
    expect(source).toContain(
      '<Route path="advertising" element={<AdvertisingPage />} />',
    )
  })
})

