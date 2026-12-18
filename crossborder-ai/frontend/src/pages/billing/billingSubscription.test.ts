import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('账单页在线订阅管理', () => {
  it('主动取消续费必须二次确认并保留当前周期', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/billing/BillingPage.tsx'),
      'utf8',
    )
    expect(source).toContain("apiClient.get('/payments/subscription')")
    expect(source).toContain("apiClient.post('/payments/subscription/cancel')")
    expect(source).toContain('<ConfirmDialog')
    expect(source).toContain('取消自动续费')
    expect(source).toContain('当前周期权益保留至')
    expect(source).toContain('cancel_at_period_end')
  })
})
