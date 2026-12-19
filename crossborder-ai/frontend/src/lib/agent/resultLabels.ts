import { getActionLabel } from './actionLabels'

const VIDEO_STATUS_LABELS: Record<string, string> = {
  brief_ready: '方案已就绪',
  pending: '等待开始',
  queued: '排队中',
  processing: '渲染中',
  rendering: '渲染中',
  running: '渲染中',
  succeeded: '已完成',
  completed: '已完成',
  failed: '执行失败',
  cancelled: '已取消',
}

const IMAGE_MODE_LABELS: Record<string, string> = {
  product_scene: '场景营销图',
  free_creation: '创意图片',
  platform_white: '平台白底图',
  legacy: '商品图片',
}

const QUALITY_LABELS: Record<string, string> = {
  fast: '快速质量',
  standard: '标准质量',
  hd: '高清质量',
  draft: '草稿质量',
}

/** 把视频任务内部状态转换为卖家可读中文。 */
export function agentVideoStatusLabel(status: string): string {
  return VIDEO_STATUS_LABELS[status] || '状态已更新'
}

/** 报价卡只展示面向卖家的模式和规格标签，不暴露工具参数。 */
export function agentQuoteOptionLabels(data: Record<string, unknown>): string[] {
  const mode = String(data.mode || '')
  const quality = String(data.quality_tier || '')
  const aspectRatio = String(data.aspect_ratio || '')
  return [
    mode ? IMAGE_MODE_LABELS[mode] || getActionLabel('generate_image_asset') : '',
    quality ? QUALITY_LABELS[quality] || '' : '',
    aspectRatio,
  ].filter(Boolean)
}

/** 根据动作与真实参数生成用户可读任务名称。 */
export function agentResultActionLabel(
  action: string,
  data: Record<string, unknown>,
): string {
  if (action === 'create_marketing_video_plan') return '营销视频方案'
  if (action === 'generate_image_asset') {
    const mode = String(data.mode || '')
    const label = IMAGE_MODE_LABELS[mode]
    return label ? `生成${label}` : '生成商品图片'
  }
  return getActionLabel(action)
}
