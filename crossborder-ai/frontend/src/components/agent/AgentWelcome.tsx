import { AssistantMark } from '@/components/brand/AssistantMark'
import type { AgentWorkspaceCopy } from '@/lib/agent/workspace'
import { cn } from '@/utils/cn'

/** Agent 空态：先建立小 Veya 的身份，再给出少量清晰能力，不使用通用聊天气泡。 */
export function AgentWelcome({
  workspace,
}: {
  workspace: AgentWorkspaceCopy
}) {
  return (
    <section
      className="max-w-[860px] py-3 sm:py-5"
      aria-label={`${workspace.label}开场`}
    >
      <div className="flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center">
          <AssistantMark className="h-11 w-11" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--factory-accent)]">
            小 Veya · {workspace.label}
          </p>
          <h2 className="mt-1.5 text-2xl font-semibold leading-tight text-foreground sm:text-[28px]">
            {workspace.emptyTitle}
          </h2>
          <p className="mt-2.5 max-w-[58ch] text-sm leading-6 text-muted-foreground">
            {workspace.emptySummary}
          </p>
        </div>
      </div>

      <div className="mt-7 grid border-t border-border sm:grid-cols-2">
        {workspace.capabilities.map((capability, index) => (
          <div
            key={capability.label}
            className={cn(
              'flex min-h-[68px] items-start gap-3 border-b border-border py-3.5',
              index % 2 === 1 && 'sm:border-l sm:border-border sm:pl-5',
              index % 2 === 0 && 'sm:pr-5',
            )}
          >
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--factory-accent)]" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                {capability.label}
              </p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                {capability.detail}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
