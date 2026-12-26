import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('AI 出海工作台主链路契约', () => {
  it('首页主输入会保存到会话草稿并进入今日 Agent', () => {
    const source = readSource('src/pages/landing/LandingPage.tsx')

    expect(source).toContain('savePendingAgentPrompt')
    expect(source).toContain("navigate(isLoggedIn ? '/app/today' : '/register')")
    expect(source).not.toContain("navigate(isLoggedIn ? '/app/dashboard' : '/register')")
  })

  it('登录、注册和 /app 默认进入今日 Agent', () => {
    const app = readSource('src/App.tsx')
    const login = readSource('src/pages/auth/LoginPage.tsx')
    const register = readSource('src/pages/auth/RegisterPage.tsx')

    expect(app).toContain('<Navigate to="/app/today" replace />')
    expect(login).toContain("navigate('/app/today')")
    expect(register).toContain("navigate('/app/today')")
  })

  it('今日输入区恢复首页草稿并在提交后清理', () => {
    const source = readSource(
      'src/components/agent-work/CrossSurfaceComposer.tsx',
    )

    expect(source).toContain('readPendingAgentPrompt')
    expect(source).toContain('clearPendingAgentPrompt')
    expect(source).toContain('已恢复你从首页输入的内容')
  })

  it('公开验证页有独立公开路由', () => {
    const app = readSource('src/App.tsx')
    expect(app).toContain("path=\"/v/:publicId\"")
    expect(app).toContain('PublicValidationPage')
  })

  it('验证工作台接入验证页、证据和决策接口', () => {
    const source = readSource(
      'src/pages/validation/MarketValidationPage.tsx',
    )

    expect(source).toContain('/landing-page')
    expect(source).toContain('/evidence')
    expect(source).toContain('/decisions')
  })

  it('工作台有明确步骤导航、无拉伸空白和 44px 触控高度', () => {
    const source = readSource(
      'src/pages/validation/MarketValidationPage.tsx',
    )

    expect(source).toContain('items-start')
    expect(source).toContain('id="validation-landing"')
    expect(source).toContain('id="validation-evidence"')
    expect(source).toContain('id="validation-decision"')
    expect(source).toContain('ValidationWorkflowRail')
    expect(source).toContain('编辑客户可见内容')
    expect(source).not.toContain('min-h-10')
  })

  it('验证工作台接入活动关联、真实点击标识和五步流程', () => {
    const validation = readSource(
      'src/pages/validation/MarketValidationPage.tsx',
    )
    const publicPage = readSource(
      'src/pages/validation/PublicValidationPage.tsx',
    )

    expect(validation).toContain('id="validation-delivery"')
    expect(validation).toContain('/market-validations/${experimentId}/campaign')
    expect(validation).toContain('buildValidationWorkflowSteps')
    expect(publicPage).toContain('veya_click_id')
    expect(publicPage).toContain('click_id')
  })

  it('今日 Agent 使用统一执行报价并在确认后提交', () => {
    const source = readSource(
      'src/components/agent-work/CrossSurfaceComposer.tsx',
    )
    const dialog = readSource(
      'src/components/execution/ExecutionQuoteDialog.tsx',
    )

    expect(source).toContain('useExecutionQuoteFlow')
    expect(source).toContain("capability: 'agent.turn'")
    expect(source).toContain('execution_quote_id: quoteId')
    expect(source).toContain('ExecutionQuoteDialog')
    expect(source).not.toContain('/agent/quote')
    expect(dialog).toContain('执行报价')
    expect(dialog).toContain('预计积分')
    expect(dialog).toContain('确认前不会扣积分')
    expect(dialog).toContain('成功后扣')
  })

  it('营销决策页展示关联验证证据并可回到实验', () => {
    const source = readSource(
      'src/pages/marketing/MarketingDecisionPage.tsx',
    )

    expect(source).toContain('validation')
    expect(source).toContain('关联验证')
    expect(source).toContain('查看验证依据')
    expect(source).toContain('/app/validation?experiment_id=')
  })

  it('公开验证页按目标语言展示产品视觉、步骤与法务入口', () => {
    const source = readSource(
      'src/pages/validation/PublicValidationPage.tsx',
    )

    expect(source).toContain('getPublicValidationCopy')
    expect(source).toContain('resolveLandingDisplayCopy')
    expect(source).toContain('hero_image_url')
    expect(source).toContain('page.language')
    expect(source).toContain('copy.terms')
    expect(source).toContain('copy.privacy')
    expect(source).toContain('[overflow-wrap:anywhere]')
    expect(source).toContain('headlineUsesCjk')
    expect(source).not.toContain('只有你真正确认后才计入后续证据')
    expect(source).not.toContain('className="h-9')
  })

  it('验证工作台把 AI 入口移入流程区，全端避免悬浮遮挡', () => {
    const sidecar = readSource('src/components/agent/AgentSidecar.tsx')
    const visibility = readSource(
      'src/lib/agent/launcherVisibility.ts',
    )
    const page = readSource(
      'src/pages/validation/MarketValidationPage.tsx',
    )

    expect(sidecar).toContain(
      'shouldHideAgentLauncher(location.pathname)',
    )
    expect(sidecar).toContain('{!hideLauncher && (')
    expect(sidecar).not.toContain('if (hiddenOnFullPage) return null')
    expect(visibility).toContain("'/app/validation'")
    expect(visibility).toContain("'/app/videos'")
    expect(visibility).toContain("'/app/advertising'")
    expect(sidecar).not.toContain('compactOnMobile')
    expect(page).toContain('onOpenAgent')
    expect(page).toContain('<AssistantMark')
    expect(page).not.toContain('min-h-11 lg:hidden')
    const videoPage = readSource('src/pages/videos/VideoWorkspacePage.tsx')
    expect(videoPage).toContain('openAgentSidecar')
    expect(videoPage).toContain('<AssistantMark')
  })

  it('客户页面预览使用统一英文层级和更宽的内边距', () => {
    const source = readSource(
      'src/pages/validation/MarketValidationPage.tsx',
    )

    expect(source).toContain('font-latin text-xl font-semibold')
    expect(source).toContain('font-latin text-sm leading-6')
    expect(source).toContain('p-5 sm:p-6')
    expect(source).toContain('按目标语言展示客户文案与主图')
    expect(source).not.toContain('面向访客展示目标语言文案、真实主图和明确下一步')
  })
})
