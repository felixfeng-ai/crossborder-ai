import { create } from 'zustand'

/** 全局轻提示只承担即时反馈，详细错误仍由业务页面保留。 */
export type ToastVariant = 'default' | 'success' | 'error'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastOptions {
  /** 相同 key 的新提示会替换旧提示，避免连续点击堆叠。 */
  key?: string
  title: string
  description?: string
  variant?: ToastVariant
  duration?: number
  action?: ToastAction
}

export interface ToastItem extends ToastOptions {
  id: string
}

interface ToastState {
  toasts: ToastItem[]
  push: (options: ToastOptions) => string
  dismiss: (id: string) => void
  clear: () => void
}

const MAX_VISIBLE_TOASTS = 3
let toastSequence = 0

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (options) => {
    const id = `toast-${Date.now()}-${++toastSequence}`
    const variant = options.variant ?? 'default'
    const item: ToastItem = {
      ...options,
      id,
      variant,
      duration:
        options.duration ?? (variant === 'error' ? 8000 : 5000),
    }
    set((state) => {
      const remaining = options.key
        ? state.toasts.filter((toast) => toast.key !== options.key)
        : state.toasts
      return {
        toasts: [...remaining, item].slice(-MAX_VISIBLE_TOASTS),
      }
    })
    return id
  },
  dismiss: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.id !== id),
    })),
  clear: () => set({ toasts: [] }),
}))

export function toast(options: ToastOptions): string {
  return useToastStore.getState().push(options)
}

export function dismissToast(id: string): void {
  useToastStore.getState().dismiss(id)
}
