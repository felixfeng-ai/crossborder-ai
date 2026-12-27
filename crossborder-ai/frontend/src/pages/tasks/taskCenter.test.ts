import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  taskCenterSourceLabel,
  taskCenterStatusLabel,
  taskCenterStatusVariant,
} from '@/features/tasks/taskCenter'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('统一任务中心页面契约', () => {
  it('统一任务来源与状态使用可读中文标签', () => {
    expect(taskCenterSourceLabel('image')).toBe('图片')
    expect(taskCenterSourceLabel('publication')).toBe('发布')
    expect(taskCenterStatusLabel('failed')).toBe('失败')
    expect(taskCenterStatusLabel('waiting_confirmation')).toBe('等待确认')
    expect(taskCenterStatusVariant('failed')).toBe('destructive')
    expect(taskCenterStatusVariant('succeeded')).toBe('success')
  })

  it('任务中心读取真实接口并提供筛选、失败原因和安全重试入口', () => {
    const page = readSource('src/pages/tasks/TaskCenterPage.tsx')

    expect(page).toContain("apiClient.get('/task-center'")
    expect(page).toContain('task-center/${item.source_type}/${item.source_id}/retry')
    expect(page).toContain('source_type')
    expect(page).toContain('failure_reason')
    expect(page).toContain('partial_errors')
    expect(page).toContain('重试')
    expect(page).toContain('去处理')
    expect(readSource('src/App.tsx')).toContain('path="task-center"')
    expect(readSource('src/lib/navigation.ts')).toContain(
      "path: '/app/task-center'",
    )
  })
})
