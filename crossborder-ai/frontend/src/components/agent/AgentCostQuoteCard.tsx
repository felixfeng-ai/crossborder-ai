import { useState } from 'react'
import { AlertTriangle, Clock3, Coins, Lock, ShieldCheck } from 'lucide-react'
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
  const [submitted, setSubmitted] = useState(false)
  const data = step.data || {}
  const credits = Number(data.estimated_credits || 0)
  const duration = Number(data.duration || 0)
  const quote =
    data.execution_quote && typeof data.execution_quote === 'object'
      ? (data.execution_quote as Record<string, unknown>)
      : null
  const quoteActions = Array.isArray(quote?.actions)
    ? (quote.actions as Array<Record<string, unknown>>)
    : []
  const primaryAction = quoteActions[0] || {}
  const blockingReasons = Array.isArray(quote?.blocking_reasons)
    ? (quote.blocking_reasons as unknown[]).map(String).filter(Boolean)
    : []
  const warnings = Array.isArray(quote?.warnings)
    ? (quote.warnings as unknown[]).map(String).filter(Boolean)
    : []
  const writesExternal =
    primaryAction.writes_external_platform === true
  const irreversible = primaryAction.irreversible === true
  const usesExternalProvider =
    primaryAction.uses_external_provider === true && !writesExternal
  const chargeMode = String(quote?.charge_mode || '')
  const expiresAtText =
    typeof quote?.expires_at === 'string' ? quote.expires_at : ''
  const expiresAt = expiresAtText ? Date.parse(expiresAtText) : NaN
  const quoteExpired = Number.isFinite(expiresAt) && expiresAt <= Date.now()
  const cannotConfirm = blockingReasons.length > 0 || quoteExpired
  const warningText =
    warnings[0] || String(primaryAction.summary || '')
  const confirmLabel =
    chargeMode === 'reserve_and_settle' && credits > 0
      ? `确认并预留 ${credits} 积分`
      : writesExternal && irreversible
        ? '确认执行平台操作'
        : '确认并继续'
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
          {onConfirm && !cannotConfirm && !submitted && (
            <Button
              type="button"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setSubmitted(true)
                onConfirm()
              }}
            >
              {confirmLabel}
            </Button>
          )}
          {submitted && (
            <Badge variant="secondary" className="shrink-0">
              已提交确认
            </Badge>
          )}
        </div>

        {quote && (
          <div className="mt-3 space-y-2 border-t border-border pt-3 text-[11px] leading-5 text-muted-foreground">
            <div className="grid gap-1.5 sm:grid-cols-2">
              <p>
                计费方式：
                <span className="font-medium text-foreground">
                  {String(quote.charge_mode_label || '以确认页为准')}
                </span>
              </p>
              <p>
                失败规则：
                <span className="font-medium text-foreground">
                  {String(quote.refund_policy_label || '以确认页为准')}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {writesExternal && (
                <Badge variant="warning" className="gap-1 font-normal">
                  <AlertTriangle className="h-3 w-3" />
                  写入真实平台
                </Badge>
              )}
              {irreversible && (
                <Badge variant="destructive" className="gap-1 font-normal">
                  <Lock className="h-3 w-3" />
                  提交后不可直接撤销
                </Badge>
              )}
              {usesExternalProvider && (
                <Badge variant="outline" className="font-normal">
                  调用外部生成服务
                </Badge>
              )}
              {expiresAtText && (
                <Badge
                  variant={quoteExpired ? 'destructive' : 'outline'}
                  className="gap-1 font-normal"
                >
                  <Clock3 className="h-3 w-3" />
                  {quoteExpired ? '报价已过期，请重新获取' : '报价 5 分钟内有效'}
                </Badge>
              )}
            </div>

            {warningText && <p>{warningText}</p>}
            {blockingReasons.length > 0 && (
              <p className="text-destructive">
                {blockingReasons.join('；')}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
