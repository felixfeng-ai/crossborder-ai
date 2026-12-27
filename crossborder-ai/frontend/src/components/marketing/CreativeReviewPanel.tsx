/** 将活动利润事实回流为素材建议，并把接受动作转成可追踪任务。 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Loader2,
  RefreshCw,
  TrendingUp,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  creativeReviewDecisionTone,
  creativeReviewDecisionTypeLabel,
  creativeReviewStatusLabel,
  creativeReviewStatusTone,
  isValidCreativeReviewRange,
  sortCreativeReviews,
  type CreativeReviewAcceptResult,
  type CreativeReviewListResponse,
  type CreativeReviewRunResult,
} from '@/features/marketing/creativeReview'
import { formatMarketingMetric } from '@/lib/marketing/decisions'
import { formatProfitMetric, profitQualityLabel } from '@/lib/marketing/profit'
import { toErrorMessage } from '@/utils/errorMessage'
import { cn } from '@/utils/cn'

interface CreativeReviewPanelProps {
  from: string
  to: string
  baseCurrency: string
}

function reviewIcon(decisionType: string) {
  if (decisionType === 'creative_continue') return TrendingUp
  if (decisionType === 'creative_rework') return AlertTriangle
  return CircleAlert
}

export function CreativeReviewPanel({
  from,
  to,
  baseCurrency,
}: CreativeReviewPanelProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const validRange = isValidCreativeReviewRange(from, to)

  const reviewsQuery = useQuery<CreativeReviewListResponse>({
    queryKey: ['marketing-creative-reviews', from, to],
    queryFn: async () => {
      const response = await apiClient.get('/marketing/creative-reviews', {
        params: { from, to },
      })
      return response.data
    },
    enabled: validRange,
  })

  const runMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post('/marketing/creative-reviews/run', {
        from,
        to,
      })
      return response.data as CreativeReviewRunResult
    },
    onMutate: () => {
      setActionError('')
      setActionMessage('')
    },
    onSuccess: (result) => {
      setActionMessage(
        `素材复盘已完成：新增 ${result.created} 条，更新 ${result.updated} 条，失效 ${result.expired} 条。`,
      )
      void queryClient.invalidateQueries({
        queryKey: ['marketing-creative-reviews', from, to],
      })
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '素材复盘生成失败')),
  })

  const acceptMutation = useMutation({
    mutationFn: async (recommendationId: string) => {
      const response = await apiClient.post(
        `/marketing/creative-reviews/${recommendationId}/accept`,
      )
      return response.data as CreativeReviewAcceptResult
    },
    onMutate: () => {
      setActionError('')
      setActionMessage('')
    },
    onSuccess: (result) => {
      // 后端只创建任务，不直接调用付费模型；跳转任务详情让卖家继续确认执行。
      void queryClient.invalidateQueries({
        queryKey: ['marketing-creative-reviews', from, to],
      })
      navigate(`/app/tasks/${result.work_item_id}`)
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '素材建议接受失败')),
  })

  const reviews = sortCreativeReviews(reviewsQuery.data?.items || [])
  const pendingCount = reviews.filter((item) => item.status === 'pending').length

  return (
    <section
      data-creative-review
      className="border border-border bg-[var(--factory-panel)]"
    >
      <div className="flex min-h-[58px] flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">素材复盘与下一轮</h2>
            <Badge variant={pendingCount ? 'warning' : 'outline'}>
              {pendingCount ? `${pendingCount} 条待确认` : '暂无待确认'}
            </Badge>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            按 {from} 至 {to} 的贡献利润判断继续投放、重做素材或安排下一轮小预算测试。
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11 sm:min-h-8"
          onClick={() => runMutation.mutate()}
          disabled={!validRange || runMutation.isPending}
        >
          <RefreshCw
            className={cn(
              'mr-1.5 h-4 w-4',
              runMutation.isPending && 'animate-spin',
            )}
          />
          {runMutation.isPending ? '正在复盘' : '生成复盘'}
        </Button>
      </div>

      {!validRange && (
        <div className="border-b border-border px-4 py-3 text-xs text-[var(--factory-coral)]">
          请先选择有效的利润日期范围。
        </div>
      )}
      {actionError && (
        <div
          role="alert"
          className="border-b border-[color:rgba(217,139,112,0.35)] bg-[rgba(217,139,112,0.08)] px-4 py-2 text-sm text-[color:var(--factory-coral)]"
        >
          {actionError}
        </div>
      )}
      {actionMessage && (
        <div
          role="status"
          className="flex items-start gap-2 border-b border-[color:rgba(157,187,173,0.35)] bg-[rgba(157,187,173,0.08)] px-4 py-2 text-sm text-[color:var(--factory-mint)]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {actionMessage}
        </div>
      )}

      {reviewsQuery.isLoading ? (
        <div className="grid min-h-36 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : reviewsQuery.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-6">
          <p className="text-xs text-[color:var(--factory-coral)]">
            {toErrorMessage(reviewsQuery.error, '素材复盘加载失败')}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11 sm:min-h-8"
            onClick={() => void reviewsQuery.refetch()}
          >
            重试
          </Button>
        </div>
      ) : reviews.length ? (
        <div className="divide-y divide-border">
          {reviews.map((item) => {
            const Icon = reviewIcon(item.decision_type)
            const metrics = item.evidence?.metrics
            const isAccepting =
              acceptMutation.isPending &&
              acceptMutation.variables === item.id
            return (
              <article
                key={item.id}
                className={cn(
                  'px-4 py-4',
                  item.status === 'expired' && 'opacity-70',
                )}
              >
                <div className="flex items-start gap-3">
                  <div className="grid h-9 w-9 shrink-0 place-items-center border border-border bg-background">
                    <Icon className="h-4 w-4 text-[color:var(--factory-accent)]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="min-w-0 break-words text-sm font-semibold">
                        {item.title}
                      </h3>
                      <Badge variant={creativeReviewDecisionTone(item.decision_type)}>
                        {creativeReviewDecisionTypeLabel(item.decision_type)}
                      </Badge>
                      {item.status !== 'pending' && (
                        <Badge variant={creativeReviewStatusTone(item.status)}>
                          {creativeReviewStatusLabel(item.status)}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">
                      {item.reason}
                    </p>
                    <p className="mt-2 break-words text-sm leading-5">
                      {item.recommended_action}
                    </p>

                    {metrics && (
                      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border pt-3 text-[11px] sm:grid-cols-3 xl:grid-cols-5">
                        <div>
                          <p className="text-muted-foreground">花费</p>
                          <p className="metric-number mt-0.5">
                            {formatProfitMetric(metrics.spend, baseCurrency)}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">净收入</p>
                          <p className="metric-number mt-0.5">
                            {formatProfitMetric(metrics.net_revenue, baseCurrency)}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">贡献利润</p>
                          <p className="metric-number mt-0.5">
                            {formatProfitMetric(
                              metrics.contribution_profit,
                              baseCurrency,
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">投放 ROI</p>
                          <p className="metric-number mt-0.5">
                            {metrics.roi == null
                              ? '待补全'
                              : `${(metrics.roi * 100).toFixed(2)}%`}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">订单 / 数据</p>
                          <p className="mt-0.5">
                            {formatMarketingMetric(
                              metrics.order_count ?? 0,
                              'integer',
                            )}{' '}
                            · {profitQualityLabel(item.evidence.data_quality || 'empty')}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Clock3 className="h-3.5 w-3.5" />
                        生成于 {new Date(item.created_at).toLocaleString('zh-CN')}
                      </p>
                      {item.status === 'pending' ? (
                        <Button
                          type="button"
                          size="sm"
                          className="min-h-11 sm:min-h-8"
                          onClick={() => acceptMutation.mutate(item.id)}
                          disabled={acceptMutation.isPending}
                        >
                          {isAccepting ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ArrowRight className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          接受并创建任务
                        </Button>
                      ) : item.status === 'accepted' ? (
                        <span className="flex items-center gap-1.5 text-[11px] text-[color:var(--factory-mint)]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          已进入任务中心
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          本周期数据已变化，建议失效
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="flex min-h-36 flex-col items-start justify-center gap-3 px-4 py-6">
          <div>
            <p className="text-sm font-medium">当前周期还没有素材复盘</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              先补齐成本、汇率和广告归因，再生成一周素材建议。
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            className="min-h-11 sm:min-h-8"
            onClick={() => runMutation.mutate()}
            disabled={!validRange || runMutation.isPending}
          >
            <RefreshCw
              className={cn(
                'mr-1.5 h-4 w-4',
                runMutation.isPending && 'animate-spin',
              )}
            />
            生成复盘
          </Button>
        </div>
      )}

      <div className="border-t border-border bg-background/40 px-4 py-2.5 text-[11px] leading-5 text-muted-foreground">
        接受建议只创建下一轮素材任务，不会自动调用图片、视频模型或扣除积分。
      </div>
    </section>
  )
}
