import {
  ArrowRight,
  Clapperboard,
  Megaphone,
  SearchCheck,
  TrendingUp,
} from 'lucide-react'

/**
 * 首页首屏只展示一个明确示例：同一次选品判断如何继续进入营销下一步。
 */
export function LandingDecisionPreview({
  onOpenMarketing,
  onStartSelection,
}: {
  onOpenMarketing: () => void
  onStartSelection: () => void
}) {
  return (
    <aside
      className="landing-panel w-full overflow-hidden rounded-lg"
      aria-label="选品与营销工作流示例"
      data-landing-preview
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <p className="text-sm font-medium text-foreground">
            一个任务，两段结果
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Terra Body Oil · 美国市场
          </p>
        </div>
        <span className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground">
          示例
        </span>
      </div>

      <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-4 p-5 sm:grid-cols-[88px_minmax(0,1fr)]">
        <img
          src="/demo/terra-body-oil.webp"
          alt="Terra Body Oil 商品图"
          className="aspect-square w-full rounded-md border border-border object-cover"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--factory-accent)]">
              <SearchCheck className="h-3.5 w-3.5" aria-hidden="true" />
              选品结论
            </span>
            <span className="rounded-md bg-[color-mix(in_srgb,var(--factory-success)_14%,transparent)] px-2 py-0.5 text-[11px] font-medium text-[var(--factory-success)]">
              建议进入小批量测试
            </span>
          </div>
          <h2 className="mt-2 text-base font-semibold leading-6 text-foreground">
            Terra Body Oil 身体护理油
          </h2>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
            需求场景明确；继续核实成本、认证与授权后推进。
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
            <span className="landing-chip rounded px-2 py-1">身体护理</span>
            <span className="landing-chip rounded px-2 py-1">礼赠场景</span>
            <span className="landing-chip rounded px-2 py-1">美国市场</span>
          </div>
        </div>
      </div>

      <div className="border-t border-border px-5 py-5">
        <div className="flex items-center gap-2">
          <Megaphone
            className="h-3.5 w-3.5 text-[var(--factory-accent)]"
            aria-hidden="true"
          />
          <p className="text-xs font-medium text-foreground">营销下一步</p>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3 sm:gap-0">
          {[
            {
              icon: TrendingUp,
              label: '创意方向',
              value: '节日礼赠与日常护理',
            },
            {
              icon: Clapperboard,
              label: '内容生产',
              value: '15 秒营销成片',
            },
            {
              icon: Megaphone,
              label: '投放准备',
              value: 'YouTube 暂停草稿',
            },
          ].map((item, index) => {
            const Icon = item.icon
            return (
              <div
                key={item.label}
                className={[
                  'min-w-0 border-t border-border pt-3',
                  'sm:border-t-0 sm:pt-0',
                  index > 0
                    ? 'sm:border-l sm:border-border sm:pl-4'
                    : 'sm:pl-0',
                ].join(' ')}
              >
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Icon
                    className="h-3.5 w-3.5 text-[var(--factory-accent)]"
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </div>
                <p className="mt-1.5 text-xs font-medium leading-5 text-foreground">
                  {item.value}
                </p>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border bg-[var(--factory-side)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <button
          type="button"
          onClick={onStartSelection}
          className="inline-flex min-h-11 items-center justify-center rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          重新输入选品问题
        </button>
        <button
          type="button"
          onClick={onOpenMarketing}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-2 text-xs font-medium text-foreground hover:text-[var(--factory-accent)]"
        >
          用这张商品图生成营销视频
          <ArrowRight
            className="h-3.5 w-3.5 text-[var(--factory-accent)]"
            aria-hidden="true"
          />
        </button>
      </div>
    </aside>
  )
}
