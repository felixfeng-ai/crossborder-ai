export interface DecisionFocusInput {
  pendingCount: number
  dataHealth: string
}

export interface DecisionFocusCopy {
  tone: 'attention' | 'quiet' | 'clear'
  title: string
  description: string
}

/** 营销决策首屏先回答“今天是否需要我判断”，再展示明细。 */
export function decisionFocusCopy({
  pendingCount,
  dataHealth,
}: DecisionFocusInput): DecisionFocusCopy {
  if (pendingCount > 0) {
    return {
      tone: 'attention',
      title: `有 ${pendingCount} 项决策等你判断`,
      description: '先看建议和证据，再决定暂停、调整还是继续投放。',
    }
  }
  if (dataHealth === 'empty') {
    return {
      tone: 'quiet',
      title: '还没有足够数据',
      description: '同步广告与订单事实后，这里会直接告诉你今天该处理什么。',
    }
  }
  if (dataHealth === 'warning') {
    return {
      tone: 'quiet',
      title: '数据还需要补齐',
      description: '先检查缺失成本和归因覆盖，再依据利润结果做判断。',
    }
  }
  return {
    tone: 'clear',
    title: '今天没有待处理决策',
    description: '投放利润和数据健康正常，继续按当前节奏执行即可。',
  }
}

/** 对卖家只解释利润口径，不展示内部公式版本号。 */
export function profitAssumptionCopy(
  currency: string,
  _formulaVersion?: string | null,
  warning?: string | null,
): string {
  const resolvedWarning = warning?.trim()
  if (resolvedWarning) return resolvedWarning
  return `贡献利润按统一成本口径计算，金额以 ${currency || 'USD'} 显示。`
}
