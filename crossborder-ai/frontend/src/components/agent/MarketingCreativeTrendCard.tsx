import {
  BarChart3,
  ExternalLink,
  Film,
  Flame,
  Image as ImageIcon,
  MessageCircle,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Type,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type {
  CreativeTrendEvidencePost,
  CreativeTrendReport,
} from '@/types/marketingCreativeTrends'

const FORMAT_LABELS: Record<string, string> = {
  video: '视频',
  image: '图片',
  text: '纯文本',
}

/**
 * Facebook 公开创意趋势卡。
 *
 * 以 Agent 结论为主角，展示可复算的公开互动、观察模式和来源帖；
 * 不把公开互动包装成广告曝光、转化率或 ROAS。
 */
export default function MarketingCreativeTrendCard({
  report,
}: {
  report: CreativeTrendReport
}) {
  const summary = report.summary
  const formats = Object.entries(report.format_breakdown || {})
  const patterns = report.observed_patterns || []
  const brief = report.recommended_video_brief

  return (
    <Card className="overflow-hidden border-primary/20 bg-background">
      <CardHeader className="border-b border-border/70 px-3 pb-2 pt-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <TrendingUp className="h-3.5 w-3.5 text-primary" />
              Facebook 创意趋势
            </CardTitle>
            <p className="mt-1 truncate text-[11px] text-muted-foreground">
              {report.keyword} · {report.window.start} 至 {report.window.end}
            </p>
          </div>
          <Badge variant="outline" className="text-[11px] font-normal">
            {report.status === 'completed' ? '公开样本' : '数据不足'}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 px-3 py-3">
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
          <SummaryStat
            label="公开帖子"
            value={String(summary.sample_size)}
          />
          <SummaryStat
            label="评论样本"
            value={String(summary.comments_sampled)}
          />
          <SummaryStat
            label="优势形式"
            value={
              summary.top_format
                ? FORMAT_LABELS[summary.top_format] || summary.top_format
                : '不足'
            }
          />
          <SummaryStat
            label="互动中位数"
            value={formatNumber(summary.top_format_median_engagement)}
          />
        </div>

        {summary.top_hook && (
          <div className="flex items-start gap-2 border-t border-border/70 pt-3">
            <Flame className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground">最高互动开头</p>
              <p className="text-sm font-medium leading-6">{summary.top_hook}</p>
            </div>
          </div>
        )}

        {formats.length > 0 && (
          <div className="border-t border-border/70 pt-3">
            <SectionTitle icon={BarChart3} label="内容形式" />
            <div className="mt-2 divide-y divide-border/70">
              {formats.map(([format, metrics]) => (
                <div
                  key={format}
                  className="flex items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-xs">
                    <MediaIcon format={format} />
                    {FORMAT_LABELS[format] || format}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {metrics.sample_size} 条 · 互动中位数{' '}
                    {formatNumber(metrics.median_engagement)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {patterns.length > 0 && (
          <div className="border-t border-border/70 pt-3">
            <SectionTitle icon={Sparkles} label="观察模式" />
            <div className="mt-2 space-y-2">
              {patterns.slice(0, 4).map((pattern) => (
                <div key={pattern.key} className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-xs font-medium">{pattern.label}</p>
                    <Badge
                      variant="outline"
                      className="text-[11px] font-normal"
                    >
                      {pattern.support_count} 条证据
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-5 text-muted-foreground">
                    {pattern.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {brief && (
          <div className="border-t border-border/70 pt-3">
            <SectionTitle icon={Film} label="可复用视频结构" />
            {brief.opening_instruction && (
              <p className="mt-1 text-xs">{brief.opening_instruction}</p>
            )}
            {(brief.visual_sequence || []).length > 0 && (
              <ol className="mt-2 space-y-1.5">
                {(brief.visual_sequence || []).map((item, index) => (
                  <li
                    key={`${index}-${item}`}
                    className="flex items-start gap-2 text-[11px] leading-5 text-muted-foreground"
                  >
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border border-border font-mono text-[11px] text-foreground">
                      {index + 1}
                    </span>
                    {item}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {report.evidence_posts.length > 0 && (
          <div className="border-t border-border/70 pt-3">
            <SectionTitle icon={MessageCircle} label="来源帖" />
            <div className="mt-2 divide-y divide-border/70">
              {report.evidence_posts.slice(0, 3).map((post) => (
                <EvidencePost key={post.post_id} post={post} />
              ))}
            </div>
          </div>
        )}

        {report.comment_signals.length > 0 && (
          <div className="border-t border-border/70 pt-3">
            <SectionTitle icon={MessageCircle} label="评论信号" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {report.comment_signals.map((signal) => (
                <Badge
                  key={signal.key}
                  variant="outline"
                  className="text-[11px] font-normal"
                  title={(signal.examples || []).join(' / ')}
                >
                  {signal.label} · {signal.count}
                </Badge>
              ))}
            </div>
          </div>
        )}

        {(report.data_quality.limitations || []).length > 0 && (
          <details className="border-t border-border/70 pt-2">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] text-muted-foreground">
              <ShieldAlert className="h-3 w-3" />
              数据边界与局限
            </summary>
            <ul className="mt-1.5 space-y-1 pl-4 text-[11px] leading-5 text-muted-foreground">
              {(report.data_quality.limitations || []).map((item) => (
                <li key={item} className="list-disc">
                  {item}
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  )
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-sm font-semibold">{value}</p>
    </div>
  )
}

function SectionTitle({
  icon: Icon,
  label,
}: {
  icon: typeof BarChart3
  label: string
}) {
  return (
    <p className="flex items-center gap-1.5 text-[11px] font-medium">
      <Icon className="h-3 w-3 text-primary" />
      {label}
    </p>
  )
}

function EvidencePost({ post }: { post: CreativeTrendEvidencePost }) {
  return (
    <div className="py-2 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-2">
        <p className="line-clamp-2 min-w-0 text-[11px] leading-5">
          {post.message || '公开帖子未返回正文'}
        </p>
        <a
          href={post.url}
          target="_blank"
          rel="noreferrer"
          aria-label="打开 Facebook 来源帖"
          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span>{post.author?.name || 'Facebook 公开作者'}</span>
        <span>反应 {formatNumber(post.reactions_count)}</span>
        <span>评论 {formatNumber(post.comments_count)}</span>
        <span>互动评分 {formatNumber(post.engagement_score)}</span>
      </div>
    </div>
  )
}

function MediaIcon({ format }: { format: string }) {
  if (format === 'video') return <Film className="h-3.5 w-3.5" />
  if (format === 'image') return <ImageIcon className="h-3.5 w-3.5" />
  return <Type className="h-3.5 w-3.5" />
}

function formatNumber(value: number | null | undefined): string {
  if (value == null) return '-'
  if (value >= 10000) {
    return `${(value / 10000).toFixed(1).replace(/\.0$/, '')}万`
  }
  return String(value)
}
