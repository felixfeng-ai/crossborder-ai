export type LandingFeatureIcon =
  | 'agent'
  | 'assistant'
  | 'market'
  | 'compliance'
  | 'media'
  | 'channel'
  | 'ops'

export interface LandingFeature {
  icon: LandingFeatureIcon
  title: string
  desc: string
}

export interface LandingPlan {
  id: string
  name: string
  price: number
  price_label?: string
  monthly_credits?: number
  description: string
  features: string[]
  validity_days: number
  recommended: boolean
}

export interface LandingCreditPack {
  id: string
  name: string
  credits: number
  price: number
  trial_once?: boolean
}

export interface LandingAppModePoint {
  title: string
  desc: string
}

export type LandingCorePillarId = 'selection' | 'marketing'

export interface LandingCorePillarPoint {
  title: string
  desc: string
}

export interface LandingCorePillar {
  id: LandingCorePillarId
  icon: LandingCorePillarId
  title: string
  desc: string
  points: LandingCorePillarPoint[]
  cta: string
  prompt: string
}

export type LandingSupportModuleIcon =
  | 'trends'
  | 'validation'
  | 'launch'
  | 'decision'
  | 'media'

export interface LandingSupportModule {
  icon: LandingSupportModuleIcon
  title: string
  desc: string
}

export const SUPPORTED_COPY_PLATFORMS = [
  'Amazon',
  'Shopify',
  'eBay',
  'Etsy',
  'SHEIN',
  'Temu',
  'TikTok Shop',
  'AliExpress',
  'Walmart',
  'Shopee',
  'Lazada',
]

export const LANDING_APP_MODE_POINTS: LandingAppModePoint[] = [
  {
    title: '同一工作区',
    desc: '选品结论、营销方案、草稿、订单、客服与今日任务在 Web 与 App 之间同步。',
  },
  {
    title: '语音或拍照开始',
    desc: '离开电脑后，用一句话、订单截图或商品照片继续推进选品与营销。',
  },
  {
    title: '今天的工作随身',
    desc: '未完成的分析和下一条内容会在手机上继续，结果回到同一 Agent 工作区。',
  },
]

/**
 * 公开首页的两条业务主线。
 * 选品决策负责回答“值不值得做”，营销增长负责回答“怎么把它卖出去”。
 */
export const LANDING_CORE_PILLARS: LandingCorePillar[] = [
  {
    id: 'selection',
    icon: 'selection',
    title: '先判断这个品是否值得做',
    desc: '把市场机会、利润、买家反馈和风险放在同一张决策桌上，先得出是否继续、调整或停止。',
    points: [
      { title: '市场机会', desc: '品类、竞争、目标市场与价格带' },
      { title: '利润与成本', desc: '售价、采购、物流与平台费用' },
      { title: '买家反馈', desc: '评论里的真实痛点、卖点与成交异议' },
      { title: '合规与风险', desc: '政策、违禁词、认证与 IP 初筛' },
    ],
    cta: '开始选品决策',
    prompt:
      '帮我判断这个商品在目标市场是否值得做，并分析市场机会、利润、买家反馈与合规风险。',
  },
  {
    id: 'marketing',
    icon: 'marketing',
    title: '再把判断变成可执行的营销',
    desc: '围绕已经确认的卖点和人群，完成创意分析、视频生产与投放准备，让营销动作接住选品结论。',
    points: [
      { title: '营销方案', desc: '人群、核心卖点、内容方向与节奏' },
      { title: '创意趋势', desc: '检索 Facebook 公开内容，提炼表达与切入点' },
      { title: '营销视频', desc: '营销成片、专业分镜与商品图生视频' },
      { title: '投放与复盘', desc: 'YouTube 受控草稿、预算确认与数据回收' },
    ],
    cta: '生成营销方案',
    prompt:
      '基于这个商品的用户画像和核心卖点，帮我生成一套海外营销方案，并给出创意、视频和投放准备建议。',
  },
]

/**
 * 支撑两条主线的专门模块。
 * 出海验证只是其中一个普通模块，不替代选品决策与营销增长。
 */
export const LANDING_SUPPORT_MODULES: LandingSupportModule[] = [
  {
    icon: 'trends',
    title: '创意趋势',
    desc: '检索 Facebook 公开帖子、视频与评论互动，提炼可借鉴的营销表达。',
  },
  {
    icon: 'validation',
    title: '出海验证',
    desc: '把选品或营销假设变成可发布验证页，回收浏览、点击和留资证据。',
  },
  {
    icon: 'launch',
    title: '投放中心',
    desc: '先准备暂停草稿并确认预算。YouTube 支持受控启用；Meta 待权限完成后开放。',
  },
  {
    icon: 'decision',
    title: '营销决策',
    desc: '把预算、消耗、曝光、点击与验证证据放在一起，给出继续、调整或停止建议。',
  },
  {
    icon: 'media',
    title: '素材与合规',
    desc: '沉淀商品图和成片，统一处理字幕、配音、Listing、违禁词与 IP 风险。',
  },
]

export const LANDING_FEATURES: LandingFeature[] = [
  {
    icon: 'assistant',
    title: '全局 AI 决策助手与自动化执行',
    desc: '在图片台、视频台和经营页面随时打开 AI 侧栏，自动带入当前页面上下文；长任务异步执行，并实时展示步骤、结果和失败原因。',
  },
  {
    icon: 'market',
    title: '市场判断与 VOC 评论洞察',
    desc: '分析品类、竞争和利润机会；导入评论提炼痛点、卖点与成交异议，并反哺 Listing 生成。',
  },
  {
    icon: 'compliance',
    title: 'Listing、IP 风险与政策知识库',
    desc: '生成标题、描述、卖点和 SEO；合规检查覆盖违禁词、品牌与认证声称，并提供 IP 风险初筛和官方平台政策依据。',
  },
  {
    icon: 'media',
    title: '商品图、视频与营销成片',
    desc: '上传素材、处理白底图与平台尺寸；商品图生视频、营销分镜、SRT 字幕和 AI 配音统一沉淀到素材中心。',
  },
  {
    icon: 'channel',
    title: 'SKU 与渠道连接',
    desc: '配置售价、成本、库存和变体；11 个平台生成 Listing 文案，Shopify 支持草稿发布，Amazon 支持 SP-API Listing 发布。',
  },
  {
    icon: 'ops',
    title: '运营监控与整店巡检',
    desc: '按 SKU 检查毛利、库存覆盖、补货点、渠道异常和商品信息缺口；Standard 起支持自动巡检和任务开关。',
  },
]

export const LANDING_ASSISTANT_CONTEXT = [
  {
    page: '图片工作台',
    detail: '当前素材 · 平台预设',
    result: '检查主图、建议白底处理、继续生成商品视频',
  },
  {
    page: '视频工作台',
    detail: '视频模式 · 当前首帧',
    result: '优化镜头提示、检查首帧、估算积分',
  },
  {
    page: 'Listing 中心',
    detail: '商品 · 内容版本',
    result: '生成内容、执行合规与 IP 风险初筛、查询政策依据',
  },
] as const

export const LANDING_STATS = [
  { value: '24', label: 'AI 业务工具', tone: 'text-foreground' },
  { value: '6', label: '预设工作流', tone: 'text-[var(--factory-accent)]' },
  { value: '11', label: '平台文案支持', tone: 'text-[var(--factory-success)]' },
  { value: '2', label: '真实店铺连接', tone: 'text-[var(--factory-accent)]' },
] as const

export const LANDING_PIPELINE = [
  { step: '01', icon: 'source', title: '来源商品', detail: '链接、CSV 或手动录入' },
  { step: '02', icon: 'market', title: '市场与利润', detail: '竞争、成本与风险' },
  { step: '03', icon: 'voice', title: 'VOC 与 Listing', detail: '评论洞察、文案与合规' },
  { step: '04', icon: 'media', title: '图片与视频', detail: '素材、字幕与营销成片' },
  { step: '05', icon: 'channel', title: '发布与巡检', detail: '渠道连接、SKU 与待办' },
] as const

export const LANDING_FLOW = [
  { step: '01', title: '市场判断', desc: '分析机会、竞争和利润' },
  { step: '02', title: '利润与风险', desc: '形成是否进入的决策' },
  { step: '03', title: 'VOC + Listing', desc: '真实反馈反哺内容生成' },
  { step: '04', title: '图片与视频', desc: '主图、成片、字幕与配音' },
  { step: '05', title: '发布与巡检', desc: 'SKU 配置、店铺发布和监控' },
]

export const LANDING_AGENT_EXAMPLES = [
  {
    prompt: '"这张商品主图适合 TikTok Shop 吗？"',
    steps: '读取当前素材与平台预设 → 检查构图和主图要求 → 给出修改建议 → 继续生成视频',
  },
  {
    prompt: '"检查这个 Listing 的 IP 和认证风险"',
    steps: '读取内容版本 → 品牌与认证规则检查 → IP 风险初筛 → 引用官方政策依据',
  },
  {
    prompt: '"优化当前商品视频的分镜衔接"',
    steps: '读取视频模式与首帧 → 检查动作和镜头连续 → 优化提示词 → 预估积分后再生成',
  },
]

export const LANDING_VIDEO_MODES = [
  {
    id: 'marketing',
    title: '营销成片',
    desc: '给出商品和一个营销想法，Agent 自动生成创意、分镜并合成可投放成片。',
  },
  {
    id: 'storyboard',
    title: '专业分镜',
    desc: '粘贴完整脚本，逐镜锁定商品参考图、时长、动作衔接和画面风格。',
  },
  {
    id: 'single',
    title: '商品图生视频',
    desc: '一张商品图快速生成单镜头动态，适合主图视频、卖点展示和广告素材。',
  },
] as const

export const LANDING_VIDEO_STYLES = [
  '高端静奢',
  '真实生活',
  '电影叙事',
  '电商展示',
  '节日氛围',
  '参考图匹配',
] as const

export const FALLBACK_CREDIT_PACKS: LandingCreditPack[] = [
  { id: 'pack_trial_50', name: '首购体验包', credits: 50, price: 9.9, trial_once: true },
  { id: 'pack_200', name: '入门积分包', credits: 200, price: 19 },
  { id: 'pack_500', name: '常用积分包', credits: 500, price: 45 },
  { id: 'pack_1200', name: '专业积分包', credits: 1200, price: 99 },
]

export const FALLBACK_PLANS: LandingPlan[] = [
  {
    id: 'free',
    name: 'Free',
    price: 0,
    price_label: '免费',
    monthly_credits: 30,
    description: '试试基本功能',
    validity_days: 0,
    recommended: false,
    features: [
      '每月 30 AI 积分',
      '1688 商品抓取与利润测算',
      'Listing、合规与 VOC 评论洞察',
      '品类分析与 AI Insights 各 10 次/月',
    ],
  },
  {
    id: 'standard',
    name: 'Standard',
    price: 99,
    price_label: '¥99/月',
    monthly_credits: 800,
    description: '适合个人卖家',
    validity_days: 30,
    recommended: true,
    features: [
      '每月 800 AI 积分',
      'AI Agent、批量处理与自动巡检',
      'Shopify 草稿发布与运营同步',
      '11 个平台 Listing 文案生成',
      '每月 10 次手动整店巡检',
    ],
  },
  {
    id: 'professional',
    name: 'Professional',
    price: 249,
    price_label: '¥249/月',
    monthly_credits: 3000,
    description: '适合工作室与专业卖家',
    validity_days: 30,
    recommended: true,
    features: [
      '每月 3,000 AI 积分',
      '所有 Standard 功能',
      '约 6 条 30 秒 768P 高质量营销成片',
      '约 660 张 AI 图片',
      '字幕、AI 配音与素材中心',
      '每月 20 次手动整店巡检',
      '优先技术支持',
    ],
  },
]

export function planDisplayName(planId: string): string {
  if (planId === 'free') return '免费版'
  if (!planId) return ''
  return `${planId.charAt(0).toUpperCase()}${planId.slice(1)}`
}

export function planValidityLabel(plan: LandingPlan): string {
  return plan.validity_days > 0 ? `${plan.validity_days} 天有效` : '长期有效'
}

export function planPriceLabel(plan: LandingPlan): string {
  if (plan.price === 0) return '¥0'
  return `¥${plan.price.toLocaleString('zh-CN')}`
}
