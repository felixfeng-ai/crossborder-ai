/** 营销视频工作台：从商品参考图和营销 brief 生成方案、分镜与成片。 */
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Check,
  Captions,
  CircleAlert,
  Download,
  Film,
  Loader2,
  Mic2,
  Play,
  Sparkles,
  Square,
  WandSparkles,
} from 'lucide-react'
import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ProductReferencePicker } from '@/components/videos/ProductReferencePicker'
import { VideoQualityControls } from '@/components/videos/VideoQualityControls'
import { CreativeTrendInlinePanel } from '@/components/videos/CreativeTrendInlinePanel'
import { ExecutionQuoteDialog } from '@/components/execution/ExecutionQuoteDialog'
import { useExecutionQuoteFlow } from '@/features/execution-quote/useExecutionQuoteFlow'
import {
  buildMarketingPipeline,
  buildVideoIdeaFromCreativeTrend,
  canGenerateMarketingPlan,
  downloadFilename,
  estimateVoiceoverCredits,
  marketingTemplateName,
  marketingRenderProgress,
  projectStatusLabel,
  shotStatusLabel,
  totalShotDuration,
  voiceUnavailableMessage,
  type MarketingCapabilities,
  type MarketingVideoProject,
} from '@/lib/videos/marketing'
import {
  buildReferenceAssetsPayload,
  type ProductReferenceRole,
} from '@/lib/videos/references'
import { DEFAULT_QUALITY_TIER } from '@/lib/videos/quality'
import { toErrorMessage } from '@/utils/errorMessage'
import { cn } from '@/utils/cn'


interface SourceAsset {
  id: string
  name: string
  image_url: string
  width: number
  height: number
}

interface ValidationVideoContext {
  id: string
  campaign_id: string | null
  product_name: string
  market: string
  language: string
  hypothesis: string
  status: string
  delivery?: {
    remaining_budget: number
    budget_currency: string
  }
}

const MARKET_OPTIONS = [
  { value: 'US', label: '美国' },
  { value: 'GB', label: '英国' },
  { value: 'DE', label: '德国' },
  { value: 'JP', label: '日本' },
  { value: 'SG', label: '新加坡' },
  { value: 'AE', label: '阿联酋' },
]

const LANGUAGE_OPTIONS = [
  { value: 'en', label: '英语' },
  { value: 'de', label: '德语' },
  { value: 'ja', label: '日语' },
  { value: 'zh-CN', label: '中文' },
  { value: 'es', label: '西班牙语' },
]

// 媒体下载和配音请求独立于普通接口的 30 秒超时，避免大文件误判为失败。
const MEDIA_DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000
const VOICEOVER_TIMEOUT_MS = 2 * 60 * 1000


export default function MarketingVideosPage({ embedded = false }: { embedded?: boolean }) {
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const projectFromQuery = searchParams.get('project') || ''
  const validationExperimentId =
    searchParams.get('validation_experiment_id') || ''
  const campaignFromQuery = searchParams.get('campaign_id') || ''
  const [selectedAssetId, setSelectedAssetId] = useState('')
  const [selectedReferenceIds, setSelectedReferenceIds] = useState<string[]>([])
  const [referenceRoles, setReferenceRoles] = useState<
    Record<string, ProductReferenceRole>
  >({})
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [activeProject, setActiveProject] = useState<MarketingVideoProject | null>(null)
  const [idea, setIdea] = useState('')
  const [productName, setProductName] = useState('')
  const [platform, setPlatform] = useState('tiktok')
  const [market, setMarket] = useState('US')
  const [language, setLanguage] = useState('en')
  const [duration, setDuration] = useState(15)
  const [templateId, setTemplateId] = useState('presenter_demo')
  const [qualityTier, setQualityTier] = useState(DEFAULT_QUALITY_TIER)
  const [stylePreset, setStylePreset] = useState('authentic_lifestyle')
  const [actionError, setActionError] = useState('')
  const quoteFlow = useExecutionQuoteFlow()

  // 能力、素材和历史独立加载；供应商未配置时仍允许浏览已有项目。
  const capabilitiesQuery = useQuery<MarketingCapabilities>({
    queryKey: ['marketing-video-capabilities'],
    queryFn: async () => {
      const response = await apiClient.get('/marketing-videos/capabilities')
      return response.data
    },
  })

  const assetsQuery = useQuery<SourceAsset[]>({
    queryKey: ['image-assets'],
    queryFn: async () => {
      const response = await apiClient.get('/images/assets')
      return response.data.items || []
    },
  })

  // 只有渲染中的项目需要高频刷新，终态项目停止轮询以节省请求。
  const historyQuery = useQuery<MarketingVideoProject[]>({
    queryKey: ['marketing-video-projects'],
    queryFn: async () => {
      const response = await apiClient.get('/marketing-videos/projects')
      return response.data || []
    },
    refetchInterval: (query) => {
      const projects = query.state.data as MarketingVideoProject[] | undefined
      return projects?.some((project) => project.status === 'rendering') ? 3000 : false
    },
  })

  const projectQuery = useQuery<MarketingVideoProject>({
    queryKey: ['marketing-video-project', selectedProjectId],
    queryFn: async () => {
      const response = await apiClient.get(
        `/marketing-videos/projects/${selectedProjectId}`,
      )
      return response.data
    },
    enabled: Boolean(selectedProjectId),
    refetchInterval: (query) => {
      const project = query.state.data as MarketingVideoProject | undefined
      return project?.status === 'rendering' ? 3000 : false
    },
  })

  const validationContextQuery = useQuery<ValidationVideoContext>({
    queryKey: ['validation-video-context', validationExperimentId],
    queryFn: async () => {
      const response = await apiClient.get(
        `/market-validations/${validationExperimentId}`,
      )
      return response.data
    },
    enabled: Boolean(validationExperimentId),
  })

  // 详情轮询到成功态后刷新列表，让项目状态和下载入口保持一致。
  useEffect(() => {
    if (projectQuery.data) {
      setActiveProject(projectQuery.data)
      if (projectQuery.data.status === 'succeeded') {
        queryClient.invalidateQueries({ queryKey: ['marketing-video-projects'] })
      }
    }
  }, [projectQuery.data, queryClient])

  const capabilities = capabilitiesQuery.data
  const assets = assetsQuery.data || []
  const history = historyQuery.data || []
  const project = activeProject || projectQuery.data || null
  const validationContext = validationContextQuery.data || null

  useEffect(() => {
    if (!validationContext) return
    setProductName(validationContext.product_name)
    setMarket(validationContext.market)
    setLanguage(validationContext.language)
    setPlatform('youtube')
    setIdea((current) =>
      current.trim()
        ? current
        : `围绕验证假设制作 YouTube 视频：${validationContext.hypothesis}`,
    )
  }, [validationContext?.id])

  // 后端能力可能调整档位、风格和时长，失效选择自动回退到首个可用值。
  useEffect(() => {
    if (projectFromQuery && projectFromQuery !== selectedProjectId) {
      setSelectedProjectId(projectFromQuery)
    }
  }, [projectFromQuery, selectedProjectId])

  useEffect(() => {
    if (!capabilities) return
    if (!capabilities.quality_tiers.some((item) => item.id === qualityTier)) {
      setQualityTier(capabilities.quality_tiers[0]?.id || DEFAULT_QUALITY_TIER)
    }
    if (!capabilities.style_presets.some((item) => item.id === stylePreset)) {
      setStylePreset(capabilities.style_presets[0]?.id || 'authentic_lifestyle')
    }
    if (!capabilities.durations.includes(duration)) {
      setDuration(capabilities.durations[0] || 15)
    }
  }, [capabilities, duration, qualityTier, stylePreset])

  useEffect(() => {
    if (!assets.length) {
      if (selectedAssetId) setSelectedAssetId('')
      if (selectedReferenceIds.length) setSelectedReferenceIds([])
      return
    }
    const validIds = selectedReferenceIds.filter((id) =>
      assets.some((asset) => asset.id === id),
    )
    if (!validIds.length) {
      const first = assets[0].id
      setSelectedAssetId(first)
      setSelectedReferenceIds([first])
      if (!productName.trim()) setProductName(assets[0].name)
      return
    }
    if (validIds.length !== selectedReferenceIds.length) {
      setSelectedReferenceIds(validIds)
    }
    if (!validIds.includes(selectedAssetId)) {
      setSelectedAssetId(validIds[0])
    }
  }, [assets, productName, selectedAssetId, selectedReferenceIds])

  useEffect(() => {
    if (selectedProjectId || !history.length) return
    const latest = history[0]
    setSelectedProjectId(latest.id)
    setActiveProject(latest)
  }, [history, selectedProjectId])

  const selectedAsset = assets.find((asset) => asset.id === selectedAssetId) || null
  const canGeneratePlan = canGenerateMarketingPlan({
    hasSelectedAsset: Boolean(selectedAsset),
    productName,
    idea,
    historyLoading: historyQuery.isLoading,
  })

  // 创建方案携带幂等键，避免双击或网络重试生成重复且重复计费的项目。
  const createMutation = useMutation({
    mutationFn: async () => {
      if (!selectedAsset) throw new Error('请先选择商品首帧')
      const response = await apiClient.post<MarketingVideoProject>(
        '/marketing-videos/projects',
        {
          source_asset_id: selectedAsset.id,
          reference_assets: buildReferenceAssetsPayload(
            selectedAsset.id,
            selectedReferenceIds,
            referenceRoles,
          ),
          continuity_mode: 'natural',
          idea,
          product_name: productName,
          platform,
          market,
          language,
          duration,
          template_id: templateId,
          quality_tier: qualityTier,
          style_preset: stylePreset,
          campaign_id:
            validationContext?.campaign_id || campaignFromQuery || undefined,
          validation_experiment_id: validationExperimentId || undefined,
        },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      )
      return response.data
    },
    onMutate: () => setActionError(''),
    onSuccess: (created) => {
      setSelectedProjectId(created.id)
      setActiveProject(created)
      queryClient.invalidateQueries({ queryKey: ['marketing-video-projects'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, '营销方案生成失败')),
  })

  // 生成成片是异步动作，接口返回只代表已排队，最终状态继续由详情轮询确认。
  const renderMutation = useMutation({
    mutationFn: async ({
      projectId,
      quoteId,
    }: {
      projectId: string
      quoteId: string
    }) => {
      const response = await apiClient.post(
        `/marketing-videos/projects/${projectId}/render`,
        undefined,
        { headers: { 'X-Execution-Quote-Id': quoteId } },
      )
      return response.data as MarketingVideoProject
    },
    onMutate: () => setActionError(''),
    onSuccess: (rendered) => {
      setActiveProject(rendered)
      queryClient.invalidateQueries({ queryKey: ['marketing-video-projects'] })
      queryClient.invalidateQueries({
        queryKey: ['marketing-video-project', rendered.id],
      })
    },
    onError: (error) => setActionError(toErrorMessage(error, '营销成片生成失败')),
  })

  const handleRender = (projectId: string) => {
    if (quoteFlow.requesting || renderMutation.isPending) return
    void quoteFlow.requestQuote({
      capability: 'marketing.video_render',
      targetId: projectId,
      parameters: {},
      onConfirmed: (quoteId) => {
        renderMutation.mutate({ projectId, quoteId })
      },
    })
  }

  const cancelMutation = useMutation({
    mutationFn: async (projectId: string) => {
      const response = await apiClient.post(
        `/marketing-videos/projects/${projectId}/cancel`,
      )
      return response.data as MarketingVideoProject
    },
    onSuccess: (canceled) => {
      setActiveProject(canceled)
      queryClient.invalidateQueries({ queryKey: ['marketing-video-projects'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, '取消营销任务失败')),
  })

  const selectProject = (next: MarketingVideoProject) => {
    setSelectedProjectId(next.id)
    setActiveProject(next)
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      {!embedded && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="page-title flex items-center gap-2">
              <Sparkles className="h-6 w-6 text-primary" />
              AI 营销视频
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              输入一个营销想法，Agent 先给出钩子、脚本与多镜头分镜，确认后再生成成片。
            </p>
          </div>
          <div className="flex items-center gap-2 border border-border bg-background px-3 py-2">
            <span className="status-dot" />
            <span className="text-xs text-muted-foreground">
              {capabilities?.enabled ? '营销视频 Agent 已就绪' : '视频服务待配置'}
            </span>
          </div>
        </div>
      )}

      {validationContext && (
        <section className="flex flex-wrap items-center justify-between gap-3 border border-border bg-[var(--factory-panel)] px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">为出海验证生成视频</p>
            <p className="mt-1 truncate text-sm font-medium">
              {validationContext.product_name} · {validationContext.market} · {validationContext.language}
            </p>
          </div>
          <Badge variant="outline">YouTube 验证素材</Badge>
        </section>
      )}

      {actionError && (
        <div className="border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {actionError}
        </div>
      )}

      {!capabilitiesQuery.isLoading && capabilities && !capabilities.enabled && (
        <div className="flex items-start gap-3 border border-[color:var(--factory-coral)]/35 bg-[rgba(217,139,112,0.08)] px-4 py-3">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--factory-coral)]" />
          <div>
            <p className="text-sm font-medium">营销视频 Agent 暂不可用</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              现在仍可生成营销方案和分镜；配置视频服务后才能渲染成片。
            </p>
          </div>
        </div>
      )}

      <CreativeTrendInlinePanel
        productName={productName}
        market={market}
        language={language}
        onApply={(report) => setIdea(buildVideoIdeaFromCreativeTrend(report))}
      />

      <section className="border border-border bg-[var(--factory-panel)]">
        <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_310px]">
          <div className="border-b border-border p-4 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="marketing-idea" className="text-sm font-medium">
                想让这条广告解决什么
              </Label>
              <span className="metric-number text-[11px] text-muted-foreground">
                {idea.length}/3000
              </span>
            </div>
            <textarea
              id="marketing-idea"
              value={idea}
              maxLength={3000}
              onChange={(event) => setIdea(event.target.value)}
              placeholder="例如：面向通勤族，突出这款身体油吸收快、不沾衣服，做一个 15 秒人物演示广告"
              className="mt-2 min-h-[92px] w-full resize-y border border-input bg-background px-3 py-2.5 text-sm leading-6 outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <WandSparkles className="h-4 w-4 text-[color:var(--factory-accent)]" />
                生成方案消耗 1 积分；正式渲染前会展示镜头和总积分
              </div>
              <Button
                className="min-h-11 sm:min-h-8"
                onClick={() => createMutation.mutate()}
                disabled={!canGeneratePlan || createMutation.isPending}
              >
                {createMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 h-4 w-4" />
                )}
                {createMutation.isPending ? 'Agent 规划中...' : '生成创意方案'}
              </Button>
            </div>
          </div>

          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <Label>商品主图与参考图</Label>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{assets.length} 张素材</span>
                <a href="/app/images" className="text-foreground underline underline-offset-2">
                  管理素材
                </a>
              </div>
            </div>
            <ProductReferencePicker
              assets={assets}
              selectedIds={selectedReferenceIds}
              primaryId={selectedAssetId}
              roleByAsset={referenceRoles}
              onSelectedIdsChange={(ids) => {
                setSelectedReferenceIds(ids)
                if (!productName.trim() && ids[0]) {
                  const nextAsset = assets.find((asset) => asset.id === ids[0])
                  if (nextAsset) setProductName(nextAsset.name)
                }
              }}
              onPrimaryIdChange={setSelectedAssetId}
              onRoleChange={(assetId, role) => {
                setReferenceRoles((current) => ({ ...current, [assetId]: role }))
              }}
            />
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              主图控制首帧；额外参考图用于多角度商品一致性，合计最多 9 张。
            </p>
            <div className="mt-3 space-y-1.5">
              <Label htmlFor="marketing-product-name">商品名称</Label>
              <Input
                id="marketing-product-name"
                value={productName}
                onChange={(event) => setProductName(event.target.value)}
                placeholder="用于脚本与分镜"
              />
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <section className="min-w-0 border border-border bg-[var(--factory-panel)]">
          <div className="flex min-h-[58px] flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">方案与分镜</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Agent 的输出会作为后续渲染的唯一依据
              </p>
            </div>
            {project && (
              <Badge variant={project.status === 'succeeded' ? 'secondary' : 'outline'}>
                {projectStatusLabel(project.status)}
              </Badge>
            )}
          </div>

          {project ? (
            <ProjectWorkspace
              project={project}
              onRender={() => handleRender(project.id)}
              onCancel={() => cancelMutation.mutate(project.id)}
              canRender={Boolean(capabilities?.enabled)}
              rendering={renderMutation.isPending}
              canceling={cancelMutation.isPending}
              voice={capabilities?.voice}
              validationExperimentId={validationExperimentId}
            />
          ) : (
            <div className="flex min-h-[520px] flex-col items-center justify-center px-6 text-center">
              <div className="flex h-14 w-14 items-center justify-center border border-border bg-secondary">
                <Film className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="mt-4 text-sm font-medium">先描述一个营销想法</p>
              <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
                Agent 将结合商品、平台和市场生成可审阅的多镜头方案。
              </p>
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <section className="border border-border bg-[var(--factory-panel)]">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold">投放设置</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">新方案将使用以下上下文</p>
            </div>
            <div className="space-y-4 p-4">
              <div className="space-y-2">
                <Label htmlFor="marketing-platform">目标平台</Label>
                <select
                  id="marketing-platform"
                  value={platform}
                  onChange={(event) => setPlatform(event.target.value)}
                  className="h-10 w-full border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                >
                  {(capabilities?.platforms || []).map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="marketing-market">市场</Label>
                  <select
                    id="marketing-market"
                    value={market}
                    onChange={(event) => setMarket(event.target.value)}
                    className="h-10 w-full border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                  >
                    {MARKET_OPTIONS.map((item) => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="marketing-language">语言</Label>
                  <select
                    id="marketing-language"
                    value={language}
                    onChange={(event) => setLanguage(event.target.value)}
                    className="h-10 w-full border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                  >
                    {LANGUAGE_OPTIONS.map((item) => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <Label>成片时长</Label>
                <div className="grid grid-cols-3 gap-1 border border-border p-0.5">
                  {(capabilities?.durations || [15, 20, 30]).map((value) => (
                    <Button
                      key={value}
                      type="button"
                      variant={duration === value ? 'secondary' : 'ghost'}
                      size="sm"
                      className="metric-number min-h-11 text-xs sm:h-8"
                      onClick={() => setDuration(value)}
                    >
                      {value}s
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label>营销模板</Label>
                <div className="grid grid-cols-2 gap-1">
                  {(capabilities?.marketing_templates || []).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={cn(
                        'min-h-11 border px-2 text-left text-[11px] leading-4 transition-colors',
                        templateId === item.id
                          ? 'border-[color:var(--factory-accent)]/70 bg-[color:var(--factory-accent)]/7'
                          : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                      aria-pressed={templateId === item.id}
                      title={item.description}
                      onClick={() => setTemplateId(item.id)}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] leading-5 text-muted-foreground">
                  人物模板使用 AI 品牌演示者，不作为真实消费者证言。
                </p>
              </div>
              <div className="border-t border-border pt-4">
                <VideoQualityControls
                  tiers={capabilities?.quality_tiers || []}
                  styles={capabilities?.style_presets || []}
                  qualityTier={qualityTier}
                  stylePreset={stylePreset}
                  context="marketing"
                  onQualityTierChange={setQualityTier}
                  onStylePresetChange={setStylePreset}
                />
              </div>
            </div>
          </section>

          <section className="border border-border bg-[var(--factory-panel)]">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold">项目历史</h2>
              <span className="metric-number text-[11px] text-muted-foreground">
                {history.length}
              </span>
            </div>
            <div className="max-h-[360px] overflow-y-auto p-2">
              {history.length > 0 ? (
                history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={cn(
                      'flex w-full items-center justify-between gap-3 border-b border-border/60 px-2.5 py-2.5 text-left last:border-0',
                      item.id === selectedProjectId
                        ? 'bg-accent text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )}
                    onClick={() => selectProject(item)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium">{item.title}</span>
                      <span className="mt-1 block text-[11px]">
                        {marketingTemplateName(item.template_id)} · {item.duration}s
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px]">{projectStatusLabel(item.status)}</span>
                  </button>
                ))
              ) : (
                <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                  暂无营销视频项目
                </p>
              )}
            </div>
          </section>
        </aside>
      </div>
      <ExecutionQuoteDialog
        quote={quoteFlow.quote}
        confirming={quoteFlow.confirming}
        error={quoteFlow.error}
        onCancel={quoteFlow.cancelQuote}
        onConfirm={() => void quoteFlow.confirmQuote()}
      />
    </motion.div>
  )
}


/** 项目工作区把方案、分镜进度和成片结果组织在同一上下文中。 */
function ProjectWorkspace({
  project,
  onRender,
  onCancel,
  canRender,
  rendering,
  canceling,
  voice,
  validationExperimentId,
}: {
  project: MarketingVideoProject
  onRender: () => void
  onCancel: () => void
  canRender: boolean
  rendering: boolean
  canceling: boolean
  voice?: MarketingCapabilities['voice']
  validationExperimentId?: string
}) {
  const pipeline = buildMarketingPipeline(project)
  const plan = project.brief
  return (
    <div>
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-semibold">{project.title}</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {marketingTemplateName(project.template_id)} · {project.market} · {project.language}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="metric-number text-sm">{project.credits_estimated} 积分</span>
            {project.status === 'brief_ready' && (
              <Button
                onClick={onRender}
                disabled={rendering || !canRender}
                title={canRender ? undefined : '配置视频服务后才能生成成片'}
              >
                {rendering ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Play className="mr-2 h-4 w-4" />
                )}
                {rendering
                  ? '提交中...'
                  : canRender
                    ? '确认并生成成片'
                    : '视频服务待配置'}
              </Button>
            )}
            {project.status === 'rendering' && (
              <Button variant="outline" onClick={onCancel} disabled={canceling}>
                <Square className="mr-2 h-3.5 w-3.5" />
                取消任务
              </Button>
            )}
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {pipeline.map((step, index) => (
            <div key={step.id} className="flex items-center gap-2">
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px]',
                  step.state === 'complete' && 'border-[color:var(--factory-mint)]/50 text-[color:var(--factory-mint)]',
                  step.state === 'current' && 'border-[color:var(--factory-accent)]/60 text-[color:var(--factory-accent)]',
                  step.state === 'failed' && 'border-[color:var(--factory-coral)]/50 text-[color:var(--factory-coral)]',
                  step.state === 'pending' && 'border-border text-muted-foreground',
                )}
              >
                {step.state === 'complete' ? (
                  <Check className="h-3 w-3" />
                ) : step.state === 'failed' ? (
                  <CircleAlert className="h-3 w-3" />
                ) : (
                  index + 1
                )}
              </span>
              <span className="text-xs text-muted-foreground">{step.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_310px]">
        <div className="space-y-5 border-b border-border p-4 lg:border-b-0 lg:border-r">
          <div>
            <p className="micro-label">开场钩子</p>
            <p className="mt-2 text-xl font-semibold leading-8">{plan.hook || 'Agent 未返回钩子'}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="micro-label">口播脚本</p>
              <p className="mt-2 text-sm leading-6 text-[var(--factory-muted)]">
                {plan.script || '暂无脚本'}
              </p>
            </div>
            <div>
              <p className="micro-label">行动号召</p>
              <p className="mt-2 text-sm leading-6 text-[var(--factory-muted)]">
                {plan.cta || '暂无 CTA'}
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="section-title text-[15px]">分镜时间线</p>
              <span className="metric-number text-[11px] text-muted-foreground">
                {totalShotDuration(project.shots)}s
              </span>
            </div>
            <div className="mt-3 space-y-2">
              {project.shots.map((shot) => (
                <div
                  key={shot.position}
                  className="grid grid-cols-[32px_minmax(0,1fr)_auto] gap-3 border border-border bg-background px-3 py-3"
                >
                  <div className="metric-number flex h-8 w-8 items-center justify-center border border-border text-xs text-muted-foreground">
                    {String(shot.position).padStart(2, '0')}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{shot.title}</p>
                      <span className="text-[11px] text-muted-foreground">{shot.purpose}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {shot.prompt}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="metric-number text-xs">{shot.duration}s</p>
                    <p className={cn(
                      'mt-1 text-[11px]',
                      shot.status === 'succeeded'
                        ? 'text-[color:var(--factory-mint)]'
                        : shot.status === 'failed'
                          ? 'text-[color:var(--factory-coral)]'
                          : 'text-muted-foreground',
                    )}>
                      {shotStatusLabel(shot.status)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="p-4">
          <p className="micro-label">成片预览</p>
          <div className="mt-3">
            <MarketingVideoPreview
              project={project}
              voice={voice}
              validationExperimentId={validationExperimentId}
            />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="border border-border p-2.5">
              <p className="text-[11px] text-muted-foreground">镜头数</p>
              <p className="metric-number mt-1 text-lg">{project.shots.length}</p>
            </div>
            <div className="border border-border p-2.5">
              <p className="text-[11px] text-muted-foreground">预计耗时</p>
              <p className="metric-number mt-1 text-lg">{Math.max(2, project.shots.length * 2)}-{project.shots.length * 4} 分</p>
            </div>
          </div>
          {project.error && (
            <p className="mt-3 border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs leading-5 text-destructive">
              {project.error}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}


/** 营销成片预览供工作台、素材中心和历史项目复用。 */
export function MarketingVideoPreview({
  project,
  voice,
  validationExperimentId,
}: {
  project: MarketingVideoProject
  voice?: MarketingCapabilities['voice']
  validationExperimentId?: string
}) {
  const [error, setError] = useState('')
  const [videoLoading, setVideoLoading] = useState(false)
  const [voiceError, setVoiceError] = useState('')
  const [voicePending, setVoicePending] = useState(false)
  const voiceCredits = estimateVoiceoverCredits(project.brief)
  const videoStreamUrl = project.video_stream_url || ''
  const unavailableVoiceMessage = voiceUnavailableMessage(voice)
  const progress = marketingRenderProgress(project)

  useEffect(() => {
    setError('')
    if (project.status !== 'succeeded') {
      setVideoLoading(false)
      return
    }
    if (project.video_available === false) {
      setVideoLoading(false)
      setError('成片文件缺失，请重新生成或联系管理员')
      return
    }
    if (!videoStreamUrl) {
      setVideoLoading(false)
      setError('成片预览地址暂不可用，请刷新后重试')
      return
    }
    setVideoLoading(true)
  }, [
    project.id,
    project.status,
    project.video_available,
    videoStreamUrl,
  ])

  const download = async () => {
    try {
      const response = await apiClient.get(
        `/marketing-videos/projects/${project.id}/file`,
        {
          responseType: 'blob',
          timeout: MEDIA_DOWNLOAD_TIMEOUT_MS,
        },
      )
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = downloadFilename(project, 'mp4')
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (reason) {
      setError(toErrorMessage(reason, '营销成片下载失败'))
    }
  }

  const downloadSubtitles = async () => {
    try {
      const response = await apiClient.get(
        `/marketing-videos/projects/${project.id}/subtitles`,
        { responseType: 'blob' },
      )
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = downloadFilename(project, 'srt')
      link.click()
      URL.revokeObjectURL(url)
    } catch (reason) {
      setError(toErrorMessage(reason, '字幕下载失败'))
    }
  }

  const generateVoiceover = async () => {
    setVoicePending(true)
    setVoiceError('')
    try {
      const response = await apiClient.post(
        `/marketing-videos/projects/${project.id}/voiceover`,
        null,
        {
          responseType: 'blob',
          timeout: VOICEOVER_TIMEOUT_MS,
        },
      )
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = downloadFilename(project, 'mp3')
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (reason) {
      setVoiceError(toErrorMessage(reason, '配音生成失败'))
    } finally {
      setVoicePending(false)
    }
  }

  const isVideoLoading =
    videoLoading ||
    (project.status === 'succeeded' &&
      project.video_available !== false &&
      Boolean(videoStreamUrl) &&
      !error)

  const previewContent = videoStreamUrl && !error ? (
    <video
      key={videoStreamUrl}
      src={videoStreamUrl}
      controls
      playsInline
      preload="metadata"
      onLoadedMetadata={() => setVideoLoading(false)}
      onCanPlay={() => setVideoLoading(false)}
      onError={() => {
        setVideoLoading(false)
        setError('视频预览暂时不可用，请刷新后重试')
      }}
      className="aspect-[9/16] max-h-[420px] w-full bg-black object-contain"
    />
  ) : error ? (
    <div className="flex min-h-52 flex-col items-center justify-center border border-destructive/30 px-4 text-center text-xs text-destructive">
      <CircleAlert className="mb-2 h-5 w-5" />
      {error}
    </div>
  ) : isVideoLoading ? (
    <div className="flex aspect-[9/16] max-h-[420px] flex-col items-center justify-center border border-border bg-[var(--factory-ground)] px-5 text-center">
      <Loader2 className="h-7 w-7 animate-spin text-[color:var(--factory-accent)]" />
      <p className="mt-3 text-xs text-muted-foreground">成片加载中</p>
      <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
        正在读取已生成的 MP4 文件
      </p>
    </div>
  ) : (
    <div className="flex aspect-[9/16] max-h-[420px] flex-col items-center justify-center border border-border bg-[var(--factory-ground)] px-5 text-center">
      {project.status === 'rendering' ? (
        <>
          <Loader2 className="h-7 w-7 animate-spin text-[color:var(--factory-accent)]" />
          <p className="mt-3 text-xs text-muted-foreground">分镜生成与合成中</p>
          <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
            页面会自动刷新，全部镜头成功后生成成片
          </p>
        </>
      ) : project.status === 'brief_ready' ? (
        <>
          <Film className="h-7 w-7 text-muted-foreground" />
          <p className="mt-3 text-xs text-muted-foreground">确认方案后生成成片</p>
        </>
      ) : (
        <>
          <CircleAlert className="h-7 w-7 text-[color:var(--factory-coral)]" />
          <p className="mt-3 text-xs text-muted-foreground">当前没有可播放成片</p>
        </>
      )}
    </div>
  )

  return (
    <div>
      {previewContent}
      {project.status === 'rendering' && (
        <div
          className="mt-2 border border-border bg-[var(--factory-panel)] px-3 py-2.5"
          aria-label="成片生成进度"
        >
          <div className="flex items-center justify-between gap-3 text-[11px]">
            <span className="font-medium">{progress.label}</span>
            <span className="metric-number text-muted-foreground">
              {progress.percent}%
            </span>
          </div>
          <div
            className="mt-2 h-1 overflow-hidden bg-border"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.percent}
          >
            <div
              className="h-full bg-[color:var(--factory-accent)] transition-[width] duration-500"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
            <span>{progress.detail}</span>
            <span className="metric-number shrink-0">
              {progress.completed}/{progress.total}
            </span>
          </div>
        </div>
      )}
      {project.status === 'succeeded' && (
        <div className="mt-2 space-y-2">
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 w-full sm:min-h-8"
            onClick={download}
          >
            <Download className="mr-2 h-4 w-4" />
            下载 MP4
          </Button>
           {validationExperimentId && project.campaign_id && (
             <Button variant="outline" size="sm" className="min-h-11 w-full" asChild>
               <Link
                 to={`/app/advertising?channel=youtube&project=${project.id}&validation_experiment_id=${validationExperimentId}`}
               >
                 用于出海验证
               </Link>
             </Button>
           )}
           <div className="grid grid-cols-2 gap-2">
             <Button
               variant="outline"
               size="sm"
               className="min-h-11 sm:min-h-8"
               asChild
             >
               <Link to={`/app/advertising?channel=meta&project=${project.id}`}>
                 投放 Meta
               </Link>
             </Button>
             <Button
               variant="outline"
               size="sm"
               className="min-h-11 sm:min-h-8"
               asChild
             >
               <Link to={`/app/advertising?channel=youtube&project=${project.id}`}>
                 投放 YouTube
               </Link>
             </Button>
           </div>
          {project.subtitle_url && (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 w-full sm:min-h-8"
              onClick={downloadSubtitles}
            >
              <Captions className="mr-2 h-4 w-4" />
              下载 SRT 字幕
            </Button>
          )}
          {project.mode !== 'script' && !project.continuity?.no_dialogue && (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 w-full sm:min-h-8"
              onClick={generateVoiceover}
              disabled={!voice?.enabled || voicePending}
              title={unavailableVoiceMessage || '生成并下载 AI 配音'}
            >
              {voicePending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Mic2 className="mr-2 h-4 w-4" />
              )}
              {voicePending ? '配音生成中' : `生成 AI 配音 ${voiceCredits} 积分`}
            </Button>
          )}
          <p className="text-[11px] leading-4 text-muted-foreground">
            {project.subtitles_burned_in
              ? '字幕已烧录进成片，也可单独下载 SRT'
              : project.subtitle_url
                ? '当前成片为独立字幕版本，SRT 可单独下载'
                : project.mode === 'script'
                  ? '专业分镜不自动生成字幕，避免编造'
                  : '成片保持无字幕输出'}
          </p>
          {project.mode !== 'script' && !project.continuity?.no_dialogue && unavailableVoiceMessage && (
            <p className="text-[11px] leading-4 text-[color:var(--factory-coral)]">
              {unavailableVoiceMessage}
            </p>
          )}
          {voiceError && (
            <p className="text-[11px] leading-4 text-destructive">{voiceError}</p>
          )}
        </div>
      )}
    </div>
  )
}
