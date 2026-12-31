import * as Dialog from '@radix-ui/react-dialog'
import { useEffect, useState } from 'react'
import {
  CalendarDays,
  Clock3,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import type {
  ManualTodoCreateInput,
  ManualTodoPriority,
  ManualTodoSummary,
} from '@/features/agent-work/types'
import {
  manualTodoAnalysisProviderLabel,
  manualTodoCategoryLabel,
  manualTodoPriorityLabel,
} from '@/lib/agent/manualTodos'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  todo?: ManualTodoSummary | null
  pending?: boolean
  analysisPending?: boolean
  error?: string
  onSubmit: (input: ManualTodoCreateInput) => Promise<void> | void
  onAnalyze?: () => Promise<void> | void
  onApplyAnalysis?: () => Promise<void> | void
  onOpenAgent?: (prompt: string) => void
}

const PRIORITY_OPTIONS: Array<{
  value: ManualTodoPriority
  label: string
}> = [
  { value: 'normal', label: '普通' },
  { value: 'attention', label: '关注' },
  { value: 'urgent', label: '紧急' },
]

export function ManualTodoDialog({
  open,
  onOpenChange,
  todo,
  pending = false,
  analysisPending = false,
  error = '',
  onSubmit,
  onAnalyze,
  onApplyAnalysis,
  onOpenAgent,
}: Props) {
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [dueTime, setDueTime] = useState('')
  const [priority, setPriority] = useState<ManualTodoPriority>('normal')
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (!open) return
    setTitle(todo?.title || '')
    setNotes(todo?.notes || '')
    setDueDate(todo?.due_date || '')
    setDueTime(
      todo?.due_precision === 'datetime' ? todo.due_time || '' : '',
    )
    setPriority(todo?.priority || 'normal')
    setLocalError('')
  }, [open, todo?.id, todo?.version])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setLocalError('先写下要处理的事情')
      return
    }
    if (dueTime && !dueDate) {
      setLocalError('填写时间前需要先选择日期')
      return
    }
    setLocalError('')
    await onSubmit({
      title: cleanTitle,
      notes: notes.trim() || null,
      due_date: dueDate || null,
      due_time: dueTime || null,
      priority,
    })
  }

  const analysis = todo?.analysis
  const analysisReady =
    analysis?.status === 'completed' && Boolean(analysis.summary)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/65 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] max-h-[calc(100dvh-28px)] w-[calc(100%-28px)] max-w-[560px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto border border-[var(--factory-line-strong)] bg-[var(--factory-panel)] shadow-2xl outline-none">
          <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div>
              <Dialog.Title className="text-base font-semibold">
                {todo ? '编辑待办' : '添加待办'}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs leading-5 text-muted-foreground">
                到期的待办会出现在对应日期的今日工作。
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="关闭"
                className="flex h-10 w-10 items-center justify-center border border-border text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </header>

          <form onSubmit={(event) => void submit(event)} className="space-y-4 px-5 py-5">
            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">要处理什么</span>
              <input
                value={title}
                maxLength={120}
                autoFocus
                onChange={(event) => setTitle(event.target.value)}
                placeholder="例如：周五确认工厂打样"
                className="h-11 w-full border border-border bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus:border-foreground"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">补充说明</span>
              <textarea
                value={notes}
                maxLength={2000}
                rows={3}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="需要核对的信息、联系人要求或下一步"
                className="w-full resize-none border border-border bg-background px-3 py-2.5 text-sm leading-6 outline-none placeholder:text-muted-foreground focus:border-foreground"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarDays className="h-3.5 w-3.5" />
                  日期
                </span>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  className="h-11 w-full border border-border bg-background px-3 text-sm outline-none focus:border-foreground"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock3 className="h-3.5 w-3.5" />
                  时间（可选）
                </span>
                <input
                  type="time"
                  value={dueTime}
                  onChange={(event) => setDueTime(event.target.value)}
                  className="h-11 w-full border border-border bg-background px-3 text-sm outline-none focus:border-foreground"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">优先级</span>
              <div className="grid grid-cols-3 border border-border bg-background p-1">
                {PRIORITY_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={priority === option.value}
                    onClick={() => setPriority(option.value)}
                    className={
                      priority === option.value
                        ? 'min-h-9 bg-foreground text-xs font-medium text-background'
                        : 'min-h-9 text-xs text-muted-foreground transition-colors hover:text-foreground'
                    }
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {analysisReady && (
              <section className="border border-border bg-[var(--factory-ground)] p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-medium">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--factory-accent)]" />
                    {manualTodoAnalysisProviderLabel(analysis)}
                  </h3>
                  <span className="text-[11px] text-muted-foreground">
                    {manualTodoCategoryLabel(analysis?.category)}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  {analysis?.summary}
                </p>
                {(analysis?.checklist || []).length > 0 && (
                  <ol className="mt-3 space-y-1.5">
                    {(analysis?.checklist || []).map((item) => (
                      <li
                        key={item}
                        className="flex gap-2 text-xs leading-5 text-foreground"
                      >
                        <span className="mt-2 h-1 w-1 shrink-0 bg-[var(--factory-accent)]" />
                        {item}
                      </li>
                    ))}
                  </ol>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {analysis?.suggested_priority &&
                    analysis.suggested_priority !== todo?.priority &&
                    onApplyAnalysis && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => void onApplyAnalysis()}
                      >
                        采用为
                        {manualTodoPriorityLabel(
                          analysis.suggested_priority,
                        )}{' '}
                        优先级
                      </Button>
                    )}
                  {analysis?.suggested_agent_prompt && onOpenAgent && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        onOpenAgent(analysis.suggested_agent_prompt || '')
                      }
                    >
                      交给小 Veya
                    </Button>
                  )}
                </div>
              </section>
            )}

            {todo && onAnalyze && !analysisReady && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={analysisPending}
                onClick={() => void onAnalyze()}
              >
                {analysisPending ? (
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 h-3.5 w-3.5" />
                )}
                让 Veya 分析这条待办
              </Button>
            )}

            {(localError || error) && (
              <p role="alert" className="text-xs text-destructive">
                {localError || error}
              </p>
            )}

            <footer className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
              <Dialog.Close asChild>
                <Button type="button" variant="outline">
                  取消
                </Button>
              </Dialog.Close>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {todo ? '保存修改' : '保存待办'}
              </Button>
            </footer>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
