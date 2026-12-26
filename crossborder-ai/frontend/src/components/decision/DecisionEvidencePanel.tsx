import { Clock3, Info, Sparkles } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import {
  confidenceLabel,
  confidenceVariant,
  evidenceOriginLabel,
  formatEvidenceTimestamp,
  type EvidenceSourceItem,
} from '@/lib/decision-evidence'
import { cn } from '@/utils/cn'

export interface DecisionEvidencePanelProps {
  title?: string
  sources: EvidenceSourceItem[]
  confidence?: string | null
  updatedAt?: string | null
  sampleSize?: number | null
  sampleLabel?: string
  modelGenerated?: boolean
  costNote?: string | null
  assumptions?: string[]
  compact?: boolean
  className?: string
}

/**
 * 统一展示 AI 经营结论的证据来源、置信度、时间与限制。
 * 组件只呈现已知口径，不把缺失置信度或时间包装成确定事实。
 */
export function DecisionEvidencePanel({
  title = '决策依据',
  sources,
  confidence,
  updatedAt,
  sampleSize,
  sampleLabel = '样本量',
  modelGenerated = false,
  costNote,
  assumptions = [],
  compact = false,
  className,
}: DecisionEvidencePanelProps) {
  const showConfidence = confidence !== undefined
  const normalizedAssumptions = assumptions
    .map((item) => String(item || '').trim())
    .filter(Boolean)

  return (
    <section
      data-decision-evidence="true"
      aria-label={title}
      className={cn(
        'border border-border bg-[var(--factory-panel)] text-[var(--factory-ink)]',
        compact ? 'px-3 py-2.5' : 'px-3.5 py-3',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Info
            className="h-3.5 w-3.5 shrink-0 text-[var(--factory-accent)]"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold">{title}</span>
          {modelGenerated && (
            <Badge variant="warning" className="gap-1 text-[11px] font-normal">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              模型估算
            </Badge>
          )}
        </div>
        {showConfidence && (
          <Badge
            variant={confidenceVariant(confidence)}
            className="text-[11px] font-normal"
          >
            {confidenceLabel(confidence)}
          </Badge>
        )}
      </div>

      {sources.length > 0 && (
        <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {sources.map((source) => (
            <li
              key={`${source.origin}:${source.label}`}
              className="min-w-0 border-l border-border pl-2.5"
            >
              <p className="truncate text-xs font-medium">{source.label}</p>
              <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                {evidenceOriginLabel(source.origin)}
                {source.detail ? ` · ${source.detail}` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2 text-[11px] leading-5 text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Clock3 className="h-3 w-3" aria-hidden="true" />
          更新时间：{formatEvidenceTimestamp(updatedAt)}
        </span>
        {sampleSize != null && (
          <span>
            {sampleLabel}：{sampleSize.toLocaleString('zh-CN')}
          </span>
        )}
        {costNote && <span>{costNote}</span>}
      </div>

      {normalizedAssumptions.length > 0 && (
        <div className="mt-2 border-t border-border pt-2">
          <p className="text-[11px] font-medium text-muted-foreground">
            口径与限制
          </p>
          <ul className="mt-1 space-y-1">
            {normalizedAssumptions.map((item) => (
              <li
                key={item}
                className="flex items-start gap-1.5 text-[11px] leading-4 text-muted-foreground"
              >
                <span
                  className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--factory-faint)]"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
