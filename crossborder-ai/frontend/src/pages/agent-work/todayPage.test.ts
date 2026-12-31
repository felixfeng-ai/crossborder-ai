import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('today agent resilience contract', () => {
  it('后台同步失败时保留页面和最近成功数据', () => {
    const page = readSource('src/pages/agent-work/TodayPage.tsx')

    expect(page).toContain('plan.error && !plan.data')
    expect(page).toContain('timeline.error && !timeline.data')
    expect(page).toContain('<SyncNotice')
    expect(page).toContain('Promise.allSettled')
    expect(page).not.toContain('if (error)')
  })

  it('今日页只保留一个主操作并收起全零指标', () => {
    const page = readSource('src/pages/agent-work/TodayPage.tsx')

    expect(page).toContain('metricTotal > 0')
    expect(page).toContain('今天最重要')
    expect(page).toContain('下一步最佳动作')
    expect(page).toContain('plan.data?.next_actions')
    expect(page).toContain('navigate(bestNextAction.href)')
    expect(page).toContain('expected_outcome')
    expect(page).toContain('risk_note')
    expect(page).toContain('decision_prompt')
    expect(page).toContain('导入商品')
    expect(page).toContain('验证一个想法')
    expect(page).toContain('检查主图')
    expect(page).toContain('分析最近活动')
    expect(page).toContain('完整对话')
    expect(page).toContain('<CrossSurfaceComposer')
  })

  it('手动待办与 Agent 主决策分离并支持未来安排', () => {
    const page = readSource('src/pages/agent-work/TodayPage.tsx')
    const section = readSource(
      'src/components/agent-work/ManualTodoSection.tsx',
    )

    expect(page).toContain('<ManualTodoSection')
    expect(page).toContain('添加待办')
    expect(page).toContain('useManualTodosQuery(workspaceId, \'upcoming\')')
    expect(page).toContain('<ManualTodoDialog')
    expect(section).toContain('今天要做')
    expect(section).toContain('未来待办')
    expect(section).toContain('已逾期')
  })
})
