/** 出海机会验证：定义证据门槛、生成验证计划并查看历史实验。 */
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  FlaskConical,
  Loader2,
  Plus,
  Save,
  Target,
  X,
} from 'lucide-react'
import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  defaultEvidenceTarget,
  defaultPrimaryAction,
  evidenceLevelLabel,
  productTypeLabel,
  validationStatusLabel,
  type ValidationEvidenceTarget,
  type ValidationProductType,
} from '@/lib/validation/validation'
import { toErrorMessage } from '@/utils/errorMessage'
import { cn } from '@/utils/cn'


interface ProductOption {
  id: string
  title: string | null
  price: number | null
  main_image_url?: string | null
}

interface CreativeAngle {
  id: string
  name: string
  message: string
  proof: string
}

interface ValidationPlan {
  evidence_level: string
  evidence_name: string
  primary_action: string
  creative_angles: CreativeAngle[]
  required_assets: string[]
  decision_rules: {
    continue: string
    adjust: string
    stop: string
  }
  stop_condition: string
  validation_page: {
    primary_action: string
    must_include: string[]
  }
}

interface MarketValidationExperiment {
  id: string
  product_id: string | null
  product_name: string
  product_type: ValidationProductType
  market: string
  language: string
  price_amount: number
  price_currency: string
  target_customer: string
  hypothesis: string
  evidence_target: ValidationEvidenceTarget
  primary_channel: 'meta' | 'youtube' | 'both'
  test_budget: number
  test_budget_currency: string
  status: string
  plan: ValidationPlan
  created_at: string
}

const PRODUCT_TYPE_OPTIONS: Array<{
  value: ValidationProductType
  label: string
}> = [
  { value: 'hardware', label: '高客单硬件' },
  { value: 'physical_product', label: '普通实体商品' },
  { value: 'beauty', label: '美妆个护' },
  { value: 'fashion', label: '服装配饰' },
  { value: 'software', label: '软件产品' },
  { value: 'service', label: 'B2B 服务' },
  { value: 'other', label: '其他产品' },
]

const EVIDENCE_OPTIONS: Array<{
  value: ValidationEvidenceTarget
  label: string
}> = [
  { value: 'interest', label: 'E2 意向：点击或留资' },
  { value: 'lead', label: 'E2 意向：合格咨询' },
  { value: 'refundable_reservation', label: 'E3 承诺：可退款预订' },
  { value: 'sample_request', label: 'E3 承诺：样品申请' },
  { value: 'trial_activation', label: 'E3 承诺：试用激活' },
  { value: 'consultation', label: 'E3 承诺：预约咨询' },
  { value: 'preorder', label: 'E3 承诺：真实预购' },
  { value: 'purchase', label: 'E4 付费：真实购买' },
]

const MARKET_OPTIONS = [
  { value: 'US', label: '美国' },
  { value: 'GB', label: '英国' },
  { value: 'DE', label: '德国' },
  { value: 'JP', label: '日本' },
  { value: 'SG', label: '新加坡' },
  { value: 'AE', label: '阿联酋' },
  { value: 'CA', label: '加拿大' },
  { value: 'AU', label: '澳大利亚' },
]


function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount)
}


export default function MarketValidationPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const productFromQuery = searchParams.get('product_id') || ''
  const [showComposer, setShowComposer] = useState(false)
  const [selectedExperimentId, setSelectedExperimentId] = useState('')
  const [selectedProductId, setSelectedProductId] = useState(productFromQuery)
  const [productName, setProductName] = useState('')
  const [productType, setProductType] = useState<ValidationProductType>('physical_product')
  const [market, setMarket] = useState('US')
  const [language, setLanguage] = useState('en')
  const [priceAmount, setPriceAmount] = useState('')
  const [priceCurrency, setPriceCurrency] = useState('USD')
  const [targetCustomer, setTargetCustomer] = useState('')
  const [hypothesis, setHypothesis] = useState('')
  const [evidenceTarget, setEvidenceTarget] = useState<ValidationEvidenceTarget>('preorder')
  const [primaryChannel, setPrimaryChannel] = useState<'meta' | 'youtube' | 'both'>('both')
  const [testBudget, setTestBudget] = useState('1200')
  const [testBudgetCurrency, setTestBudgetCurrency] = useState('USD')
  const [actionError, setActionError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  const productsQuery = useQuery<{ items: ProductOption[]; total: number }>({
    queryKey: ['validation-products'],
    queryFn: async () => {
      const response = await apiClient.get('/products', {
        params: { page: 1, page_size: 100 },
      })
      return response.data
    },
  })

  const experimentsQuery = useQuery<{
    total: number
    items: MarketValidationExperiment[]
  }>({
    queryKey: ['market-validations'],
    queryFn: async () => {
      const response = await apiClient.get('/market-validations')
      return response.data
    },
  })

  // 从商品详情进入时直接读取该商品，避免等待列表分页后再预选。
  const sourceProductQuery = useQuery<ProductOption>({
    queryKey: ['validation-source-product', productFromQuery],
    queryFn: async () => {
      const response = await apiClient.get(`/products/${productFromQuery}`)
      return response.data
    },
    enabled: Boolean(productFromQuery),
  })

  const products = productsQuery.data?.items || []
  const experiments = experimentsQuery.data?.items || []
  const selectedExperiment = experiments.find(
    (experiment) => experiment.id === selectedExperimentId,
  ) || experiments[0] || null
  const activeCount = experiments.filter((experiment) =>
    experiment.status === 'planned' || experiment.status === 'running'
  ).length
  const completedCount = experiments.filter(
    (experiment) => experiment.status === 'completed',
  ).length
  const evidencePreview = evidenceLevelLabel(evidenceTarget)
  const primaryActionPreview = defaultPrimaryAction(productType)

  useEffect(() => {
    const sourceProduct = sourceProductQuery.data
    if (!productFromQuery || !sourceProduct) return
    setSelectedProductId(productFromQuery)
    setProductName(sourceProduct.title || '')
    setShowComposer(true)
  }, [productFromQuery, sourceProductQuery.data])

  useEffect(() => {
    if (experiments.length && !selectedExperimentId) {
      setSelectedExperimentId(experiments[0].id)
    }
  }, [experiments, selectedExperimentId])

  const createMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post<MarketValidationExperiment>(
        '/market-validations',
        {
          product_id: selectedProductId || null,
          product_name: productName.trim(),
          product_type: productType,
          market,
          language,
          price_amount: Number(priceAmount) || 0,
          price_currency: priceCurrency,
          target_customer: targetCustomer.trim(),
          hypothesis: hypothesis.trim(),
          evidence_target: evidenceTarget,
          primary_channel: primaryChannel,
          test_budget: Number(testBudget),
          test_budget_currency: testBudgetCurrency,
        },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      )
      return response.data
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: (experiment) => {
      setSelectedExperimentId(experiment.id)
      setShowComposer(false)
      setSuccessMessage('验证实验已保存，三个创意方向和停止条件已经生成')
      queryClient.invalidateQueries({ queryKey: ['market-validations'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, '验证实验保存失败')),
  })

  const chooseProduct = (productId: string) => {
    setSelectedProductId(productId)
    const product = products.find((item) => item.id === productId)
    if (product?.title) setProductName(product.title)
  }

  const changeProductType = (nextType: ValidationProductType) => {
    setProductType(nextType)
    setEvidenceTarget(defaultEvidenceTarget(nextType))
  }

  const closeComposer = () => {
    setShowComposer(false)
    if (productFromQuery) {
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.delete('product_id')
        return next
      }, { replace: true })
    }
  }

  const canSubmit =
    productName.trim().length > 0 &&
    targetCustomer.trim().length > 1 &&
    hypothesis.trim().length >= 5 &&
    Number(testBudget) > 0 &&
    !createMutation.isPending

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">出海验证</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            先定义什么证据值得继续投入，再用内容、投放和验证页完成一次可决策的市场实验。
          </p>
        </div>
        <Button
          className="min-h-11"
          onClick={() => {
            setShowComposer((value) => !value)
            setSuccessMessage('')
          }}
        >
          {showComposer ? <X className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
          {showComposer ? '收起' : '新建验证'}
        </Button>
      </header>

      {actionError && (
        <div className="border border-[color:rgba(217,139,112,0.35)] bg-[rgba(217,139,112,0.08)] px-3 py-2 text-sm text-[color:var(--factory-coral)]">
          {actionError}
        </div>
      )}
      {successMessage && (
        <div className="flex items-start gap-2 border border-[color:rgba(157,187,173,0.35)] bg-[rgba(157,187,173,0.08)] px-3 py-2 text-sm text-[color:var(--factory-mint)]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {successMessage}
        </div>
      )}

      <section className="grid grid-cols-3 divide-x divide-border border border-border bg-[var(--factory-panel)]">
        <div className="px-4 py-3">
          <p className="text-[11px] text-muted-foreground">验证实验</p>
          <p className="metric-number mt-1 text-xl">{experimentsQuery.data?.total || 0}</p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] text-muted-foreground">待启动或验证中</p>
          <p className="metric-number mt-1 text-xl">{activeCount}</p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] text-muted-foreground">已完成</p>
          <p className="metric-number mt-1 text-xl">{completedCount}</p>
        </div>
      </section>

      {showComposer && (
        <section className="border border-border bg-[var(--factory-panel)]">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">验证一个产品机会</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                商品类型决定默认承接动作，证据等级决定什么结果值得继续。
              </p>
            </div>
            <Badge variant="warning">{evidencePreview} · {primaryActionPreview}</Badge>
          </div>

          <div className="grid xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-5 border-b border-border p-4 xl:border-b-0 xl:border-r">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="validation-product">商品库关联，可选</Label>
                  <select
                    id="validation-product"
                    value={selectedProductId}
                    onChange={(event) => chooseProduct(event.target.value)}
                    className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                  >
                    <option value="">手工填写产品，不关联商品库</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.title || '未命名商品'}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="validation-product-name">产品名称</Label>
                  <Input
                    id="validation-product-name"
                    value={productName}
                    onChange={(event) => setProductName(event.target.value)}
                    placeholder="例如：便携式咖啡萃取器"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="validation-product-type">商品类型</Label>
                  <select
                    id="validation-product-type"
                    value={productType}
                    onChange={(event) => changeProductType(
                      event.target.value as ValidationProductType,
                    )}
                    className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                  >
                    {PRODUCT_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="validation-market">目标市场</Label>
                  <select
                    id="validation-market"
                    value={market}
                    onChange={(event) => setMarket(event.target.value)}
                    className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                  >
                    {MARKET_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="validation-language">语言</Label>
                  <select
                    id="validation-language"
                    value={language}
                    onChange={(event) => setLanguage(event.target.value)}
                    className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                  >
                    <option value="en">英语</option>
                    <option value="de">德语</option>
                    <option value="ja">日语</option>
                    <option value="fr">法语</option>
                    <option value="es">西班牙语</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="validation-price">产品价格</Label>
                  <Input
                    id="validation-price"
                    type="number"
                    min="0"
                    value={priceAmount}
                    onChange={(event) => setPriceAmount(event.target.value)}
                    placeholder="用于验证价格接受度"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="validation-price-currency">价格币种</Label>
                  <select
                    id="validation-price-currency"
                    value={priceCurrency}
                    onChange={(event) => setPriceCurrency(event.target.value)}
                    className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                  >
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                    <option value="JPY">JPY</option>
                  </select>
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="validation-customer">目标客户</Label>
                  <textarea
                    id="validation-customer"
                    value={targetCustomer}
                    onChange={(event) => setTargetCustomer(event.target.value)}
                    placeholder="描述具体人群、使用场景和当前替代方案"
                    className="min-h-24 w-full resize-y border border-input bg-background px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="validation-hypothesis">验证假设</Label>
                  <textarea
                    id="validation-hypothesis"
                    value={hypothesis}
                    onChange={(event) => setHypothesis(event.target.value)}
                    placeholder="例如：用户愿意为通勤场景中的稳定浓缩咖啡体验支付 129 美元"
                    className="min-h-24 w-full resize-y border border-input bg-background px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              <div className="border-t border-border pt-4">
                <h3 className="text-sm font-semibold">证据与执行</h3>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="validation-evidence">证据等级</Label>
                    <select
                      id="validation-evidence"
                      value={evidenceTarget}
                      onChange={(event) => setEvidenceTarget(
                        event.target.value as ValidationEvidenceTarget,
                      )}
                      className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                    >
                      {EVIDENCE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="validation-channel">首选渠道</Label>
                    <select
                      id="validation-channel"
                      value={primaryChannel}
                      onChange={(event) => setPrimaryChannel(
                        event.target.value as 'meta' | 'youtube' | 'both',
                      )}
                      className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                    >
                      <option value="both">Meta + YouTube</option>
                      <option value="meta">Meta</option>
                      <option value="youtube">YouTube</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="validation-budget">测试预算上限</Label>
                    <Input
                      id="validation-budget"
                      type="number"
                      min="1"
                      value={testBudget}
                      onChange={(event) => setTestBudget(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="validation-budget-currency">预算币种</Label>
                    <select
                      id="validation-budget-currency"
                      value={testBudgetCurrency}
                      onChange={(event) => setTestBudgetCurrency(event.target.value)}
                      className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                    >
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                      <option value="JPY">JPY</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <aside className="space-y-4 p-4">
              <div>
                <h3 className="text-sm font-semibold">本次验证约束</h3>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  先写下什么证据值得继续，避免结果出来后重新解释。
                </p>
              </div>
              <div className="space-y-3 border-y border-border py-3 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-muted-foreground">商品类型</span>
                  <span className="text-right font-medium">{productTypeLabel(productType)}</span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-muted-foreground">证据等级</span>
                  <span className="text-right font-medium">{evidencePreview}</span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-muted-foreground">承接动作</span>
                  <span className="max-w-[190px] text-right font-medium">{primaryActionPreview}</span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-muted-foreground">测试预算</span>
                  <span className="metric-number text-right font-medium">
                    {formatMoney(Number(testBudget) || 0, testBudgetCurrency)}
                  </span>
                </div>
              </div>
              <div className="space-y-2 text-[11px] leading-5 text-muted-foreground">
                <p>停止条件将在保存时生成：达到预算上限仍没有形成目标证据，就停止或调整。</p>
                <p>AI 只生成假设和创意方向，真实产品演示、价格和交付条件必须由你补充。</p>
              </div>
              <Button
                className="min-h-11 w-full"
                onClick={() => createMutation.mutate()}
                disabled={!canSubmit}
              >
                {createMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                {createMutation.isPending ? '正在生成计划' : '保存并生成验证计划'}
              </Button>
              <Button variant="ghost" className="min-h-11 w-full" onClick={closeComposer}>
                取消
              </Button>
            </aside>
          </div>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section className="min-w-0 border border-border bg-[var(--factory-panel)]">
          <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-border px-4">
            <div>
              <h2 className="text-sm font-semibold">验证实验</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">按创建时间排序</p>
            </div>
            <span className="metric-number text-xs text-muted-foreground">
              {experiments.length} 条
            </span>
          </div>

          {experimentsQuery.isLoading ? (
            <div className="grid min-h-36 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : experiments.length ? (
            <div className="divide-y divide-border">
              {experiments.map((experiment) => {
                const selected = selectedExperiment?.id === experiment.id
                return (
                  <button
                    key={experiment.id}
                    type="button"
                    onClick={() => setSelectedExperimentId(experiment.id)}
                    className={cn(
                      'grid w-full gap-3 px-4 py-3.5 text-left transition-colors md:grid-cols-[minmax(0,1fr)_150px_130px] md:items-center',
                      selected ? 'bg-secondary/55' : 'hover:bg-accent/40',
                    )}
                    aria-pressed={selected}
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium">{experiment.product_name}</span>
                        <Badge variant={experiment.status === 'completed' ? 'success' : 'outline'}>
                          {validationStatusLabel(experiment.status)}
                        </Badge>
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {productTypeLabel(experiment.product_type)} · {experiment.market} · {experiment.primary_channel === 'both' ? 'Meta + YouTube' : experiment.primary_channel}
                      </span>
                    </span>
                    <span>
                      <span className="block text-[11px] text-muted-foreground">目标证据</span>
                      <span className="mt-0.5 block text-sm">{evidenceLevelLabel(experiment.evidence_target)}</span>
                    </span>
                    <span className="text-left md:text-right">
                      <span className="block text-[11px] text-muted-foreground">预算上限</span>
                      <span className="metric-number mt-0.5 block text-sm">
                        {formatMoney(experiment.test_budget, experiment.test_budget_currency)}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="flex min-h-40 flex-col items-start justify-center gap-3 px-4">
              <FlaskConical className="h-6 w-6 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">还没有验证实验</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  新建一个实验，先写清楚什么购买证据值得继续。
                </p>
              </div>
              <Button size="sm" className="min-h-11" onClick={() => setShowComposer(true)}>
                <Plus className="mr-2 h-4 w-4" />
                新建验证
              </Button>
            </div>
          )}
        </section>

        <aside className="min-w-0 border border-border bg-[var(--factory-panel)]">
          <div className="flex min-h-[52px] items-center gap-2 border-b border-border px-4">
            <Target className="h-4 w-4 text-[color:var(--factory-accent)]" />
            <h2 className="text-sm font-semibold">验证计划</h2>
          </div>
          {selectedExperiment ? (
            <div className="space-y-4 p-4">
              <div>
                <p className="text-[11px] text-muted-foreground">当前实验</p>
                <p className="mt-1 text-sm font-medium">{selectedExperiment.product_name}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {selectedExperiment.hypothesis}
                </p>
              </div>

              <div className="border-y border-border py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">最低证据</span>
                  <span className="text-sm font-medium">{selectedExperiment.plan.evidence_level} {selectedExperiment.plan.evidence_name}</span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">承接动作</span>
                  <span className="text-right text-sm font-medium">{selectedExperiment.plan.primary_action}</span>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-medium">三个创意方向</h3>
                <div className="mt-2 space-y-2">
                  {selectedExperiment.plan.creative_angles.map((angle) => (
                    <div key={angle.id} className="border-l-2 border-[var(--factory-accent)] pl-3">
                      <p className="text-xs font-medium">{angle.name}</p>
                      <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{angle.message}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-medium">停止条件</h3>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                  {selectedExperiment.plan.stop_condition}
                </p>
              </div>

              <div className="border-t border-border pt-3">
                <p className="text-[11px] font-medium">继续条件</p>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                  {selectedExperiment.plan.decision_rules.continue}
                </p>
              </div>

              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <CircleDashed className="h-4 w-4 shrink-0" />
                投放与验证页将在后续步骤执行
                <ArrowRight className="ml-auto h-4 w-4" />
              </div>
            </div>
          ) : (
            <div className="flex min-h-40 items-center px-4 text-xs leading-5 text-muted-foreground">
              创建一个实验后，这里会展示三组创意、证据门槛和继续/调整/停止条件。
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

