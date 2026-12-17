import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  Check,
  Loader2,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { CreativeTrendReport } from '@/types/marketingCreativeTrends'
import { toErrorMessage } from '@/utils/errorMessage'

interface CreativeTrendInlinePanelProps {
  productName: string
  market: string
  language: string
  onApply: (report: CreativeTrendReport) => void
}

interface PreviewResponse {
  result: CreativeTrendReport
}

/** 视频生成页直接分析 Facebook 公开趋势，并把结论写回当前创意输入。 */
export function CreativeTrendInlinePanel({
  productName,
  market,
  language,
  onApply,
}: CreativeTrendInlinePanelProps) {
  const [applied, setApplied] = useState(false)
  const mutation = useMutation({
    mutationFn: async () => {
      const keyword = productName.trim()
      if (keyword.length < 2) {
        throw new Error('请先填写商品名称')
      }
      const response = await apiClient.post<PreviewResponse>(
        '/creative-trends/analyze',
        {
          keyword,
          market,
          language,
          window_days: 14,
        },
      )
      return response.data
    },
    onMutate: () => setApplied(false),
  })

  useEffect(() => {
    setApplied(false)
    mutation.reset()
    // 商品或投放上下文变化后，旧趋势不能继续复用。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productName, market, language])

  const report = mutation.data?.result
  const topFormat = report?.summary.top_format === 'video'
    ? '视频'
    : report?.summary.top_format === 'image'
      ? '图片'
      : report?.summary.top_format === 'text'
        ? '纯文本'
        : '数据不足'

  return (
    <section className="border border-border bg-[var(--factory-panel)]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-border bg-background">
            <TrendingUp className="h-4 w-4 text-primary" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold">Facebook 创意趋势</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              分析近 14 天公开帖子和评论，结果可直接写入下方创意。
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11 sm:min-h-8"
          disabled={productName.trim().length < 2 || mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="mr-2 h-4 w-4" />
          )}
          {mutation.isPending ? '分析中...' : '分析公开趋势'}
        </Button>
      </div>

      {mutation.isError && (
        <p className="border-t border-border px-4 py-3 text-xs text-destructive">
          {toErrorMessage(mutation.error, 'Facebook 创意趋势分析失败')}
        </p>
      )}

      {report && (
        <div className="border-t border-border px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">样本 {report.summary.sample_size}</Badge>
            <Badge variant="outline">优势形式 {topFormat}</Badge>
            {report.summary.top_hook && (
              <Badge variant="secondary">{report.summary.top_hook}</Badge>
            )}
          </div>
          {report.recommended_video_brief?.opening_instruction && (
            <p className="mt-2 text-xs leading-5">
              {report.recommended_video_brief.opening_instruction}
            </p>
          )}
          {(report.observed_patterns || []).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
              {report.observed_patterns.slice(0, 3).map((item) => (
                <span key={item.key}>
                  {item.label} · {item.support_count} 条证据
                </span>
              ))}
            </div>
          )}
          <Button
            type="button"
            size="sm"
            className="mt-3"
            onClick={() => {
              onApply(report)
              setApplied(true)
            }}
          >
            {applied ? (
              <Check className="mr-2 h-4 w-4" />
            ) : (
              <TrendingUp className="mr-2 h-4 w-4" />
            )}
            {applied ? '已应用到创意方案' : '应用到创意方案'}
          </Button>
        </div>
      )}
    </section>
  )
}
