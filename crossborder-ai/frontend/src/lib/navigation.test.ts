import { describe, expect, it } from 'vitest'
import {
  NAVIGATION_GROUPS,
  getHeaderContext,
  videoTabFromSearch,
  VIDEO_WORKSPACE_TABS,
} from './navigation'


describe('navigation architecture', () => {
  it('按工作流分组并只保留一个视频入口', () => {
    expect(NAVIGATION_GROUPS.map((group) => group.label)).toEqual([
      '今日工作',
      '商品与上架',
      '内容与素材',
      '增长与运营',
      '账户',
    ])
    const paths = NAVIGATION_GROUPS.flatMap((group) =>
      group.items.map((item) => item.path),
    )
    expect(paths.filter((path) => path === '/app/videos')).toHaveLength(1)
    expect(paths).not.toContain('/app/marketing-videos')
    expect(paths).not.toContain('/app/batch')
    expect(paths).not.toContain('/app/content')
    expect(paths).toContain('/app/marketing-agent')
    expect(paths).toContain('/app/compliance-agent')
    expect(paths).toContain('/app/advertising')
    expect(paths).toContain('/app/validation')
    expect(paths).toContain('/app/tutorial')
    expect(paths).not.toContain('/app/activity')
    expect(paths).not.toContain('/app/shopify')
    expect(
      NAVIGATION_GROUPS.find((group) => group.id === 'today')?.items.map(
        (item) => item.path,
      ),
    ).toEqual([
      '/app/today',
      '/app/dashboard',
      '/app/task-center',
    ])
    expect(
      NAVIGATION_GROUPS.find((group) => group.id === 'commerce')?.items.map(
        (item) => item.path,
      ),
    ).toEqual([
      '/app/products',
      '/app/validation',
      '/app/catalog',
      '/app/compliance',
      '/app/stores',
    ])
    expect(
      NAVIGATION_GROUPS.find((group) => group.id === 'growth')?.items.map(
        (item) => item.path,
      ),
    ).toEqual([
      '/app/advertising',
      '/app/marketing',
      '/app/operations',
    ])
    expect(paths).toEqual(
      expect.arrayContaining([
        '/app/today',
        '/app/notification-settings',
        '/app/stores',
      ]),
    )
    expect(
      NAVIGATION_GROUPS.flatMap((group) => group.items).find(
        (item) => item.path === '/app/agent',
      )?.label,
    ).toBe('AI 决策助手')
  })

  it('为顶部栏提供页面上下文', () => {
    expect(getHeaderContext('/app/assets')).toMatchObject({
      group: '内容与素材',
      title: '素材中心',
    })
    expect(getHeaderContext('/app/content')).toMatchObject({
      group: '商品与上架',
      title: 'AI Listing',
    })
    expect(getHeaderContext('/app/videos')).toMatchObject({
      group: '内容与素材',
      title: '视频工作台',
    })
    expect(getHeaderContext('/app/validation')).toMatchObject({
      group: '商品与上架',
      title: '出海验证',
    })
    expect(getHeaderContext('/app/marketing-agent')).toMatchObject({
      group: '内容与素材',
      title: '营销 Agent',
    })
    expect(getHeaderContext('/app/compliance-agent')).toMatchObject({
      group: '内容与素材',
      title: '合规 Agent',
    })
    expect(getHeaderContext('/app/advertising')).toMatchObject({
      group: '增长与运营',
      title: '投放中心',
    })
    expect(getHeaderContext('/app/agent')).toMatchObject({
      group: '内容与素材',
      title: 'AI 决策助手',
    })
    expect(getHeaderContext('/app/tutorial')).toMatchObject({
      group: '账户',
      title: '使用教程',
    })
    expect(getHeaderContext('/app/tasks/work-item-1')).toMatchObject({
      group: '今日工作',
      title: '任务详情',
    })
    expect(getHeaderContext('/app/stores')).toMatchObject({
      group: '商品与上架',
      title: '店铺与发布',
    })
    expect(getHeaderContext('/app/marketing')).toMatchObject({
      group: '增长与运营',
      title: '营销决策',
    })
    expect(getHeaderContext('/app/compliance')).toMatchObject({
      group: '商品与上架',
      title: '合规工作台',
    })
    expect(getHeaderContext('/app/products/product-1')).toMatchObject({
      group: '商品与上架',
      title: '商品 360',
    })
  })

  it('解析视频 Tab 查询参数', () => {
    expect(videoTabFromSearch('?tab=single')).toBe('single')
    expect(videoTabFromSearch('?tab=storyboard')).toBe('storyboard')
    expect(videoTabFromSearch('?tab=marketing')).toBe('marketing')
    expect(videoTabFromSearch('?tab=unknown')).toBe('marketing')
    expect(videoTabFromSearch('')).toBe('marketing')
  })

  it('视频工作台使用清晰的商品图生视频命名', () => {
    expect(VIDEO_WORKSPACE_TABS).toEqual([
      { id: 'marketing', label: '营销成片' },
      { id: 'storyboard', label: '专业分镜' },
      { id: 'single', label: '商品图生视频' },
    ])
  })

})
