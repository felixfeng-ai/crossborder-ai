import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { parseProductLaunchSnapshot } from '@/features/products/journey'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('商品上架可恢复任务详情', () => {
  it('解析持久任务中的阶段、缺失项和下一步', () => {
    const snapshot = parseProductLaunchSnapshot({
      product_id: 'product-1',
      product_title: '保温杯',
      completion_percent: 25,
      current_stage: 'listing_ready',
      missing_items: ['平台 Listing'],
      stages: [
        {
          id: 'product_ready',
          label: '商品资料',
          status: 'completed',
          detail: '已就绪',
        },
      ],
      next_action: {
        id: 'listing.create',
        title: '生成首条平台 Listing',
        reason: '商品资料已就绪',
        href: '/app/content?product=product-1',
        estimated_credits: 1,
        kind: 'agent',
        priority: 92,
        capability: 'content_workbench',
        blocking: true,
        product_id: 'product-1',
        product_title: '保温杯',
      },
      last_agent_task: {
        task_id: 'task-1',
        status: 'succeeded',
        summary: '已检查 Listing',
        error: null,
      },
    })

    expect(snapshot).not.toBeNull()
    expect(snapshot?.completion_percent).toBe(25)
    expect(snapshot?.stages[0].status).toBe('completed')
    expect(snapshot?.next_action?.estimated_credits).toBe(1)
    expect(snapshot?.last_agent_task?.task_id).toBe('task-1')
  })

  it('任务详情页复用同一快照并保留下一步入口', () => {
    const page = readSource('src/pages/agent-work/WorkItemPage.tsx')

    expect(page).toContain("item.kind === 'product_launch'")
    expect(page).toContain('parseProductLaunchSnapshot')
    expect(page).toContain('商品上架进度')
    expect(page).toContain('launchNextAction.href')
    expect(page).toContain('最近 Agent 任务')
  })
})
