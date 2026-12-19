import { Coins, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { AgentStep } from '@/types'
import {
  agentQuoteOptionLabels,
  agentResultActionLabel,
} from '@/lib/agent/resultLabels'

/** Agent 付费任务报价卡：数字只来自工具返回，确认前明确不扣积分。 */
export default function AgentCostQuoteCard({
  step,
  onConfirm,
}: {
  step: AgentStep
  onConfirm?: () => void
}) {
  const data = step.data || {}
  const credits = Number(data.estimated_credits || 0)
  const duration = Number(data.duration || 0)
  const details = [
    ...agentQuoteOptionLabels(data),
    duration > 0 ? `${duration} 秒` : '',
  ].filter(Boolean)

  return (
    <Card className="overflow-hidden border-[var(--factory-accent)]/30 bg-[color:color-mix(in_srgb,var(--factory-accent)_5%,var(--factory-panel))]">
      <CardHeader className="border-b border-[var(--factory-accent)]/20 px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge
            variant="outline"
            className="gap-1 border-[var(--factory-accent)]/35 text-xs text-[var(--factory-accent)]"
          >
            <Coins className="h-3.5 w-3.5" />
            积分报价
          </Badge>
          <Badge variant="warning">待确认</Badge>
        </div>
        <CardTitle className="mt-2 text-lg font-semibold leading-6">
          {agentResultActionLabel(step.action, data)}
        </CardTitle>
      </CardHeader>

      <CardContent className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">预计消耗</p>
            <p className="metric-number mt-1 text-3xl font-semibold leading-none text-[var(--factory-accent)]">
              {credits}
              <span className="ml-1.5 text-sm font-medium">积分</span>
            </p>
          </div>
          {details.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {details.map((detail) => (
                <Badge key={detail} variant="outline" className="font-normal">
                  {detail}
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-1.5 text-xs leading-5 text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--factory-mint)]" />
            当前尚未扣除积分，确认后才会进入任务执行。
          </p>
          {onConfirm && (
            <Button
              type="button"
              size="sm"
              className="shrink-0"
              onClick={onConfirm}
            >
              确认并继续
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
