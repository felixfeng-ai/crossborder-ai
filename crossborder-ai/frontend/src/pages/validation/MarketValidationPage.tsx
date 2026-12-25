/** 出海机会验证：定义证据门槛、生成验证计划并查看历史实验。 */
import {
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  ExternalLink,
  FileCheck2,
  FlaskConical,
  Globe2,
  Loader2,
  Lock,
  Megaphone,
  Pencil,
  Plus,
  Save,
  Target,
  Upload,
  X,
} from 'lucide-react'
import apiClient from '@/api/client'
import { AssistantMark } from '@/components/brand/AssistantMark'
import { DecisionEvidencePanel } from '@/components/decision/DecisionEvidencePanel'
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
import { adLaunchStatusLabel } from '@/lib/advertising/launch'
import { cn } from '@/utils/cn'
import { useAgentSidecarStore } from '@/stores/agentSidecarStore'
import { toast } from '@/stores/toastStore'
import {
  buildDefaultLandingPagePayload,
  buildValidationWorkflowSteps,
  defaultManualEventType,
  MANUAL_EVIDENCE_OPTIONS,
  nextValidationWorkflowAction,
  resolveLandingDisplayCopy,
  validationConfigLocked,
  validationDecisionLabel,
  validationEventLabel,
  type ValidationWorkflowStep,
} from '@/lib/validation/validationWorkspace'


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
  campaign_id?: string | null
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
  updated_at?: string
}

interface ValidationLandingPageData {
  id: string
  public_id: string
  public_path: string
  title: string
  headline: string
  description: string
  cta_label: string
  cta_type: string
  hero_image_url: string | null
  privacy_note: string
  status: 'draft' | 'published'
  published_at: string | null
  created_at: string
  updated_at: string
}

interface ValidationEvidenceEvent {
  id: string
  event_type: string
  level: string
  source: string
  occurred_at: string
  value_amount: number
  currency: string | null
  cost_amount: number
  cost_currency: string | null
  verification_status: string
  proof_url: string | null
  note: string | null
  has_contact: boolean
}

interface ValidationEvidenceSummary {
  total_events: number
  qualified_events: number
  unverified_events: number
  by_type: Record<string, number>
  by_level: Record<string, number>
  highest_level: string
  target_level: string
  target_met: boolean
  target_count: number
  required_count: number
  budget_limit: number
  budget_spent: number
  budget_remaining: number
  budget_currency: string
  exhausted: boolean
}

interface ValidationDecisionSnapshot {
  id: string
  decision: string
  rationale: string
  summary: ValidationEvidenceSummary
  rules_version: string
  created_at: string
}

interface ValidationDeliverySummary {
  linked_draft_count: number
  active_draft_count: number
  paused_ready_count: number
  committed_budget: number
  provider_spend: number
  impressions: number
  clicks: number
  remaining_budget: number
  budget_currency: string
  landing_page_published: boolean
  drafts: Array<{
    id: string
    channel: string
    status: string
    provider_status: string | null
    total_budget: number
    currency: string
  }>
}

interface MarketValidationDetail extends MarketValidationExperiment {
  product_image_url?: string | null
  landing_page?: ValidationLandingPageData | null
  delivery?: ValidationDeliverySummary
  evidence_summary?: ValidationEvidenceSummary
  latest_decision?: ValidationDecisionSnapshot | null
}

interface ValidationEvidenceList {
  total: number
  items: ValidationEvidenceEvent[]
  summary: ValidationEvidenceSummary
}

interface LandingDraft {
  title: string
  headline: string
  description: string
  cta_label: string
  privacy_note: string
  hero_image_url: string
}

interface LandingPayload {
  title: string
  headline: string
  description: string
  cta_label: string
  cta_type: string
  privacy_note: string
  hero_image_url: string | null
  content: Record<string, string>
}

interface ExperimentEditDraft {
  product_name: string
  market: string
  language: string
  target_customer: string
  hypothesis: string
  evidence_target: ValidationEvidenceTarget
  primary_channel: 'meta' | 'youtube' | 'both'
  test_budget: string
  test_budget_currency: string
}

function editDraftFromExperiment(
  experiment: MarketValidationExperiment,
): ExperimentEditDraft {
  // 把服务端实验转为可编辑草稿，避免直接修改查询缓存。
  return {
    product_name: experiment.product_name,
    market: experiment.market,
    language: experiment.language,
    target_customer: experiment.target_customer,
    hypothesis: experiment.hypothesis,
    evidence_target: experiment.evidence_target,
    primary_channel: experiment.primary_channel,
    test_budget: String(experiment.test_budget),
    test_budget_currency: experiment.test_budget_currency,
  }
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

const EVIDENCE_LEVEL_KEYS = ['E0', 'E1', 'E2', 'E3', 'E4'] as const
const VERIFICATION_LABELS: Record<string, string> = {
  recorded: '平台记录',
  documented: '已附凭证',
  unverified: '待核实',
}

function ExperimentEditDialog({
  open,
  onOpenChange,
  draft,
  onDraftChange,
  onSave,
  saving,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  draft: ExperimentEditDraft
  onDraftChange: Dispatch<SetStateAction<ExperimentEditDraft>>
  onSave: () => void
  saving: boolean
}) {
  // 配置编辑使用独立弹窗，避免拉长右侧计划栏后留下大片空白。
  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onOpenChange, open])

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full justify-between"
        onClick={() => onOpenChange(true)}
      >
        <span className="flex items-center gap-2">
          <Pencil className="h-3.5 w-3.5 text-[var(--factory-accent)]" />
          调整实验配置
        </span>
        <ChevronDown className="h-4 w-4 text-muted-foreground" />
      </Button>
      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onOpenChange(false)
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="validation-edit-title"
            className="max-h-[calc(100dvh-32px)] w-full max-w-[720px] overflow-y-auto border border-[var(--factory-line-strong)] bg-[var(--factory-panel)] shadow-2xl outline-none"
            onMouseDown={(event) => event.stopPropagation()}
          >
          <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
            <div>
              <h2 id="validation-edit-title" className="text-base font-semibold">
                调整实验配置
              </h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                保存后会同步重算三组创意方向、停止条件和预算门槛。
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11 shrink-0"
              aria-label="关闭实验配置"
              autoFocus
              onClick={() => onOpenChange(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="grid gap-4 p-5 sm:p-6 md:grid-cols-2">
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="edit-validation-product-name">产品名称</Label>
              <Input
                id="edit-validation-product-name"
                value={draft.product_name}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    product_name: event.target.value,
                  }))
                }
                className="h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-validation-market">目标市场</Label>
              <select
                id="edit-validation-market"
                value={draft.market}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    market: event.target.value,
                  }))
                }
                className="min-h-11 w-full border border-input bg-background px-3 text-sm"
              >
                {MARKET_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-validation-language">语言</Label>
              <select
                id="edit-validation-language"
                value={draft.language}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    language: event.target.value,
                  }))
                }
                className="min-h-11 w-full border border-input bg-background px-3 text-sm"
              >
                <option value="en">英语</option>
                <option value="de">德语</option>
                <option value="ja">日语</option>
                <option value="fr">法语</option>
                <option value="es">西班牙语</option>
              </select>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="edit-validation-customer">目标客户</Label>
              <textarea
                id="edit-validation-customer"
                value={draft.target_customer}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    target_customer: event.target.value,
                  }))
                }
                rows={2}
                className="min-h-20 w-full resize-y border border-input bg-background px-3 py-2 text-sm leading-6"
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="edit-validation-hypothesis">验证假设</Label>
              <textarea
                id="edit-validation-hypothesis"
                value={draft.hypothesis}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    hypothesis: event.target.value,
                  }))
                }
                rows={3}
                className="min-h-24 w-full resize-y border border-input bg-background px-3 py-2 text-sm leading-6"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-validation-evidence">目标证据</Label>
              <select
                id="edit-validation-evidence"
                value={draft.evidence_target}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    evidence_target: event.target
                      .value as ValidationEvidenceTarget,
                  }))
                }
                className="min-h-11 w-full border border-input bg-background px-3 text-sm"
              >
                {EVIDENCE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-validation-channel">首选渠道</Label>
              <select
                id="edit-validation-channel"
                value={draft.primary_channel}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    primary_channel: event.target.value as
                      | 'meta'
                      | 'youtube'
                      | 'both',
                  }))
                }
                className="min-h-11 w-full border border-input bg-background px-3 text-sm"
              >
                <option value="both">Meta + YouTube</option>
                <option value="meta">Meta</option>
                <option value="youtube">YouTube</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-validation-budget">测试预算</Label>
              <Input
                id="edit-validation-budget"
                type="number"
                min="1"
                value={draft.test_budget}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    test_budget: event.target.value,
                  }))
                }
                className="h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-validation-currency">币种</Label>
              <select
                id="edit-validation-currency"
                value={draft.test_budget_currency}
                onChange={(event) =>
                  onDraftChange((current) => ({
                    ...current,
                    test_budget_currency: event.target.value,
                  }))
                }
                className="min-h-11 w-full border border-input bg-background px-3 text-sm"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="JPY">JPY</option>
              </select>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={saving}
              onClick={onSave}
            >
              {saving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              {saving ? '正在更新' : '保存实验配置'}
            </Button>
          </div>
          </section>
        </div>
      )}
    </>
  )
}


function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount)
}

function defaultLandingDraft(experiment: MarketValidationDetail): LandingDraft {
  const defaults = buildDefaultLandingPagePayload(experiment)
  return {
    title: defaults.title,
    headline: defaults.headline,
    description: defaults.description,
    cta_label: defaults.cta_label,
    privacy_note: defaults.privacy_note,
    hero_image_url: defaults.hero_image_url,
  }
}

function landingDraftFromPage(
  experiment: MarketValidationDetail,
  page: ValidationLandingPageData,
): LandingDraft {
  const fallback = defaultLandingDraft(experiment)
  const display = resolveLandingDisplayCopy({
    language: experiment.language,
    market: experiment.market,
    productName: experiment.product_name,
    title: page.title || fallback.title,
    headline: page.headline || fallback.headline,
    description: page.description || fallback.description,
  })
  return {
    title: display.title || fallback.title,
    headline: display.headline || fallback.headline,
    description: display.description || fallback.description,
    cta_label: page.cta_label || fallback.cta_label,
    privacy_note: page.privacy_note || fallback.privacy_note,
    hero_image_url: page.hero_image_url || '',
  }
}

function landingPayloadFromDraft(
  experiment: MarketValidationDetail,
  draft: LandingDraft,
): LandingPayload {
  const heroImageUrl = draft.hero_image_url.trim()
  return {
    title: draft.title.trim(),
    headline: draft.headline.trim(),
    description: draft.description.trim(),
    cta_label: draft.cta_label.trim(),
    cta_type: experiment.evidence_target,
    privacy_note: draft.privacy_note.trim(),
    hero_image_url: heroImageUrl || null,
    content: {
      product_name: experiment.product_name,
      market: experiment.market,
      evidence_target: experiment.evidence_target,
      language: experiment.language,
      hero_image_url: heroImageUrl || '',
    },
  }
}

function ValidationWorkflowRail({
  steps,
  nextAction,
  onOpenAgent,
}: {
  steps: ValidationWorkflowStep[]
  nextAction: { label: string; target: string }
  onOpenAgent: () => void
}) {
  const goTo = (target: string) => {
    document
      .getElementById(target)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <section className="scroll-mt-24 border border-border bg-[var(--factory-panel)] p-4 sm:p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-sm font-semibold">验证工作流</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            按顺序完成页面、证据和决策，每一步都保留可复核记录。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={onOpenAgent}
          >
            <AssistantMark className="mr-2 h-4 w-4" />
            问 AI
          </Button>
          <Button
            type="button"
            className="min-h-11 shrink-0"
            onClick={() => goTo(nextAction.target)}
          >
            下一步：{nextAction.label}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {steps.map((step, index) => (
          <button
            key={step.id}
            type="button"
            onClick={() => goTo(step.id)}
            className={cn(
              'flex min-h-11 items-start gap-3 border px-3 py-3 text-left transition-colors',
              step.state === 'current'
                ? 'border-[var(--factory-accent)] bg-[color:color-mix(in_srgb,var(--factory-accent)_7%,transparent)]'
                : 'border-border bg-background hover:border-[var(--factory-line-strong)]',
            )}
          >
            {step.state === 'done' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--factory-mint)]" />
            ) : (
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center font-mono text-[11px] text-muted-foreground">
                {index + 1}
              </span>
            )}
            <span className="min-w-0">
              <span className="block text-xs font-medium">{step.label}</span>
              <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                {step.detail}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}


export default function MarketValidationPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const openAgentSidecar = useAgentSidecarStore((state) => state.open)
  const [searchParams, setSearchParams] = useSearchParams()
  const productFromQuery = searchParams.get('product_id') || ''
  const experimentFromQuery = searchParams.get('experiment_id') || ''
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
  const [manualEventType, setManualEventType] = useState('refundable_reservation')
  const [manualValueAmount, setManualValueAmount] = useState('')
  const [manualCurrency, setManualCurrency] = useState('USD')
  const [manualCostAmount, setManualCostAmount] = useState('')
  const [manualProofUrl, setManualProofUrl] = useState('')
  const [manualNote, setManualNote] = useState('')
  const [landingDraft, setLandingDraft] = useState<LandingDraft>({
    title: '',
    headline: '',
    description: '',
    cta_label: '',
    privacy_note: '',
    hero_image_url: '',
  })
  const [editDraft, setEditDraft] = useState<ExperimentEditDraft>({
    product_name: '',
    market: 'US',
    language: 'en',
    target_customer: '',
    hypothesis: '',
    evidence_target: 'refundable_reservation',
    primary_channel: 'both',
    test_budget: '1200',
    test_budget_currency: 'USD',
  })
  const [editOpen, setEditOpen] = useState(false)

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
  const detailQuery = useQuery<MarketValidationDetail>({
    queryKey: ['market-validation-detail', selectedExperiment?.id],
    queryFn: async () => {
      const response = await apiClient.get(
        `/market-validations/${selectedExperimentId}`,
      )
      return response.data
    },
    enabled: Boolean(selectedExperimentId),
  })
  const evidenceQuery = useQuery<ValidationEvidenceList>({
    queryKey: ['market-validation-evidence', selectedExperiment?.id],
    queryFn: async () => {
      const response = await apiClient.get(
        `/market-validations/${selectedExperimentId}/evidence`,
      )
      return response.data
    },
    enabled: Boolean(selectedExperimentId),
  })
  const experimentDetail = detailQuery.data
  const evidenceItems = evidenceQuery.data?.items || []
  const evidenceSummary =
    evidenceQuery.data?.summary || experimentDetail?.evidence_summary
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
    if (!experiments.length) return
    if (
      experimentFromQuery &&
      experiments.some((experiment) => experiment.id === experimentFromQuery)
    ) {
      setSelectedExperimentId(experimentFromQuery)
      return
    }
    if (!selectedExperimentId) setSelectedExperimentId(experiments[0].id)
  }, [experimentFromQuery, experiments, selectedExperimentId])

  useEffect(() => {
    if (!selectedExperiment) return
    setManualEventType(
      defaultManualEventType(selectedExperiment.evidence_target),
    )
    setManualCurrency(selectedExperiment.test_budget_currency)
  }, [selectedExperiment?.id])

  useEffect(() => {
    if (!experimentDetail) return
    setLandingDraft(
      experimentDetail.landing_page
        ? landingDraftFromPage(experimentDetail, experimentDetail.landing_page)
        : defaultLandingDraft(experimentDetail),
    )
  }, [experimentDetail?.id, experimentDetail?.landing_page?.updated_at])

  useEffect(() => {
    if (!experimentDetail) return
    setEditDraft(editDraftFromExperiment(experimentDetail))
  }, [experimentDetail?.id, experimentDetail?.updated_at])

  const invalidateSelected = async (experimentId: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['market-validations'] }),
      queryClient.invalidateQueries({
        queryKey: ['market-validation-detail', experimentId],
      }),
      queryClient.invalidateQueries({
        queryKey: ['market-validation-evidence', experimentId],
      }),
    ])
  }

  const copyPublicLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast({
        key: 'validation-public-link',
        variant: 'success',
        title: '公开链接已复制',
        description: '可以直接发送给访客或放入广告落地页。',
      })
    } catch {
      toast({
        key: 'validation-public-link',
        variant: 'error',
        title: '链接复制失败',
        description: '请打开公开链接后从浏览器地址栏复制。',
      })
    }
  }

  const notifyLandingPublished = (page: ValidationLandingPageData) => {
    const baseUrl =
      typeof window === 'undefined' ? '' : window.location.origin
    const publicPath = page.public_path.startsWith('/')
      ? page.public_path
      : `/${page.public_path}`
    const absoluteUrl = `${baseUrl}${publicPath}`
    toast({
      key: 'validation-landing-status',
      variant: 'success',
      title: '验证页已发布',
      description:
        '公开链接现在可以发送给访客，浏览、点击和留资会自动进入证据回收。',
      action: absoluteUrl
        ? {
            label: '复制公开链接',
            onClick: () => {
              void copyPublicLink(absoluteUrl)
            },
          }
        : undefined,
    })
  }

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
      queryClient.invalidateQueries({
        queryKey: ['market-validation-detail', experiment.id],
      })
    },
    onError: (error) => setActionError(toErrorMessage(error, '验证实验保存失败')),
  })

  const editMutation = useMutation({
    mutationFn: async (input: {
      experimentId: string
      payload: Record<string, unknown>
    }) => {
      const response = await apiClient.patch(
        `/market-validations/${input.experimentId}`,
        input.payload,
      )
      return response.data as MarketValidationDetail
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: async (detail, input) => {
      setSuccessMessage('实验配置已更新，验证计划已同步重新生成')
      setEditOpen(false)
      await invalidateSelected(input.experimentId)
      return detail
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '实验配置更新失败')),
  })

  const campaignMutation = useMutation({
    mutationFn: async (experimentId: string) => {
      const response = await apiClient.post(
        `/market-validations/${experimentId}/campaign`,
      )
      return response.data as {
        id: string
        title: string
        status: string
      }
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: async (campaign, experimentId) => {
      setSuccessMessage(`已关联营销活动「${campaign.title}」`)
      await invalidateSelected(experimentId)
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '营销活动关联失败')),
  })

  const landingMutation = useMutation({
    mutationFn: async (input: {
      experimentId: string
      payload: LandingPayload
    }) => {
      const response = await apiClient.put(
        `/market-validations/${input.experimentId}/landing-page`,
        input.payload,
      )
      return response.data as ValidationLandingPageData
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: async (page, input) => {
      setSuccessMessage(
        page.status === 'published'
          ? '验证页内容已更新，公开链接保持可用'
          : '验证页已生成，可以继续发布并开始回收证据',
      )
      await invalidateSelected(input.experimentId)
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '验证页生成失败')),
  })

  const publishMutation = useMutation({
    mutationFn: async ({
      experimentId,
      action,
    }: {
      experimentId: string
      action: 'publish' | 'unpublish'
    }) => {
      const response =
        action === 'publish'
          ? await apiClient.post(
              `/market-validations/${experimentId}/landing-page/publish`,
            )
          : await apiClient.post(
              `/market-validations/${experimentId}/landing-page/unpublish`,
            )
      return response.data as ValidationLandingPageData
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: async (page, input) => {
      setSuccessMessage(
        input.action === 'publish'
          ? '验证页已发布，可以发送公开链接开始验证'
          : '验证页已下架，已有证据和计划都保留',
      )
      if (input.action === 'publish') {
        notifyLandingPublished(page)
      } else {
        toast({
          key: 'validation-landing-status',
          variant: 'success',
          title: '验证页已下架',
          description: '已有证据和计划均已保留，公开链接暂时无法访问。',
        })
      }
    },
    onError: (error, input) => {
      const isPublish = input.action === 'publish'
      const message = toErrorMessage(
        error,
        isPublish
          ? '验证页发布失败，请稍后重试'
          : '验证页下架失败，请稍后重试',
      )
      setActionError(message)
      toast({
        key: 'validation-landing-status',
        variant: 'error',
        title: isPublish ? '验证页发布失败' : '验证页下架失败',
        description: message,
        duration: 8000,
      })
    },
    onSettled: async (_data, error, input) => {
      if (!input?.experimentId) return
      await invalidateSelected(input.experimentId)
      if (input.action !== 'publish' || !error) return
      // 响应超时或 5xx 不代表服务端一定没写入；回读后以真实状态修正提示。
      const refreshed = queryClient.getQueryData<MarketValidationDetail>([
        'market-validation-detail',
        input.experimentId,
      ])
      if (refreshed?.landing_page?.status === 'published') {
        setActionError('')
        setSuccessMessage('验证页已发布，可以发送公开链接开始验证')
        notifyLandingPublished(refreshed.landing_page)
      }
    },
  })

  const evidenceMutation = useMutation({
    mutationFn: async (experimentId: string) => {
      const response = await apiClient.post(
        `/market-validations/${experimentId}/evidence`,
        {
          event_type: manualEventType,
          value_amount: manualValueAmount
            ? Number(manualValueAmount)
            : null,
          currency: manualValueAmount ? manualCurrency : null,
          cost_amount: manualCostAmount ? Number(manualCostAmount) : null,
          cost_currency: manualCostAmount ? manualCurrency : null,
          proof_url: manualProofUrl.trim() || null,
          note: manualNote.trim() || null,
        },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      )
      return response.data as ValidationEvidenceEvent
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: async (event, experimentId) => {
      setSuccessMessage(
        event.verification_status === 'documented'
          ? '证据已补录并附有凭证，会计入合格证据'
          : '证据已补录，但缺少凭证，暂不计入合格证据',
      )
      setManualValueAmount('')
      setManualCostAmount('')
      setManualProofUrl('')
      setManualNote('')
      await invalidateSelected(experimentId)
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '证据补录失败')),
  })

  const decisionMutation = useMutation({
    mutationFn: async (experimentId: string) => {
      const response = await apiClient.post(
        `/market-validations/${experimentId}/decisions`,
      )
      return response.data as ValidationDecisionSnapshot
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: async (decision, experimentId) => {
      setSuccessMessage(
        `已生成决策快照：${validationDecisionLabel(decision.decision)}`,
      )
      await invalidateSelected(experimentId)
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '决策快照生成失败')),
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
  const landingPage = experimentDetail?.landing_page || null
  const landingDisplay = landingPage
    ? resolveLandingDisplayCopy({
        language: selectedExperiment?.language || 'en',
        market: selectedExperiment?.market || 'US',
        productName: selectedExperiment?.product_name || '',
        title: landingPage.title,
        headline: landingPage.headline,
        description: landingPage.description,
      })
    : null
  const latestDecision = experimentDetail?.latest_decision || null
  const deliverySummary = experimentDetail?.delivery || null
  const publicUrl = landingPage
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}${landingPage.public_path}`
    : ''
  const workflowInput = selectedExperiment
    ? {
        experiment_id: selectedExperiment.id,
        product_name: selectedExperiment.product_name,
        status: selectedExperiment.status,
        landing_page: landingPage,
        campaign_id: selectedExperiment.campaign_id,
        evidence_summary: evidenceSummary,
        latest_decision: latestDecision,
      }
    : null
  const workflowSteps = workflowInput
    ? buildValidationWorkflowSteps(workflowInput)
    : []
  const nextWorkflowAction = workflowInput
    ? nextValidationWorkflowAction(workflowInput)
    : { label: '定义实验', target: 'validation-overview' }

  const generateLandingPage = (experiment: MarketValidationDetail) => {
    const payload = buildDefaultLandingPagePayload(experiment)
    setLandingDraft(defaultLandingDraft(experiment))
    landingMutation.mutate({
      experimentId: experiment.id,
      payload,
    })
  }

  const applySuggestedLandingDraft = (experiment: MarketValidationDetail) => {
    setLandingDraft(defaultLandingDraft(experiment))
    setSuccessMessage('已恢复建议文案，点击“保存页面内容”后才会生效')
  }

  const saveLandingDraft = (experiment: MarketValidationDetail) => {
    if (
      !landingDraft.title.trim() ||
      !landingDraft.headline.trim() ||
      landingDraft.description.trim().length < 5 ||
      !landingDraft.cta_label.trim()
    ) {
      setActionError('请补全页面标题、主标题、说明和 CTA 后再保存')
      return
    }
    setActionError('')
    landingMutation.mutate({
      experimentId: experiment.id,
      payload: landingPayloadFromDraft(experiment, landingDraft),
    })
  }

  const saveExperimentDraft = (experiment: MarketValidationExperiment) => {
    if (
      !editDraft.product_name.trim() ||
      editDraft.hypothesis.trim().length < 5 ||
      editDraft.target_customer.trim().length < 2 ||
      Number(editDraft.test_budget) <= 0
    ) {
      setActionError('请补全产品名称、目标客户、验证假设和有效预算后再保存')
      return
    }
    setActionError('')
    editMutation.mutate({
      experimentId: experiment.id,
      payload: {
        product_name: editDraft.product_name.trim(),
        market: editDraft.market,
        language: editDraft.language,
        target_customer: editDraft.target_customer.trim(),
        hypothesis: editDraft.hypothesis.trim(),
        evidence_target: editDraft.evidence_target,
        primary_channel: editDraft.primary_channel,
        test_budget: Number(editDraft.test_budget),
        test_budget_currency: editDraft.test_budget_currency,
      },
    })
  }

  const openValidationAgent = (experiment: MarketValidationExperiment) => {
    const prompt = [
      `请为出海验证“${experiment.product_name}”准备营销创意。`,
      `核心假设：${experiment.hypothesis}`,
      `目标市场：${experiment.market}；首选渠道：${experiment.primary_channel}。`,
    ].join('')
    const params = new URLSearchParams({ prompt })
    if (experiment.campaign_id) params.set('campaign_id', experiment.campaign_id)
    navigate(`/app/marketing-agent?${params.toString()}`)
  }

  const openValidationVideo = (experiment: MarketValidationExperiment) => {
    const params = new URLSearchParams({
      tab: 'marketing',
      validation_experiment_id: experiment.id,
    })
    if (experiment.campaign_id) params.set('campaign_id', experiment.campaign_id)
    navigate(`/app/videos?${params.toString()}`)
  }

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

      {selectedExperiment && workflowSteps.length > 0 && (
        <ValidationWorkflowRail
          steps={workflowSteps}
          nextAction={nextWorkflowAction}
          onOpenAgent={openAgentSidecar}
        />
      )}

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

      <div
        id="validation-overview"
        className="scroll-mt-24 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px]"
      >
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

              {validationConfigLocked(selectedExperiment.status) ? (
                <div className="flex items-start gap-2 border border-border bg-background px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--factory-accent)]" />
                  实验已启动，目标证据和预算已锁定，避免回收过程中改变判断标准。
                </div>
              ) : (
                <ExperimentEditDialog
                  open={editOpen}
                  onOpenChange={setEditOpen}
                  draft={editDraft}
                  onDraftChange={setEditDraft}
                  onSave={() => saveExperimentDraft(selectedExperiment)}
                  saving={editMutation.isPending}
                />
              )}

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

            </div>
          ) : (
            <div className="flex min-h-40 items-center px-4 text-xs leading-5 text-muted-foreground">
              创建一个实验后，这里会展示三组创意、证据门槛和继续/调整/停止条件。
            </div>
          )}
        </aside>
      </div>

      {selectedExperiment && (
        <section className="grid items-start gap-5 xl:grid-cols-2">
          <article
            id="validation-landing"
            className="scroll-mt-24 min-w-0 border border-border bg-[var(--factory-panel)]"
          >
            <header className="flex min-h-[56px] items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="flex min-w-0 items-start gap-2.5">
                <Globe2 className="h-4 w-4 text-[color:var(--factory-accent)]" />
                <div>
                  <h2 className="text-sm font-semibold">公开验证页</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    按目标语言展示客户文案与主图
                  </p>
                </div>
              </div>
              {landingPage && (
                <Badge
                  variant={landingPage.status === 'published' ? 'success' : 'outline'}
                  className="shrink-0"
                >
                  {landingPage.status === 'published' ? '已发布' : '草稿'}
                </Badge>
              )}
            </header>
            <div className="space-y-5 p-5 sm:p-6">
              {detailQuery.isLoading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在读取验证页状态
                </div>
              ) : landingPage ? (
                <>
                  <div lang={selectedExperiment.language} className="space-y-3">
                    <p className="text-xs font-medium text-muted-foreground">
                      {landingDisplay?.title || landingPage.title}
                    </p>
                    <p className="font-latin text-xl font-semibold leading-7">
                      {landingDisplay?.headline || landingPage.headline}
                    </p>
                    <p className="font-latin text-sm leading-6 text-muted-foreground">
                      {landingDisplay?.description || landingPage.description}
                    </p>
                  </div>
                  <div className="space-y-2 border-y border-border py-3 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">主 CTA</span>
                      <span className="font-medium">{landingPage.cta_label}</span>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-muted-foreground">公开链接</span>
                      {landingPage.status === 'published' ? (
                        <a
                          href={landingPage.public_path}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-w-0 items-center gap-1 text-right font-medium text-[var(--factory-accent)] hover:underline"
                        >
                          <span className="truncate">{publicUrl}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-right text-muted-foreground">
                          发布后可访问
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {landingPage.status === 'published' ? (
                      <Button
                        variant="outline"
                        className="min-h-11"
                        disabled={publishMutation.isPending}
                        onClick={() =>
                          publishMutation.mutate({
                            experimentId: selectedExperiment.id,
                            action: 'unpublish',
                          })
                        }
                      >
                        {publishMutation.isPending ? '处理中' : '下架验证页'}
                      </Button>
                    ) : (
                      <Button
                        className="min-h-11"
                        disabled={publishMutation.isPending}
                        onClick={() =>
                          publishMutation.mutate({
                            experimentId: selectedExperiment.id,
                            action: 'publish',
                          })
                        }
                      >
                        {publishMutation.isPending ? '发布中' : '发布验证页'}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      className="min-h-11"
                      disabled={!experimentDetail || landingMutation.isPending}
                      onClick={() => {
                        if (experimentDetail) {
                          applySuggestedLandingDraft(experimentDetail)
                        }
                      }}
                    >
                      恢复建议文案
                    </Button>
                  </div>
                  {experimentDetail && (
                    <details className="border-t border-border pt-4">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-xs font-medium">
                        编辑客户可见内容
                        <ChevronDown className="h-4 w-4 text-muted-foreground" />
                      </summary>
                      <div className="mt-4 space-y-4 border-t border-border pt-4">
                        <div className="space-y-1.5">
                          <Label htmlFor="landing-title">页面名称</Label>
                          <Input
                            id="landing-title"
                            value={landingDraft.title}
                            onChange={(event) =>
                              setLandingDraft((current) => ({
                                ...current,
                                title: event.target.value,
                              }))
                            }
                            className="h-11 rounded-md bg-background"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="landing-headline">客户主标题</Label>
                          <textarea
                            id="landing-headline"
                            value={landingDraft.headline}
                            onChange={(event) =>
                              setLandingDraft((current) => ({
                                ...current,
                                headline: event.target.value,
                              }))
                            }
                            rows={2}
                            className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-6 outline-none focus-visible:border-[var(--factory-accent)] focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="landing-description">客户说明</Label>
                          <textarea
                            id="landing-description"
                            value={landingDraft.description}
                            onChange={(event) =>
                              setLandingDraft((current) => ({
                                ...current,
                                description: event.target.value,
                              }))
                            }
                            rows={3}
                            className="min-h-24 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-6 outline-none focus-visible:border-[var(--factory-accent)] focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor="landing-cta">CTA 文案</Label>
                            <Input
                              id="landing-cta"
                              value={landingDraft.cta_label}
                              onChange={(event) =>
                                setLandingDraft((current) => ({
                                  ...current,
                                  cta_label: event.target.value,
                                }))
                              }
                              className="h-11 rounded-md bg-background"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="landing-hero">产品主图地址</Label>
                            <Input
                              id="landing-hero"
                              value={landingDraft.hero_image_url}
                              onChange={(event) =>
                                setLandingDraft((current) => ({
                                  ...current,
                                  hero_image_url: event.target.value,
                                }))
                              }
                              placeholder="https://..."
                              className="h-11 rounded-md bg-background"
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="landing-privacy">隐私提示</Label>
                          <textarea
                            id="landing-privacy"
                            value={landingDraft.privacy_note}
                            onChange={(event) =>
                              setLandingDraft((current) => ({
                                ...current,
                                privacy_note: event.target.value,
                              }))
                            }
                            rows={2}
                            className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-6 outline-none focus-visible:border-[var(--factory-accent)] focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                        <Button
                          size="sm"
                          className="min-h-11"
                          disabled={landingMutation.isPending}
                          onClick={() =>
                            saveLandingDraft(experimentDetail)
                          }
                        >
                          {landingMutation.isPending ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : (
                            <Save className="mr-2 h-4 w-4" />
                          )}
                          {landingMutation.isPending ? '正在保存' : '保存页面内容'}
                        </Button>
                        <p className="text-[11px] leading-5 text-muted-foreground">
                          工作区内部假设和证据门槛不会默认展示给外部访客。
                        </p>
                      </div>
                    </details>
                  )}
                </>
              ) : (
                <>
                  <p className="text-xs leading-5 text-muted-foreground">
                    系统会按目标语言生成面向访客的页面，不直接展示内部假设。发布后会获得独立公开链接。
                  </p>
                  <Button
                    className="min-h-11"
                    disabled={!experimentDetail || landingMutation.isPending}
                    onClick={() =>
                      experimentDetail && generateLandingPage(experimentDetail)
                    }
                  >
                    {landingMutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Globe2 className="mr-2 h-4 w-4" />
                    )}
                    {landingMutation.isPending ? '正在生成' : '生成验证页'}
                  </Button>
                </>
              )}
            </div>
          </article>

          <article
            id="validation-delivery"
            className="scroll-mt-24 min-w-0 border border-border bg-[var(--factory-panel)]"
          >
            <header className="flex min-h-[56px] items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="flex min-w-0 items-start gap-2.5">
                <Megaphone className="h-4 w-4 text-[color:var(--factory-accent)]" />
                <div>
                  <h2 className="text-sm font-semibold">投放准备</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    沿用同一活动事实，连接创意、视频与广告草稿
                  </p>
                </div>
              </div>
              <Badge
                variant={selectedExperiment.campaign_id ? 'success' : 'outline'}
                className="shrink-0"
              >
                {selectedExperiment.campaign_id ? '已关联' : '待准备'}
              </Badge>
            </header>
            <div className="space-y-5 p-5 sm:p-6">
              {selectedExperiment.campaign_id ? (
                <>
                  <div className="grid gap-3 border border-border bg-background p-4 text-xs sm:grid-cols-3">
                    <div>
                      <p className="text-muted-foreground">关联活动</p>
                      <p className="mt-1 truncate font-mono">
                        {selectedExperiment.campaign_id.slice(0, 8)}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">目标市场</p>
                      <p className="mt-1 font-medium">{selectedExperiment.market}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">首选渠道</p>
                      <p className="mt-1 font-medium">
                        {selectedExperiment.primary_channel === 'both'
                          ? 'Meta + YouTube'
                          : selectedExperiment.primary_channel}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 divide-x divide-border border-y border-border py-3 text-xs">
                    <div className="pr-3">
                      <p className="text-muted-foreground">投放草稿</p>
                      <p className="metric-number mt-1 text-base">
                        {deliverySummary?.linked_draft_count ?? 0}
                      </p>
                    </div>
                    <div className="px-3">
                      <p className="text-muted-foreground">平台消耗</p>
                      <p className="metric-number mt-1 text-base">
                        {formatMoney(
                          deliverySummary?.provider_spend ?? 0,
                          deliverySummary?.budget_currency ||
                            selectedExperiment.test_budget_currency,
                        )}
                      </p>
                    </div>
                    <div className="pl-3">
                      <p className="text-muted-foreground">剩余预算</p>
                      <p className="metric-number mt-1 text-base">
                        {formatMoney(
                          deliverySummary?.remaining_budget ??
                            selectedExperiment.test_budget,
                          deliverySummary?.budget_currency ||
                            selectedExperiment.test_budget_currency,
                        )}
                      </p>
                    </div>
                  </div>
                  {!!deliverySummary?.drafts.length && (
                    <div className="divide-y divide-border border-y border-border">
                      {deliverySummary.drafts.slice(0, 3).map((draft) => (
                        <div
                          key={draft.id}
                          className="flex items-center justify-between gap-3 py-2.5 text-xs"
                        >
                          <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">
                            {draft.id.slice(0, 8)}
                          </span>
                          <Badge variant="outline">
                            {adLaunchStatusLabel(draft.status)}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      className="min-h-11"
                      onClick={() => openValidationVideo(selectedExperiment)}
                    >
                      <Clapperboard className="mr-2 h-4 w-4" />
                      生成验证视频
                    </Button>
                    {!!deliverySummary?.linked_draft_count && (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        onClick={() =>
                          navigate(
                            `/app/advertising?validation_experiment_id=${selectedExperiment.id}`,
                          )
                        }
                      >
                        查看投放草稿
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-h-11"
                      onClick={() => openValidationAgent(selectedExperiment)}
                    >
                      进入营销 Agent
                      <ArrowRight className="ml-2 h-4 w-4" />
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm leading-6 text-muted-foreground">
                    为当前验证实验建立唯一营销活动。重复操作会返回同一个活动，不会生成重复草稿。
                  </p>
                  <div className="grid gap-3 border-y border-border py-4 text-xs sm:grid-cols-2">
                    <div>
                      <p className="text-muted-foreground">验证页状态</p>
                      <p className="mt-1 font-medium">
                        {landingPage?.status === 'published'
                          ? '已发布'
                          : landingPage
                            ? '草稿'
                            : '未生成'}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">预算承诺</p>
                      <p className="mt-1 font-medium">
                        {formatMoney(
                          selectedExperiment.test_budget,
                          selectedExperiment.test_budget_currency,
                        )}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    className="min-h-11"
                    disabled={campaignMutation.isPending}
                    onClick={() =>
                      campaignMutation.mutate(selectedExperiment.id)
                    }
                  >
                    {campaignMutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Megaphone className="mr-2 h-4 w-4" />
                    )}
                    {campaignMutation.isPending
                      ? '正在准备活动'
                      : '准备营销活动'}
                  </Button>
                </>
              )}
            </div>
          </article>

          <article
            id="validation-evidence"
            className="scroll-mt-24 min-w-0 border border-border bg-[var(--factory-panel)]"
          >
            <header className="flex min-h-[56px] items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="flex min-w-0 items-start gap-2.5">
                <BarChart3 className="h-4 w-4 text-[color:var(--factory-accent)]" />
                <div>
                  <h2 className="text-sm font-semibold">证据回收</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    自动记录 E0-E2，支持人工补录
                  </p>
                </div>
              </div>
              <Badge
                variant={evidenceSummary?.target_met ? 'success' : 'outline'}
                className="shrink-0"
              >
                {evidenceSummary?.target_met ? '目标证据已达成' : '证据待补全'}
              </Badge>
            </header>
            <div className="space-y-5 p-5 sm:p-6">
              <div className="grid grid-cols-5 divide-x divide-border border border-border">
                {EVIDENCE_LEVEL_KEYS.map((level) => (
                  <div key={level} className="px-2 py-3 text-center">
                    <p className="font-latin text-xs text-muted-foreground">{level}</p>
                    <p className="metric-number mt-1 text-base">
                      {evidenceSummary?.by_level?.[level] ?? 0}
                    </p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-muted-foreground">
                <span>总事件 {evidenceSummary?.total_events ?? 0}</span>
                <span>合格 {evidenceSummary?.qualified_events ?? 0}</span>
                <span>待核实 {evidenceSummary?.unverified_events ?? 0}</span>
                <span>
                  已用预算{" "}
                  {formatMoney(
                    evidenceSummary?.budget_spent ?? 0,
                    evidenceSummary?.budget_currency ||
                      selectedExperiment.test_budget_currency,
                  )}
                </span>
              </div>

              <div className="space-y-2 border-t border-border pt-4">
                <h3 className="text-xs font-medium">补录外部证据</h3>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1.5 md:col-span-2">
                    <Label htmlFor="manual-evidence-type">证据类型</Label>
                    <select
                      id="manual-evidence-type"
                      value={manualEventType}
                      onChange={(event) => setManualEventType(event.target.value)}
                      className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                    >
                      {MANUAL_EVIDENCE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="manual-evidence-value">证据金额，可选</Label>
                    <Input
                      id="manual-evidence-value"
                      type="number"
                      min="0"
                      value={manualValueAmount}
                      onChange={(event) => setManualValueAmount(event.target.value)}
                      placeholder="例如：129"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="manual-evidence-cost">已用预算，可选</Label>
                    <Input
                      id="manual-evidence-cost"
                      type="number"
                      min="0"
                      value={manualCostAmount}
                      onChange={(event) => setManualCostAmount(event.target.value)}
                      placeholder="例如：180"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="manual-evidence-currency">币种</Label>
                    <select
                      id="manual-evidence-currency"
                      value={manualCurrency}
                      onChange={(event) => setManualCurrency(event.target.value)}
                      className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                    >
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                      <option value="JPY">JPY</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="manual-evidence-proof">凭证链接</Label>
                    <Input
                      id="manual-evidence-proof"
                      value={manualProofUrl}
                      onChange={(event) => setManualProofUrl(event.target.value)}
                      placeholder="https://..."
                    />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label htmlFor="manual-evidence-note">补充说明</Label>
                    <textarea
                      id="manual-evidence-note"
                      value={manualNote}
                      onChange={(event) => setManualNote(event.target.value)}
                      rows={2}
                      placeholder="说明证据来源和当前状态"
                      className="min-h-20 w-full resize-y border border-input bg-background px-3 py-2 text-sm leading-6 outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>
                <Button
                  size="sm"
                  className="min-h-11"
                  disabled={evidenceMutation.isPending}
                  onClick={() => evidenceMutation.mutate(selectedExperiment.id)}
                >
                  {evidenceMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="mr-2 h-4 w-4" />
                  )}
                  {evidenceMutation.isPending ? '正在保存' : '补录为证据事件'}
                </Button>
                <p className="text-[11px] leading-5 text-muted-foreground">
                  没有凭证的事件会保留为“待核实”，不会计入目标证据。
                </p>
              </div>

              <div className="border-t border-border pt-4">
                <h3 className="text-xs font-medium">最近证据</h3>
                {evidenceItems.length ? (
                  <div className="mt-2 divide-y divide-border">
                    {evidenceItems.slice(0, 8).map((event) => (
                      <div
                        key={event.id}
                        className="grid gap-1.5 py-2.5 text-xs sm:grid-cols-[minmax(0,1fr)_auto]"
                      >
                        <div className="min-w-0">
                          <p className="font-medium">{validationEventLabel(event.event_type)}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {event.source === 'landing_page'
                              ? '公开验证页'
                              : '人工补录'}
                            {event.note ? ` · ${event.note}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 sm:flex-col sm:items-end">
                          <Badge variant={event.verification_status === 'unverified' ? 'warning' : 'outline'}>
                            {VERIFICATION_LABELS[event.verification_status] ||
                              event.verification_status}
                          </Badge>
                          {event.proof_url && (
                            <a
                              href={event.proof_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-[var(--factory-accent)] hover:underline"
                            >
                              查看凭证
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    暂无证据事件。发布验证页后，访客的浏览和点击会自动进入这里。
                  </p>
                )}
              </div>
            </div>
          </article>

          <article
            id="validation-decision"
            className="scroll-mt-24 min-w-0 border border-border bg-[var(--factory-panel)] xl:col-span-2"
          >
            <header className="flex min-h-[56px] flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="flex min-w-0 items-start gap-2.5">
                <FileCheck2 className="h-4 w-4 text-[color:var(--factory-accent)]" />
                <div>
                  <h2 className="text-sm font-semibold">决策快照</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    根据证据与预算生成可审计结论
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                className="min-h-11"
                disabled={decisionMutation.isPending}
                onClick={() => decisionMutation.mutate(selectedExperiment.id)}
              >
                {decisionMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                {decisionMutation.isPending
                  ? '计算中'
                  : latestDecision
                    ? '重新生成决策快照'
                    : '生成决策快照'}
              </Button>
            </header>
            <div className="p-5 sm:p-6">
              {latestDecision ? (
                <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
                  <div className="border border-border bg-background p-4">
                    <p className="text-[11px] text-muted-foreground">当前建议</p>
                    <p className="mt-2 text-2xl font-semibold">
                      {validationDecisionLabel(latestDecision.decision)}
                    </p>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      规则版本 {latestDecision.rules_version}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm leading-6">{latestDecision.rationale}</p>
                    <div className="mt-4 grid gap-2 border-t border-border pt-3 text-xs sm:grid-cols-3">
                      <div>
                        <p className="text-muted-foreground">最高合格证据</p>
                        <p className="mt-1 font-medium">
                          {latestDecision.summary.highest_level}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">目标证据</p>
                        <p className="mt-1 font-medium">
                          {latestDecision.summary.target_level} ·{" "}
                          {latestDecision.summary.target_count}/
                          {latestDecision.summary.required_count}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">剩余测试预算</p>
                        <p className="mt-1 font-medium">
                          {formatMoney(
                            latestDecision.summary.budget_remaining,
                            latestDecision.summary.budget_currency,
                          )}
                        </p>
                      </div>
                    </div>
                    <DecisionEvidencePanel
                      compact
                      className="mt-4"
                      title="验证决策依据"
                      updatedAt={latestDecision.created_at}
                      sources={[
                        {
                          label: '验证证据事件',
                          origin: 'mixed',
                          detail: `总事件 ${evidenceSummary?.total_events ?? 0} · 合格 ${evidenceSummary?.qualified_events ?? 0}`,
                        },
                        {
                          label: '目标证据与预算',
                          origin: 'user',
                          detail: `目标 ${latestDecision.summary.target_level} · 剩余预算 ${formatMoney(latestDecision.summary.budget_remaining, latestDecision.summary.budget_currency)}`,
                        },
                        {
                          label: '规则决策快照',
                          origin: 'derived',
                          detail: `规则版本 ${latestDecision.rules_version}`,
                        },
                      ]}
                      assumptions={[
                        '结论基于实验启动时锁定的目标证据、预算和停止条件生成。',
                        '已有证据不会自动变成继续投入，修改判断标准后需要重新生成快照。',
                      ]}
                      costNote="生成快照不会自动继续投放"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-xs leading-5 text-muted-foreground">
                  尚未生成决策快照。已有证据不会自动变成“继续投入”，需要点击生成并保存一次可复核结论。
                </p>
              )}
            </div>
          </article>
        </section>
      )}
    </div>
  )
}

