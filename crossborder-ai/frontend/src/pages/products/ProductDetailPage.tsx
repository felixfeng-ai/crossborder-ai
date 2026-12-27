import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  ExternalLink,
  Sparkles,
  ShoppingBag,
  Globe,
  Loader2,
  Clock,
  ChevronDown,
  ChevronUp,
  Trash2,
  AlertTriangle,
  Plus,
  Layers,
  Boxes,
  Save,
  X,
  PlayCircle,
  ScanSearch,
  Image as ImageIcon,
  ShieldCheck,
  Store,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AssistantMark } from '@/components/brand/AssistantMark'
import RemoteImage from '@/components/common/RemoteImage'
import apiClient from '@/api/client'
import { toErrorMessage } from '@/utils/errorMessage'
import type { AgentPageContext } from '@/lib/agent/sidecar'
import { useAgentPageContext } from '@/lib/agent/useAgentPageContext'
import { variantSaveErrorMessage } from '@/lib/productVariantError'
import { normalizeProductMedia } from '@/lib/products/media'
import { buildImageWorkbenchHref } from '@/lib/products/imageWorkbenchContext'
import {
  buildAgentHandoffHref,
  buildComplianceHandoffHref,
} from '@/lib/agent/handoff'
import type {
  JourneyStageStatus,
  ProductJourney,
} from '@/features/products/journey'
import { useAgentSidecarStore } from '@/stores/agentSidecarStore'

const PLATFORMS = [
  { id: 'amazon', label: 'Amazon', color: 'bg-amber-500/10 text-[var(--factory-warning)]' },
  { id: 'ebay', label: 'eBay', color: 'bg-amber-500/10 text-[var(--factory-warning)]' },
  { id: 'shopify', label: 'Shopify', color: 'bg-emerald-500/10 text-[var(--factory-success)]' },
  { id: 'etsy', label: 'Etsy', color: 'bg-orange-500/10 text-[var(--factory-warning)]' },
  { id: 'shein', label: 'SHEIN', color: 'bg-green-600/10 text-[var(--factory-success)]' },
  { id: 'temu', label: 'Temu', color: 'bg-red-500/10 text-[var(--factory-coral)]' },
  { id: 'tiktok', label: 'TikTok Shop', color: 'bg-purple-500/10 text-purple-600' },
  { id: 'aliexpress', label: 'AliExpress', color: 'bg-rose-500/10 text-[var(--factory-coral)]' },
  { id: 'walmart', label: 'Walmart', color: 'bg-sky-500/10 text-sky-600' },
  { id: 'shopee', label: 'Shopee', color: 'bg-orange-600/10 text-[var(--factory-warning)]' },
  { id: 'lazada', label: 'Lazada', color: 'bg-amber-500/10 text-[var(--factory-warning)]' },
]

interface ProductVariant {
  id: string
  sku: string
  name: string | null
  attributes: Record<string, string>
  price: number | null
  cost_price: number | null
  stock_quantity: number
  barcode: string | null
  image_url: string | null
  is_active: boolean
}

function parseAttributes(text: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  for (const part of text.split(/[,，]/)) {
    const [rawKey, ...rawValue] = part.split(/[=:：]/)
    const key = rawKey?.trim()
    const value = rawValue.join('=').trim()
    if (key && value) attributes[key] = value
  }
  return attributes
}

const JOURNEY_STATUS_LABELS: Record<JourneyStageStatus, string> = {
  completed: '已完成',
  current: '进行中',
  pending: '未开始',
  attention: '需处理',
  blocked: '已阻断',
}

const LAUNCH_TASK_STATUS_LABELS: Record<string, string> = {
  waiting_user: '等待继续',
  running: '执行中',
  succeeded: '已完成',
  failed: '需要重试',
  cancelled: '已取消',
}

function JourneyStatusIcon({ status }: { status: JourneyStageStatus }) {
  if (status === 'completed') {
    return <CheckCircle2 className="h-4 w-4 text-[var(--factory-success)]" />
  }
  if (status === 'blocked' || status === 'attention') {
    return <AlertTriangle className="h-4 w-4 text-[var(--factory-coral)]" />
  }
  if (status === 'current') {
    return <Clock className="h-4 w-4 text-[var(--factory-accent)]" />
  }
  return <Circle className="h-4 w-4 text-muted-foreground/60" />
}

export default function ProductDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [showAllPlatforms, setShowAllPlatforms] = useState(false)
  const [editingListingId, setEditingListingId] = useState(searchParams.get('listing') || '')
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editBullets, setEditBullets] = useState('')
  const [editingVariantId, setEditingVariantId] = useState('')
  const [variantSku, setVariantSku] = useState('')
  const [variantName, setVariantName] = useState('')
  const [variantAttributes, setVariantAttributes] = useState('')
  const [variantPrice, setVariantPrice] = useState('')
  const [variantCost, setVariantCost] = useState('')
  const [variantStock, setVariantStock] = useState('0')
  const [isBatchStockEditing, setIsBatchStockEditing] = useState(false)
  const [batchStockValues, setBatchStockValues] = useState<Record<string, string>>({})
  const [selectedImageUrl, setSelectedImageUrl] = useState('')
  const openAgentSidecar = useAgentSidecarStore((state) => state.open)
  const setAgentContext = useAgentSidecarStore((state) => state.setContext)

  const { data: product, isLoading } = useQuery({
    queryKey: ['product', id],
    queryFn: async () => {
      const res = await apiClient.get(`/products/${id}`)
      return res.data
    },
    enabled: !!id,
  })

  const { data: history } = useQuery({
    queryKey: ['product-history', id],
    queryFn: async () => {
      const res = await apiClient.get(`/products/${id}/listings`)
      return res.data
    },
    enabled: !!id,
  })

  const journeyQuery = useQuery<ProductJourney>({
    queryKey: ['product-journey', id],
    queryFn: async () => {
      const response = await apiClient.get(`/products/${id}/journey`)
      return response.data
    },
    enabled: !!id,
  })
  const journey = journeyQuery.data

  const { data: variantsData } = useQuery({
    queryKey: ['product-variants', id],
    queryFn: async () => {
      const response = await apiClient.get(`/products/${id}/variants`)
      return response.data as { items: ProductVariant[]; total: number }
    },
    enabled: !!id,
  })

  const { data: editingListing } = useQuery({
    queryKey: ['listing-detail', editingListingId],
    queryFn: async () => {
      const res = await apiClient.get(`/listings/${editingListingId}`)
      return res.data
    },
    enabled: !!editingListingId,
  })

  useEffect(() => {
    const media = normalizeProductMedia(product || {})
    setSelectedImageUrl(media.images[0] || '')
  }, [product])

  useEffect(() => {
    if (!editingListing) return
    setEditTitle(editingListing.title || '')
    setEditDescription(editingListing.description || '')
    setEditBullets((editingListing.bullet_points || []).join('\n'))
  }, [editingListing])

  // 商品详情是商品 360 的主上下文，侧栏助手随后可结合当前商品继续执行。
  const agentContext = useMemo<AgentPageContext>(() => {
    const details: string[] = []
    if (product?.title) details.push(`商品：${product.title}`)
    if (product?.origin_type === 'own') details.push('自有货源')
    if (product?.origin_type === '1688') details.push('1688 货源')
    if (Number(variantsData?.total || 0) > 0) {
      details.push(`SKU ${variantsData?.total} 个`)
    }
    if (Number(history?.items?.length || 0) > 0) {
      details.push(`Listing ${history?.items?.length} 条`)
    }
    if (journey) {
      details.push(`出海进度 ${journey.completion_percent}%`)
      if (journey.next_action?.title) {
        details.push(`下一步：${journey.next_action.title}`)
      }
    }
    return {
      route: `/app/products/${id || 'unknown'}`,
      page: '商品 360',
      details,
      product_id: id,
      listing_id: history?.items?.[0]?.id as string | undefined,
      work_item_id: journey?.launch_task?.id,
    }
  }, [
    id,
    product?.title,
    product?.origin_type,
    variantsData?.total,
    history?.items?.length,
    journey,
  ])
  useAgentPageContext(agentContext)

  const askAgentAboutProduct = () => {
    // 点击时同步上下文，避免用户刚打开页面就提问时只拿到通用页面信息。
    setAgentContext(agentContext)
    openAgentSidecar()
  }

  const saveAndRecheckMutation = useMutation({
    mutationFn: async () => {
      await apiClient.put(`/listings/${editingListingId}`, {
        title: editTitle,
        description: editDescription,
        bullet_points: editBullets.split('\n').map((line) => line.trim()).filter(Boolean),
      })
      const checked = await apiClient.post(`/listings/${editingListingId}/compliance`)
      return checked.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['product-history', id] })
      queryClient.invalidateQueries({ queryKey: ['listing-detail', editingListingId] })
    },
  })

  // 删除商品
  const deleteMutation = useMutation({
    mutationFn: async () => {
      await apiClient.delete(`/products/${id}`)
    },
    onSuccess: () => navigate('/app/products'),
  })
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  const resetVariantForm = () => {
    setEditingVariantId('')
    setVariantSku('')
    setVariantName('')
    setVariantAttributes('')
    setVariantPrice('')
    setVariantCost('')
    setVariantStock('0')
  }

  const startEditVariant = (variant: ProductVariant) => {
    setEditingVariantId(variant.id)
    setVariantSku(variant.sku)
    setVariantName(variant.name || '')
    setVariantAttributes(
      Object.entries(variant.attributes || {}).map(([key, value]) => `${key}=${value}`).join(','),
    )
    setVariantPrice(variant.price == null ? '' : String(variant.price))
    setVariantCost(variant.cost_price == null ? '' : String(variant.cost_price))
    setVariantStock(String(variant.stock_quantity))
  }

  const saveVariantMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        sku: variantSku.trim(),
        name: variantName.trim() || null,
        attributes: parseAttributes(variantAttributes),
        price: variantPrice ? Number(variantPrice) : null,
        cost_price: variantCost ? Number(variantCost) : null,
        stock_quantity: Number(variantStock || 0),
      }
      if (editingVariantId) {
        const response = await apiClient.put(
          `/products/${id}/variants/${editingVariantId}`,
          payload,
        )
        return response.data
      }
      const response = await apiClient.post(`/products/${id}/variants`, payload)
      return response.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['product-variants', id] })
      resetVariantForm()
    },
  })

  const deleteVariantMutation = useMutation({
    mutationFn: async (variantId: string) => {
      await apiClient.delete(`/products/${id}/variants/${variantId}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['product-variants', id] })
      if (editingVariantId) resetVariantForm()
    },
  })

  const batchStockMutation = useMutation({
    mutationFn: async () => {
      const items = (variantsData?.items || []).map((variant) => ({
        variant_id: variant.id,
        stock_quantity: Number(batchStockValues[variant.id] ?? variant.stock_quantity),
      }))
      const response = await apiClient.patch(`/products/${id}/variants/batch-stock`, {
        items,
      })
      return response.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['product-variants', id] })
      setIsBatchStockEditing(false)
      setBatchStockValues({})
    },
  })

  const startBatchStockEditing = () => {
    // 以当前库存为初值，只提交用户真正调整后的整组库存。
    setBatchStockValues(
      Object.fromEntries(
        (variantsData?.items || []).map((variant) => [
          variant.id,
          String(variant.stock_quantity),
        ]),
      ),
    )
    setIsBatchStockEditing(true)
  }

  const cancelBatchStockEditing = () => {
    setIsBatchStockEditing(false)
    setBatchStockValues({})
    batchStockMutation.reset()
  }

  const hasInvalidBatchStock = (variantsData?.items || []).some((variant) => {
    const value = Number(batchStockValues[variant.id] ?? variant.stock_quantity)
    return !Number.isInteger(value) || value < 0
  })

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!product) {
    return (
      <div className="flex flex-col items-center py-20 text-muted-foreground">
        <ShoppingBag className="h-12 w-12 mb-4 opacity-50" />
        <p>商品不存在</p>
        <Button variant="link" onClick={() => navigate('/app/products')}>返回商品列表</Button>
      </div>
    )
  }

  const media = normalizeProductMedia(product)
  const selectedImage = media.images.includes(selectedImageUrl)
    ? selectedImageUrl
    : media.images[0]
  const latestListingId = history?.items?.[0]?.id as string | undefined
  const journeyBestAction = journey?.next_action
  // 只把脱敏后的进度摘要作为事实提示，真实状态仍由后端按 ID 重新读取。
  const handoffFacts = journey
    ? [
        `当前出海进度 ${journey.completion_percent}%`,
        ...journey.stages
          .filter((stage) => ['blocked', 'attention', 'current'].includes(stage.status))
          .slice(0, 3)
          .map((stage) => `${stage.label}：${stage.detail}`),
      ]
    : []

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/app/products')}>
          <ArrowLeft className="h-4 w-4 mr-1" /> 返回商品列表
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={askAgentAboutProduct}
        >
          <AssistantMark className="mr-1.5 h-4 w-4" />
          问 AI 诊断
        </Button>
      </div>

      <nav
        aria-label="商品 360 工作区"
        className="flex flex-wrap items-center gap-1.5 border-y border-border py-2"
      >
        <Button size="sm" variant="secondary" aria-current="page">
          <ShoppingBag className="mr-1.5 h-3.5 w-3.5" />
          商品资料
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => navigate(`/app/validation?product_id=${product.id}`)}
        >
          <ScanSearch className="mr-1.5 h-3.5 w-3.5" />
          验证市场
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => navigate(`/app/content?product=${product.id}`)}
        >
          <Sparkles className="mr-1.5 h-3.5 w-3.5" />
          Listing 生成
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            navigate(buildImageWorkbenchHref(product.id, product.title))
          }
        >
          <ImageIcon className="mr-1.5 h-3.5 w-3.5" />
          图片工作台
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => navigate('/app/compliance')}
        >
          <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
          合规工作台
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => navigate('/app/stores')}
        >
          <Store className="mr-1.5 h-3.5 w-3.5" />
          店铺与发布
        </Button>
      </nav>

      <section
        aria-label="商品出海进度"
        className="border border-border bg-[var(--factory-panel)]"
      >
        <header className="flex flex-col gap-4 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="section-title">商品出海进度</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              阶段状态来自真实 Listing、合规、SKU、店铺与发布记录。
            </p>
          </div>
          {journey && (
            <div className="w-full sm:w-56">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">链路完成度</span>
                <span className="font-mono font-semibold text-foreground">
                  {journey.completion_percent}%
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden bg-muted">
                <div
                  className="h-full bg-[var(--factory-accent)] transition-[width] duration-500"
                  style={{ width: `${journey.completion_percent}%` }}
                />
              </div>
            </div>
          )}
        </header>

        {journey?.launch_task && (
          <div
            data-product-launch-task="true"
            className="flex flex-col gap-3 border-b border-border bg-background px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-medium text-foreground">
                可恢复上架任务
              </span>
              <Badge variant="outline">
                {LAUNCH_TASK_STATUS_LABELS[journey.launch_task.status] ||
                  journey.launch_task.status}
              </Badge>
              <span className="font-mono text-[11px] text-muted-foreground">
                V{journey.launch_task.version}
              </span>
              <span className="text-muted-foreground">
                {journey.launch_task.current_step}
              </span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (journey.launch_task) {
                  navigate(journey.launch_task.href)
                }
              }}
            >
              查看任务详情
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                navigate(`/app/task-center?product_id=${product.id}`)
              }
            >
              查看全部任务
            </Button>
          </div>
        )}

        {journeyQuery.isLoading ? (
          <div className="flex items-center gap-2 px-5 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在聚合商品全链路状态
          </div>
        ) : journeyQuery.isError ? (
          <div className="flex flex-col gap-3 px-5 py-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-destructive">
              {toErrorMessage(journeyQuery.error, '商品链路暂时无法读取')}
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void journeyQuery.refetch()}
            >
              重新加载
            </Button>
          </div>
        ) : journey ? (
          <>
            <div className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-4">
              {journey.stages.map((stage) => (
                <div
                  key={stage.id}
                  className="min-h-[112px] bg-[var(--factory-panel)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <JourneyStatusIcon status={stage.status} />
                      {stage.label}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {JOURNEY_STATUS_LABELS[stage.status]}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    {stage.detail}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-4 border-t border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                {journeyBestAction ? (
                  <>
                    <p className="text-[11px] font-medium text-[var(--factory-accent)]">
                      下一步最佳动作
                    </p>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {journeyBestAction.title}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {journeyBestAction.reason}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    当前没有需要立即推进的动作，可继续观察经营数据。
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {journeyBestAction && (
                  <Button
                    size="sm"
                    onClick={() => navigate(journeyBestAction.href)}
                  >
                    {journeyBestAction.estimated_credits != null
                      ? `继续处理 · 预计 ${journeyBestAction.estimated_credits} 积分`
                      : '继续处理'}
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                )}
                {/* 三个 Agent 入口共享商品、Listing 和工作项引用，便于后续模式切换。 */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigate(
                      buildAgentHandoffHref({
                        mode: 'general',
                        productId: product.id,
                        productTitle: product.title,
                        listingId: latestListingId,
                        workItemId: journey?.launch_task?.id,
                        goal: '诊断当前商品，并给出从当前进度继续推进的优先顺序',
                        facts: handoffFacts,
                      }),
                    )
                  }
                >
                  <AssistantMark className="mr-1.5 h-3.5 w-3.5" />
                  交给 AI 决策助手
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigate(
                      buildAgentHandoffHref({
                        mode: 'marketing',
                        productId: product.id,
                        productTitle: product.title,
                        listingId: latestListingId,
                        workItemId: journey?.launch_task?.id,
                        goal: '基于当前商品制定营销活动方案和素材计划',
                        facts: handoffFacts,
                      }),
                    )
                  }
                >
                  交给营销 Agent
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigate(
                      buildAgentHandoffHref({
                        mode: 'compliance',
                        productId: product.id,
                        productTitle: product.title,
                        listingId: latestListingId,
                        workItemId: journey?.launch_task?.id,
                        goal: '检查当前商品的 Listing、合规和 IP 风险并给出整改建议',
                        facts: handoffFacts,
                      }),
                    )
                  }
                >
                  <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                  交给合规 Agent
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigate(
                      buildComplianceHandoffHref({
                        productId: product.id,
                        listingId: latestListingId,
                      }),
                    )
                  }
                >
                  <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                  去合规工作台
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* 左：商品信息 */}
        <div className="space-y-4 lg:col-span-1">
          <Card>
            <div className="aspect-square bg-muted flex items-center justify-center overflow-hidden rounded-t-xl">
              <RemoteImage
                src={selectedImage}
                alt={product.title}
                className="h-full w-full object-cover"
                fallback={<ShoppingBag className="h-16 w-16 text-muted-foreground/30" />}
              />
            </div>
            <CardContent className="p-4 space-y-3">
              {media.images.length > 1 && (
                <div className="grid grid-cols-5 gap-2">
                  {media.images.slice(0, 10).map((image, index) => (
                    <button
                      key={image}
                      type="button"
                      onClick={() => setSelectedImageUrl(image)}
                      className={`aspect-square overflow-hidden rounded-md border ${
                        selectedImage === image
                          ? 'border-primary ring-1 ring-primary/30'
                          : 'border-border'
                      }`}
                      aria-label={`查看商品图片 ${index + 1}`}
                    >
                      <RemoteImage
                        src={image}
                        alt={`${product.title || '商品'} ${index + 1}`}
                        className="h-full w-full object-cover"
                        fallback={<ShoppingBag className="h-5 w-5 text-muted-foreground/40" />}
                      />
                    </button>
                  ))}
                </div>
              )}
              <h1 className="font-semibold leading-snug">{product.title || '无标题'}</h1>
              <div className="flex items-center justify-between">
                {product.price != null && (
                  <div>
                    <p className="text-[11px] text-muted-foreground">采购/供货参考价</p>
                    <span className="text-2xl font-bold text-primary">¥{product.price.toFixed(2)}</span>
                  </div>
                )}
                {product.sales_count != null && (
                  <Badge variant="secondary">已售 {product.sales_count}</Badge>
                )}
              </div>
              {product.shop_name && (
                <p className="text-sm text-muted-foreground">店铺: {product.shop_name}</p>
              )}
              <a
                href={product.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs text-primary hover:underline"
              >
                <ExternalLink className="h-3 w-3" />
                查看 1688 原链接
              </a>
              {media.videoUrl && (
                <a
                  href={media.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  className="flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <PlayCircle className="h-3 w-3" />
                  查看商品主图视频
                </a>
              )}
            </CardContent>
          </Card>
        </div>

        {/* 右：操作区 */}
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Layers className="h-4 w-4" />SKU 变体
              </CardTitle>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{variantsData?.total || 0} 个</Badge>
                {isBatchStockEditing ? (
                  <>
                    <Button
                      size="sm"
                      onClick={() => batchStockMutation.mutate()}
                      disabled={batchStockMutation.isPending || hasInvalidBatchStock}
                    >
                      <Save className="h-3.5 w-3.5 mr-1" />
                      {batchStockMutation.isPending ? '保存中' : '保存库存'}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={cancelBatchStockEditing}
                      disabled={batchStockMutation.isPending}
                      aria-label="取消批量库存编辑"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={startBatchStockEditing}
                    disabled={!variantsData?.items?.length}
                  >
                    <Boxes className="h-3.5 w-3.5 mr-1" />
                    批量库存
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {batchStockMutation.isError && (
                <p className="text-xs text-destructive">
                  {toErrorMessage(batchStockMutation.error, '批量库存保存失败')}
                </p>
              )}
              {variantsData?.items?.length ? (
                <div className="space-y-2">
                  {variantsData.items.map((variant) => (
                    <div key={variant.id} className="rounded-md border p-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 w-full">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium truncate">{variant.sku}</p>
                          <Badge
                            variant={variant.is_active ? 'secondary' : 'outline'}
                            className="shrink-0 whitespace-nowrap"
                          >
                            {variant.is_active ? '启用' : '停用'}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {Object.entries(variant.attributes || {}).map(([key, value]) => `${key}:${value}`).join(' · ') || variant.name || '无属性'}
                        </p>
                        <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <span>售价 {variant.price == null ? '-' : `¥${variant.price}`}</span>
                          <span>·</span>
                          <span>库存</span>
                          {isBatchStockEditing ? (
                            <Input
                              type="number"
                              min="0"
                              step="1"
                              value={batchStockValues[variant.id] ?? String(variant.stock_quantity)}
                              onChange={(event) =>
                                setBatchStockValues((current) => ({
                                  ...current,
                                  [variant.id]: event.target.value,
                                }))
                              }
                              className="h-7 w-24"
                              aria-label={`${variant.sku} 库存`}
                            />
                          ) : (
                            <span>{variant.stock_quantity}</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 self-end sm:self-auto">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => startEditVariant(variant)}
                          disabled={isBatchStockEditing}
                        >
                          编辑
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive"
                          disabled={deleteVariantMutation.isPending || isBatchStockEditing}
                          onClick={() => deleteVariantMutation.mutate(variant.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">暂无 SKU 变体</p>
              )}

              <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
                <p className="text-sm font-medium flex items-center gap-1">
                  {editingVariantId ? '编辑变体' : <><Plus className="h-4 w-4" />新增变体</>}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5"><Label>SKU *</Label><Input value={variantSku} onChange={(e) => setVariantSku(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>名称</Label><Input value={variantName} onChange={(e) => setVariantName(e.target.value)} /></div>
                  <div className="space-y-1.5 sm:col-span-2"><Label>属性（颜色=白色,尺寸=L）</Label><Input value={variantAttributes} onChange={(e) => setVariantAttributes(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>售价</Label><Input type="number" min="0" value={variantPrice} onChange={(e) => setVariantPrice(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>成本价</Label><Input type="number" min="0" value={variantCost} onChange={(e) => setVariantCost(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>库存</Label><Input type="number" min="0" value={variantStock} onChange={(e) => setVariantStock(e.target.value)} /></div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => saveVariantMutation.mutate()} disabled={!variantSku.trim() || saveVariantMutation.isPending}>
                    {saveVariantMutation.isPending ? '保存中...' : editingVariantId ? '保存修改' : '添加变体'}
                  </Button>
                  {editingVariantId && <Button size="sm" variant="outline" onClick={resetVariantForm}>取消编辑</Button>}
                </div>
                {saveVariantMutation.isError && (
                  <p className="text-xs text-destructive">
                    {variantSaveErrorMessage(saveVariantMutation.error)}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* 一键生成 */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                AI 生成 Listing
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground mb-4">
                选择平台，AI 自动生成适配的标题、描述和卖点
              </p>
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
                {(showAllPlatforms ? PLATFORMS : PLATFORMS.slice(0, 4)).map((p) => (
                  <Button
                    key={p.id}
                    variant="outline"
                    className="justify-start h-auto py-3 px-4"
                    onClick={() => navigate(`/app/content?product=${id}&platform=${p.id}`)}
                  >
                    <Globe className="h-4 w-4 mr-2 shrink-0" />
                    <div className="text-left">
                      <p className="text-sm font-medium">{p.label}</p>
                      <p className="text-xs text-muted-foreground">生成 Listing</p>
                    </div>
                  </Button>
                ))}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="mt-2"
                onClick={() => setShowAllPlatforms(!showAllPlatforms)}
              >
                {showAllPlatforms ? (
                  <>收起 <ChevronUp className="h-3 w-3 ml-1" /></>
                ) : (
                  <>全部平台 ({PLATFORMS.length}) <ChevronDown className="h-3 w-3 ml-1" /></>
                )}
              </Button>
            </CardContent>
          </Card>

          {/* 生成历史 */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                生成历史
              </CardTitle>
            </CardHeader>
            <CardContent>
              {history?.items?.length > 0 ? (
                <div className="space-y-2">
                  {history.items.map((item: any) => (
                    <div key={item.id} className="flex items-center justify-between rounded-md border p-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium">{item.platform}</p>
                          <Badge variant={item.compliance_status === 'pass' ? 'secondary' : 'destructive'}>
                            {item.compliance_status === 'pass' ? '合规通过' : '禁止发布'}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{item.title}</p>
                        <p className="text-xs text-muted-foreground">{item.created_at}</p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingListingId(item.id)}
                      >
                        编辑并复审
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center py-8 text-muted-foreground">
                  <Clock className="h-8 w-8 mb-2 opacity-40" />
                  <p className="text-sm">暂无生成记录</p>
                  <p className="text-xs mt-1">点击上方按钮生成第一个 Listing</p>
                </div>
              )}
            </CardContent>
          </Card>

          {editingListingId && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">编辑 Listing</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {saveAndRecheckMutation.isSuccess && (
                  <div className="rounded-md border bg-muted/30 p-3">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge variant={saveAndRecheckMutation.data?.compliance_status === 'pass' ? 'secondary' : 'destructive'}>
                        {saveAndRecheckMutation.data?.compliance_status === 'pass' ? '合规通过' : '禁止发布'}
                      </Badge>
                      <span className="text-xs text-muted-foreground">版本 {saveAndRecheckMutation.data?.version}</span>
                    </div>
                    {saveAndRecheckMutation.data?.violations?.length > 0 && (
                      <p className="text-xs text-destructive">
                        命中：{saveAndRecheckMutation.data.violations.join('、')}
                      </p>
                    )}
                  </div>
                )}
                {saveAndRecheckMutation.isError && (
                  <p className="text-sm text-destructive">
                    {toErrorMessage(saveAndRecheckMutation.error, '保存失败')}
                  </p>
                )}
                <div className="space-y-2">
                  <Label>标题</Label>
                  <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>描述</Label>
                  <textarea
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="min-h-28 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary/50"
                  />
                </div>
                <div className="space-y-2">
                  <Label>卖点（每行一条）</Label>
                  <textarea
                    value={editBullets}
                    onChange={(e) => setEditBullets(e.target.value)}
                    className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary/50"
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    className="flex-1"
                    onClick={() => saveAndRecheckMutation.mutate()}
                    disabled={!editTitle.trim() || saveAndRecheckMutation.isPending}
                  >
                    {saveAndRecheckMutation.isPending ? (
                      <><Loader2 className="h-4 w-4 mr-2 animate-spin" />保存并检查</>
                    ) : (
                      '保存并重新合规'
                    )}
                  </Button>
                  <Button variant="outline" onClick={() => setEditingListingId('')}>
                    关闭
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* 删除商品 */}
          <Card className="border-destructive/20">
            <CardContent className="pt-4">
              {showDeleteConfirm ? (
                <div className="space-y-3">
                  <div className="flex items-start gap-2 text-sm">
                    <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                    <p>确定要删除这个商品吗？此操作不可撤销。</p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="destructive" size="sm" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>
                      {deleteMutation.isPending ? '删除中...' : '确认删除'}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setShowDeleteConfirm(false)}>取消</Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" size="sm" className="text-destructive gap-1 w-full" onClick={() => setShowDeleteConfirm(true)}>
                  <Trash2 className="h-4 w-4" />删除商品
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </motion.div>
  )
}
