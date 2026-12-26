import type { ReactNode } from 'react'

import { cn } from '@/utils/cn'

/** 标准经营页面标题：统一字号和说明宽度，避免每页自行定义标题特例。 */
export function PageHeader({
  title,
  description,
  actions,
  bordered = false,
  className,
}: {
  title: string
  description?: string
  actions?: ReactNode
  bordered?: boolean
  className?: string
}) {
  return (
    <header
      className={cn(
        'flex flex-col justify-between gap-4 sm:flex-row sm:items-start',
        bordered && 'border-b border-border pb-6',
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  )
}
