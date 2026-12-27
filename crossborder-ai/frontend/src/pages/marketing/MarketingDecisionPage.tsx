/** 营销决策中心：跨活动效果汇总、数据健康与规则决策。 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  AlertTriangle,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  CircleAlert,
  Loader2,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/layout/PageHeader'
import { AssistantMark } from '@/components/brand/AssistantMark'
import { DecisionEvidencePanel } from '@/components/decision/DecisionEvidencePanel'
import { CreativeReviewPanel } from '@/components/marketing/CreativeReviewPanel'
import { MarketingProfitControls } from '@/components/marketing/MarketingProfitControls'
import {
  dataHealthLabel,
  decisionActionLabel,
  decisionSeverityLabel,
  formatMarketingMetric,
} from '@/lib/marketing/decisions'
import {
  defaultProfitDateRange,
  formatProfitMetric,
  profitQualityLabel,
} from '@/lib/marketing/profit'
import {
  decisionFocusCopy,
  profitAssumptionCopy,
} from '@/lib/marketing/decisionCopy'
import { validationDecisionLabel } from '@/lib/validation/validationWorkspace'
import { toErrorMessage } from '@/utils/errorMessage'
import { cn } from '@/utils/cn'
import { useAgentSidecarStore } from '@/stores/agentSidecarStore'


interface MarketingTotals {
  impressions: number
  clicks: number
  spend: number
  revenue: number
  orders: number
  conversions: number
  leads: number
  reservations: number
  trials: number
  ctr: number
  cvr: number
  roas: number
}

interface ChannelPerformance extends MarketingTotals {
  channel: string
}

interface MarketingOverview {
  totals: MarketingTotals
  by_channel: ChannelPerformance[]
  fact_count: number
  pending_decision_count: number
  data_health: {
    status: string
    latest_synced_at: string | null
    warnings: string[]
  }
}

interface DecisionEvidence {
  metrics?: MarketingTotals
  sample_gate?: {
    minimum_impressions: number
    minimum_clicks: number
  }
  roas_floor?: number
  generated_for_date?: string
}

interface MarketingDecision {
  id: string
  decision_type: string
  severity: string
  confidence: string
  status: string
  title: string
  reason: string
  recommended_action: string
  evidence: DecisionEvidence
  validation?: LinkedValidation | null
  confirmed_at: string | null
  created_at: string
}

interface LinkedValidation {
  experiment_id: string
  product_name: string
  market: string
  status: string
  evidence_summary: {
    target_met: boolean
    total_events: number
    qualified_events: number
    target_level: string
    target_count: number
    required_count: number
    highest_level: string
  }
  latest_decision: {
    decision: string
    rationale: string
    rules_version: string
  } | null
}

interface ReportingSettings {
  base_currency: string
  report_timezone: string
  attribution_window_days: number
  default_roas_floor: number
  minimum_sample_clicks: number
  minimum_sample_impressions: number
}

interface ProfitCampaign {
  campaign_id: string | null
  creative_id: string
  title: string
  spend: number
  net_revenue: number
  contribution_profit: number | null
  roas: number
  roi: number | null
  data_quality: string
  order_count: number
}

interface ProfitOverview {
  period: {
    from: string
    to: string
    timezone: string
  }
  base_currency: string
  totals: {
    spend: number
    net_revenue: number
    contribution_profit: number | null
    contribution_margin_pct: number | null
    roas: number
    roi: number | null
    order_count: number
  }
  data_quality: {
    status: string
    attribution_coverage_pct: number
    missing_cost_order_count: number
    missing_fx_ad_fact_count: number
    warnings: string[]
  }
  by_campaign: ProfitCampaign[]
  by_creative: ProfitCampaign[]
  formula_version: string
}

const CHANNEL_LABELS: Record<string, string> = {
  meta: 'Meta',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  amazon: 'Amazon',
  shopify: 'Shopify',
  google_ads: 'Google Ads',
}

function severityVariant(
  severity: string,
): 'destructive' | 'warning' | 'success' | 'outline' {
  if (severity === 'danger') return 'destructive'
  if (severity === 'warning') return 'warning'
  if (severity === 'opportunity') return 'success'
  return 'outline'
}

function validationDecisionVariant(
  decision: string | undefined,
): 'destructive' | 'warning' | 'success' | 'outline' {
  if (decision === 'stop') return 'destructive'
  if (decision === 'adjust') return 'warning'
  if (decision === 'continue') return 'success'
  return 'outline'
}

function decisionIcon(decisionType: string) {
  if (decisionType === 'scale') return TrendingUp
  if (decisionType === 'pause') return TrendingDown
  if (decisionType === 'optimize_creative') return ShieldAlert
  return CircleAlert
}

function healthIcon(status: string) {
  if (status === 'healthy') return CheckCircle2
  if (status === 'empty') return BarChart3
  return AlertTriangle
}


export default function MarketingDecisionPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const openAgentSidecar = useAgentSidecarStore((state) => state.open)
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [profitRange, setProfitRange] = useState(defaultProfitDateRange)

  const overviewQuery = useQuery<MarketingOverview>({
    queryKey: ['marketing-decision-overview'],
    queryFn: async () => {
      // 页面首次加载先回填旧快照并生成决策，再读取统一事实。
      await apiClient.post('/marketing/decisions/refresh')
      const response = await apiClient.get('/marketing/overview')
      return response.data
    },
  })

  const decisionsQuery = useQuery<{ total: number; items: MarketingDecision[] }>({
    queryKey: ['marketing-decisions'],
    queryFn: async () => {
      const response = await apiClient.get('/marketing/decisions')
      return response.data
    },
    enabled: overviewQuery.isSuccess,
  })

  const settingsQuery = useQuery<ReportingSettings>({
    queryKey: ['marketing-reporting-settings'],
    queryFn: async () => {
      const response = await apiClient.get('/marketing/settings')
      return response.data
    },
  })

  const profitQuery = useQuery<ProfitOverview>({
    queryKey: ['marketing-profit-overview', profitRange.from, profitRange.to],
    queryFn: async () => {
      const response = await apiClient.get('/marketing/profit/overview', {
        params: profitRange,
      })
      return response.data
    },
  })

  const profitDecisionsQuery = useQuery<{
    total: number
    items: MarketingDecision[]
  }>({
    queryKey: [
      'marketing-profit-decisions',
      profitRange.from,
      profitRange.to,
    ],
    queryFn: async () => {
      const response = await apiClient.get('/marketing/profit/decisions', {
        params: profitRange,
      })
      return response.data
    },
  })

  const profitDecisionRefreshMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post(
        '/marketing/profit/decisions/refresh',
        profitRange,
      )
      return response.data as {
        created: number
        updated: number
        expired: number
      }
    },
    onMutate: () => {
      setActionError('')
      setActionMessage('')
    },
    onSuccess: (data) => {
      setActionMessage(
        `利润建议已刷新，新增 ${data.created} 条，更新 ${data.updated} 条。`,
      )
      queryClient.invalidateQueries({
        queryKey: ['marketing-profit-decisions'],
      })
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '利润建议刷新失败')),
  })

  const refreshMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post('/marketing/decisions/refresh')
      return response.data as {
        source_snapshots: number
        facts_upserted: number
        decisions_created: number
        decisions_updated: number
      }
    },
    onMutate: () => {
      setActionError('')
      setActionMessage('')
    },
    onSuccess: (result) => {
      setActionMessage(
        `已刷新 ${result.facts_upserted} 条营销事实，新增 ${result.decisions_created} 条决策`,
      )
      queryClient.invalidateQueries({ queryKey: ['marketing-decision-overview'] })
      queryClient.invalidateQueries({ queryKey: ['marketing-decisions'] })
      queryClient.invalidateQueries({ queryKey: ['marketing-reporting-settings'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, '营销数据刷新失败')),
  })

  const decisionMutation = useMutation({
    mutationFn: async ({
      decisionId,
      status,
    }: {
      decisionId: string
      status: 'accepted' | 'rejected'
    }) => {
      const response = await apiClient.patch(
        `/marketing/decisions/${decisionId}`,
        { status },
      )
      return response.data as MarketingDecision
    },
    onMutate: () => {
      setActionError('')
      setActionMessage('')
    },
    onSuccess: (decision) => {
      setActionMessage(
        decision.status === 'accepted'
          ? '建议已接受，真实广告仍需在投放中心二次确认'
          : '建议已标记为暂不采用',
      )
      queryClient.invalidateQueries({ queryKey: ['marketing-decisions'] })
      queryClient.invalidateQueries({ queryKey: ['marketing-decision-overview'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, '决策状态保存失败')),
  })

  const overview = overviewQuery.data
  const decisions = decisionsQuery.data?.items || []
  const pendingDecisions = decisions.filter((item) => item.status === 'pending')
  const resolvedCount = decisions.length - pendingDecisions.length
  const HealthIcon = healthIcon(overview?.data_health.status || 'empty')
  const settings = settingsQuery.data
  const profit = profitQuery.data
  const focusCopy = decisionFocusCopy({
    pendingCount:
      overview?.pending_decision_count ?? pendingDecisions.length,
    dataHealth: overview?.data_health.status || 'empty',
  })
  const FocusIcon =
    focusCopy.tone === 'attention'
      ? AlertTriangle
      : focusCopy.tone === 'quiet'
        ? CircleAlert
        : CheckCircle2

  return (
    <div className="space-y-5">
      <PageHeader
        title="营销决策"
        description="汇总跨活动投放结果，先处理需要决定的经营问题，再进入创意或预算执行。"
        actions={
          <>
            <Button
              variant="outline"
              className="min-h-11"
              onClick={openAgentSidecar}
            >
              <AssistantMark className="mr-2 h-4 w-4" />
              问小 Veya
            </Button>
            <Button
              className="min-h-11"
              onClick={() => refreshMutation.mutate()}
              disabled={refreshMutation.isPending}
            >
              <RefreshCw
                className={cn(
                  'mr-2 h-4 w-4',
                  refreshMutation.isPending && 'animate-spin',
                )}
              />
              {refreshMutation.isPending ? '正在刷新' : '刷新数据'}
            </Button>
          </>
        }
      />

      {actionError && (
        <div className="border border-[color:rgba(217,139,112,0.35)] bg-[rgba(217,139,112,0.08)] px-3 py-2 text-sm text-[color:var(--factory-coral)]">
          {actionError}
        </div>
      )}
      {actionMessage && (
        <div className="flex items-start gap-2 border border-[color:rgba(157,187,173,0.35)] bg-[rgba(157,187,173,0.08)] px-3 py-2 text-sm text-[color:var(--factory-mint)]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {actionMessage}
        </div>
      )}

      <section
        data-marketing-decision-focus
        className={cn(
          'flex items-start gap-3 border px-4 py-3.5',
          focusCopy.tone === 'attention' &&
            'border-[color:color-mix(in_srgb,var(--factory-accent)_35%,var(--factory-line))] bg-[color:color-mix(in_srgb,var(--factory-accent)_7%,var(--factory-panel))]',
          focusCopy.tone === 'quiet' &&
            'border-border bg-[var(--factory-panel)]',
          focusCopy.tone === 'clear' &&
            'border-[color:color-mix(in_srgb,var(--factory-mint)_32%,var(--factory-line))] bg-[color:color-mix(in_srgb,var(--factory-mint)_6%,var(--factory-panel))]',
        )}
      >
        <FocusIcon
          className={cn(
            'mt-0.5 h-4 w-4 shrink-0',
            focusCopy.tone === 'attention' &&
              'text-[var(--factory-accent)]',
            focusCopy.tone === 'quiet' &&
              'text-muted-foreground',
            focusCopy.tone === 'clear' &&
              'text-[var(--factory-mint)]',
          )}
        />
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">
            {focusCopy.title}
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {focusCopy.description}
          </p>
        </div>
      </section>

       <section className="border border-border bg-[var(--factory-panel)]">
         <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 border-b border-border px-4">
           <div>
             <div className="flex flex-wrap items-center gap-2">
               <h2 className="text-sm font-semibold">投放经营结果</h2>
               <Badge
                 variant={
                   profit?.data_quality.status === 'ready' ? 'success' : 'warning'
                 }
               >
                 {profitQualityLabel(profit?.data_quality.status || 'empty')}
               </Badge>
             </div>
             <p className="mt-1 text-xs text-muted-foreground">
               贡献利润已扣除商品、履约、平台、支付和退款；缺失成本不会当作 0。
             </p>
           </div>
           <div className="flex items-center gap-2">
             <CalendarRange className="h-4 w-4 text-muted-foreground" />
             <input
               type="date"
               value={profitRange.from}
               onChange={(event) =>
                 setProfitRange((current) => ({
                   ...current,
                   from: event.target.value,
                 }))
               }
               className="h-9 border border-border bg-background px-2 text-xs"
               aria-label="利润开始日期"
             />
             <span className="text-xs text-muted-foreground">至</span>
             <input
               type="date"
               value={profitRange.to}
               onChange={(event) =>
                 setProfitRange((current) => ({
                   ...current,
                   to: event.target.value,
                 }))
               }
               className="h-9 border border-border bg-background px-2 text-xs"
               aria-label="利润结束日期"
             />
           </div>
         </div>

         {profitQuery.isLoading ? (
           <div className="grid min-h-32 place-items-center">
             <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
           </div>
         ) : (
           <>
             <div className="grid grid-cols-2 divide-x divide-y divide-border lg:grid-cols-4 lg:divide-y-0">
               {[
                 [
                   '广告花费',
                   formatProfitMetric(
                     profit?.totals.spend,
                     profit?.base_currency || 'USD',
                   ),
                 ],
                 [
                   '店铺净收入',
                   formatProfitMetric(
                     profit?.totals.net_revenue,
                     profit?.base_currency || 'USD',
                   ),
                 ],
                 [
                   '贡献利润',
                   formatProfitMetric(
                     profit?.totals.contribution_profit,
                     profit?.base_currency || 'USD',
                   ),
                 ],
                 [
                   '投放 ROI',
                   profit?.totals.roi == null
                     ? '待补全'
                     : `${(profit.totals.roi * 100).toFixed(2)}%`,
                 ],
               ].map(([label, value]) => (
                 <div key={label} className="px-4 py-3">
                   <p className="text-[11px] text-muted-foreground">{label}</p>
                   <p className="metric-number mt-1 text-xl font-medium">{value}</p>
                 </div>
               ))}
             </div>

             <div className="grid gap-0 border-t border-border lg:grid-cols-[minmax(0,1fr)_280px] lg:divide-x lg:divide-border">
               <div className="min-w-0">
                 <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
                   <p className="text-xs font-medium">活动贡献</p>
                   <p className="text-[11px] text-muted-foreground">
                     ROAS {profit?.totals.roas?.toFixed(2) || '0.00'}× · {profit?.totals.order_count || 0} 个订单
                   </p>
                 </div>
                 {profit?.by_campaign.length ? (
                   <div className="divide-y divide-border">
                     {profit.by_campaign.slice(0, 6).map((item) => (
                       <div
                         key={item.campaign_id || item.creative_id}
                         className="grid grid-cols-[minmax(0,1fr)_repeat(2,minmax(82px,auto))] items-center gap-3 px-4 py-3"
                       >
                         <div className="min-w-0">
                           <p className="truncate text-sm font-medium">{item.title}</p>
                           <p className="mt-0.5 text-[11px] text-muted-foreground">
                             花费 {formatProfitMetric(item.spend, profit.base_currency)} · 净收入{' '}
                             {formatProfitMetric(item.net_revenue, profit.base_currency)}
                           </p>
                         </div>
                         <div className="text-right">
                           <p className="text-[11px] text-muted-foreground">贡献利润</p>
                           <p className="metric-number text-sm">
                             {formatProfitMetric(
                               item.contribution_profit,
                               profit.base_currency,
                             )}
                           </p>
                         </div>
                         <div className="text-right">
                           <p className="text-[11px] text-muted-foreground">ROI</p>
                           <p className="metric-number text-sm">
                             {item.roi == null ? '待补全' : `${(item.roi * 100).toFixed(2)}%`}
                           </p>
                         </div>
                       </div>
                     ))}
                   </div>
                 ) : (
                   <div className="px-4 py-6 text-xs text-muted-foreground">
                     当前日期范围没有可判断的广告花费和已归因订单。
                   </div>
                 )}
               </div>
               <div className="space-y-3 p-4 text-xs">
                 <div className="flex items-center justify-between gap-3">
                   <span className="text-muted-foreground">归因覆盖</span>
                   <span className="metric-number">
                     {profit?.data_quality.attribution_coverage_pct || 0}%
                   </span>
                 </div>
                 <div className="flex items-center justify-between gap-3">
                   <span className="text-muted-foreground">缺失成本订单</span>
                   <span className="metric-number">
                     {profit?.data_quality.missing_cost_order_count || 0}
                   </span>
                 </div>
                 <div className="flex items-center justify-between gap-3">
                   <span className="text-muted-foreground">缺失汇率广告</span>
                   <span className="metric-number">
                     {profit?.data_quality.missing_fx_ad_fact_count || 0}
                   </span>
                 </div>
                 <p className="border-t border-border pt-3 leading-5 text-muted-foreground">
                    {profitAssumptionCopy(
                      profit?.base_currency || 'USD',
                      profit?.formula_version,
                      profit?.data_quality.warnings[0],
                    )}
                 </p>
               </div>
             </div>
           </>
         )}
       </section>

      <DecisionEvidencePanel
        compact
        title="利润口径"
        updatedAt={overview?.data_health.latest_synced_at}
        sources={[
          {
            label: '订单与广告事实',
            origin: 'platform',
            detail: `归因覆盖 ${profit?.data_quality.attribution_coverage_pct ?? 0}%`,
          },
          {
            label: '商品成本与汇率',
            origin: 'user',
            detail: `缺失成本订单 ${profit?.data_quality.missing_cost_order_count ?? 0}`,
          },
          {
            label: '贡献利润公式',
            origin: 'derived',
            detail: profit?.formula_version || '公式版本待确认',
          },
        ]}
        assumptions={[
          ...(profit?.data_quality.warnings || []).slice(0, 2),
          '缺失成本或汇率时保留“待补全”，不会按零值计算。',
        ]}
        costNote="查看与刷新不扣积分"
      />

      <CreativeReviewPanel
        from={profitRange.from}
        to={profitRange.to}
        baseCurrency={profit?.base_currency || settings?.base_currency || 'USD'}
      />

      <section className="flex flex-wrap items-start gap-3 border border-border bg-[var(--factory-panel)] px-4 py-3">
        <HealthIcon className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--factory-accent)]" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">数据健康</p>
            <Badge variant={overview?.data_health.status === 'healthy' ? 'success' : 'warning'}>
              {dataHealthLabel(overview?.data_health.status || 'empty')}
            </Badge>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {overview?.data_health.warnings[0]
              || `已汇入 ${overview?.fact_count || 0} 条营销事实，可进行跨活动判断。`}
          </p>
        </div>
        <div className="text-right text-[11px] text-muted-foreground">
          <p>归因窗口 {settings?.attribution_window_days || 7} 天</p>
          <p className="mt-1">{settings?.base_currency || 'USD'} · {settings?.report_timezone || 'UTC'}</p>
        </div>
      </section>

      <section className="grid grid-cols-2 divide-x divide-y divide-border border border-border bg-[var(--factory-panel)] lg:grid-cols-4 lg:divide-y-0">
        {[
          ['花费', formatMarketingMetric(overview?.totals.spend || 0, 'money')],
          ['收入', formatMarketingMetric(overview?.totals.revenue || 0, 'money')],
          ['ROAS', formatMarketingMetric(overview?.totals.roas || 0, 'ratio')],
          ['订单', formatMarketingMetric(overview?.totals.orders || 0, 'integer')],
        ].map(([label, value]) => (
          <div key={label} className="px-4 py-3">
            <p className="text-[11px] text-muted-foreground">{label}</p>
            <p className="metric-number mt-1 text-xl font-medium">{value}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="min-w-0 space-y-5">
          <section className="border border-border bg-[var(--factory-panel)]">
            <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-border px-4">
              <div>
                <h2 className="text-sm font-semibold">待处理决策</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {overview?.pending_decision_count || pendingDecisions.length} 条需要判断，{resolvedCount} 条已处理
                </p>
              </div>
              {decisionsQuery.isLoading && (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </div>

            {overviewQuery.isLoading ? (
              <div className="grid min-h-48 place-items-center">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : pendingDecisions.length ? (
              <div className="divide-y divide-border">
                {pendingDecisions.map((decision) => {
                  const DecisionIcon = decisionIcon(decision.decision_type)
                  const metrics = decision.evidence.metrics
                  return (
                    <article key={decision.id} className="px-4 py-4">
                      <div className="flex items-start gap-3">
                        <DecisionIcon className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--factory-accent)]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold">{decision.title}</h3>
                            <Badge variant={severityVariant(decision.severity)}>
                              {decisionSeverityLabel(decision.severity)}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            {decision.reason}
                          </p>
                          <p className="mt-2 text-sm leading-5">{decision.recommended_action}</p>
                          {metrics && (
                            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-2 text-[11px] text-muted-foreground sm:grid-cols-4">
                              <span>花费 {formatMarketingMetric(metrics.spend, 'money')}</span>
                              <span>收入 {formatMarketingMetric(metrics.revenue, 'money')}</span>
                              <span>ROAS {formatMarketingMetric(metrics.roas, 'ratio')}</span>
                              <span>CVR {formatMarketingMetric(metrics.cvr, 'percent')}</span>
                            </div>
                          )}
                          <DecisionEvidencePanel
                            compact
                            className="mt-3"
                            title="决策依据"
                            confidence={decision.confidence}
                            updatedAt={
                              decision.evidence.generated_for_date ||
                              overview?.data_health.latest_synced_at
                            }
                            sampleSize={metrics?.clicks ?? null}
                            sampleLabel="样本点击"
                            sources={[
                              {
                                label: '营销事实快照',
                                origin: 'platform',
                                detail: `${overview?.fact_count || 0} 条事实`,
                              },
                              {
                                label: '规则决策引擎',
                                origin: 'derived',
                                detail: decision.evidence.sample_gate
                                  ? `门槛 ${decision.evidence.sample_gate.minimum_impressions} 曝光 / ${decision.evidence.sample_gate.minimum_clicks} 点击`
                                  : '按平台样本门槛生成',
                              },
                            ]}
                            assumptions={[
                              ...(overview?.data_health.warnings || []).slice(0, 1),
                              ...(decision.validation
                                ? [
                                    `关联验证：${decision.validation.product_name} · ${decision.validation.evidence_summary.total_events} 条证据事件`,
                                  ]
                                : []),
                            ]}
                            costNote="接受建议不扣积分，也不会自动创建广告"
                          />
                          {decision.validation && (
                            <div className="mt-3 border-t border-border pt-3">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="text-[11px] text-muted-foreground">
                                    关联验证 · {decision.validation.market}
                                  </p>
                                  <p className="mt-1 text-xs font-medium">
                                    {decision.validation.product_name}
                                  </p>
                                </div>
                                <Badge
                                  variant={validationDecisionVariant(
                                    decision.validation.latest_decision?.decision,
                                  )}
                                >
                                  {decision.validation.latest_decision
                                    ? validationDecisionLabel(
                                        decision.validation.latest_decision
                                          .decision,
                                      )
                                    : '待生成结论'}
                                </Badge>
                              </div>
                              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                                <span>
                                  最高证据{' '}
                                  {decision.validation.evidence_summary
                                    .highest_level || '暂无'}
                                </span>
                                <span>
                                  目标{' '}
                                  {decision.validation.evidence_summary
                                    .target_level || '—'}{' '}
                                  ·{' '}
                                  {decision.validation.evidence_summary
                                    .target_count || 0}
                                  /
                                  {decision.validation.evidence_summary
                                    .required_count || 1}
                                </span>
                                <span>
                                  事件{' '}
                                  {decision.validation.evidence_summary
                                    .total_events || 0}
                                </span>
                              </div>
                              {decision.validation.latest_decision?.rationale && (
                                <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
                                  {decision.validation.latest_decision.rationale}
                                </p>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="mt-2 min-h-11 px-0 text-[var(--factory-accent)]"
                                onClick={() =>
                                  navigate(
                                    `/app/validation?experiment_id=${decision.validation?.experiment_id}`,
                                  )
                                }
                              >
                                查看验证依据
                                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                          <div className="mt-3 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              className="min-h-11 sm:min-h-8"
                              onClick={() => decisionMutation.mutate({
                                decisionId: decision.id,
                                status: 'accepted',
                              })}
                              disabled={decisionMutation.isPending}
                            >
                              接受建议
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-11 sm:min-h-8"
                              onClick={() => decisionMutation.mutate({
                                decisionId: decision.id,
                                status: 'rejected',
                              })}
                              disabled={decisionMutation.isPending}
                            >
                              暂不采用
                            </Button>
                            <span className="self-center text-[11px] text-muted-foreground">
                              {decisionActionLabel(decision.decision_type)} · 不会自动扣费
                            </span>
                          </div>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="flex min-h-48 flex-col items-start justify-center gap-3 px-4">
                <BarChart3 className="h-6 w-6 text-muted-foreground" />
                <div>
                  <p className="text-sm font-medium">
                    {overview?.data_health.status === 'empty' ? '还没有可判断的营销数据' : '当前没有待处理决策'}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    先从营销 Agent 导入 Meta、TikTok 或 Amazon 广告报表，再刷新营销事实。
                  </p>
                </div>
                <Button size="sm" className="min-h-11" onClick={() => refreshMutation.mutate()}>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  刷新数据
                </Button>
              </div>
            )}
          </section>

          <section className="border border-border bg-[var(--factory-panel)]">
            <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-border px-4">
              <div>
                <h2 className="text-sm font-semibold">营销效果</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">按渠道汇总，不混合不同归因口径</p>
              </div>
              <span className="text-[11px] text-muted-foreground">
                CTR {formatMarketingMetric(overview?.totals.ctr || 0, 'percent')} · CVR {formatMarketingMetric(overview?.totals.cvr || 0, 'percent')}
              </span>
            </div>

            {overview?.by_channel.length ? (
              <div className="divide-y divide-border">
                {overview.by_channel.map((channel) => (
                  <div
                    key={channel.channel}
                    className="grid grid-cols-2 gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_repeat(4,100px)] md:items-center"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {CHANNEL_LABELS[channel.channel] || channel.channel}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {formatMarketingMetric(channel.impressions, 'integer')} 曝光 · {formatMarketingMetric(channel.clicks, 'integer')} 点击
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-muted-foreground">花费</p>
                      <p className="metric-number text-sm">{formatMarketingMetric(channel.spend, 'money')}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-muted-foreground">收入</p>
                      <p className="metric-number text-sm">{formatMarketingMetric(channel.revenue, 'money')}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-muted-foreground">ROAS</p>
                      <p className="metric-number text-sm">{formatMarketingMetric(channel.roas, 'ratio')}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-muted-foreground">订单</p>
                      <p className="metric-number text-sm">{formatMarketingMetric(channel.orders, 'integer')}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-4 py-8 text-xs leading-5 text-muted-foreground">
                暂无可汇总渠道。当前页面会区分缺失数据和真实零值。
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-5">
           <section className="border border-border bg-[var(--factory-panel)]">
             <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-border px-4">
               <div>
                 <h2 className="text-sm font-semibold">利润建议</h2>
                 <p className="mt-0.5 text-[11px] text-muted-foreground">
                   仅基于完整贡献利润
                 </p>
               </div>
               <Button
                 size="sm"
                 variant="outline"
                 className="min-h-9"
                 onClick={() => profitDecisionRefreshMutation.mutate()}
                 disabled={profitDecisionRefreshMutation.isPending}
               >
                 <RefreshCw
                   className={cn(
                     'mr-1.5 h-4 w-4',
                     profitDecisionRefreshMutation.isPending && 'animate-spin',
                   )}
                 />
                 刷新
               </Button>
             </div>
             {profitDecisionsQuery.data?.items.filter(
               (item) => item.status === 'pending',
             ).length ? (
               <div className="divide-y divide-border">
                 {profitDecisionsQuery.data.items
                   .filter((item) => item.status === 'pending')
                   .slice(0, 4)
                   .map((item) => (
                     <div key={item.id} className="px-4 py-3">
                       <div className="flex items-start justify-between gap-3">
                         <p className="text-xs font-medium">{item.title}</p>
                         <Badge variant={severityVariant(item.severity)}>
                           {item.decision_type === 'profit_pause'
                             ? '建议暂停'
                             : '建议放量'}
                         </Badge>
                       </div>
                       <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                         {item.reason}
                       </p>
                     </div>
                   ))}
               </div>
             ) : (
               <p className="px-4 py-5 text-xs text-muted-foreground">
                 当前没有完整利润触发的暂停或放量建议。
               </p>
             )}
           </section>
           <MarketingProfitControls
             from={profitRange.from}
             to={profitRange.to}
             baseCurrency={profit?.base_currency || settings?.base_currency || 'USD'}
           />
          <section className="border border-border bg-[var(--factory-panel)]">
            <div className="flex min-h-[52px] items-center gap-2 border-b border-border px-4">
              <ShieldAlert className="h-4 w-4 text-[color:var(--factory-accent)]" />
              <h2 className="text-sm font-semibold">数据健康</h2>
            </div>
            <div className="space-y-3 p-4 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">事实数量</span>
                <span className="metric-number">{overview?.fact_count || 0}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">待处理决策</span>
                <span className="metric-number">{overview?.pending_decision_count || 0}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">最近同步</span>
                <span className="text-right">
                  {overview?.data_health.latest_synced_at
                    ? new Date(overview.data_health.latest_synced_at).toLocaleString('zh-CN')
                    : '暂无'}
                </span>
              </div>
            </div>
          </section>

          <section className="border border-border bg-[var(--factory-panel)]">
            <div className="flex min-h-[52px] items-center gap-2 border-b border-border px-4">
              <XCircle className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">报表口径</h2>
            </div>
            <div className="space-y-3 p-4 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">基础币种</span>
                <span>{settings?.base_currency || 'USD'}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">时区</span>
                <span>{settings?.report_timezone || 'UTC'}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">ROAS 止损线</span>
                <span>{settings?.default_roas_floor ?? 1.5}×</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">最小样本</span>
                <span className="text-right">
                  {settings?.minimum_sample_clicks || 20} 点击 / {settings?.minimum_sample_impressions || 500} 曝光
                </span>
              </div>
              <p className="border-t border-border pt-3 text-[11px] leading-5 text-muted-foreground">
                平台归因收入与店铺确认收入分别保存，后续接入订单去重后才能合并。
              </p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}

