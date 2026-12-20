import { beforeEach, describe, expect, it } from 'vitest'

import { toast, useToastStore } from './toastStore'

describe('toastStore', () => {
  beforeEach(() => {
    useToastStore.getState().clear()
  })

  it('相同业务 key 的提示替换旧提示', () => {
    toast({ key: 'publish', title: '正在发布', variant: 'default' })
    toast({ key: 'publish', title: '发布失败', variant: 'error' })

    const toasts = useToastStore.getState().toasts
    expect(toasts).toHaveLength(1)
    expect(toasts[0].title).toBe('发布失败')
    expect(toasts[0].variant).toBe('error')
  })

  it('最多保留三条提示并允许主动关闭', () => {
    const first = toast({ title: '第一条' })
    toast({ title: '第二条' })
    toast({ title: '第三条' })
    toast({ title: '第四条' })

    expect(useToastStore.getState().toasts).toHaveLength(3)
    expect(useToastStore.getState().toasts.some((item) => item.id === first)).toBe(
      false,
    )

    const remainingId = useToastStore.getState().toasts[0].id
    useToastStore.getState().dismiss(remainingId)
    expect(useToastStore.getState().toasts).toHaveLength(2)
  })
})
