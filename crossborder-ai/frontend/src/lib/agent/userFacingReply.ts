const SEVERITY_LABELS: Record<string, string> = {
  critical: '需立即处理',
  error: '需立即处理',
  warning: '需要关注',
  info: '一般提醒',
}

const HIDDEN_LINE =
  /^\s*(?:[-*]\s*)?(?:商品\s*ID|详情链接|操作链接|资源\s*ID)\s*[：:].*$/gim
const UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
const INTERNAL_PATH_PATTERN = /\/app\/[A-Za-z0-9_?=&./:-]+/g
const SEVERITY_PATTERN = /\b(critical|error|warning|info)\b/gi

/** 清理模型回答中的内部字段、主键和路由，旧历史消息在展示时也会经过这里。 */
export function sanitizeAgentReply(value: string): string {
  let text = String(value || '').replace(/\r\n?/g, '\n')

  text = text.replace(HIDDEN_LINE, '')
  text = text.replace(
    /无\s*(?:critical|error)\s*(?:和|与|、|及)\s*warning\s*级(?:预警|提醒|风险)?[。.!！]?/gi,
    '目前没有其他需要立即处理或关注的事项。',
  )
  text = text.replace(
    /无\s*(?:critical|error)\s*级(?:预警|提醒|风险)?[。.!！]?/gi,
    '目前没有需要立即处理的事项。',
  )
  text = text.replace(
    /无\s*warning\s*级(?:预警|提醒|风险)?[。.!！]?/gi,
    '目前没有需要关注的事项。',
  )
  text = text.replace(
    /商品\s*ID\s*[：:]\s*[0-9a-f-]{8,}/gi,
    '该商品',
  )
  text = text.replace(
    /详情链接\s*[：:]\s*\/app\/[^\s，。；;）)]+/gi,
    '对应页面',
  )
  text = text.replace(UUID_PATTERN, '')
  text = text.replace(INTERNAL_PATH_PATTERN, '对应页面')
  text = text.replace(SEVERITY_PATTERN, (token) => {
    return SEVERITY_LABELS[token.toLowerCase()] || '一般提醒'
  })

  text = text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text || '结果已整理，请查看对应页面。'
}
