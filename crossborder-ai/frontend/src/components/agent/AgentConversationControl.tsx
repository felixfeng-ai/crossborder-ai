import { ChevronDown, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/utils/cn'

interface ConversationOption {
  id: string
  title: string
}

/** 紧凑对话历史控制：一个下拉选择加一个图标新建入口，不再占用整行。 */
export function AgentConversationControl({
  conversationId,
  conversations,
  onSelect,
  onNew,
  className,
}: {
  conversationId: string
  conversations: ConversationOption[]
  onSelect: (id: string) => void
  onNew: () => void
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 items-center gap-1', className)}>
      <div className="relative min-w-0">
        <select
          value={conversationId}
          onChange={(event) => onSelect(event.target.value)}
          aria-label="选择 Agent 对话"
          className="h-8 w-[132px] appearance-none truncate rounded-md border border-border bg-background pl-2.5 pr-7 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring sm:w-[180px]"
        >
          <option value="">新对话</option>
          {conversations.map((conversation) => (
            <option key={conversation.id} value={conversation.id}>
              {conversation.title || '未命名对话'}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-3 w-3 text-muted-foreground" />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        aria-label="新对话"
        title="新对话"
        onClick={onNew}
      >
        <Plus className="h-3.5 w-3.5" />
      </Button>
    </div>
  )
}
