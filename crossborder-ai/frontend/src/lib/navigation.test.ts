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
      '经营',
      'AI 创作',
      '运营',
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
    expect(paths).toContain('/app/advertising')
    expect(paths).toContain('/app/validation')
    expect(paths).toContain('/app/tutorial')
    expect(paths).not.toContain('/app/activity')
    expect(paths).not.toContain('/app/shopify')
    expect(
      NAVIGATION_GROUPS.find((group) => group.id === 'operate')?.items.map(
        (item) => item.path,
      ),
    ).toEqual([
      '/app/today',
      '/app/validation',
      '/app/products',
      '/app/catalog',
      '/app/dashboard',
    ])
    expect(
      NAVIGATION_GROUPS.find((group) => group.id === 'operations')?.items.map(
        (item) => item.path,
      ),
    ).toEqual([
      '/app/operations',
      '/app/compliance',
      '/app/marketing',
      '/app/stores',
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
      group: 'AI 创作',
      title: '素材中心',
    })
    expect(getHeaderContext('/app/content')).toMatchObject({
      group: 'Listing 中心',
      title: 'AI Listing',
    })
    expect(getHeaderContext('/app/videos')).toMatchObject({
      group: 'AI 创作',
      title: '视频工作台',
    })
    expect(getHeaderContext('/app/validation')).toMatchObject({
      group: '经营',
      title: '出海验证',
    })
    expect(getHeaderContext('/app/marketing-agent')).toMatchObject({
      group: 'AI 创作',
      title: '营销 Agent',
    })
    expect(getHeaderContext('/app/advertising')).toMatchObject({
      group: 'AI 创作',
      title: '投放中心',
    })
    expect(getHeaderContext('/app/agent')).toMatchObject({
      group: 'AI 创作',
      title: 'AI 决策助手',
    })
    expect(getHeaderContext('/app/tutorial')).toMatchObject({
      group: '账户',
      title: '使用教程',
    })
    expect(getHeaderContext('/app/tasks/work-item-1')).toMatchObject({
      group: '今日 Agent',
      title: '任务详情',
    })
    expect(getHeaderContext('/app/stores')).toMatchObject({
      group: '运营',
      title: '店铺与渠道',
    })
    expect(getHeaderContext('/app/marketing')).toMatchObject({
      group: '运营',
      title: '营销决策',
    })
    expect(getHeaderContext('/app/compliance')).toMatchObject({
      group: '运营',
      title: '合规工作台',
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
