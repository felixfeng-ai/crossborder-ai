/** 统一合规工作台：以当前风险结论为主角，完成检查、整改复检与人工复核。 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  canReviewComplianceReport,
  complianceSubjectLabel,
  complianceStatusLabel,
  coverageLabel,
  findingSeverityLabel,
} from '@/lib/compliance/compliance'
import { toErrorMessage } from '@/utils/errorMessage'
import { cn } from '@/utils/cn'


type SubjectType = 'listing' | 'marketing_copy' | 'manual_text'
type ReviewDecision = 'approve' | 'request_changes'

interface ComplianceFinding {
  id: string
  code: string
  category: string
  severity: string
  status: string
  title: string
  detail: string
  remediation: string
  source: string
  source_ref_id: string | null
  evidence: Record<string, unknown>
  created_at: string
}

interface PolicySource {
  id: string
  title: string
  platform: string
  market: string
  version: string
  source_url: string
}

interface ComplianceReview {
  id: string
  decision: ReviewDecision
  note: string
  reviewer_user_id: string | null
  created_at: string
}

interface ComplianceReport {
  id: string
  subject_type: SubjectType
  subject_id: string
  subject_version: number
  title: string
  status: string
  risk_level: string
  ruleset_version: string
  policy_manifest_version: string | null
  policy_sources: PolicySource[]
  coverage: Record<string, string>
  finding_count: number
  blocking_count: number
  manual_review_status: string
  manual_review_note: string | null
  reviewed_at: string | null
  is_current: boolean
  is_stale: boolean
  checked_at: string | null
  recheck_due_at: string | null
  findings?: ComplianceFinding[]
  reviews?: ComplianceReview[]
  reused?: boolean
}

interface ComplianceOverview {
  total: number
  status_counts: {
    pass: number
    needs_review: number
    blocked: number
  }
  manual_review_pending: number
  overdue: number
  highest_risk: string
}

interface ListingCandidate {
  id: string
  title: string
  platform: string
  version: number
  product_id: string
}

interface CopyCandidate {
  id: string
  title: string
  platform: string
  version: number
}

interface ComplianceCandidates {
  listings: ListingCandidate[]
  marketing_copy: CopyCandidate[]
}

const SOURCE_LABELS: Record<string, string> = {
  listing_compliance: 'Listing 规则',
  ip_risk: 'IP 初筛',
  marketing_copy: '营销文案',
  manual_text: '直接输入',
  policy_sources: '平台政策',
}

const COVERAGE_LABELS: Record<string, string> = {
  listing_text: 'Listing 文案',
  manual_text: '直接输入内容',
  ip_text: 'IP 文本',
  ip_image: '图片检查',
  marketing_copy_text: '营销文案',
  policy_reference: '政策依据',
}

function formatDateTime(value: string | null): string {
  if (!value) return '尚未记录'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '时间格式异常'
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function statusVariant(status: string): 'success' | 'warning' | 'destructive' {
  if (status === 'pass') return 'success'
  if (status === 'blocked') return 'destructive'
  return 'warning'
}

function severityVariant(severity: string): 'destructive' | 'warning' | 'outline' | 'secondary' {
  if (severity === 'high') return 'destructive'
  if (severity === 'medium') return 'warning'
  if (severity === 'low') return 'outline'
  return 'secondary'
}

function StatusIcon({ status, className }: { status: string; className?: string }) {
  if (status === 'pass') return <ShieldCheck className={className} />
  if (status === 'blocked') return <ShieldAlert className={className} />
  return <AlertTriangle className={className} />
}

export default function ComplianceWorkbenchPage() {
  const queryClient = useQueryClient()
  const searchParams = new URLSearchParams(window.location.search)
  const initialReportId = searchParams.get('report') || ''
  const requestedProductId = searchParams.get('product_id') || ''
  const requestedListingId = searchParams.get('listing') || ''
  const [selectedReportId, setSelectedReportId] = useState(initialReportId)
  const [subjectType, setSubjectType] = useState<SubjectType>('listing')
  const [targetId, setTargetId] = useState('')
  const [manualText, setManualText] = useState('')
  const [manualPlatform, setManualPlatform] = useState('amazon')
  const [reviewNote, setReviewNote] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const initialTargetAppliedRef = useRef(false)

  const overviewQuery = useQuery<ComplianceOverview>({
    queryKey: ['compliance-overview'],
    queryFn: async () => {
      const response = await apiClient.get('/compliance/overview')
      return response.data
    },
  })

  const reportsQuery = useQuery<{ total: number; items: ComplianceReport[] }>({
    queryKey: ['compliance-reports'],
    queryFn: async () => {
      const response = await apiClient.get('/compliance/reports')
      return response.data
    },
  })

  const candidatesQuery = useQuery<ComplianceCandidates>({
    queryKey: ['compliance-candidates'],
    queryFn: async () => {
      const response = await apiClient.get('/compliance/candidates')
      return response.data
    },
  })

  const detailQuery = useQuery<ComplianceReport>({
    queryKey: ['compliance-report', selectedReportId],
    queryFn: async () => {
      const response = await apiClient.get(
        `/compliance/reports/${selectedReportId}`,
      )
      return response.data
    },
    enabled: Boolean(selectedReportId),
  })

  const reports = reportsQuery.data?.items || []
  const selectedReport = detailQuery.data
  const overview = overviewQuery.data
  const candidates = candidatesQuery.data
  const targetOptions = useMemo(
    () =>
      subjectType === 'listing'
        ? candidates?.listings || []
        : subjectType === 'marketing_copy'
          ? candidates?.marketing_copy || []
          : [],
    [candidates, subjectType],
  )

  useEffect(() => {
    if (!selectedReportId && reports.length > 0) {
      setSelectedReportId(reports[0].id)
    }
  }, [reports, selectedReportId])

  useEffect(() => {
    // 从商品或 Agent 交接进入时，优先选中 URL 指定的 Listing。
    if (subjectType === 'listing' && !initialTargetAppliedRef.current) {
      const directListing =
        requestedListingId &&
        targetOptions.some((item) => item.id === requestedListingId)
          ? requestedListingId
          : ''
      const productListing =
        !directListing && requestedProductId
          ? targetOptions.find(
              (item) =>
                'product_id' in item &&
                item.product_id === requestedProductId,
            )?.id
          : ''
      const preferredTarget = directListing || productListing
      if (preferredTarget) {
        setTargetId(preferredTarget)
        initialTargetAppliedRef.current = true
        return
      }
    }
    if (!targetOptions.some((item) => item.id === targetId)) {
      setTargetId(targetOptions[0]?.id || '')
    }
  }, [
    requestedListingId,
    requestedProductId,
    subjectType,
    targetId,
    targetOptions,
  ])

  const selectReport = (reportId: string) => {
    setSelectedReportId(reportId)
    setReviewNote('')
    setActionError('')
    setActionMessage('')
  }

  const invalidateCompliance = () => {
    queryClient.invalidateQueries({ queryKey: ['compliance-overview'] })
    queryClient.invalidateQueries({ queryKey: ['compliance-reports'] })
    queryClient.invalidateQueries({ queryKey: ['compliance-report'] })
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const payload =
        subjectType === 'manual_text'
          ? {
              subject_type: 'manual_text',
              content: manualText.trim(),
              platform: manualPlatform,
            }
          : {
              subject_type: subjectType,
              subject_id: targetId,
            }
      const response = await apiClient.post('/compliance/reports', payload)
      return response.data as ComplianceReport
    },
    onMutate: () => {
      setActionError('')
      setActionMessage('')
    },
    onSuccess: (report) => {
      setSelectedReportId(report.id)
      setActionMessage(
        subjectType === 'manual_text'
          ? report.reused
            ? '输入内容与规则没有变化，已复用当前合规报告。'
            : '已完成输入内容的统一合规检查。'
          : report.reused
            ? '当前内容与此前一致，已复用最新合规报告。'
            : '已完成统一合规检查。',
      )
      invalidateCompliance()
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '合规检查失败，请稍后重试')),
  })

  const recheckMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post(
        `/compliance/reports/${selectedReportId}/recheck`,
      )
      return response.data as ComplianceReport
    },
    onMutate: () => {
      setActionError('')
      setActionMessage('')
    },
    onSuccess: (report) => {
      setSelectedReportId(report.id)
      setActionMessage(
        report.reused
          ? '内容和规则未变化，检查时间与下次复检时间已更新。'
          : '复检完成，已生成新的当前合规快照。',
      )
      invalidateCompliance()
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '复检失败，请稍后重试')),
  })

  const reviewMutation = useMutation({
    mutationFn: async (decision: ReviewDecision) => {
      const response = await apiClient.post(
        `/compliance/reports/${selectedReportId}/review`,
        { decision, note: reviewNote.trim() },
      )
      return response.data as ComplianceReport
    },
    onMutate: () => {
      setActionError('')
      setActionMessage('')
    },
    onSuccess: (report) => {
      setActionMessage(
        report.manual_review_status === 'approved'
          ? '人工复核已确认通过，复核依据已写入报告。'
          : '已要求整改，系统风险结论保持不变。',
      )
      setReviewNote('')
      invalidateCompliance()
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '人工复核保存失败')),
  })

  const statusCounts = overview?.status_counts
  const busy =
    createMutation.isPending ||
    recheckMutation.isPending ||
    reviewMutation.isPending
  const canCreate =
    subjectType === 'manual_text'
      ? manualText.trim().length > 0 && manualText.length <= 20000
      : Boolean(targetId)
  const reviewable = Boolean(
    selectedReport &&
      canReviewComplianceReport(selectedReport) &&
      selectedReport.is_current,
  )

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="page-title">合规工作台</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            检查当前 Listing、营销文案，或直接粘贴一段内容，先处理会阻断发布的风险。
          </p>
        </div>
        {selectedReport && (
          <Button
            className="min-h-11"
            variant="outline"
            onClick={() => recheckMutation.mutate()}
            disabled={busy}
          >
            <RefreshCw
              className={cn(
                'mr-2 h-4 w-4',
                recheckMutation.isPending && 'animate-spin',
              )}
            />
            {recheckMutation.isPending ? '正在复检' : '立即复检'}
          </Button>
        )}
      </header>

      {actionError && (
        <div
          role="alert"
          className="border border-[color:rgba(217,139,112,0.35)] bg-[rgba(217,139,112,0.08)] px-4 py-3 text-sm leading-6 text-[color:var(--factory-coral)]"
        >
          {actionError}
        </div>
      )}
      {actionMessage && (
        <div className="flex items-start gap-2 border border-[color:rgba(157,187,173,0.35)] bg-[rgba(157,187,173,0.08)] px-4 py-3 text-sm leading-6 text-[var(--factory-mint)]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {actionMessage}
        </div>
      )}

      <section className="grid grid-cols-2 divide-x divide-y divide-border border border-border bg-[var(--factory-panel)] lg:grid-cols-4 lg:divide-y-0">
        {[
          ['待处理', (statusCounts?.needs_review || 0) + (statusCounts?.blocked || 0)],
          ['已通过', statusCounts?.pass || 0],
          ['待人工复核', overview?.manual_review_pending || 0],
          ['需要复检', overview?.overdue || 0],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 px-4 py-3">
            <p className="text-[11px] text-muted-foreground">{label}</p>
            <p className="metric-number mt-1 text-xl font-medium">{value}</p>
          </div>
        ))}
      </section>

      <section className="border border-border bg-[var(--factory-panel)]">
        <div className="space-y-4 p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
            <div className="shrink-0">
              <p className="mb-2 text-xs font-medium text-muted-foreground">检查对象</p>
              <div className="grid grid-cols-3 gap-1 border border-border bg-background p-1 sm:w-[330px]">
                {[
                  ['listing', 'Listing'],
                  ['marketing_copy', '营销文案'],
                  ['manual_text', '直接输入'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={subjectType === value}
                    onClick={() => {
                      setSubjectType(value as SubjectType)
                      setActionError('')
                      setActionMessage('')
                    }}
                    className={cn(
                      'min-h-11 rounded px-3 text-sm transition-colors',
                      subjectType === value
                        ? 'bg-secondary font-medium text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {subjectType === 'manual_text' ? (
              <div className="w-full xl:w-[200px]">
                <label
                  htmlFor="compliance-platform"
                  className="mb-2 block text-xs font-medium text-muted-foreground"
                >
                  适用平台
                </label>
                <select
                  id="compliance-platform"
                  value={manualPlatform}
                  onChange={(event) => setManualPlatform(event.target.value)}
                  className="h-11 w-full border border-border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="amazon">Amazon</option>
                  <option value="tiktok_shop">TikTok Shop</option>
                  <option value="shopify">Shopify</option>
                  <option value="general">通用规则</option>
                </select>
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="compliance-target"
                  className="mb-2 block text-xs font-medium text-muted-foreground"
                >
                  选择当前版本
                </label>
                <select
                  id="compliance-target"
                  value={targetId}
                  onChange={(event) => setTargetId(event.target.value)}
                  className="h-11 w-full border border-border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  disabled={candidatesQuery.isLoading || targetOptions.length === 0}
                >
                  {targetOptions.length === 0 ? (
                    <option value="">当前没有可检查对象</option>
                  ) : (
                    targetOptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.platform.toUpperCase()} · v{item.version} · {item.title}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {subjectType !== 'manual_text' && (
              <Button
                className="min-h-11 xl:min-w-[132px]"
                onClick={() => createMutation.mutate()}
                disabled={busy || !canCreate}
              >
                {createMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="mr-2 h-4 w-4" />
                )}
                {createMutation.isPending ? '正在检查' : '开始检查'}
              </Button>
            )}
          </div>

          {subjectType === 'manual_text' && (
            <div className="border-t border-border pt-4">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="compliance-manual-content"
                  className="text-xs font-medium text-muted-foreground"
                >
                  待检查内容
                </label>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {manualText.length.toLocaleString('zh-CN')} / 20,000
                </span>
              </div>
              <textarea
                id="compliance-manual-content"
                value={manualText}
                maxLength={20000}
                onChange={(event) => setManualText(event.target.value)}
                placeholder="粘贴商品标题、五点描述、商品说明或营销文案..."
                className="mt-2 min-h-[112px] w-full resize-y border border-border bg-background px-3 py-2.5 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-2xl text-xs leading-5 text-muted-foreground">
                  检查极限词、品牌词、授权与认证声明，并匹配所选平台的政策依据。
                </p>
                <Button
                  className="min-h-11 w-full sm:w-auto sm:min-w-[144px]"
                  onClick={() => createMutation.mutate()}
                  disabled={busy || !canCreate}
                >
                  {createMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="mr-2 h-4 w-4" />
                  )}
                  {createMutation.isPending ? '正在检查' : '检查输入内容'}
                </Button>
              </div>
            </div>
          )}
        </div>
        {candidatesQuery.isError && subjectType !== 'manual_text' && (
          <p className="border-t border-border px-4 py-2 text-xs text-[color:var(--factory-coral)]">
            可检查对象读取失败，请刷新后重试。
          </p>
        )}
      </section>

      <div className="grid min-w-0 gap-5 xl:grid-cols-[350px_minmax(0,1fr)]">
        <section className="min-w-0 border border-border bg-[var(--factory-panel)]">
          <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-border px-4">
            <div>
              <h2 className="text-sm font-semibold">当前报告</h2>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {reports.length} 个对象的最新结论
              </p>
            </div>
            {reportsQuery.isLoading && (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            )}
          </div>

          {reportsQuery.isError ? (
            <div className="px-4 py-8 text-sm text-muted-foreground">
              报告列表读取失败，请稍后重试。
            </div>
          ) : !reportsQuery.isLoading && reports.length === 0 ? (
            <div className="px-4 py-10 text-sm leading-6 text-muted-foreground">
              还没有合规报告。选择已有对象，或直接粘贴内容开始第一次检查。
            </div>
          ) : (
            <div className="divide-y divide-border">
              {reports.map((report) => (
                <button
                  key={report.id}
                  type="button"
                  aria-current={selectedReportId === report.id}
                  onClick={() => selectReport(report.id)}
                  className={cn(
                    'flex min-h-[78px] w-full items-start gap-3 px-4 py-3 text-left transition-colors',
                    selectedReportId === report.id
                      ? 'bg-secondary'
                      : 'hover:bg-accent',
                  )}
                >
                  <StatusIcon
                    status={report.status}
                    className={cn(
                      'mt-0.5 h-4 w-4 shrink-0',
                      report.status === 'pass'
                        ? 'text-[var(--factory-mint)]'
                        : report.status === 'blocked'
                          ? 'text-[var(--factory-coral)]'
                          : 'text-[var(--factory-accent)]',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium">
                        {report.title}
                      </span>
                      {report.is_stale && (
                        <Badge variant="warning">需复检</Badge>
                      )}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                      <span>{complianceSubjectLabel(report.subject_type)}</span>
                      <span>v{report.subject_version}</span>
                      <span>{report.finding_count} 项发现</span>
                    </span>
                    <span className="mt-1 block text-[11px] text-muted-foreground">
                      {complianceStatusLabel(report.status)} · {formatDateTime(report.checked_at)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="min-w-0 border border-border bg-[var(--factory-panel)]">
          {!selectedReportId ? (
            <div className="grid min-h-[430px] place-items-center px-6 text-center">
              <div className="max-w-sm">
                <ShieldCheck className="mx-auto h-7 w-7 text-muted-foreground" />
                <p className="mt-3 text-sm font-medium">选择一份报告查看依据</p>
                <p className="mt-1 text-xs leading-6 text-muted-foreground">
                  工作台会展示系统结论、风险发现、平台政策来源和下次复检时间。
                </p>
              </div>
            </div>
          ) : detailQuery.isLoading ? (
            <div className="grid min-h-[430px] place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : detailQuery.isError || !selectedReport ? (
            <div className="grid min-h-[430px] place-items-center px-6 text-center">
              <div>
                <XCircle className="mx-auto h-6 w-6 text-[color:var(--factory-coral)]" />
                <p className="mt-3 text-sm font-medium">报告读取失败</p>
                <Button
                  className="mt-4 min-h-11"
                  variant="outline"
                  onClick={() => detailQuery.refetch()}
                >
                  重试
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="border-b border-border px-4 py-5 lg:px-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <StatusIcon
                      status={selectedReport.status}
                      className={cn(
                        'mt-0.5 h-6 w-6 shrink-0',
                        selectedReport.status === 'pass'
                          ? 'text-[var(--factory-mint)]'
                          : selectedReport.status === 'blocked'
                            ? 'text-[var(--factory-coral)]'
                            : 'text-[var(--factory-accent)]',
                      )}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="break-words text-lg font-semibold leading-7">
                          {selectedReport.title}
                        </h2>
                        <Badge variant={statusVariant(selectedReport.status)}>
                          {complianceStatusLabel(selectedReport.status)}
                        </Badge>
                        {selectedReport.is_stale && (
                          <Badge variant="warning">需要复检</Badge>
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>{complianceSubjectLabel(selectedReport.subject_type)}</span>
                        <span>当前版本 v{selectedReport.subject_version}</span>
                        <span>规则版本 {selectedReport.ruleset_version}</span>
                        <span>检查于 {formatDateTime(selectedReport.checked_at)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {selectedReport.status === 'blocked' && (
                <div className="flex items-start gap-2 border-b border-border bg-[rgba(217,139,112,0.06)] px-4 py-3 text-sm leading-6 text-[color:var(--factory-coral)] lg:px-5">
                  <ShieldAlert className="mt-1 h-4 w-4 shrink-0" />
                  当前版本存在硬阻断，需要先修改文案、补充凭证或处理授权风险，再点击“立即复检”。
                </div>
              )}
              {selectedReport.manual_review_status === 'approved' && (
                <div className="flex items-start gap-2 border-b border-border bg-[rgba(157,187,173,0.06)] px-4 py-3 text-sm leading-6 text-[var(--factory-mint)] lg:px-5">
                  <CheckCircle2 className="mt-1 h-4 w-4 shrink-0" />
                  人工复核已确认，复核原因和当时的证据快照已留痕。
                </div>
              )}

              <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_280px] lg:divide-x lg:divide-border">
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 lg:px-5">
                    <div>
                      <h3 className="text-sm font-semibold">风险发现</h3>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {selectedReport.finding_count} 项发现，{selectedReport.blocking_count} 项硬阻断
                      </p>
                    </div>
                  </div>

                  {selectedReport.findings?.length ? (
                    <div className="divide-y divide-border">
                      {selectedReport.findings.map((finding) => (
                        <article key={finding.id} className="px-4 py-4 lg:px-5">
                          <div className="flex min-w-0 items-start gap-3">
                            {finding.severity === 'high' ? (
                              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--factory-coral)]" />
                            ) : finding.severity === 'medium' ? (
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--factory-accent)]" />
                            ) : (
                              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="break-words text-sm font-semibold">
                                  {finding.title}
                                </h4>
                                <Badge variant={severityVariant(finding.severity)}>
                                  {findingSeverityLabel(finding.severity)}风险
                                </Badge>
                                <Badge variant="outline">
                                  {SOURCE_LABELS[finding.source] || '合规规则'}
                                </Badge>
                              </div>
                              <p className="mt-2 break-words text-xs leading-6 text-muted-foreground">
                                {finding.detail}
                              </p>
                              <p className="mt-2 break-words text-sm leading-6">
                                {finding.remediation}
                              </p>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="px-4 py-8 lg:px-5">
                      <CheckCircle2 className="h-5 w-5 text-[var(--factory-mint)]" />
                      <p className="mt-2 text-sm font-medium">没有需要处理的风险</p>
                      <p className="mt-1 text-xs leading-6 text-muted-foreground">
                        当前规则与已检查范围内未发现阻断项；未检查范围会在右侧如实标注。
                      </p>
                    </div>
                  )}

                  {reviewable && (
                    <div className="border-t border-border bg-background/30 px-4 py-4 lg:px-5">
                      <div className="flex items-start gap-2">
                        <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--factory-accent)]" />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-semibold">人工复核</h3>
                          <p className="mt-1 text-xs leading-6 text-muted-foreground">
                            请填写核对凭证、授权链或整改安排。确认后报告会记录复核人和证据快照；要求整改不会覆盖系统风险结论。
                          </p>
                        </div>
                      </div>
                      <label
                        htmlFor="compliance-review-note"
                        className="mt-4 block text-xs font-medium"
                      >
                        复核说明
                      </label>
                      <textarea
                        id="compliance-review-note"
                        value={reviewNote}
                        onChange={(event) => setReviewNote(event.target.value)}
                        placeholder="例如：已核对 CE 证书编号、发证机构和有效期。"
                        className="mt-2 min-h-24 w-full resize-y border border-border bg-background px-3 py-2.5 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <Button
                          className="min-h-11 sm:flex-1"
                          onClick={() => reviewMutation.mutate('approve')}
                          disabled={busy || reviewNote.trim().length < 4}
                        >
                          <Check className="mr-2 h-4 w-4" />
                          确认通过
                        </Button>
                        <Button
                          className="min-h-11 sm:flex-1"
                          variant="outline"
                          onClick={() =>
                            reviewMutation.mutate('request_changes')
                          }
                          disabled={busy || reviewNote.trim().length < 4}
                        >
                          <RefreshCw className="mr-2 h-4 w-4" />
                          要求整改
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                <aside className="min-w-0 border-t border-border lg:border-t-0">
                  <div className="border-b border-border px-4 py-3">
                    <h3 className="text-sm font-semibold">检查覆盖</h3>
                  </div>
                  <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-1">
                    {Object.entries(selectedReport.coverage).map(([key, value]) => (
                      <div
                        key={key}
                        className="flex min-h-12 items-center justify-between gap-3 bg-[var(--factory-panel)] px-4 py-2.5"
                      >
                        <span className="text-xs text-muted-foreground">
                          {COVERAGE_LABELS[key] || key}
                        </span>
                        <span
                          className={cn(
                            'text-xs font-medium',
                            value === 'checked'
                              ? 'text-[var(--factory-mint)]'
                              : value === 'failed'
                                ? 'text-[color:var(--factory-coral)]'
                                : value === 'matched'
                                  ? 'text-[var(--factory-mint)]'
                                  : 'text-[var(--factory-accent)]',
                          )}
                        >
                          {value === 'matched'
                            ? '已匹配'
                            : value === 'not_found'
                              ? '未匹配'
                              : coverageLabel(value)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="border-y border-border px-4 py-3">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-muted-foreground" />
                      <h3 className="text-sm font-semibold">平台政策依据</h3>
                    </div>
                    <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                      清单版本 {selectedReport.policy_manifest_version || '未记录'}
                    </p>
                  </div>
                  {selectedReport.policy_sources.length ? (
                    <div className="divide-y divide-border">
                      {selectedReport.policy_sources.map((source) => (
                        <a
                          key={source.id}
                          href={source.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="block px-4 py-3 outline-none transition-colors hover:bg-accent focus-visible:bg-accent"
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="min-w-0 break-words text-xs font-medium leading-5">
                              {source.title}
                            </span>
                            <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          </span>
                          <span className="mt-1 block text-[11px] text-muted-foreground">
                            {source.platform} · {source.market} · {source.version}
                          </span>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="px-4 py-4 text-xs leading-6 text-muted-foreground">
                      当前平台没有已匹配的政策来源，规则检查仍按确定性词库执行。
                    </p>
                  )}

                  <div className="border-t border-border px-4 py-3">
                    <div className="flex items-center gap-2">
                      {selectedReport.subject_type === 'marketing_copy' ? (
                        <Megaphone className="h-4 w-4 text-muted-foreground" />
                      ) : (
                        <FileText className="h-4 w-4 text-muted-foreground" />
                      )}
                      <h3 className="text-sm font-semibold">复检安排</h3>
                    </div>
                    <p className="mt-2 text-xs leading-6 text-muted-foreground">
                      下次复检：{formatDateTime(selectedReport.recheck_due_at)}
                    </p>
                    <p className="mt-1 text-xs leading-6 text-muted-foreground">
                      内容或规则版本变化后，旧报告会自动标记为历史快照。
                    </p>
                  </div>

                  {selectedReport.reviews?.length ? (
                    <div className="border-t border-border px-4 py-3">
                      <h3 className="text-sm font-semibold">复核记录</h3>
                      <div className="mt-2 space-y-3">
                        {selectedReport.reviews.map((review) => (
                          <div key={review.id} className="border-l border-border pl-3">
                            <p className="text-xs font-medium">
                              {review.decision === 'approve'
                                ? '确认通过'
                                : '要求整改'}
                            </p>
                            <p className="mt-1 break-words text-[11px] leading-5 text-muted-foreground">
                              {review.note}
                            </p>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              {formatDateTime(review.created_at)}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </aside>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
