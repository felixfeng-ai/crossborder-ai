import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  FileSearch,
  RefreshCw,
  ScrollText,
} from 'lucide-react'

import apiClient from '@/api/client'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminPanel,
  AdminStatusPill,
  formatNumber,
} from './AdminPrimitives'

type AnomalyFinding = {
  code: string
  label: string
  message: string
}

type QuoteAuditItem = {
  id: string
  user_id: string
  user_email: string
  workspace_id: string
  capability: string
  target_id: string
  status: string
  charge_mode: string
  refund_policy: string
  total_credits: number
  available_credits: number
  sufficient_credits: boolean
  actual_deducted_credits: number
  refunded_credits: number
  net_charged_credits: number
  reference_type: string | null
  reference_id: string | null
  target_status: string | null
  ledger_count: number
  anomalies: AnomalyFinding[]
  created_at: string | null
  expires_at: string | null
  confirmed_at: string | null
  consumed_at: string | null
  cancelled_at: string | null
}

type UnlinkedDeduction = {
  id: string
  user_id: string
  user_email: string
  workspace_id: string | null
  feature: string
  reference_type: string | null
  reference_id: string | null
  deducted_credits: number
  balance_after: number
  description: string
  created_at: string | null
  refunded: boolean
  refunded_credits: number
  refund_transaction_id: string | null
  refunded_at: string | null
}

type QuoteAuditList = {
  range_days: number
  generated_at: string
  summary: {
    total: number
    awaiting_confirmation: number
    confirmed: number
    consumed: number
    expired: number
    cancelled: number
    quoted_credits: number
    deducted_credits: number
    refunded_credits: number
    net_credits: number
    anomaly_quote_count: number
    anomaly_finding_count: number
  }
  anomaly_summary: Record<string, number>
  anomaly_labels: Record<string, string>
  capabilities: string[]
  items: QuoteAuditItem[]
  total_filtered: number
  unlinked_summary: {
    count: number
    deducted_credits: number
    refunded_count: number
    unrefunded_count: number
    refunded_credits: number
  }
  unlinked_deductions: UnlinkedDeduction[]
}

type QuoteAuditDetail = {
  quote: {
    id: string
    capability: string
    target_id: string
    status: string
    title: string
    summary: string
    charge_mode_label: string
    refund_policy_label: string
    created_at: string | null
    expires_at: string | null
    confirmed_at: string | null
    consumed_at: string | null
    cancelled_at: string | null
    snapshot: Record<string, unknown>
    parameters: Record<string, unknown>
  }
  audit: QuoteAuditItem
  references: Array<Record<string, unknown>>
  transactions: Array<{
    id: string
    delta: number
    balance_after: number
    feature: string
    reference_type: string | null
    reference_id: string | null
    description: string
    created_at: string | null
  }>
}

const STATUS_LABELS: Record<string, string> = {
  awaiting_confirmation: '待确认',
  confirmed: '已确认',
  consumed: '已消费',
  expired: '已过期',
  cancelled: '已取消',
  superseded: '价格已变更',
}

const DEFAULT_ANOMALY_LABELS: Record<string, string> = {
  consumed_without_reference: '已消费但无任务引用',
  confirmed_not_consumed: '确认后未消费且已过期',
  charge_exceeds_quote: '实际扣除超过报价',
  settlement_mismatch: '结算金额与报价不一致',
  failed_without_refund: '失败后未足额退还',
  refund_exceeds_charge: '退款超过实际扣除',
}

function statusTone(status: string) {
  if (status === 'consumed') return 'good' as const
  if (status === 'confirmed') return 'warning' as const
  if (status === 'expired' || status === 'superseded') return 'danger' as const
  return 'neutral' as const
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value.slice(0, 19)
  return parsed.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function signedCredits(value: number): string {
  if (value > 0) return `+${formatNumber(value)}`
  return formatNumber(value)
}

function SummaryMetric({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'good' | 'warning' | 'danger'
}) {
  const toneClass = {
    default: 'text-foreground',
    good: 'text-[var(--factory-mint)]',
    warning: 'text-[var(--factory-accent)]',
    danger: 'text-[var(--factory-coral)]',
  }[tone]
  return (
    <section className="border border-border bg-[var(--factory-panel)] px-4 py-3.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={`metric-number mt-2 text-2xl font-semibold ${toneClass}`}>
        {value}
      </p>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </section>
  )
}

function AnomalyBadge({ finding }: { finding: AnomalyFinding }) {
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 border border-[color-mix(in_srgb,var(--factory-coral)_35%,transparent)] bg-[color-mix(in_srgb,var(--factory-coral)_10%,transparent)] px-1.5 py-0.5 text-[11px] text-[var(--factory-coral)]"
      title={finding.message}
    >
      <AlertTriangle className="h-3 w-3 shrink-0" />
      <span className="truncate">{finding.label}</span>
    </span>
  )
}

export default function AdminExecutionQuotesPage() {
  const queryClient = useQueryClient()
  const [days, setDays] = useState(30)
  const [status, setStatus] = useState('')
  const [capability, setCapability] = useState('')
  const [anomaly, setAnomaly] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [refundTarget, setRefundTarget] = useState<UnlinkedDeduction | null>(
    null,
  )

  const query = useQuery<QuoteAuditList>({
    queryKey: [
      'admin-execution-quotes',
      days,
      status,
      capability,
      anomaly,
    ],
    queryFn: async () => {
      const response = await apiClient.get<QuoteAuditList>(
        '/admin/execution-quotes',
        {
          params: {
            days,
            limit: 150,
            ...(status ? { status } : {}),
            ...(capability ? { capability } : {}),
            ...(anomaly ? { anomaly } : {}),
          },
        },
      )
      return response.data
    },
  })

  const detailQuery = useQuery<QuoteAuditDetail>({
    queryKey: ['admin-execution-quote-detail', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => {
      const response = await apiClient.get<QuoteAuditDetail>(
        `/admin/execution-quotes/${selectedId}`,
      )
      return response.data
    },
  })

  const refundMutation = useMutation({
    mutationFn: async (target: UnlinkedDeduction) => {
      const response = await apiClient.post(
        (
          '/admin/execution-quotes/unlinked-transactions/' +
          `${target.id}/refund`
        ),
        { note: '管理员确认历史无报价扣款补偿' },
      )
      return response.data
    },
    onSuccess: () => {
      setRefundTarget(null)
      void queryClient.invalidateQueries({
        queryKey: ['admin-execution-quotes'],
      })
      void queryClient.invalidateQueries({ queryKey: ['admin-audits'] })
    },
  })

  if (query.isLoading) return <AdminLoading label="正在核对报价与积分流水" />
  if (query.isError || !query.data) {
    return <AdminError onRetry={() => void query.refetch()} />
  }

  const data = query.data
  const anomalyLabels = {
    ...DEFAULT_ANOMALY_LABELS,
    ...data.anomaly_labels,
  }
  const anomalyItems = data.items.filter((item) => item.anomalies.length > 0)
  const selectedItem = data.items.find((item) => item.id === selectedId)
  const detail = detailQuery.data
  const hasFilters = Boolean(status || capability || anomaly || days !== 30)

  const resetFilters = () => {
    setDays(30)
    setStatus('')
    setCapability('')
    setAnomaly('')
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="报价审计与对账"
        description="核对报价快照、任务终态、实际扣款与失败退款，优先处理异常队列"
        action={
          <button
            type="button"
            className="inline-flex h-9 items-center gap-2 border border-border px-3 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            onClick={() => void query.refetch()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${query.isFetching ? 'animate-spin' : ''}`}
            />
            刷新
          </button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <SummaryMetric
          label="近期限报价"
          value={formatNumber(data.summary.total)}
          hint={`近 ${data.range_days} 天`}
        />
        <SummaryMetric
          label="待确认 / 已确认"
          value={`${formatNumber(data.summary.awaiting_confirmation)} / ${formatNumber(data.summary.confirmed)}`}
        />
        <SummaryMetric
          label="已消费"
          value={formatNumber(data.summary.consumed)}
          tone="good"
        />
        <SummaryMetric
          label="报价积分"
          value={formatNumber(data.summary.quoted_credits)}
          hint={`实际扣除 ${formatNumber(data.summary.deducted_credits)}`}
        />
        <SummaryMetric
          label="净消耗"
          value={formatNumber(data.summary.net_credits)}
          hint={`已退还 ${formatNumber(data.summary.refunded_credits)}`}
        />
        <SummaryMetric
          label="异常报价"
          value={formatNumber(data.summary.anomaly_quote_count)}
          hint={`${formatNumber(data.summary.anomaly_finding_count)} 项待核对`}
          tone={data.summary.anomaly_quote_count > 0 ? 'danger' : 'good'}
        />
      </div>

      <AdminPanel
        title="异常队列"
        description="已按风险原因聚合，点击任一条进入报价详情"
        action={
          <span className="metric-number text-xs text-muted-foreground">
            {anomalyItems.length} 条当前可见异常
          </span>
        }
      >
        {anomalyItems.length === 0 ? (
          <div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-[var(--factory-mint)]" />
            当前筛选范围内未发现对账异常。
          </div>
        ) : (
          <div className="divide-y divide-border">
            {anomalyItems.slice(0, 6).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`flex w-full flex-col gap-2 px-4 py-3 text-left transition-colors sm:flex-row sm:items-center sm:justify-between ${
                  selectedId === item.id ? 'bg-secondary' : 'hover:bg-secondary/60'
                }`}
                onClick={() => setSelectedId(item.id)}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {item.capability}
                    <span className="ml-2 font-normal text-muted-foreground">
                      {item.user_email || item.user_id.slice(0, 8)}
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    报价 {item.total_credits} · 扣除 {item.actual_deducted_credits} ·
                    退还 {item.refunded_credits} · 净扣 {item.net_charged_credits}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {item.anomalies.map((finding) => (
                    <AnomalyBadge key={finding.code} finding={finding} />
                  ))}
                </div>
              </button>
            ))}
          </div>
        )}
      </AdminPanel>

      <AdminPanel
        title="未关联报价扣款"
        description="旧版页面或历史客户端遗留的付费扣款，确认后可幂等补偿积分"
        action={
          <span className="metric-number text-xs text-muted-foreground">
            待补偿 {data.unlinked_summary.unrefunded_count} 笔 ·{' '}
            {data.unlinked_summary.unrefunded_count > 0
              ? `${formatNumber(
                  data.unlinked_summary.deducted_credits -
                    data.unlinked_summary.refunded_credits,
                )} 积分`
              : '0 积分'}
          </span>
        }
      >
        {refundMutation.isError && (
          <p
            role="alert"
            className="border-b border-border px-4 py-2 text-xs text-[var(--factory-coral)]"
          >
            补偿失败，请检查流水状态后重试。
          </p>
        )}
        {data.unlinked_deductions.length === 0 ? (
          <div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-[var(--factory-mint)]" />
            当前筛选周期内没有未关联报价的付费扣款。
          </div>
        ) : (
          <div className="divide-y divide-border">
            {data.unlinked_deductions.map((deduction) => (
              <div
                key={deduction.id}
                className="grid gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_140px_120px]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-foreground">
                      -{deduction.deducted_credits} 积分
                    </p>
                    <AdminStatusPill
                      tone={deduction.refunded ? 'good' : 'warning'}
                    >
                      {deduction.refunded ? '已补偿' : '待补偿'}
                    </AdminStatusPill>
                  </div>
                  <p className="mt-1 truncate text-xs text-foreground">
                    {deduction.description || deduction.feature}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-muted-foreground">
                    {deduction.user_email || deduction.user_id}
                    {deduction.reference_type
                      ? ` · ${deduction.reference_type} / ${deduction.reference_id || '-'}`
                      : ''}
                  </p>
                </div>
                <div className="text-xs">
                  <p className="text-muted-foreground">功能与时间</p>
                  <p className="mt-1 text-foreground">{deduction.feature}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {formatDateTime(deduction.created_at)}
                  </p>
                </div>
                <div className="flex items-center sm:justify-end">
                  {deduction.refunded ? (
                    <span className="text-[11px] text-muted-foreground">
                      {formatDateTime(deduction.refunded_at)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="h-8 border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
                      disabled={refundMutation.isPending}
                      onClick={() => setRefundTarget(deduction)}
                    >
                      补偿 {deduction.deducted_credits} 积分
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </AdminPanel>

      <div className="flex flex-col gap-3 border-y border-border py-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-[11px] text-muted-foreground">
            <span>统计周期</span>
            <select
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              className="block h-9 w-full border border-border bg-[var(--factory-panel)] px-2 text-sm text-foreground"
            >
              <option value={7}>近 7 天</option>
              <option value={30}>近 30 天</option>
              <option value={90}>近 90 天</option>
              <option value={180}>近 180 天</option>
            </select>
          </label>
          <label className="space-y-1 text-[11px] text-muted-foreground">
            <span>报价状态</span>
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="block h-9 w-full border border-border bg-[var(--factory-panel)] px-2 text-sm text-foreground"
            >
              <option value="">全部状态</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11px] text-muted-foreground">
            <span>能力</span>
            <select
              value={capability}
              onChange={(event) => setCapability(event.target.value)}
              className="block h-9 w-full border border-border bg-[var(--factory-panel)] px-2 text-sm text-foreground"
            >
              <option value="">全部能力</option>
              {data.capabilities.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11px] text-muted-foreground">
            <span>异常类型</span>
            <select
              value={anomaly}
              onChange={(event) => setAnomaly(event.target.value)}
              className="block h-9 w-full border border-border bg-[var(--factory-panel)] px-2 text-sm text-foreground"
            >
              <option value="">全部报价</option>
              <option value="any">仅异常报价</option>
              {Object.entries(anomalyLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label} ({data.anomaly_summary[value] || 0})
                </option>
              ))}
            </select>
          </label>
        </div>
        {hasFilters && (
          <button
            type="button"
            className="h-9 self-start px-2 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline lg:self-auto"
            onClick={resetFilters}
          >
            清除筛选
          </button>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)]">
        <AdminPanel
          title={`报价列表 · ${data.total_filtered}`}
          description="列表展示报价与结算摘要，详情读取单笔脱敏快照和流水"
        >
          <div className="max-h-[760px] divide-y divide-border overflow-y-auto">
            {data.items.length === 0 ? (
              <p className="px-4 py-16 text-center text-sm text-muted-foreground">
                当前筛选条件下没有报价记录。
              </p>
            ) : (
              data.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`block w-full px-4 py-4 text-left transition-colors ${
                    selectedId === item.id ? 'bg-secondary' : 'hover:bg-secondary/60'
                  }`}
                  onClick={() => setSelectedId(item.id)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {item.capability}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-muted-foreground">
                        {item.user_email || item.user_id}
                        {item.target_id ? ` · ${item.target_id}` : ''}
                      </p>
                    </div>
                    <AdminStatusPill tone={statusTone(item.status)}>
                      {STATUS_LABELS[item.status] || item.status}
                    </AdminStatusPill>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-[11px]">
                    <span>
                      <span className="block text-muted-foreground">报价</span>
                      <span className="metric-number mt-0.5 block text-foreground">
                        {item.total_credits}
                      </span>
                    </span>
                    <span>
                      <span className="block text-muted-foreground">扣除</span>
                      <span className="metric-number mt-0.5 block text-foreground">
                        {item.actual_deducted_credits}
                      </span>
                    </span>
                    <span>
                      <span className="block text-muted-foreground">退还</span>
                      <span className="metric-number mt-0.5 block text-foreground">
                        {item.refunded_credits}
                      </span>
                    </span>
                    <span>
                      <span className="block text-muted-foreground">净扣</span>
                      <span className="metric-number mt-0.5 block text-foreground">
                        {item.net_charged_credits}
                      </span>
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      {formatDateTime(item.created_at)}
                    </span>
                    {item.anomalies.length > 0 ? (
                      <div className="flex max-w-[62%] flex-wrap justify-end gap-1">
                        {item.anomalies.slice(0, 2).map((finding) => (
                          <AnomalyBadge key={finding.code} finding={finding} />
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">
                        {item.reference_type || '未绑定任务'}
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </AdminPanel>

        <AdminPanel
          title={selectedItem ? `报价详情 · ${selectedItem.id.slice(0, 8)}` : '报价详情'}
          description={
            selectedItem
              ? `${selectedItem.capability} · ${selectedItem.user_email || selectedItem.user_id}`
              : '从左侧选择一笔报价查看任务引用与积分流水'
          }
        >
          {!selectedId ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center gap-2 px-6 text-center">
              <FileSearch className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                选择报价后可核对快照、任务终态、扣款和退款记录。
              </p>
            </div>
          ) : detailQuery.isLoading ? (
            <AdminLoading label="正在读取报价详情" />
          ) : detailQuery.isError || !detail ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center">
              <AlertTriangle className="h-5 w-5 text-[var(--factory-coral)]" />
              <p className="text-sm text-muted-foreground">报价详情加载失败。</p>
              <button
                type="button"
                className="text-sm text-[var(--factory-accent)] underline-offset-4 hover:underline"
                onClick={() => void detailQuery.refetch()}
              >
                重新加载
              </button>
            </div>
          ) : (
            <div className="space-y-5 p-4">
              {detail.audit.anomalies.length > 0 && (
                <div className="space-y-2 border border-[color-mix(in_srgb,var(--factory-coral)_30%,transparent)] bg-[color-mix(in_srgb,var(--factory-coral)_7%,transparent)] p-3">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--factory-coral)]">
                    <AlertTriangle className="h-4 w-4" />
                    发现 {detail.audit.anomalies.length} 项对账异常
                  </p>
                  {detail.audit.anomalies.map((finding) => (
                    <div key={`${finding.code}-${finding.message}`} className="text-xs leading-5">
                      <span className="font-medium text-foreground">
                        {finding.label}：
                      </span>
                      <span className="text-muted-foreground">{finding.message}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 border border-border bg-[var(--factory-ground)] p-3 sm:grid-cols-4">
                <div>
                  <p className="text-[11px] text-muted-foreground">报价</p>
                  <p className="metric-number mt-1 text-lg font-semibold">
                    {detail.audit.total_credits}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">实际扣除</p>
                  <p className="metric-number mt-1 text-lg font-semibold">
                    {detail.audit.actual_deducted_credits}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">已退还</p>
                  <p className="metric-number mt-1 text-lg font-semibold">
                    {detail.audit.refunded_credits}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">净扣除</p>
                  <p className="metric-number mt-1 text-lg font-semibold">
                    {detail.audit.net_charged_credits}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <p className="text-muted-foreground">报价编号</p>
                  <p className="mt-1 break-all font-mono text-foreground">
                    {detail.quote.id}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">状态</p>
                  <div className="mt-1">
                    <AdminStatusPill tone={statusTone(detail.quote.status)}>
                      {STATUS_LABELS[detail.quote.status] || detail.quote.status}
                    </AdminStatusPill>
                  </div>
                </div>
                <div>
                  <p className="text-muted-foreground">计费方式</p>
                  <p className="mt-1 text-foreground">
                    {detail.quote.charge_mode_label}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">失败规则</p>
                  <p className="mt-1 text-foreground">
                    {detail.quote.refund_policy_label}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">任务引用</p>
                  <p className="mt-1 break-all text-foreground">
                    {detail.audit.reference_type || '-'} /{' '}
                    {detail.audit.reference_id || '-'}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">任务状态</p>
                  <p className="mt-1 text-foreground">
                    {detail.audit.target_status || '-'}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">创建时间</p>
                  <p className="mt-1 text-foreground">
                    {formatDateTime(detail.quote.created_at)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">确认 / 消费时间</p>
                  <p className="mt-1 text-foreground">
                    {formatDateTime(detail.quote.confirmed_at)} /{' '}
                    {formatDateTime(detail.quote.consumed_at)}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <ScrollText className="h-3.5 w-3.5 text-muted-foreground" />
                  关联任务
                </p>
                {detail.references.length === 0 ? (
                  <p className="border border-border px-3 py-4 text-xs text-muted-foreground">
                    尚未找到关联任务记录。
                  </p>
                ) : (
                  <div className="divide-y divide-border border border-border">
                    {detail.references.map((reference, index) => (
                      <div
                        key={`${String(reference.type)}-${String(reference.id)}-${index}`}
                        className="grid gap-1.5 px-3 py-3 text-xs sm:grid-cols-[minmax(0,1fr)_120px_150px]"
                      >
                        <div className="min-w-0">
                          <p className="break-all font-medium text-foreground">
                            {String(reference.id)}
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            {String(reference.type)}
                            {reference.title ? ` · ${String(reference.title)}` : ''}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">状态</p>
                          <p className="mt-1 text-foreground">
                            {String(reference.status || '-')}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">结算字段</p>
                          <p className="metric-number mt-1 text-foreground">
                            {reference.credits_charged !== undefined
                              ? `${String(reference.credits_charged)} / ${String(reference.credits_refunded ?? 0)}`
                              : reference.credits_cost !== undefined
                                ? String(reference.credits_cost)
                                : '-'}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Coins className="h-3.5 w-3.5 text-muted-foreground" />
                  积分流水
                </p>
                {detail.transactions.length === 0 ? (
                  <p className="border border-border px-3 py-4 text-xs text-muted-foreground">
                    该报价尚无关联积分流水；若任务仍在执行，结算可能尚未发生。
                  </p>
                ) : (
                  <div className="divide-y divide-border border border-border">
                    {detail.transactions.map((transaction) => (
                      <div
                        key={transaction.id}
                        className="grid gap-1.5 px-3 py-3 text-xs sm:grid-cols-[80px_minmax(0,1fr)_170px]"
                      >
                        <p
                          className={`metric-number font-semibold ${
                            transaction.delta < 0
                              ? 'text-[var(--factory-coral)]'
                              : 'text-[var(--factory-mint)]'
                          }`}
                        >
                          {signedCredits(transaction.delta)}
                        </p>
                        <div className="min-w-0">
                          <p className="text-foreground">{transaction.description}</p>
                          <p className="mt-1 break-all text-muted-foreground">
                            {transaction.feature} ·{' '}
                            {transaction.reference_type || '-'} /{' '}
                            {transaction.reference_id || '-'}
                          </p>
                        </div>
                        <div className="sm:text-right">
                          <p className="text-muted-foreground">
                            余额 {transaction.balance_after}
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            {formatDateTime(transaction.created_at)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <details className="border border-border">
                <summary className="cursor-pointer px-3 py-2.5 text-xs font-medium text-foreground">
                  查看脱敏报价快照与业务参数
                </summary>
                <pre className="max-h-72 overflow-auto border-t border-border bg-[var(--factory-ground)] p-3 text-[11px] leading-5 text-muted-foreground">
                  {JSON.stringify(
                    {
                      snapshot: detail.quote.snapshot,
                      parameters: detail.quote.parameters,
                    },
                    null,
                    2,
                  )}
                </pre>
              </details>
            </div>
          )}
        </AdminPanel>
      </div>
      <ConfirmDialog
        open={Boolean(refundTarget)}
        title="补偿历史无报价扣款"
        description={
          refundTarget
            ? `将向 ${refundTarget.user_email || refundTarget.user_id} 补偿 ${refundTarget.deducted_credits} 积分，并写入管理员审计日志。`
            : ''
        }
        confirmLabel={
          refundTarget
            ? `确认补偿 ${refundTarget.deducted_credits} 积分`
            : '确认补偿'
        }
        pending={refundMutation.isPending}
        destructive={false}
        onCancel={() => {
          if (!refundMutation.isPending) setRefundTarget(null)
        }}
        onConfirm={() => {
          if (refundTarget) refundMutation.mutate(refundTarget)
        }}
      />
    </div>
  )
}
