import { describe, expect, it } from 'vitest'

import type { WorkItemDetail } from '@/features/agent-work/types'
import {
  manualTodoCategoryLabel,
  manualTodoDueLabel,
  manualTodoFromWorkItem,
  manualTodoPriorityLabel,
} from './manualTodos'

describe('manual todo presentation', () => {
  it('展示中文优先级与分析分类', () => {
    expect(manualTodoPriorityLabel('attention')).toBe('需要关注')
    expect(manualTodoPriorityLabel('urgent')).toBe('紧急')
    expect(manualTodoCategoryLabel('supplier')).toBe('供应商与打样')
  })

  it('按工作区日期展示今天、未来和逾期状态', () => {
    const now = new Date('2026-12-31T08:00:00.000Z')
    const base = {
      status: 'waiting_user',
      is_overdue: false,
      due_time: null,
      due_precision: 'date' as const,
      timezone: 'Asia/Shanghai',
    }
    expect(
      manualTodoDueLabel({ ...base, due_date: '2026-12-31' }, now),
    ).toBe('今天')
    expect(
      manualTodoDueLabel({ ...base, due_date: '2027-01-03' }, now),
    ).toBe('1月3日')
    expect(
      manualTodoDueLabel(
        { ...base, due_date: '2026-12-30', is_overdue: true },
        now,
      ),
    ).toBe('已逾期')
    expect(
      manualTodoDueLabel(
        { ...base, status: 'succeeded', due_date: '2026-12-31' },
        now,
      ),
    ).toBe('已完成')
  })

  it('从 WorkItem 详情恢复手动待办元数据', () => {
    const item = {
      id: 'todo-1',
      kind: 'manual_todo',
      summary: '补货说明',
      result: {
        manual_todo: {
          notes: '周五前确认数量',
          due_date: '2027-01-03',
          due_time: '18:00',
          due_precision: 'datetime',
          timezone: 'Asia/Shanghai',
          analysis: {
            status: 'completed',
            provider: 'deepseek',
            summary: '库存事项',
          },
        },
      },
    } as unknown as WorkItemDetail
    expect(manualTodoFromWorkItem(item)).toMatchObject({
      notes: '周五前确认数量',
      dueDate: '2027-01-03',
      dueTime: '18:00',
      analysis: { provider: 'deepseek' },
    })
  })
})
