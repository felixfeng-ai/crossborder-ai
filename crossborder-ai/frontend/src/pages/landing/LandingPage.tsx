import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BarChart3,
  BookOpenText,
  CheckCircle2,
  Clapperboard,
  FlaskConical,
  ImageIcon,
  Megaphone,
  Mic,
  Play,
  RefreshCw,
  SearchCheck,
  Send,
  Smartphone,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import apiClient from '@/api/client'
import { BrandMark } from '@/components/brand/BrandMark'
import { LandingDecisionPreview } from '@/components/landing/LandingDecisionPreview'
import { LandingPlatformStrip } from '@/components/landing/LandingPlatformStrip'
import { DownloadAppDialog } from '@/components/layout/DownloadAppDialog'
import PublicLegalFooter from '@/components/legal/PublicLegalFooter'
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher'
import { Button } from '@/components/ui/button'
import {
  FALLBACK_CREDIT_PACKS,
  FALLBACK_PLANS,
  LANDING_APP_MODE_POINTS,
  LANDING_CORE_PILLARS,
  LANDING_SUPPORT_MODULES,
  LANDING_VIDEO_MODES,
  planDisplayName,
  planPriceLabel,
  planValidityLabel,
  type LandingCorePillarId,
  type LandingCreditPack,
  type LandingPlan,
  type LandingSupportModuleIcon,
} from '@/lib/landing/content'
import { MOBILE_APP_BUILD_LABEL } from '@/lib/mobileDownload'
import { useAuthStore } from '@/stores/authStore'

const PILLAR_ICONS: Record<LandingCorePillarId, LucideIcon> = {
  selection: SearchCheck,
  marketing: Megaphone,
}

const SUPPORT_ICONS: Record<LandingSupportModuleIcon, LucideIcon> = {
  trends: TrendingUp,
  validation: FlaskConical,
  launch: Send,
  decision: BarChart3,
  media: ImageIcon,
}

const VIDEO_MODE_ICONS: LucideIcon[] = [Megaphone, Clapperboard, Play]
const APP_MODE_ICONS: LucideIcon[] = [Smartphone, Mic, RefreshCw]
const PENDING_AGENT_PROMPT_KEY = 'veyaship.pending-agent-prompt'

const APP_ACTIVITY_ROWS = [
  {
    label: '选品结论',
    detail: 'Terra Body Oil · 建议进入小批量测试',
    state: '已同步',
  },
  {
    label: '营销任务',
    detail: '节日护理场景 · 15 秒营销成片',
    state: '待确认',
  },
  {
    label: '语音指令',
    detail: '“把这条视频准备成投放草稿”',
    state: '可继续',
  },
] as const

function savePendingAgentPrompt(value: string) {
  try {
    sessionStorage.setItem(
      PENDING_AGENT_PROMPT_KEY,
      value.trim().slice(0, 8000),
    )
  } catch {
    // 浏览器禁用会话存储时仍允许进入登录流程。
  }
}

export default function LandingPage() {
  const navigate = useNavigate()
  const isLoggedIn = useAuthStore((state) => state.isAuthenticated)
  const inputRef = useRef<HTMLInputElement>(null)
  const [keyword, setKeyword] = useState('')
  const [plans, setPlans] = useState<LandingPlan[]>(FALLBACK_PLANS)
  const [creditPacks, setCreditPacks] =
    useState<LandingCreditPack[]>(FALLBACK_CREDIT_PACKS)

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(async () => {
      const [plansResult, packsResult] = await Promise.allSettled([
        apiClient.get('/billing/plans'),
        apiClient.get('/billing/credit-packs'),
      ])
      if (!active) return
      if (
        plansResult.status === 'fulfilled' &&
        plansResult.value.data.plans?.length
      ) {
        setPlans(plansResult.value.data.plans)
      }
      if (
        packsResult.status === 'fulfilled' &&
        packsResult.value.data.packs?.length
      ) {
        setCreditPacks(packsResult.value.data.packs)
      }
    }, 1200)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [])

  const recommendedPlanId = plans.find((plan) => plan.recommended)?.id

  /** 首页只保存输入并把用户送到今日 Agent，登录后恢复同一内容。 */
  const navigateWithPrompt = (value: string) => {
    const normalized = value.trim()
    if (!normalized) return
    savePendingAgentPrompt(normalized)
    navigate(isLoggedIn ? '/app/today' : '/register')
  }

  const handleAnalyze = () => {
    navigateWithPrompt(keyword)
  }

  const startWithPrompt = (prompt: string) => {
    setKeyword(prompt)
    navigateWithPrompt(prompt)
  }

  const focusComposer = () => {
    const input = inputRef.current
    if (!input) return
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    input.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'center',
    })
    input.focus({ preventScroll: true })
  }

  const openVideoWorkspace = () => {
    navigate(isLoggedIn ? '/app/videos?tab=marketing' : '/register')
  }

  const openTutorial = () => {
    navigate(isLoggedIn ? '/app/tutorial' : '/register')
  }

  const goToWork = () => {
    navigate(isLoggedIn ? '/app/today' : '/register')
  }

  const scrollToTop = () => {
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
  }

  return (
    <div className="relative min-h-[100dvh] overflow-x-clip bg-[var(--factory-ground)] text-foreground">
      <header className="sticky top-0 z-50 border-b border-border bg-[var(--factory-side)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
          <Link
            to="/"
            onClick={scrollToTop}
            className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-md"
            aria-label="VeyaShip 首页"
          >
            <BrandMark className="h-7 w-7 shrink-0 text-foreground" />
            <span className="min-w-0 leading-none">
              <span className="block text-sm font-semibold">VeyaShip</span>
              <span className="mt-1 hidden text-[11px] text-muted-foreground sm:block">
                AI 出海工作台
              </span>
            </span>
          </Link>

          <nav
            className="flex items-center gap-0.5 sm:gap-1"
            aria-label="首页导航"
          >
            <a
              href="#selection"
              className="hidden min-h-11 items-center rounded-md px-3 text-xs text-muted-foreground hover:text-foreground lg:inline-flex"
            >
              选品决策
            </a>
            <a
              href="#marketing"
              className="hidden min-h-11 items-center rounded-md px-3 text-xs text-muted-foreground hover:text-foreground lg:inline-flex"
            >
              营销增长
            </a>
            <Button
              variant="ghost"
              size="sm"
              onClick={openTutorial}
              className="hidden min-h-8 gap-1.5 px-3 text-xs md:inline-flex"
            >
              <BookOpenText className="h-3.5 w-3.5" aria-hidden="true" />
              使用教程
            </Button>
            <div className="hidden sm:block">
              <DownloadAppDialog
                triggerLabel="下载 App"
                triggerClassName="h-9 gap-1.5 px-3 text-xs"
              />
            </div>
            <ThemeSwitcher compact className="h-11 w-11 justify-center px-0 sm:h-8 sm:w-8" />
            {isLoggedIn ? (
              <Button
                size="sm"
                onClick={goToWork}
                className="h-11 px-3 text-xs sm:h-8"
              >
                <span className="sm:hidden">工作台</span>
                <span className="hidden sm:inline">进入 Web 工作台</span>
              </Button>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/login')}
                  className="h-11 px-2.5 text-xs sm:h-8 sm:px-3"
                >
                  登录
                </Button>
                <Button
                  size="sm"
                  onClick={() => navigate('/register')}
                  className="h-11 px-3 text-xs sm:h-8"
                >
                  免费注册
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="relative z-10">
        <section data-landing-hero className="border-b border-border">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,0.96fr)_minmax(0,1.04fr)] lg:items-center lg:gap-10 lg:py-16 xl:py-20">
            <div className="min-w-0">
              <h1 className="text-[32px] font-semibold leading-[1.16] text-foreground min-[390px]:text-[34px] sm:text-[42px] lg:text-[46px] xl:text-[50px]">
                <span className="block whitespace-nowrap">
                  先判断值不值得做
                </span>
                <span
                  className="mt-1 block whitespace-nowrap"
                  aria-label="再让 AI 把营销跑起来"
                >
                  再让 AI 把
                  <span className="text-[var(--factory-accent)]">营销</span>
                  跑起来
                </span>
              </h1>

              <p className="mt-5 max-w-[580px] text-[15px] leading-7 text-muted-foreground sm:text-base">
                从市场机会、利润、买家评论与风险判断是否值得做，再把结论转成创意趋势、营销视频和受控投放。
              </p>

              <form
                className="mt-7 max-w-[620px]"
                onSubmit={(event) => {
                  event.preventDefault()
                  handleAnalyze()
                }}
              >
                <div className="flex flex-col gap-2 rounded-lg border border-[var(--factory-line-strong)] bg-[var(--factory-panel)] p-2 sm:flex-row sm:items-center">
                  <label htmlFor="landing-agent-input" className="sr-only">
                    输入商品链接、品类、市场想法或营销目标
                  </label>
                  <input
                    id="landing-agent-input"
                    ref={inputRef}
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                    placeholder="输入商品链接、品类、市场想法或营销目标"
                    className="h-11 w-full min-w-0 shrink-0 rounded-md bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-[var(--factory-faint)] sm:w-auto sm:flex-1"
                    autoComplete="off"
                  />
                  <Button
                    type="submit"
                    className="h-11 w-full shrink-0 gap-2 px-5 sm:w-auto"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    开始 AI 分析
                  </Button>
                </div>
              </form>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    startWithPrompt(
                      '帮我判断这个商品在目标市场是否值得做，并分析市场机会、利润、买家反馈与风险。',
                    )
                  }
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-foreground hover:border-[var(--factory-line-strong)] hover:bg-accent"
                >
                  <SearchCheck
                    className="h-3.5 w-3.5 text-[var(--factory-accent)]"
                    aria-hidden="true"
                  />
                  做选品决策
                </button>
                <button
                  type="button"
                  onClick={() =>
                    startWithPrompt(
                      '基于这个商品的卖点，帮我生成一套海外营销方案，并给出创意、视频和投放准备建议。',
                    )
                  }
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-foreground hover:border-[var(--factory-line-strong)] hover:bg-accent"
                >
                  <Megaphone
                    className="h-3.5 w-3.5 text-[var(--factory-accent)]"
                    aria-hidden="true"
                  />
                  生成营销方案
                </button>
                <button
                  type="button"
                  onClick={openTutorial}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <BookOpenText className="h-3.5 w-3.5" aria-hidden="true" />
                  查看使用教程
                </button>
              </div>

              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-muted-foreground">
                <span>Free 每月含 30 积分</span>
                <span>无需信用卡</span>
                <span>无需配置模型 Key</span>
              </p>
            </div>

            <LandingDecisionPreview
              onOpenMarketing={openVideoWorkspace}
              onStartSelection={focusComposer}
            />
          </div>
        </section>

        <LandingPlatformStrip />

        <section
          id="selection"
          data-landing-core-pillars
          className="deferred-section scroll-mt-20 border-b border-border"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
            <div className="grid gap-8 lg:grid-cols-[0.72fr_1.28fr] lg:gap-12">
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
                  一条任务，连接两次关键决定
                </h2>
                <p className="mt-4 max-w-md text-sm leading-7 text-muted-foreground">
                  先回答“值不值得做”，再回答“怎么把它卖出去”。两条主线共用商品事实、任务上下文和素材，不需要重复录入。
                </p>
              </div>

              <div className="grid gap-10 md:grid-cols-2 md:gap-10">
                {LANDING_CORE_PILLARS.map((pillar, index) => {
                  const Icon = PILLAR_ICONS[pillar.icon]
                  return (
                    <article
                      key={pillar.id}
                      id={pillar.id === 'marketing' ? 'marketing' : undefined}
                      className="min-w-0 scroll-mt-24 border-t border-[var(--factory-line-strong)] pt-5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[color-mix(in_srgb,var(--factory-accent)_10%,transparent)]">
                          <Icon
                            className="h-4 w-4 text-[var(--factory-accent)]"
                            aria-hidden="true"
                          />
                        </span>
                        <span className="font-mono text-xs text-[var(--factory-faint)]">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                      </div>

                      <h3 className="mt-5 text-xl font-semibold leading-snug text-foreground">
                        {pillar.title}
                      </h3>
                      <p className="mt-2 text-sm leading-6 text-muted-foreground">
                        {pillar.desc}
                      </p>

                      <dl className="mt-5 border-t border-border">
                        {pillar.points.map((point) => (
                          <div
                            key={point.title}
                            className="grid grid-cols-[78px_minmax(0,1fr)] gap-3 border-b border-border py-3 sm:grid-cols-[92px_minmax(0,1fr)]"
                          >
                            <dt className="text-xs font-medium text-foreground">
                              {point.title}
                            </dt>
                            <dd className="text-xs leading-5 text-muted-foreground">
                              {point.desc}
                            </dd>
                          </div>
                        ))}
                      </dl>

                      <button
                        type="button"
                        onClick={() => startWithPrompt(pillar.prompt)}
                        className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-foreground hover:text-[var(--factory-accent)]"
                      >
                        {pillar.cta}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </article>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        <section
          data-landing-marketing
          className="deferred-section border-b border-border bg-[var(--factory-side)]"
        >
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.92fr_1.08fr] lg:items-center lg:gap-12 lg:py-20">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-xs font-medium text-[var(--factory-accent)]">
                <Clapperboard className="h-4 w-4" aria-hidden="true" />
                营销增长
              </p>
              <h2 className="mt-3 max-w-xl text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
                <span className="block sm:inline">从创意趋势，</span>{' '}
                <span className="block sm:inline">到一条可投放的视频</span>
              </h2>
              <p className="mt-4 max-w-xl text-sm leading-7 text-muted-foreground">
                把选品结论转成明确的卖点和人群，再从公开内容里提炼表达，完成营销视频与投放准备。
              </p>

              <div className="mt-6 border-t border-border">
                {LANDING_VIDEO_MODES.map((mode, index) => {
                  const Icon = VIDEO_MODE_ICONS[index]
                  return (
                    <div
                      key={mode.id}
                      className="grid grid-cols-[28px_24px_minmax(0,1fr)] gap-3 border-b border-border py-4"
                    >
                      <span className="font-mono text-xs leading-6 text-[var(--factory-faint)]">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <Icon
                        className="mt-1 h-4 w-4 text-[var(--factory-accent)]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm font-medium text-foreground">
                          {mode.title}
                        </h3>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                          {mode.desc}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button
                  onClick={openVideoWorkspace}
                  className="h-11 shrink-0 gap-2 px-5"
                >
                  进入视频工作台
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <p className="max-w-xs text-xs leading-5 text-muted-foreground">
                  YouTube 已支持暂停草稿与确认后启用；Meta 将在权限审核完成后开放。
                </p>
              </div>
            </div>

            <div className="relative min-h-[420px] overflow-hidden rounded-lg border border-border bg-[var(--factory-ground)] sm:min-h-[500px]">
              <img
                src="/demo/terra-body-oil.webp"
                alt="Terra Body Oil 营销成片商品画面"
                loading="lazy"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div
                className="absolute inset-0"
                style={{ background: 'var(--landing-media-shade)' }}
                aria-hidden="true"
              />

              <div className="absolute inset-x-5 top-5 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 rounded-full bg-[var(--landing-media-panel)] px-3 py-1.5 text-xs text-[var(--landing-media-ink)]">
                  <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
                  营销成片
                </span>
                <span className="rounded-full bg-[var(--landing-media-panel)] px-3 py-1.5 text-xs text-[var(--landing-media-muted)]">
                  9:16 · 15 秒
                </span>
              </div>

              <div className="absolute inset-x-5 bottom-5 text-[var(--landing-media-ink)]">
                <p className="text-xs text-[var(--landing-media-muted)]">
                  示例画面
                </p>
                <p className="mt-1 text-xl font-semibold">
                  Terra Body Oil · 节日护理场景
                </p>
                <div className="mt-4 flex items-center gap-3 text-xs text-[var(--landing-media-muted)]">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--landing-media-panel)]">
                    <Play
                      className="ml-0.5 h-4 w-4 fill-current"
                      aria-hidden="true"
                    />
                  </span>
                  <span>创意趋势 · 分镜 · 成片 · 投放草稿</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          data-landing-support-modules
          className="deferred-section border-b border-border"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
                围绕两条主线，按需调用专门模块
              </h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">
                从趋势、视频到投放与复盘，围绕选品和营销补齐真正需要的能力。出海验证也是其中一个可选模块。
              </p>
            </div>

            <div className="mt-8 grid gap-x-6 gap-y-8 border-t border-[var(--factory-line-strong)] pt-6 sm:grid-cols-2 lg:grid-cols-5">
              {LANDING_SUPPORT_MODULES.map((item) => {
                const Icon = SUPPORT_ICONS[item.icon]
                return (
                  <article key={item.title} className="min-w-0">
                    <Icon
                      className="h-5 w-5 text-[var(--factory-accent)]"
                      aria-hidden="true"
                    />
                    <h3 className="mt-4 text-sm font-semibold text-foreground">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-xs leading-6 text-muted-foreground">
                      {item.desc}
                    </p>
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        <section
          data-landing-app-mode
          className="deferred-section border-b border-border"
        >
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.08fr_0.92fr] lg:items-center lg:gap-12 lg:py-20">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-xs font-medium text-[var(--factory-accent)]">
                <Smartphone className="h-4 w-4" aria-hidden="true" />
                随身 Agent
              </p>
              <h2 className="mt-3 max-w-2xl text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
                一台手机，一个 Agent，一天的出海工作
              </h2>
              <p className="mt-4 max-w-2xl text-sm leading-7 text-muted-foreground">
                复杂配置留在 Web，手机继续接住今日计划、消息、语音指令和未完成的选品与营销任务。
              </p>

              <div className="mt-6 grid gap-5 border-t border-border pt-5 sm:grid-cols-3">
                {LANDING_APP_MODE_POINTS.map((point, index) => {
                  const Icon = APP_MODE_ICONS[index]
                  return (
                    <div key={point.title} className="min-w-0">
                      <Icon
                        className="h-4 w-4 text-[var(--factory-accent)]"
                        aria-hidden="true"
                      />
                      <h3 className="mt-3 text-sm font-medium text-foreground">
                        {point.title}
                      </h3>
                      <p className="mt-1 text-xs leading-6 text-muted-foreground">
                        {point.desc}
                      </p>
                    </div>
                  )
                })}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <DownloadAppDialog
                  triggerLabel="下载 Android 内测版"
                  triggerClassName="h-11 gap-2 px-4"
                  triggerVariant="default"
                />
                <Button
                  variant="outline"
                  onClick={openTutorial}
                  className="h-11 gap-2 px-4"
                >
                  <BookOpenText className="h-3.5 w-3.5" aria-hidden="true" />
                  查看 App 工作方式
                </Button>
                <span className="text-[11px] text-muted-foreground">
                  {MOBILE_APP_BUILD_LABEL}
                </span>
              </div>
            </div>

            <div className="landing-panel min-w-0 rounded-lg p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    正在继续的出海工作
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    Web 与 App 共用同一工作区和任务上下文
                  </p>
                </div>
                <span className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground">
                  示例
                </span>
              </div>

              <div>
                {APP_ACTIVITY_ROWS.map((row) => (
                  <div
                    key={row.label}
                    className="grid gap-1.5 border-b border-border py-4 last:border-b-0 sm:grid-cols-[78px_minmax(0,1fr)_54px] sm:items-center sm:gap-3"
                  >
                    <p className="text-xs font-medium text-foreground">
                      {row.label}
                    </p>
                    <p className="text-xs leading-5 text-muted-foreground">
                      {row.detail}
                    </p>
                    <p className="text-[11px] text-[var(--factory-success)] sm:text-right">
                      {row.state}
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                <Smartphone
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--factory-success)]"
                  aria-hidden="true"
                />
                <span>
                  同一账号、同一工作区、同一组店铺权限，任务在两端持续接续。
                </span>
              </div>
            </div>
          </div>
        </section>

        <section
          id="pricing"
          className="deferred-section scroll-mt-20 border-b border-border"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
                  从免费分析开始，按实际用量升级
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-muted-foreground">
                  Free 30 积分起；套餐积分按 30 天周期发放，购买积分不随月度额度重置。
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                视频最低 12 积分 / 4 秒
              </p>
            </div>

            <div className="mt-8 grid gap-px overflow-hidden rounded-lg border border-border bg-border lg:grid-cols-3">
              {plans.map((plan) => {
                const highlighted = plan.id === recommendedPlanId
                return (
                  <article
                    key={plan.id}
                    className={[
                      'min-w-0 p-5 sm:p-6',
                      highlighted
                        ? 'bg-[color-mix(in_srgb,var(--factory-accent)_6%,var(--factory-panel))]'
                        : 'bg-[var(--factory-panel)]',
                    ].join(' ')}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-foreground">
                            {planDisplayName(plan.id)}
                          </h3>
                          {highlighted && (
                            <span className="text-[11px] font-medium text-[var(--factory-accent)]">
                              推荐
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                          {plan.description}
                        </p>
                      </div>
                      <span className="landing-chip shrink-0 rounded px-2 py-1 text-[11px]">
                        {planValidityLabel(plan)}
                      </span>
                    </div>

                    <p className="mt-4 text-2xl font-semibold text-foreground">
                      {planPriceLabel(plan)}
                      {plan.price > 0 && (
                        <span className="text-sm font-normal text-muted-foreground">
                          /月
                        </span>
                      )}
                    </p>

                    <ul className="mt-4 space-y-2.5 text-sm text-muted-foreground">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2">
                          <CheckCircle2
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--factory-success)]"
                            aria-hidden="true"
                          />
                          <span className="leading-6">{feature}</span>
                        </li>
                      ))}
                    </ul>

                    <Button
                      size="sm"
                      onClick={() =>
                        navigate(
                          isLoggedIn
                            ? plan.id === 'free'
                              ? '/app/today'
                              : '/app/billing'
                            : '/register',
                        )
                      }
                      className="mt-6 h-11 w-full"
                    >
                      {isLoggedIn
                        ? plan.id === 'free'
                          ? '进入 Web 工作台'
                          : `选择 ${plan.name}`
                        : plan.id === 'free'
                          ? '免费开始'
                          : `选择 ${plan.name}`}
                    </Button>
                  </article>
                )
              })}
            </div>

            <div className="mt-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    超额积分包
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    套餐额度不足时补充，购买积分不随月度额度重置。
                  </p>
                </div>
              </div>

              <div className="mt-3 grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
                {creditPacks.map((pack) => (
                  <div
                    key={pack.id}
                    className="flex min-w-0 items-center justify-between gap-3 bg-[var(--factory-panel)] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground">
                        {pack.name}
                      </p>
                      <p className="metric-number mt-0.5 text-[11px] text-muted-foreground">
                        {pack.credits.toLocaleString('zh-CN')} 积分
                      </p>
                    </div>
                    <p className="metric-number shrink-0 text-sm font-semibold text-[var(--factory-accent)]">
                      ¥{pack.price}
                    </p>
                  </div>
                ))}
              </div>

              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                套餐到期后自动回到 Free，未使用的购买积分继续保留。图片、视频、配音等高成本能力按实际用量扣减积分。
              </p>
            </div>
          </div>
        </section>

        <section className="deferred-section bg-[var(--factory-side)]">
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-14 sm:px-6 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
                把下一个出海判断，交给 Agent
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                从一个商品、一个市场想法，或一条营销目标开始。
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                size="lg"
                onClick={goToWork}
                className="h-11 gap-2 px-5"
              >
                {isLoggedIn ? '进入工作台' : '免费开始'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="lg"
                onClick={openTutorial}
                className="h-11 gap-2 px-5"
              >
                <BookOpenText className="h-4 w-4" aria-hidden="true" />
                使用教程
              </Button>
            </div>
          </div>
        </section>
      </main>

      <PublicLegalFooter />
    </div>
  )
}
