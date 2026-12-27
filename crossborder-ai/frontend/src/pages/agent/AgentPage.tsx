import { useState, useRef, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Send,
  Loader2,
  Sparkles,
  ShoppingCart,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Clapperboard,
  FolderOpen,
  Megaphone,
  TrendingUp,
  BookOpenCheck,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import Markdown from '@/components/common/Markdown'
import ProductReportCard from '@/components/agent/ProductReportCard'
import SourceSupplierCard from '@/components/agent/SourceSupplierCard'
import {
  MarketingCampaignPlanCard,
  type MarketingCampaignPlan,
} from '@/components/agent/MarketingCampaignPlanCard'
import MarketingVideoPlanCard from '@/components/agent/MarketingVideoPlanCard'
import AgentCostQuoteCard from '@/components/agent/AgentCostQuoteCard'
import { AgentConversationControl } from '@/components/agent/AgentConversationControl'
import { AgentWelcome } from '@/components/agent/AgentWelcome'
import MarketingCreativeTrendCard from '@/components/agent/MarketingCreativeTrendCard'
import { AssistantMark } from '@/components/brand/AssistantMark'
import { UserAvatar as AccountUserAvatar } from '@/components/account/UserAvatar'
import type {
  AgentStep,
  ProductCandidate,
  SourceSupplierItem,
  SourcingSearchReport,
} from '@/types'
import type { CreativeTrendReport } from '@/types/marketingCreativeTrends'
import apiClient, { API_BASE } from '@/api/client'
import { AgentContextHeader } from '@/components/agent/AgentContextHeader'
import { readSseUntil, TaskTimeoutError } from '@/api/sse'
import { toErrorMessage } from '@/utils/errorMessage'
import { getActionLabel } from '@/lib/agent/actionLabels'
import { sanitizeAgentReply } from '@/lib/agent/userFacingReply'
import {
  shouldCollapseAgentText,
  splitAgentMessageSteps,
} from '@/lib/agent/messageSteps'
import {
  agentWorkspaceCopy,
  type AgentActionIcon,
  type AgentWorkspaceMode,
} from '@/lib/agent/workspace'
import {
  buildSidecarIntro,
  buildSidecarPlaceholder,
  buildSidecarQuickActions,
  normalizeAgentPageContext,
  type AgentPageContext,
} from '@/lib/agent/sidecar'
import { buildAgentHandoffHref } from '@/lib/agent/handoff'
import {
  agentConversationScope,
  resolveAgentConversationId,
  type AgentConversationSelection,
} from './conversation-selection'
import { useAuthStore } from '@/stores/authStore'
import {
  buildFindSourcesPrompt,
  buildProfitFromSourcePrompt,
} from '@/lib/agent/sourcing'

/**
 * AgentPage - AI 智能助手聊天页
 *
 * 像 ChatGPT 一样对话，但背后执行的是真实的业务操作。
 * 跨境卖家直接说需求，Agent 自动完成。
 */

// ── 消息类型 ──────────────────────────────────────────────────
interface Message {
  role: 'user' | 'assistant'
  content: string
  steps?: AgentStep[]
  actionResults?: AgentStep[]
  taskId?: string
  retryInstruction?: string
  timestamp: Date
}

const ACTION_ICONS: Record<AgentActionIcon, LucideIcon> = {
  'shopping-cart': ShoppingCart,
  'file-text': FileText,
  image: ImageIcon,
  sparkles: Sparkles,
  clapperboard: Clapperboard,
  folder: FolderOpen,
  megaphone: Megaphone,
  'trending-up': TrendingUp,
}

// ── 任务进度：SSE 实时推流（替代 2s 轮询），连接失败自动回退轮询 ──
const TASK_POLL_INTERVAL_MS = 2000 // 轮询兜底：每 2 秒查一次任务状态
const TASK_TIMEOUT_MS = 3 * 60 * 1000 // 3 分钟总超时（SSE 与轮询共用）

// 生成幂等键：防网络重试 / 用户重复点击导致双扣积分、双建对话
function genIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// 轮询兜底：SSE 连接失败 / 流中断时回退（与原逻辑一致）
async function pollTaskStatus(taskId: string): Promise<any> {
  const deadline = Date.now() + TASK_TIMEOUT_MS
  for (;;) {
    const r = await apiClient.get(`/agent/tasks/${taskId}`)
    const t = r.data
    if (t.status === 'succeeded' || t.status === 'partial') return t
    if (t.status === 'cancelled') throw new Error('任务已取消')
    if (t.status === 'failed') throw new Error(t.error || '任务执行失败，请重试')
    if (Date.now() >= deadline) throw new Error('任务执行超时，请稍后到对话历史查看结果')
    await new Promise((resolve) => setTimeout(resolve, TASK_POLL_INTERVAL_MS))
  }
}

// 主路径：SSE 订阅任务流。event:step 实时回调累积步骤；event:done 收最终结果。
// 失败（done.status=failed）抛错走 onError；超时抛超时；连接失败回退轮询。
async function streamTaskStatus(
  taskId: string,
  onProgress: (steps: AgentStep[]) => void,
): Promise<any> {
  const url = `${API_BASE}/agent/tasks/${taskId}/stream`
  try {
    const payload = await readSseUntil(url, {
      timeoutMs: TASK_TIMEOUT_MS,
      onEvent: (ev) => {
        if (ev.event === 'step') {
          onProgress(((ev.data as { steps?: AgentStep[] })?.steps) || [])
          return false
        }
        return ev.event === 'done' // 收到 done 停止流，返回最终 payload
      },
    })
    const t = payload as { status?: string; error?: string }
    if (t.status === 'failed') {
      throw new Error(t.error || '任务执行失败，请重试')
    }
    if (t.status === 'cancelled') {
      throw new Error(t.error || '任务已取消')
    }
    return payload
  } catch (err) {
    if (err instanceof TaskTimeoutError) {
      throw new Error('任务执行超时，请稍后到对话历史查看结果')
    }
    // SSE 连接失败（网络/鉴权/流中断）→ 回退轮询兜底
    return pollTaskStatus(taskId)
  }
}

export default function AgentPage({
  mode = 'general',
  variant = 'page',
  pageContext = null,
  forceNewConversation = false,
  loadHistory = true,
}: {
  mode?: AgentWorkspaceMode
  variant?: 'page' | 'sidecar'
  pageContext?: AgentPageContext | null
  forceNewConversation?: boolean
  loadHistory?: boolean
}) {
  const queryClient = useQueryClient()
  const workspace = agentWorkspaceCopy(mode)
  const user = useAuthStore((state) => state.user)
  const [searchParams] = useSearchParams()
  const promptFromQuery = searchParams.get('prompt') || ''
  const autosendFromQuery = searchParams.get('autosend') === '1'
  const forceNewFromQuery = searchParams.get('new') === '1'
  const campaignFromQuery = searchParams.get('campaign_id') || ''
  const productIdFromQuery = searchParams.get('product_id') || ''
  const listingIdFromQuery = searchParams.get('listing_id') || ''
  const complianceReportIdFromQuery =
    searchParams.get('compliance_report_id') || ''
  const workItemIdFromQuery = searchParams.get('work_item_id') || ''
  // 素材引用以逗号分隔，解析后交给后端按工作区重新校验。
  const assetIdsFromQuery = (searchParams.get('asset_ids') || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  const productTitleFromQuery = (
    searchParams.get('product_title') ||
    ''
  ).trim().slice(0, 120)
  const contextProductTitle =
    productTitleFromQuery ||
    pageContext?.details
      .find((detail) => detail.startsWith('商品：'))
      ?.replace('商品：', '')
      .trim() ||
    ''

  // URL 中的商品引用与侧栏上下文合并成同一份安全请求上下文。
  const effectivePageContext = useMemo<AgentPageContext | null>(() => {
    if (
      !pageContext &&
      !productIdFromQuery &&
      !campaignFromQuery &&
      !listingIdFromQuery &&
      !workItemIdFromQuery
    ) {
      return null
    }
    return normalizeAgentPageContext({
      route:
        pageContext?.route ||
        (mode === 'marketing'
          ? '/app/marketing-agent'
          : mode === 'compliance'
            ? '/app/compliance-agent'
            : '/app/agent'),
      page: pageContext?.page || workspace.label,
      details: [
        ...(pageContext?.details || []),
        ...(productIdFromQuery
          ? [`商品：${productTitleFromQuery || '当前商品'}`]
          : []),
        ...(campaignFromQuery ? [`营销活动：${campaignFromQuery}`] : []),
        ...(listingIdFromQuery ? ['Listing：已带入'] : []),
        ...(complianceReportIdFromQuery ? ['合规报告：已带入'] : []),
        ...(workItemIdFromQuery ? ['同一任务：已带入'] : []),
      ],
      product_id: productIdFromQuery || pageContext?.product_id,
      listing_id: listingIdFromQuery || pageContext?.listing_id,
      compliance_report_id:
        complianceReportIdFromQuery || pageContext?.compliance_report_id,
      work_item_id: workItemIdFromQuery || pageContext?.work_item_id,
      asset_ids: assetIdsFromQuery.length
        ? assetIdsFromQuery
        : pageContext?.asset_ids,
      asset_id: pageContext?.asset_id,
      asset_name: pageContext?.asset_name,
      video_tab: pageContext?.video_tab,
      campaign_id: campaignFromQuery || pageContext?.campaign_id,
    })
  }, [
    campaignFromQuery,
    complianceReportIdFromQuery,
    listingIdFromQuery,
    mode,
    pageContext,
    productIdFromQuery,
    productTitleFromQuery,
    workItemIdFromQuery,
    assetIdsFromQuery,
    workspace.label,
  ])
  const sidecarIntro =
    variant === 'sidecar' && effectivePageContext
      ? buildSidecarIntro(effectivePageContext)
      : workspace.intro
  const sidecarActions =
    variant === 'sidecar' && effectivePageContext
      ? buildSidecarQuickActions(effectivePageContext)
      : []
  const quickActions =
    sidecarActions.length > 0 ? sidecarActions : workspace.actions
  const inputPlaceholder =
    variant === 'sidecar' && effectivePageContext
      ? buildSidecarPlaceholder(effectivePageContext)
      : workspace.placeholder
  const composerNote =
    variant === 'sidecar'
      ? '已带入当前页面；生成和执行前仍需你确认'
      : workspace.footer
  const handoffContext = {
    // 交接只传播结构化引用和目标，不复制完整对话内容。
    productId: productIdFromQuery || pageContext?.product_id,
    productTitle: contextProductTitle,
    listingId: listingIdFromQuery || pageContext?.listing_id,
    complianceReportId:
      complianceReportIdFromQuery || pageContext?.compliance_report_id,
    workItemId: workItemIdFromQuery || pageContext?.work_item_id,
    assetIds: assetIdsFromQuery.length
      ? assetIdsFromQuery
      : pageContext?.asset_ids || [],
    facts: effectivePageContext?.details || [],
  }
  const handoffTargets = [
    { mode: 'general' as const, label: '交给 AI 决策助手' },
    { mode: 'marketing' as const, label: '交给营销 Agent' },
    { mode: 'compliance' as const, label: '交给合规 Agent' },
  ].filter((target) => target.mode !== mode)
  // 当前模式不重复显示自身入口，其他模式都指向同一工作项上下文。
  const handoffLinks = handoffTargets.map((target) => ({
    label: target.label,
    href: buildAgentHandoffHref({
      ...handoffContext,
      mode: target.mode,
      goal:
        target.mode === 'compliance'
          ? '检查当前商品的 Listing、合规和 IP 风险并给出整改建议'
          : target.mode === 'marketing'
            ? '基于当前商品制定营销活动方案'
            : '继续核对当前商品的经营判断、合规和发布准备情况',
    }),
  }))
  const [historyUnlocked, setHistoryUnlocked] = useState(
    !forceNewFromQuery,
  )
  const shouldLoadHistory =
    loadHistory && !forceNewConversation && historyUnlocked
  const autoSentRef = useRef(false)
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content: sidecarIntro,
      timestamp: new Date(),
    },
  ])
  const [input, setInput] = useState(promptFromQuery)
  const [conversationSelection, setConversationSelection] =
    useState<AgentConversationSelection>({ scope: '', id: '' })
  const [campaignId, setCampaignId] = useState(campaignFromQuery)
  const [liveSteps, setLiveSteps] = useState<AgentStep[]>([]) // SSE 实时推进度
  const [activeTaskId, setActiveTaskId] = useState('')
  const [taskActionError, setTaskActionError] = useState('')
  const activeTaskIdRef = useRef('')
  const chatScrollRef = useRef<HTMLDivElement>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const historyScrollPendingRef = useRef(false)

  // 侧栏可能在页面上下文就绪前挂载；尚无用户消息时同步更新引导语。
  useEffect(() => {
    if (variant !== 'sidecar') return
    setMessages((previous) => {
      if (
        previous.length !== 1 ||
        previous[0].role !== 'assistant' ||
        previous[0].content === sidecarIntro
      ) {
        return previous
      }
      return [{ ...previous[0], content: sidecarIntro }]
    })
  }, [sidecarIntro, variant])

  // 加载最近的对话
  const { data: convList } = useQuery({
    queryKey: ['agent-conversations', mode, campaignId],
    queryFn: async () => {
      const r = await apiClient.get('/agent/conversations', {
        params: {
          workspace: mode,
          campaign_id: campaignId,
        },
      })
      return r.data.items || []
    },
    enabled: shouldLoadHistory,
  })

  const conversationScope = agentConversationScope(mode, campaignId)
  const conversationId = resolveAgentConversationId({
    scope: conversationScope,
    selection: conversationSelection,
    recentConversations: convList,
    loadHistory,
    forceNewConversation,
  })

  // 加载对话历史消息
  const { data: convData } = useQuery({
    queryKey: ['agent-conversation', mode, campaignId, conversationId],
    queryFn: async () => {
      if (!conversationId) return null
      const r = await apiClient.get(`/agent/conversations/${conversationId}`)
      return r.data
    },
    enabled: !!conversationId,
  })

  // 对话历史加载后更新消息列表
  useEffect(() => {
    if (convData?.messages && convData.messages.length > 0) {
      historyScrollPendingRef.current = true
      setMessages(convData.messages.map((m: any) => ({
        role: m.role,
        content: m.content,
        actionResults: m.steps,
        timestamp: new Date(m.created_at),
      })))
    }
  }, [convData])

  // 历史对话优先定位最新结构化结果起点；实时任务继续跟随到底部。
  useEffect(() => {
    if (historyScrollPendingRef.current) {
      historyScrollPendingRef.current = false
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const starts = chatScrollRef.current?.querySelectorAll(
            '[data-agent-result-start="true"]',
          )
          const latest = starts?.[starts.length - 1] as HTMLElement | undefined
          const target = latest || chatEndRef.current
          target?.scrollIntoView({
            block: latest ? 'start' : 'end',
            behavior: 'auto',
          })
        })
      })
      return
    }
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  useEffect(() => {
    if (promptFromQuery) setInput(promptFromQuery)
  }, [promptFromQuery])

  useEffect(() => {
    if (campaignFromQuery) setCampaignId(campaignFromQuery)
  }, [campaignFromQuery])

  // 用户主动切换营销活动时才重置消息；页面重新挂载不能再清空已恢复的会话。
  const handleCampaignChange = (nextCampaignId: string) => {
    setCampaignId(nextCampaignId)
    setConversationSelection({
      scope: agentConversationScope(mode, nextCampaignId),
      id: '',
    })
    setMessages([
      {
        role: 'assistant',
        content: workspace.intro,
        timestamp: new Date(),
      },
    ])
  }

  // Agent 执行：POST 提交异步任务（带幂等键防重复扣积分）→ SSE 实时推进度，
  // 连接失败自动回退轮询到 succeeded/failed
  const agentMutation = useMutation({
    mutationFn: async (instruction: string) => {
      const requestBody: Record<string, unknown> = {
        instruction,
        conversation_id: conversationId,
        workspace: mode,
        campaign_id: campaignId,
      }
      if (effectivePageContext) {
        requestBody.page_context = effectivePageContext
      }
      const res = await apiClient.post(
        '/agent/run',
        requestBody,
        { headers: { 'Idempotency-Key': genIdempotencyKey() } },
      )
      activeTaskIdRef.current = res.data.task_id
      setActiveTaskId(res.data.task_id)
      return streamTaskStatus(res.data.task_id, setLiveSteps)
    },
    onSuccess: (data) => {
      setActiveTaskId('')
      activeTaskIdRef.current = ''
      setLiveSteps([]) // 任务结束，实时步骤已落入消息 actionResults
      if (data.conversation_id) {
        setConversationSelection({
          scope: conversationScope,
          id: data.conversation_id,
        })
      }
      setHistoryUnlocked(true)
      void queryClient.invalidateQueries({
        queryKey: ['agent-conversations'],
      })
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.summary || '已完成',
          actionResults: data.steps,
          timestamp: new Date(),
        },
      ])
    },
    onError: (err: any, instruction) => {
      setLiveSteps([])
      // 轮询抛出的普通 Error 没有 response；后端 HTTP 错误走 detail，都要兜底
      const detail = toErrorMessage(err, '执行失败，请重试')
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: detail,
          taskId: activeTaskIdRef.current,
          retryInstruction: instruction,
          timestamp: new Date(),
        },
      ])
      setActiveTaskId('')
      activeTaskIdRef.current = ''
    },
  })

  const cancelMutation = useMutation({
    mutationFn: async (taskId: string) => {
      setTaskActionError('')
      const response = await apiClient.post(`/agent/tasks/${taskId}/cancel`)
      return response.data
    },
    onError: (error) => {
      setTaskActionError(
        toErrorMessage(error, '取消任务失败，请稍后重试'),
      )
    },
  })

  // 重试沿用原任务输入和工作项链路，不再伪装成一条新的用户指令。
  const retryMutation = useMutation({
    mutationFn: async (taskId: string) => {
      setTaskActionError('')
      setLiveSteps([])
      const response = await apiClient.post(
        `/agent/tasks/${taskId}/retry`,
      )
      const nextTaskId = response.data.task_id as string
      activeTaskIdRef.current = nextTaskId
      setActiveTaskId(nextTaskId)
      return streamTaskStatus(nextTaskId, setLiveSteps)
    },
    onSuccess: (data) => {
      setActiveTaskId('')
      activeTaskIdRef.current = ''
      setLiveSteps([])
      setHistoryUnlocked(true)
      if (data.conversation_id) {
        setConversationSelection({
          scope: conversationScope,
          id: data.conversation_id,
        })
      }
      void queryClient.invalidateQueries({
        queryKey: ['agent-conversations'],
      })
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.summary || '已重新处理完成',
          actionResults: data.steps,
          timestamp: new Date(),
        },
      ])
    },
    onError: (error) => {
      setLiveSteps([])
      setActiveTaskId('')
      activeTaskIdRef.current = ''
      setTaskActionError(
        toErrorMessage(error, '重新执行失败，请稍后重试'),
      )
    },
  })

  const submitInstruction = (
    rawInstruction: string,
    options: { addUserMessage?: boolean } = {},
  ) => {
    if (
      !rawInstruction.trim() ||
      agentMutation.isPending ||
      retryMutation.isPending
    ) {
      return false
    }
    const msg = rawInstruction.trim()
    setTaskActionError('')

    if (options.addUserMessage !== false) {
      setMessages((prev) => [
        ...prev,
        { role: 'user', content: msg, timestamp: new Date() },
      ])
    }
    setLiveSteps([]) // 新一轮任务，清空上一轮实时步骤
    setInput('')

    // 执行 Agent
    agentMutation.mutate(msg)
    return true
  }

  const handleSend = () => {
    submitInstruction(input)
  }

  const startNewConversation = () => {
    setConversationSelection({ scope: conversationScope, id: '' })
    setLiveSteps([])
    setActiveTaskId('')
    activeTaskIdRef.current = ''
    setTaskActionError('')
    setMessages([
      {
        role: 'assistant',
        content: workspace.intro,
        timestamp: new Date(),
      },
    ])
  }

  // 首页快捷分析可携带 autosend=1，直接创建同一套持久 Agent 任务。
  useEffect(() => {
    if (
      !autosendFromQuery ||
      !promptFromQuery.trim() ||
      autoSentRef.current ||
      agentMutation.isPending ||
      retryMutation.isPending
    ) {
      return
    }
    autoSentRef.current = true
    submitInstruction(promptFromQuery)
  }, [
    agentMutation.isPending,
    autosendFromQuery,
    promptFromQuery,
    retryMutation.isPending,
  ])

  // 快捷指令点击
  const handleQuickAction = (prompt: string) => {
    setInput(prompt)
  }

  const handleFindSources = (product: ProductCandidate) => {
    setInput(buildFindSourcesPrompt(product))
  }

  const handleUseSource = (source: SourceSupplierItem) => {
    setInput(buildProfitFromSourcePrompt(source))
  }

  // 渲染消息
  const renderMessage = (msg: Message, i: number) => {
    const isUser = msg.role === 'user'
    const displayContent = isUser ? msg.content : sanitizeAgentReply(msg.content)
    const actionResults = msg.actionResults || []
    const {
      planSteps,
      videoPlanSteps,
      reportSteps,
      policySteps,
      creativeTrendSteps,
      quoteSteps,
      plainSteps,
      hasStructuredResults,
    } = splitAgentMessageSteps(actionResults)
    const collapseText = !isUser && shouldCollapseAgentText(displayContent, actionResults)
    const isWelcome =
      !isUser &&
      i === 0 &&
      messages.length === 1 &&
      !hasStructuredResults &&
      msg.content === workspace.intro
    if (isWelcome) {
      return <AgentWelcome key={i} workspace={workspace} />
    }
    return (
      <motion.div
        key={i}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className={`flex gap-3 ${isUser ? 'flex-row-reverse' : ''}`}
      >
        {/* 用品牌标识和用户首字母替代通用机器人/用户图标。 */}
        {isUser ? (
          <AccountUserAvatar user={user} className="h-9 w-9 text-xs" />
        ) : (
          <AgentAvatar label={workspace.label} />
        )}

        {/* 消息内容 */}
        <div
          className={`min-w-0 flex-1 space-y-3 ${
            isUser ? 'flex flex-col items-end' : ''
          }`}
        >
          {/* 结构化结果优先展示，文字说明只作为补充或兜底。 */}
          {!isUser && hasStructuredResults && (
            <div data-agent-result-start="true" className="w-full space-y-3">
              {reportSteps.map((step, idx) =>
                step.action === 'find_1688_sources' ? (
                  <SourceSupplierCard
                    key={`source-report-${idx}`}
                    report={step.data!.structured as unknown as SourcingSearchReport}
                    onUseSource={handleUseSource}
                  />
                ) : (
                  <ProductReportCard
                    key={`product-report-${idx}`}
                    report={step.data!.structured!}
                    mode={
                      step.action === 'analyze_category' ? 'category' : 'select'
                    }
                    onFindSources={handleFindSources}
                  />
                ),
              )}

              {planSteps.map((step, idx) => (
                <div key={`marketing-plan-${idx}`} className="space-y-2">
                  <MarketingCampaignPlanCard
                    plan={step.data!.plan as unknown as MarketingCampaignPlan}
                  />
                  <StepLinks step={step} primary />
                </div>
              ))}

              {videoPlanSteps.map((step, idx) => (
                <MarketingVideoPlanCard
                  key={`marketing-video-plan-${idx}`}
                  step={step}
                />
              ))}

              {policySteps.map((step, idx) => (
                <PolicyEvidenceCard key={`policy-${idx}`} step={step} />
              ))}

              {creativeTrendSteps.map((step, idx) => (
                <MarketingCreativeTrendCard
                  key={`creative-trend-${idx}`}
                  report={step.data!.creative_trends as CreativeTrendReport}
                />
              ))}

              {quoteSteps.map((step, idx) => (
                <AgentCostQuoteCard
                  key={`cost-quote-${idx}`}
                  step={step}
                  onConfirm={() => {
                    submitInstruction(`确认执行：${getActionLabel(step.action)}`)
                  }}
                />
              ))}
            </div>
          )}

          {/* 执行步骤（非报告步骤） */}
          {!isUser && plainSteps.length > 0 && (
            <Card className="p-3 space-y-2 text-sm bg-background border">
              {plainSteps.map((step, j) => (
                <div key={j} className="flex items-start gap-2">
                  {step.status === 'success' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--factory-mint)]" />
                  ) : step.status === 'failed' ? (
                    <AlertCircle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <span className="text-sm font-medium">{getActionLabel(step.action)}</span>
                    {step.summary && <p className="text-xs leading-5 text-muted-foreground">{step.summary}</p>}
                    {step.error && <p className="text-xs text-destructive">{step.error}</p>}
                    <StepLinks step={step} />
                  </div>
                </div>
              ))}
            </Card>
          )}

          {collapseText ? (
            <details className="group w-full max-w-[760px]">
              <summary className="inline-flex cursor-pointer select-none items-center gap-1.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground">
                <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                {hasStructuredResults ? '查看完整说明' : '查看文字版报告'}
              </summary>
              <div className="mt-2 border-l border-border pl-4">
                <Markdown content={displayContent} />
              </div>
            </details>
          ) : (
            <div
              className={`rounded-2xl px-4 py-3 text-sm ${
                isUser
                  ? 'max-w-[80%] rounded-tr-[4px] bg-primary text-primary-foreground max-md:max-w-[calc(100%-3rem)]'
                  : 'max-w-[760px] rounded-tl-[4px] bg-muted max-md:max-w-[calc(100%-3rem)]'
              }`}
            >
              <Markdown content={displayContent} inverted={isUser} />
            </div>
          )}

          {msg.retryInstruction && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1 h-8"
              disabled={agentMutation.isPending || retryMutation.isPending}
              onClick={() => {
                if (msg.taskId) {
                  retryMutation.mutate(msg.taskId)
                  return
                }
                submitInstruction(msg.retryInstruction || '', {
                  addUserMessage: false,
                })
              }}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              重新执行
            </Button>
          )}
        </div>
      </motion.div>
    )
  }

  const showQuickActions =
    messages.length <= 1 &&
    liveSteps.length === 0 &&
    !agentMutation.isPending &&
    !retryMutation.isPending
  const conversationControl = shouldLoadHistory ? (
    <AgentConversationControl
      conversationId={conversationId}
      conversations={convList || []}
      onSelect={(id) => {
        setConversationSelection({ scope: conversationScope, id })
        setLiveSteps([])
      }}
      onNew={startNewConversation}
    />
  ) : null

  return (
    <div
      className={
        variant === 'sidecar'
          ? 'flex h-full min-h-0 w-full flex-col overflow-hidden'
          : 'w-full min-w-0 mx-auto flex h-full min-h-0 max-w-4xl xl:max-w-[1180px] flex-col overflow-hidden'
      }
      data-agent-layout={variant}
      data-agent-page={effectivePageContext?.route || ''}
    >
      {mode === 'marketing' && variant === 'page' && (
        <AgentContextHeader
          campaignId={campaignId}
          onCampaignChange={handleCampaignChange}
          conversationControl={conversationControl}
        />
      )}

      {mode !== 'marketing' && variant === 'page' && conversationControl && (
        <div className="flex shrink-0 items-center justify-end border-b border-border bg-background px-4 py-1.5 md:px-6">
          {conversationControl}
        </div>
      )}

      {/* 商品上下文同时服务完整页面和侧栏，避免用户重复描述当前对象。 */}
      {effectivePageContext?.product_id && (
        <div
          data-agent-handoff-context="true"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-[var(--factory-panel)] px-4 py-2 text-xs md:px-6"
        >
          <span className="inline-flex min-w-0 items-center gap-2 text-muted-foreground">
            <AssistantMark className="h-3.5 w-3.5 shrink-0 text-[var(--factory-accent)]" />
            <span className="truncate">
              已带入商品：{contextProductTitle || '当前商品'}
            </span>
          </span>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
            {handoffLinks.map((link) => (
              <Button
                key={link.label}
                asChild
                size="sm"
                variant="ghost"
                className="h-8"
              >
                <Link to={link.href}>
                  {link.label}
                  <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                </Link>
              </Button>
            ))}
          </div>
        </div>
      )}

      {taskActionError && (
        <p
          role="alert"
          className="mx-4 mt-2 border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs text-destructive"
        >
          {taskActionError}
        </p>
      )}

      {/* ── 聊天消息区 ────────────────────────────────────── */}
      <div
        ref={chatScrollRef}
        className="min-h-0 flex-1 overflow-y-auto space-y-5 px-4 py-4 md:px-6 md:py-5"
      >
        <AnimatePresence>
          {messages.map((msg, i) => renderMessage(msg, i))}
        </AnimatePresence>

        {/* 加载中：SSE 实时推进度，无进度时仅显示 spinner */}
        {(agentMutation.isPending || retryMutation.isPending) && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex gap-3"
          >
            <AgentAvatar label={workspace.label} active />
            <div className="flex-1 space-y-2">
              <div className="bg-muted rounded-2xl rounded-tl-[4px] px-4 py-3 w-fit">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在分析并执行...
                  {activeTaskId && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="ml-1 h-7"
                      disabled={cancelMutation.isPending}
                      onClick={() =>
                        cancelMutation.mutate(activeTaskId)
                      }
                    >
                      {cancelMutation.isPending ? '取消中' : '取消'}
                    </Button>
                  )}
                </div>
              </div>
              {liveSteps.length > 0 && (
                <Card className="p-3 space-y-2 text-sm bg-background border">
                  {liveSteps.map((step, j) => (
                    <div key={j} className="flex items-start gap-2">
                      {step.status === 'success' ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--factory-mint)]" />
                      ) : step.status === 'failed' ? (
                        <AlertCircle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                      ) : (
                        <Loader2 className="h-4 w-4 animate-spin mt-0.5 shrink-0" />
                      )}
                      <div>
                        <span className="font-medium text-xs">{getActionLabel(step.action)}</span>
                        {step.summary && <p className="text-xs text-muted-foreground">{step.summary}</p>}
                        {step.error && <p className="text-xs text-destructive">{step.error}</p>}
                        <StepLinks step={step} />
                      </div>
                    </div>
                  ))}
                </Card>
              )}
            </div>
          </motion.div>
        )}

        <div ref={chatEndRef} />
      </div>

      {showQuickActions && (
        <div className="shrink-0 px-4 pb-2 md:px-6">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {quickActions.map((action) => {
              const Icon = ACTION_ICONS[action.icon]
              return (
                <Button
                  key={action.label}
                  variant="outline"
                  size="sm"
                  className="shrink-0 gap-1.5"
                  disabled={agentMutation.isPending || retryMutation.isPending}
                  onClick={() => handleQuickAction(action.prompt)}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {action.label}
                </Button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── 输入框 ────────────────────────────────────────── */}
      <div className="shrink-0 border-t bg-background px-4 py-3 md:px-6">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
            placeholder={inputPlaceholder}
            aria-label={inputPlaceholder}
            className="flex-1 h-11 rounded-xl border bg-muted px-4 text-sm outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
            disabled={agentMutation.isPending || retryMutation.isPending}
          />
          <Button
            onClick={handleSend}
            disabled={
              !input.trim() ||
              agentMutation.isPending ||
              retryMutation.isPending
            }
            className="h-11 w-11 rounded-xl"
            size="icon"
            aria-label="发送给 AI 决策助手"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground mt-1.5 text-center">
          {composerNote}
        </p>
      </div>
    </div>
  )
}

interface PolicyEvidenceItem {
  chunk_id: string
  title: string
  source_url: string
  platform: string
  market: string
  version: string
  effective_at?: string | null
  title_path: string
  content: string
  score: number
}

function PolicyEvidenceCard({ step }: { step: AgentStep }) {
  const items = (step.data?.items || []) as PolicyEvidenceItem[]
  if (!items.length) return null
  return (
    <Card className="space-y-3 border-primary/15 bg-background p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          <BookOpenCheck className="h-4 w-4 text-primary" />
          平台政策依据
        </p>
        <Badge variant="outline">{items.length} 条</Badge>
      </div>
      {items.slice(0, 5).map((item) => (
        <div key={item.chunk_id} className="border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">{item.title}</p>
            <Badge variant="secondary">
              {item.platform.toUpperCase()} · {item.market}
            </Badge>
            <Badge variant="outline">{item.version}</Badge>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {item.title_path}
          </p>
          <p className="mt-2 line-clamp-4 text-sm leading-6">
            {item.content}
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">
              相似度 {Math.round(item.score * 100)}%
              {item.effective_at
                ? ` · 生效 ${item.effective_at.slice(0, 10)}`
                : ''}
            </span>
            <a
              href={item.source_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary underline underline-offset-4"
            >
              查看原文
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      ))}
    </Card>
  )
}

function AgentAvatar({
  label,
  active = false,
}: {
  label: string
  active?: boolean
}) {
  return (
    <div
      className="relative flex h-9 w-9 shrink-0 items-center justify-center"
      aria-label={`VeyaShip ${label}`}
    >
      <AssistantMark className="h-8 w-8" />
      {active && (
        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--factory-ground)] bg-[var(--factory-mint)]" />
      )}
    </div>
  )
}

function StepLinks({
  step,
  primary = false,
}: {
  step: AgentStep
  primary?: boolean
}) {
  const links = (step.links || []).filter((link) => link.href)
  if (!links.length) return null

  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {links.map((link, index) => {
        const emphasized = primary && index === 0
        const className = emphasized
          ? 'inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90'
          : 'inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent'
        const content = (
          <>
            {link.label}
            <ExternalLink className="h-3.5 w-3.5" />
          </>
        )
        return link.href.startsWith('http') ? (
          <a
            key={`${link.href}-${link.label}`}
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className={className}
          >
            {content}
          </a>
        ) : (
          <Link
            key={`${link.href}-${link.label}`}
            to={link.href}
            className={className}
          >
            {content}
          </Link>
        )
      })}
    </div>
  )
}
