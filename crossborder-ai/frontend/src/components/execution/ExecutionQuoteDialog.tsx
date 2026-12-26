import { useEffect } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Coins,
  Loader2,
  Lock,
  X,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { ExecutionQuote } from '@/types/executionQuote'
import { cn } from '@/utils/cn'

interface ExecutionQuoteDialogProps {
  quote: ExecutionQuote | null
  confirming?: boolean
  error?: string
  onCancel: () => void
  onConfirm: () => void
}

export function ExecutionQuoteDialog({
  quote,
  confirming = false,
  error = '',
  onCancel,
  onConfirm,
}: ExecutionQuoteDialogProps) {
  useEffect(() => {
    if (!quote) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !confirming) onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirming, onCancel, quote])

  if (!quote) return null
  const action = quote.actions?.[0]
  const expiresAt = quote.expires_at ? Date.parse(quote.expires_at) : NaN
  const expired = Number.isFinite(expiresAt) && expiresAt <= Date.now()
  const blockers = [
    ...(quote.blocking_reasons || []),
    ...(expired ? ['报价已过期，请重新获取'] : []),
  ]
  const cannotConfirm = blockers.length > 0
  const confirmLabel =
    quote.charge_mode === 'reserve_and_settle' && quote.total_credits > 0
      ? `确认并预留 ${quote.total_credits} 积分`
      : quote.charge_mode === 'after_success' && quote.total_credits > 0
        ? `确认并开始（成功后扣 ${quote.total_credits} 积分）`
      : quote.total_credits > 0
        ? `确认并消耗 ${quote.total_credits} 积分`
        : action?.writes_external_platform
          ? '确认执行平台操作'
          : '确认继续'

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !confirming) onCancel()
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="execution-quote-title"
        data-execution-quote-dialog="true"
        className="w-full max-w-xl border border-border bg-[var(--factory-panel)] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-[color:var(--factory-accent)]/35 bg-[color:var(--factory-accent)]/10 text-[var(--factory-accent)]">
              <Coins className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[var(--factory-accent)]">
                执行报价
              </p>
              <h2
                id="execution-quote-title"
                className="mt-1 text-base font-semibold leading-6"
              >
                {action?.title || quote.title}
              </h2>
            </div>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-9 w-9 shrink-0"
            disabled={confirming}
            onClick={onCancel}
            aria-label="关闭执行报价"
          >
            <X className="h-4 w-4" />
          </Button>
        </header>

        <div className="space-y-4 px-5 py-4">
          <div className="grid grid-cols-2 gap-3 border border-border bg-background p-3">
            <div>
              <p className="text-[11px] text-muted-foreground">预计积分</p>
              <p className="metric-number mt-1 text-2xl font-semibold">
                {quote.total_credits}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-muted-foreground">当前余额</p>
              <p className="metric-number mt-1 text-2xl font-semibold">
                {quote.available_credits}
              </p>
            </div>
          </div>

          <div className="grid gap-2 text-xs sm:grid-cols-2">
            <p className="border border-border px-3 py-2">
              <span className="text-muted-foreground">计费方式：</span>
              {quote.charge_mode_label}
            </p>
            <p className="border border-border px-3 py-2">
              <span className="text-muted-foreground">失败规则：</span>
              {quote.refund_policy_label}
            </p>
          </div>

          <div className="border border-border px-3 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-medium">{action?.summary || quote.summary}</p>
              {action?.writes_external_platform && (
                <Badge variant="warning" className="gap-1 font-normal">
                  <AlertTriangle className="h-3 w-3" />
                  写入真实平台
                </Badge>
              )}
              {action?.irreversible && (
                <Badge variant="destructive" className="gap-1 font-normal">
                  <Lock className="h-3 w-3" />
                  不可直接撤销
                </Badge>
              )}
              {action?.uses_external_provider && !action.writes_external_platform && (
                <Badge variant="outline" className="font-normal">
                  调用外部生成服务
                </Badge>
              )}
            </div>
            {action?.platform && action.platform !== 'internal' && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                目标平台：{action.platform} · 目标：{action.target_id || '当前对象'}
              </p>
            )}
          </div>

          {(quote.warnings?.length || 0) > 0 && (
            <div className="space-y-1 border border-[color:var(--factory-warning)]/30 bg-[color:var(--factory-warning)]/8 px-3 py-2 text-[11px] leading-5">
              {quote.warnings.map((item) => (
                <p key={item} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--factory-warning)]" />
                  {item}
                </p>
              ))}
            </div>
          )}

          {quote.expires_at && (
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Clock3 className="h-3.5 w-3.5" />
              {expired
                ? '报价已过期，请关闭后重新获取'
                : `报价有效期至 ${new Date(quote.expires_at).toLocaleTimeString('zh-CN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`}
            </p>
          )}

          {blockers.length > 0 && (
            <div
              role="alert"
              className="space-y-1 border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs leading-5 text-destructive"
            >
              {blockers.map((item) => (
                <p key={item}>{item}</p>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </div>

        <footer className="flex flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--factory-mint)]" />
            确认前不会扣积分，也不会执行副作用
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={confirming}
              onClick={onCancel}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={confirming || cannotConfirm}
              onClick={onConfirm}
              className={cn(cannotConfirm && 'pointer-events-none')}
            >
              {confirming && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              {confirming ? '正在确认...' : confirmLabel}
            </Button>
          </div>
        </footer>
      </section>
    </div>
  )
}
