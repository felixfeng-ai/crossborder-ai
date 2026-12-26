import * as ToastPrimitive from '@radix-ui/react-toast'
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react'

import { useToastStore, type ToastVariant } from '@/stores/toastStore'
import { cn } from '@/utils/cn'

const VARIANT_STYLES: Record<ToastVariant, string> = {
  default: 'border-border',
  success: 'border-[color:rgba(157,187,173,0.42)]',
  error: 'border-[color:rgba(217,139,112,0.42)]',
}

const ICON_STYLES: Record<ToastVariant, string> = {
  default: 'text-[var(--factory-accent)]',
  success: 'text-[var(--factory-mint)]',
  error: 'text-[var(--factory-coral)]',
}

function ToastIcon({ variant }: { variant: ToastVariant }) {
  const className = cn('mt-0.5 h-4 w-4 shrink-0', ICON_STYLES[variant])
  if (variant === 'success') return <CheckCircle2 className={className} />
  if (variant === 'error') return <CircleAlert className={className} />
  return <Info className={className} />
}

export function Toaster() {
  const toasts = useToastStore((state) => state.toasts)
  const dismiss = useToastStore((state) => state.dismiss)

  return (
    <ToastPrimitive.Provider swipeDirection="right">
      {toasts.map((item) => {
        const variant = item.variant ?? 'default'
        return (
          <ToastPrimitive.Root
            key={item.id}
            open
            duration={item.duration}
            onOpenChange={(open) => {
              if (!open) dismiss(item.id)
            }}
            className={cn(
              'pointer-events-auto relative grid w-full max-w-[420px] grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-lg border bg-[var(--factory-panel)] p-4 pr-12 text-foreground shadow-[0_18px_48px_rgba(0,0,0,0.28)]',
              'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-80 data-[state=open]:slide-in-from-top-full data-[state=closed]:slide-out-to-top-full data-[swipe=end]:animate-out data-[swipe=end]:slide-out-to-right-full',
              VARIANT_STYLES[variant],
            )}
          >
            <ToastIcon variant={variant} />
            <div className="min-w-0">
              <ToastPrimitive.Title className="text-sm font-semibold leading-5">
                {item.title}
              </ToastPrimitive.Title>
              {item.description && (
                <ToastPrimitive.Description className="mt-1 break-words text-xs leading-5 text-muted-foreground">
                  {item.description}
                </ToastPrimitive.Description>
              )}
              {item.action && (
                <ToastPrimitive.Action
                  altText={item.action.label}
                  className="mt-2 inline-flex min-h-9 items-center text-xs font-medium text-[var(--factory-accent)] underline-offset-4 hover:underline"
                  onClick={() => {
                    item.action?.onClick()
                    dismiss(item.id)
                  }}
                >
                  {item.action.label}
                </ToastPrimitive.Action>
              )}
            </div>
            <ToastPrimitive.Close
              aria-label="关闭提示"
              className="absolute right-1 top-1 inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        )
      })}
      <ToastPrimitive.Viewport className="pointer-events-none fixed inset-x-0 top-0 z-[120] flex max-h-screen flex-col items-center gap-2 p-4 pt-[calc(env(safe-area-inset-top)+16px)] sm:items-end sm:p-6" />
    </ToastPrimitive.Provider>
  )
}
