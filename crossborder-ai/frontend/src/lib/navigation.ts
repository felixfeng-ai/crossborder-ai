export type VideoWorkspaceTab = 'marketing' | 'storyboard' | 'single'

export const VIDEO_WORKSPACE_TABS: Array<{
  id: VideoWorkspaceTab
  label: string
}> = [
  { id: 'marketing', label: '营销成片' },
  { id: 'storyboard', label: '专业分镜' },
  { id: 'single', label: '商品图生视频' },
]

export interface NavigationItem {
  label: string
  path: string
}

export interface NavigationGroup {
  id: string
  label: string
  items: NavigationItem[]
}

export interface HeaderContext {
  group: string
  title: string
  description: string
}

export const NAVIGATION_GROUPS: NavigationGroup[] = [
  {
    id: 'today',
    label: '今日工作',
    items: [
      { label: '今日工作', path: '/app/today' },
      { label: '经营总览', path: '/app/dashboard' },
      { label: '任务中心', path: '/app/task-center' },
    ],
  },
  {
    id: 'commerce',
    label: '商品与上架',
    items: [
      { label: '商品库', path: '/app/products' },
      { label: '出海验证', path: '/app/validation' },
      { label: 'Listing 中心', path: '/app/catalog' },
      { label: '合规工作台', path: '/app/compliance' },
      { label: '店铺与发布', path: '/app/stores' },
    ],
  },
  {
    id: 'create',
    label: '内容与素材',
    items: [
      { label: 'AI 决策助手', path: '/app/agent' },
      { label: '营销 Agent', path: '/app/marketing-agent' },
      { label: '合规 Agent', path: '/app/compliance-agent' },
      { label: '图片工作台', path: '/app/images' },
      { label: '视频工作台', path: '/app/videos' },
      { label: '素材中心', path: '/app/assets' },
    ],
  },
  {
    id: 'growth',
    label: '增长与运营',
    items: [
      { label: '投放中心', path: '/app/advertising' },
      { label: '营销决策', path: '/app/marketing' },
      { label: '运营监控', path: '/app/operations' },
    ],
  },
  {
    id: 'account',
    label: '账户',
    items: [
      { label: '使用教程', path: '/app/tutorial' },
      { label: '用户反馈', path: '/app/feedback' },
      { label: '账单', path: '/app/billing' },
      { label: '通知偏好', path: '/app/notification-settings' },
      { label: '设置', path: '/app/settings' },
    ],
  },
]

const HEADER_CONTEXTS: Record<string, HeaderContext> = {
  '/app/dashboard': {
    group: '今日工作',
    title: '经营总览',
    description: '经营结果、当前商品链路与需要优先处理的经营事项',
  },
  '/app/today': {
    group: '今日工作',
    title: '今日工作',
    description: '需要决定、正在执行和需要关注的工作',
  },
  '/app/task-center': {
    group: '今日工作',
    title: '任务中心',
    description: '统一查看图片、视频、Listing、合规、批量、发布与 Agent 任务',
  },
  '/app/products': {
    group: '商品与上架',
    title: '商品库',
    description: '来源商品、价格与商品资料',
  },
  '/app/validation': {
    group: '商品与上架',
    title: '出海验证',
    description: '用最低成本验证产品是否值得继续出海',
  },
  '/app/catalog': {
    group: '商品与上架',
    title: 'Listing 中心',
    description: 'SKU、Listing 与发布就绪状态',
  },
  '/app/content': {
    group: '商品与上架',
    title: 'AI Listing',
    description: '生成标题、描述、卖点与合规内容',
  },
  '/app/agent': {
    group: '内容与素材',
    title: 'AI 决策助手',
    description: '先判断经营机会，再执行 Listing、合规与店铺任务',
  },
  '/app/marketing-agent': {
    group: '内容与素材',
    title: '营销 Agent',
    description: '营销策略、图片、视频与文案',
  },
  '/app/compliance-agent': {
    group: '内容与素材',
    title: '合规 Agent',
    description: '合规、IP、政策依据与整改建议',
  },
  '/app/images': {
    group: '内容与素材',
    title: '图片工作台',
    description: '商品图片、白底图与平台尺寸',
  },
  '/app/videos': {
    group: '内容与素材',
    title: '视频工作台',
    description: '营销成片与单镜头生成',
  },
  '/app/advertising': {
    group: '增长与运营',
    title: '投放中心',
    description: 'Meta 与 YouTube 广告账户、预算和投放草稿',
  },
  '/app/assets': {
    group: '内容与素材',
    title: '素材中心',
    description: '统一管理和复用图片与视频素材',
  },
  '/app/operations': {
    group: '增长与运营',
    title: '运营监控',
    description: 'SKU、库存与经营风险',
  },
  '/app/marketing': {
    group: '增长与运营',
    title: '营销决策',
    description: '跨渠道营销效果、数据健康与下一步决策',
  },
  '/app/compliance': {
    group: '商品与上架',
    title: '合规工作台',
    description: '统一查看风险依据、人工复核与整改复检',
  },
  '/app/activity': {
    group: '今日工作',
    title: '通知',
    description: '失败、授权与等待确认',
  },
  '/app/stores': {
    group: '商品与上架',
    title: '店铺与发布',
    description: '统一管理 Shopify、Amazon 与 Temu 授权和发布状态',
  },
  '/app/shopify': {
    group: '商品与上架',
    title: '渠道发布',
    description: '店铺连接、Listing 发布与渠道状态',
  },
  '/app/billing': {
    group: '账户',
    title: '账单',
    description: '套餐、积分与付款记录',
  },
  '/app/notification-settings': {
    group: '账户',
    title: '通知偏好',
    description: '提醒类型、免打扰和时区',
  },
  '/app/tutorial': {
    group: '账户',
    title: '使用教程',
    description: '从商品录入到发布与巡检的完整操作指南',
  },
  '/app/feedback': {
    group: '账户',
    title: '用户反馈',
    description: '提交问题、建议并查看处理状态',
  },
  '/app/settings': {
    group: '账户',
    title: '设置',
    description: '品牌、平台连接与服务商配置',
  },
}

export function getHeaderContext(pathname: string): HeaderContext {
  if (HEADER_CONTEXTS[pathname]) return HEADER_CONTEXTS[pathname]
  if (pathname.startsWith('/app/products/')) {
    return {
      group: '商品与上架',
      title: '商品 360',
      description: '一个商品的市场验证、Listing、合规、素材与渠道状态',
    }
  }
  if (pathname.startsWith('/app/tasks/')) {
    return {
      group: '今日工作',
      title: '任务详情',
      description: '动作预览、确认、执行记录与结果',
    }
  }
  return {
    group: 'VeyaShip',
    title: '一体化 AI 运营台',
    description: '从选品判断到合规上架',
  }
}

export function videoTabFromSearch(search: string): VideoWorkspaceTab {
  const tab = new URLSearchParams(search).get('tab')
  if (tab === 'storyboard') return 'storyboard'
  return tab === 'single' ? 'single' : 'marketing'
}
