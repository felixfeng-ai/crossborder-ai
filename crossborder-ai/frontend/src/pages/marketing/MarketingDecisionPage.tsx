/** 营销决策中心：跨活动效果汇总、数据健康与规则决策。 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  CircleAlert,
  Loader2,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react'
import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  dataHealthLabel,
  decisionActionLabel,
  decisionSeverityLabel,
  formatMarketingMetric,
} from '@/lib/marketing/decisions'
import { toErrorMessage } from '@/utils/errorMessage'
import { cn } from '@/utils/cn'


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
  confirmed_at: string | null
  created_at: string
}

interface ReportingSettings {
  base_currency: string
  report_timezone: string
  attribution_window_days: number
  default_roas_floor: number
  minimum_sample_clicks: number
  minimum_sample_impressions: number
}

const CHANNEL_LABELS: Record<string, string> = {
  meta: 'Meta',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  amazon: 'Amazon',
  shopify: 'Shopify',
  google_ads: 'Google Ads',
}

const CONFIDENCE_LABELS: Record<string, string> = {
  high: '高置信度',
  medium: '中置信度',
  low: '低置信度',
}


function severityVariant(
  severity: string,
): 'destructive' | 'warning' | 'success' | 'outline' {
  if (severity === 'danger') return 'destructive'
  if (severity === 'warning') return 'warning'
  if (severity === 'opportunity') return 'success'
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
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')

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

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">营销决策</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            汇总跨活动投放结果，先处理需要决定的经营问题，再进入创意或预算执行。
          </p>
        </div>
        <Button
          className="min-h-11"
          onClick={() => refreshMutation.mutate()}
          disabled={refreshMutation.isPending}
        >
          <RefreshCw className={cn('mr-2 h-4 w-4', refreshMutation.isPending && 'animate-spin')} />
          {refreshMutation.isPending ? '正在刷新' : '刷新数据'}
        </Button>
      </header>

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
                            <Badge variant="outline">
                              {CONFIDENCE_LABELS[decision.confidence] || '置信度待确认'}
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

