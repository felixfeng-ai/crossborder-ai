export type AgentWorkspaceMode = 'general' | 'marketing' | 'compliance'

export type AgentActionIcon =
  | 'shopping-cart'
  | 'file-text'
  | 'image'
  | 'sparkles'
  | 'clapperboard'
  | 'folder'
  | 'megaphone'
  | 'trending-up'

export interface AgentQuickAction {
  label: string
  prompt: string
  icon: AgentActionIcon
}

export interface AgentCapability {
  label: string
  detail: string
}

export interface AgentWorkspaceDefinition {
  label: string
  intro: string
  emptyTitle: string
  emptySummary: string
  capabilities: AgentCapability[]
  placeholder: string
  footer: string
  actions: AgentQuickAction[]
}

export interface AgentWorkspaceCopy {
  label: string
  intro: string
  emptyTitle: string
  emptySummary: string
  capabilities: AgentCapability[]
  placeholder: string
  footer: string
  actions: AgentQuickAction[]
}

export const AGENT_WORKSPACES: Record<
  AgentWorkspaceMode,
  AgentWorkspaceDefinition
> = {
  general: {
    label: 'AI 决策助手',
    intro: [
      '我是 VeyaShip AI 决策助手。',
      '',
      '先判断商品和市场值不值得做，再把 Listing、素材、合规和上架任务继续执行下去。',
      '',
      '你可以直接告诉我：',
      '- **选品与利润**：分析品类、测算净利',
      '- **Listing**：生成、回查、修改文案',
      '- **商品素材**：生成图片、查询素材、提交商品视频',
      '- **店铺执行**：合规检查、订单同步与发布',
      '',
      '给我商品链接、目标平台，或者直接描述当前经营问题。',
    ].join('\n'),
    emptyTitle: '今天想先处理哪件事？',
    emptySummary:
      '把商品链接、经营问题或素材交给小 Veya。它会先判断，再把能执行的步骤继续做完。',
    capabilities: [
      { label: '选品与利润', detail: '先算清能不能做' },
      { label: 'Listing 与合规', detail: '生成、回查和修订' },
      { label: '图片与视频', detail: '先报价，确认后生成' },
      { label: '店铺执行', detail: '发布、同步和巡检' },
    ],
    placeholder: '粘贴 1688 链接，或描述要判断、生成和执行的经营任务...',
    footer: '先判断，再把 Listing、素材、合规与上架任务执行下去',
    actions: [
      {
        label: 'AI 选品',
        prompt: '帮我分析一个适合美国市场的跨境品类，并推荐值得做的方向',
        icon: 'shopping-cart',
      },
      {
        label: '生成 Listing',
        prompt: '帮我基于商品库中的商品生成 Amazon Listing，英文',
        icon: 'file-text',
      },
      {
        label: '商品图片',
        prompt: '帮我基于商品信息生成一张高质量商品主图',
        icon: 'image',
      },
      {
        label: '商品图生视频',
        prompt: '帮我基于素材中心中的商品首帧生成商品视频，先告诉我预计积分',
        icon: 'clapperboard',
      },
      {
        label: '查看素材',
        prompt: '查看我最新的图片、商品视频和营销视频项目',
        icon: 'folder',
      },
    ],
  },
  marketing: {
    label: '营销 Agent',
    intro: [
      '你好，我是 VeyaShip 营销 Agent。',
      '',
      '我会围绕一个商品和目标市场，把营销策略、图片、视频和文案串成同一项活动：',
      '- **营销方案**：目标人群、卖点、渠道和素材清单',
      '- **营销图片**：商品主图、生活场景图和广告图',
      '- **营销视频**：分镜方案、积分预估和成片',
      '- **广告文案**：标题、卖点、CTA 和平台适配',
      '',
      '告诉我商品和营销目标即可开始。',
    ].join('\n'),
    emptyTitle: '把商品变成一套可执行的营销',
    emptySummary:
      '告诉小 Veya 商品、市场和目标。它会先给策略与积分报价，再继续制作素材。',
    capabilities: [
      { label: '营销方案', detail: '人群、卖点、渠道与节奏' },
      { label: '营销素材', detail: '主图、场景图和广告视觉' },
      { label: '营销视频', detail: '分镜、报价和成片' },
      { label: '广告文案', detail: '多平台卖点与 CTA' },
    ],
    placeholder: '描述商品、营销目标、平台、折扣或目标人群...',
    footer: '营销 Agent 会组合营销图片、商品视频、广告文案与素材资产',
    actions: [
      {
        label: '营销方案',
        prompt:
          '读取商品库中最近的商品，围绕目标平台制定一套包含营销图片、短视频和广告文案的活动方案，先展示预计积分。',
        icon: 'file-text',
      },
      {
        label: '商品主图',
        prompt:
          '基于商品库中最近的商品生成一张高转化商品主图，保留商品外观、材质、Logo 和包装文字，先说明预计积分。',
        icon: 'image',
      },
      {
        label: '场景营销图',
        prompt:
          '基于商品参考图生成一张真实生活场景营销图，先说明选择哪个商品、目标平台和预计积分。',
        icon: 'sparkles',
      },
      {
        label: '营销视频',
        prompt:
          '基于商品素材制定一条 15 秒营销视频的方案和分镜，确认后再渲染，优先调用营销视频工具。',
        icon: 'clapperboard',
      },
      {
        label: '广告文案',
        prompt:
          '基于商品信息和目标市场生成 TikTok、Amazon 和 Shopify 可复用的广告文案、卖点和 CTA。',
        icon: 'megaphone',
      },
      {
        label: 'Facebook 爆款创意',
        prompt:
          '分析当前营销活动绑定商品在 Facebook 近 14 天的公开热门视频、帖子和评论，提炼可复用的开头、内容形式和视频结构，并把结论保存到活动。',
        icon: 'trending-up',
      },
    ],
  },
  // 合规模式复用同一 Agent 运行时，只改变角色说明、工具范围和交互文案。
  compliance: {
    label: '合规 Agent',
    intro: [
      '我是 VeyaShip 合规 Agent，复用平台现有合规、IP 初筛和平台政策能力。',
      '',
      '我会先说明风险证据、检查范围和整改建议，再等待你确认是否执行修复或复检；',
      '我不会把初筛结果表述为法律结论，也不会自动修改或发布商品。',
    ].join('\n'),
    emptyTitle: '先检查当前 Listing 的合规风险',
    emptySummary:
      '带入当前商品、Listing 和合规报告后，我会逐项解释风险来源和需要你决定的事项。',
    capabilities: [
      { label: '合规审查', detail: '品牌词、极限词与认证声称' },
      { label: 'IP 初筛', detail: '文本与图片风险、证据和建议' },
      { label: '政策依据', detail: '引用平台政策原文来源' },
      { label: '整改复检', detail: '确认后修复并重新检查' },
    ],
    placeholder: '检查当前 Listing 合规、解释风险，或询问平台政策...',
    footer: '合规 Agent 只给风险依据和整改建议，不替代法律意见',
    actions: [
      {
        label: '检查当前 Listing',
        prompt: '读取当前 Listing 和已有合规报告，解释主要风险、证据和建议动作，不要自动修改。',
        icon: 'file-text',
      },
      {
        label: '做 IP 初筛',
        prompt: '对当前商品和 Listing 做 IP 风险初筛，说明文本和图片检查范围，不输出法律结论。',
        icon: 'sparkles',
      },
      {
        label: '查询平台政策',
        prompt: '检索当前目标平台的认证和 Listing 政策依据，并引用政策来源。',
        icon: 'folder',
      },
      {
        label: '整改建议',
        prompt: '基于当前合规报告给出可执行的整改建议，先不要修改或发布。',
        icon: 'file-text',
      },
    ],
  },
}

export function agentWorkspaceCopy(
  mode: AgentWorkspaceMode,
): AgentWorkspaceCopy {
  const workspace = AGENT_WORKSPACES[mode]
  return {
    label: workspace.label,
    intro: workspace.intro,
    emptyTitle: workspace.emptyTitle,
    emptySummary: workspace.emptySummary,
    capabilities: workspace.capabilities,
    placeholder: workspace.placeholder,
    footer: workspace.footer,
    actions: workspace.actions,
  }
}
