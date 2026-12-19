import { Link } from 'react-router-dom'
import {
  Clock3,
  Coins,
  Film,
  MapPin,
  Sparkles,
  Target,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { AgentStep } from '@/types'
import { agentVideoStatusLabel } from '@/lib/agent/resultLabels'

/** 营销视频 Brief 结果卡：展示真实项目状态、预计积分和下一步入口。 */
export default function MarketingVideoPlanCard({ step }: { step: AgentStep }) {
  const data = step.data || {}
  const title = String(data.title || step.summary || '营销视频方案')
  const platform = String(data.platform || 'TikTok')
  const market = String(data.market || 'US')
  const duration = Number(data.duration || 0)
  const credits = Number(data.estimated_credits || 0)
  const renderStarted = data.render_started === true
  const status = agentVideoStatusLabel(String(data.status || 'brief_ready'))
  const projectId = String(data.project_id || '')
  const fallbackHref = projectId
    ? `/app/videos?tab=marketing&project=${encodeURIComponent(projectId)}`
    : ''
  const primary = step.links?.find((link) => link.href) || (
    fallbackHref ? { label: '查看营销方案', href: fallbackHref } : null
  )

  return (
    <Card className="overflow-hidden border-[var(--factory-line-strong)] bg-background">
      <CardHeader className="border-b border-border px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge
            variant="outline"
            className="gap-1 border-[var(--factory-accent)]/35 bg-[var(--factory-accent)]/8 text-xs text-[var(--factory-accent)]"
          >
            <Film className="h-3.5 w-3.5" />
            营销视频方案
          </Badge>
          <Badge
            variant="outline"
            className={
              renderStarted
                ? 'border-[var(--factory-mint)]/35 text-[var(--factory-mint)]'
                : 'border-[var(--factory-accent)]/35 text-[var(--factory-accent)]'
            }
          >
            {renderStarted ? '已开始渲染' : '待确认渲染'}
          </Badge>
        </div>
        <CardTitle className="mt-2.5 text-xl font-semibold leading-7">
          {title}
        </CardTitle>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Target className="h-3.5 w-3.5 text-[var(--factory-accent)]" />
            {platform}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" />
            {market}
          </span>
          <span>{status}</span>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Metric
            icon={Clock3}
            label="视频时长"
            value={duration > 0 ? `${duration} 秒` : '-'}
          />
          <Metric
            icon={Coins}
            label="预计渲染"
            value={credits > 0 ? `${credits} 积分` : '-'}
            accent
          />
          <Metric
            icon={Sparkles}
            label="当前阶段"
            value={renderStarted ? '渲染中' : status}
          />
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-muted-foreground">
            {renderStarted
              ? '视频任务已进入渲染流程，可在营销视频工作台查看镜头进度。'
              : '方案与分镜已保存，尚未开始视频渲染；确认后才进入执行。'}
          </p>
          {primary && (
            <Button asChild size="sm" className="shrink-0">
              <Link to={primary.href}>{primary.label}</Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function Metric({
  icon: Icon,
  label,
  value,
  accent = false,
}: {
  icon: typeof Clock3
  label: string
  value: string
  accent?: boolean
}) {
  return (
    <div className="border border-border bg-[var(--factory-panel)] px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <p
        className={
          accent
            ? 'metric-number mt-1.5 text-xl font-semibold text-[var(--factory-accent)]'
            : 'mt-1.5 text-sm font-semibold'
        }
      >
        {value}
      </p>
    </div>
  )
}
