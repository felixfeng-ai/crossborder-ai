export type TutorialStepId =
  | 'product'
  | 'assistant'
  | 'listing'
  | 'compliance'
  | 'media'
  | 'publish'
  | 'account'

export interface TutorialAction {
  label: string
  path: string
  description?: string
}

export interface TutorialStep {
  id: TutorialStepId
  step: string
  title: string
  summary: string
  outcomes: string[]
  actions: TutorialAction[]
}

export interface TutorialQuickLink {
  label: string
  path: string
  description: string
}

export const TUTORIAL_APP_MODE_POINTS = [
  'Web 与 App 共用账号、工作区、店铺权限和 Agent 任务进度',
  '手机首页承接今日计划、订单、客服、通知和待办',
  '语音或拍照下发指令，结果回到同一工作区继续复核',
] as const

export const TUTORIAL_QUICK_LINKS: TutorialQuickLink[] = [
  {
    label: '录入第一个商品',
    path: '/app/products',
    description: '从 1688、CSV 或自有货源开始',
  },
  {
    label: '咨询 AI 决策助手',
    path: '/app/agent',
    description: '判断市场、利润和下一步动作',
  },
  {
    label: '处理商品图片',
    path: '/app/images',
    description: '上传、白底图与平台尺寸',
  },
  {
    label: '生成商品视频',
    path: '/app/videos?tab=single',
    description: '商品图生视频或营销成片',
  },
]

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'product',
    step: '01',
    title: '先把商品事实录入商品库',
    summary:
      '商品库是所有 AI 判断、Listing、图片和渠道任务的共同事实源。先确认标题、供货价、图片和来源链接，再进入后续步骤。',
    outcomes: [
      '支持 1688 商品链接、CSV 批量导入和自有货源手动录入',
      '商品原图会进入图片工作台，并可继续处理白底图和平台尺寸',
      '后续 Agent、Listing 和发布任务都复用同一商品记录',
    ],
    actions: [
      {
        label: '进入商品库',
        path: '/app/products',
        description: '新增、导入或检查商品资料',
      },
    ],
  },
  {
    id: 'assistant',
    step: '02',
    title: '在任何工作台问 AI，手机继续推进',
    summary:
      'Web 的“问 AI”会带入当前页面上下文。离开电脑后，手机 App 会接住今日计划、语音指令和未完成任务，结果仍回到同一工作区。',
    outcomes: [
      '桌面快捷键 Alt + A 可以打开或关闭侧栏',
      '图片工作台会带入当前素材和平台预设',
      '视频工作台会带入营销成片、专业分镜或商品图生视频模式',
      '关闭侧栏不会取消正在执行的 Agent 任务，重新打开可继续查看',
      'App 与 Web 共用同一账号、工作区、店铺权限和 Agent 任务进度',
      '离开电脑后可以用语音或拍照下发指令，结果回到同一工作区',
      '复杂导入、渠道配置和批量处理仍在 Web 完成，手机聚焦当天待办',
    ],
    actions: [
      {
        label: '打开完整 AI 决策助手',
        path: '/app/agent',
        description: '适合长对话、复杂报告和历史任务',
      },
      {
        label: '从图片工作台开始',
        path: '/app/images',
        description: '在当前素材旁直接咨询',
      },
    ],
  },
  {
    id: 'listing',
    step: '03',
    title: '生成并管理 Listing 内容',
    summary:
      'Listing 中心负责标题、卖点、描述、SEO、SKU 和发布就绪状态。生成内容后保留版本，方便合规复核与渠道发布。',
    outcomes: [
      '统一维护多平台 Listing 与商品版本',
      '标题、五点描述、SEO 与 SKU 在同一对象查看',
      '准备发布前可直接进入合规工作台检查',
    ],
    actions: [
      {
        label: '打开 Listing 中心',
        path: '/app/catalog',
        description: '查看 SKU、内容和发布状态',
      },
      {
        label: '让 Agent 生成或回查 Listing',
        path: '/app/agent',
        description: '先判断商品，再生成和检查内容',
      },
    ],
  },
  {
    id: 'compliance',
    step: '04',
    title: '检查现有内容，也可以直接粘贴校验',
    summary:
      '合规工作台既支持选择当前 Listing 或营销文案，也支持直接粘贴标题、卖点和营销文案。系统会检查极限词、品牌词、授权与认证声明，并保留政策依据和复核记录。',
    outcomes: [
      '直接输入内容即可校验，无需先创建 Listing 或营销活动',
      '选择 Amazon、TikTok Shop、Shopify 或通用规则，匹配对应平台政策来源',
      '高风险硬阻断必须整改复检；中风险可填写依据人工复核',
    ],
    actions: [
      {
        label: '打开合规工作台',
        path: '/app/compliance',
        description: '检查当前版本或直接粘贴内容',
      },
    ],
  },
  {
    id: 'media',
    step: '05',
    title: '完成图片、视频和营销素材',
    summary:
      '图片工作台负责上传、素材库、平台尺寸和白底图；视频工作台统一营销成片、专业分镜和商品图生视频。',
    outcomes: [
      '图片任务支持上传进度、成功提示和素材删除',
      '视频任务支持多参考图、风格选择、生成进度和封面记录',
      '生成结果沉淀到素材中心，可继续查询和复用',
    ],
    actions: [
      {
        label: '进入图片工作台',
        path: '/app/images',
        description: '上传、白底和平台尺寸',
      },
      {
        label: '进入视频工作台',
        path: '/app/videos',
        description: '营销成片、专业分镜和商品图生视频',
      },
      {
        label: '查看素材中心',
        path: '/app/assets',
        description: '统一管理已生成的图片和视频',
      },
    ],
  },
  {
    id: 'publish',
    step: '06',
    title: '连接渠道，发布并持续巡检',
    summary:
      '准备好商品和内容后，在渠道发布中连接店铺并检查发布边界。运营监控会按 SKU 检查库存、毛利和经营异常。',
    outcomes: [
      'Shopify 支持草稿发布和运营同步',
      'Amazon 通过 SP-API 提供 Listing 发布能力',
      '运营监控汇总库存、补货点、毛利和待处理风险',
    ],
    actions: [
      {
        label: '进入渠道发布',
        path: '/app/shopify',
        description: '连接店铺并检查发布状态',
      },
      {
        label: '打开运营监控',
        path: '/app/operations',
        description: '查看 SKU 和经营待办',
      },
    ],
  },
  {
    id: 'account',
    step: '07',
    title: '管理积分、自动化和工作偏好',
    summary:
      '图片、视频、Agent 和批量任务会按功能扣减积分。设置页可以控制自动任务开关，账单页可查看套餐、购买积分和扣费记录。',
    outcomes: [
      '套餐积分按月发放，购买积分独立保留',
      '自动化任务可通过开关启用或暂停',
      '高成本操作在执行前应确认模式和预计积分',
    ],
    actions: [
      {
        label: '查看账单与积分',
        path: '/app/billing',
        description: '套餐、积分包和消费记录',
      },
      {
        label: '打开设置',
        path: '/app/settings',
        description: '自动化、品牌和平台配置',
      },
    ],
  },
]

export const TUTORIAL_SHORTCUTS = [
  {
    keys: 'Alt + A',
    description: '在当前页面打开或关闭 AI 决策助手',
  },
  {
    keys: 'Esc',
    description: '关闭 AI 助手侧栏并把焦点返回入口',
  },
] as const
