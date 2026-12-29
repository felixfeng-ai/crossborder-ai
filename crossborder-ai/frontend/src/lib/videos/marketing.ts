import type { VideoQualityTier, VideoStylePreset } from './quality'
import type { CreativeTrendReport } from '@/types/marketingCreativeTrends'

export interface MarketingVideoBrief {
  title?: string
  audience?: string
  angle?: string
  hook?: string
  script?: string
  cta?: string
  shots?: MarketingVideoShot[]
}

/** 方案生成只依赖文本和商品素材，不依赖视频渲染服务是否就绪。 */
export function canGenerateMarketingPlan(input: {
  hasSelectedAsset: boolean
  productName: string
  idea: string
  historyLoading: boolean
}): boolean {
  return (
    input.hasSelectedAsset &&
    input.productName.trim().length > 0 &&
    input.idea.trim().length >= 3 &&
    !input.historyLoading
  )
}

export interface MarketingVideoShot {
  position: number
  title: string
  purpose: string
  prompt: string
  source_text?: string | null
  start_seconds?: number
  end_seconds?: number
  duration: number
  status: string
  video_url?: string | null
  error?: string | null
}

export interface MarketingProductReference {
  asset_id: string
  role: string
  is_primary: boolean
}

/** 营销成片的项目、镜头和产品参考图契约。 */
export interface MarketingVideoProject {
  id: string
  title: string
  product_name: string
  idea: string
  platform: string
  market: string
  language: string
  duration: number
  template_id: string
  campaign_id?: string | null
  mode?: 'creative' | 'script' | string
  reference_assets?: MarketingProductReference[]
  continuity_mode?: 'natural' | string
  quality_tier?: string
  style_preset?: string
  provider?: string
  credits_per_second?: number
  script_text?: string | null
  continuity?: Record<string, unknown>
  model: string
  resolution: string
  status: string
  brief: MarketingVideoBrief
  shots: MarketingVideoShot[]
  credits_estimated: number
  credits_charged: number
  credits_refunded?: number
  video_available?: boolean
  final_video_url?: string | null
  video_stream_url?: string | null
  thumbnail_url?: string | null
  subtitle_url?: string | null
  subtitles_burned_in?: boolean
  error?: string | null
  created_at: string
  finished_at?: string | null
}

export interface MarketingTemplate {
  id: string
  name: string
  description: string
}

export interface MarketingPlatform {
  id: string
  name: string
  ratio: string
}

export interface MarketingCapabilities {
  enabled: boolean
  provider: string
  default_model: string
  default_resolution: string
  models: Array<{
    id: string
    min_duration: number
    max_duration: number
    resolutions: string[]
    credits_per_second: Record<string, number>
  }>
  platforms: MarketingPlatform[]
  marketing_templates: MarketingTemplate[]
  durations: number[]
  quality_tiers: VideoQualityTier[]
  style_presets: VideoStylePreset[]
  voice?: {
    enabled: boolean
    provider: string
    reason: string
    model: string
    voice_id: string
  }
}

export interface MarketingPipelineStep {
  id: 'brief' | 'shots' | 'assembly'
  label: string
  state: 'complete' | 'current' | 'pending' | 'failed'
}

const PROJECT_STATUS_LABELS: Record<string, string> = {
  brief_ready: '待审阅',
  rendering: '生成中',
  succeeded: '已完成',
  failed: '生成失败',
  canceled: '已取消',
}

const SHOT_STATUS_LABELS: Record<string, string> = {
  planned: '等待审批',
  queued: '排队中',
  running: '生成中',
  succeeded: '已完成',
  failed: '生成失败',
  canceled: '已取消',
}

const TEMPLATE_NAMES: Record<string, string> = {
  presenter_demo: '人物演示',
  problem_solution: '痛点解决',
  unboxing: '开箱展示',
  feature_focus: '卖点聚焦',
  professional_script: '专业脚本分镜',
}

/** 将后端状态码转换为页面稳定的中文状态。 */
export function projectStatusLabel(status: string): string {
  return PROJECT_STATUS_LABELS[status] || '处理中'
}

/** 镜头状态与项目状态分开显示，便于定位卡在哪个生成步骤。 */
export function shotStatusLabel(status: string): string {
  return SHOT_STATUS_LABELS[status] || '处理中'
}

export function marketingTemplateName(templateId: string): string {
  return TEMPLATE_NAMES[templateId] || '营销模板'
}

/** 按镜头时长累计成片总时长。 */
export function totalShotDuration(shots: MarketingVideoShot[]): number {
  return shots.reduce((total, shot) => total + Math.max(0, shot.duration), 0)
}

export interface MarketingRenderProgress {
  completed: number
  total: number
  percent: number
  label: string
  detail: string
}

/**
 * 将项目和镜头状态压缩成一个可信的进度条结果。
 * 合成阶段保留 6% 视觉余量，避免镜头全完成时提前显示 100%。
 */
export function marketingRenderProgress(
  project: MarketingVideoProject,
): MarketingRenderProgress {
  const total = project.shots.length
  const completed = project.shots.filter((shot) => shot.status === 'succeeded').length
  const running = project.shots.filter((shot) => shot.status === 'running').length
  if (project.status === 'succeeded') {
    return {
      completed,
      total,
      percent: 100,
      label: '成片已完成',
      detail: '视频文件已经可以预览和下载',
    }
  }
  if (project.status === 'failed' || project.status === 'canceled') {
    return {
      completed,
      total,
      percent: total > 0 ? Math.round((completed / total) * 88) : 0,
      label: project.status === 'failed' ? '生成失败' : '生成已取消',
      detail: project.error || `已完成 ${completed}/${total} 个镜头`,
    }
  }
  if (project.status !== 'rendering') {
    return {
      completed,
      total,
      percent: 0,
      label: '等待生成',
      detail: '确认方案后开始生成分镜',
    }
  }
  if (total > 0 && completed === total) {
    return {
      completed,
      total,
      percent: 94,
      label: '正在合成成片',
      detail: '镜头已完成，正在处理转场、音轨和视频文件',
    }
  }
  return {
    completed,
    total,
    percent: total > 0 ? Math.round((completed / total) * 88) : 0,
    label: '分镜生成中',
    detail: running > 0
      ? `已完成 ${completed}/${total} 个镜头，${running} 个正在生成`
      : `已完成 ${completed}/${total} 个镜头，等待下一批任务`,
  }
}

/** 清理商品名中的系统非法字符，生成可跨平台下载的文件名。 */
export function safeFilenamePart(value: string, fallback: string): string {
  const cleaned = String(value || '')
    .normalize('NFKC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[- .]+|[- .]+$/g, '')
    .slice(0, 80)
  return cleaned || fallback
}

/** 估算配音积分；文本越长成本越高，并保留最低起扣值。 */
export function estimateVoiceoverCredits(brief: MarketingVideoBrief): number {
  const text = [brief.hook, brief.script, brief.cta]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join(' ')
  return Math.max(3, Math.ceil(text.length / 100))
}

/** 配音不可用时只给卖家稳定文案，避免把服务商配置字段带到界面。 */
export function voiceUnavailableMessage(
  voice?: MarketingCapabilities['voice'],
): string {
  if (!voice || voice.enabled) return ''
  return 'AI 配音暂不可用，请稍后重试'
}

/** 将趋势快照转换为可直接提交给营销视频 Agent 的创意输入。 */
export function buildVideoIdeaFromCreativeTrend(
  report: CreativeTrendReport,
): string {
  const brief = report.recommended_video_brief
  const sequence = (brief?.visual_sequence || [])
    .map((item, index) => `${index + 1}. ${item}`)
    .join('\n')
  const signals = (brief?.copy_signals || []).join('、')
  const guardrails = (brief?.guardrails || []).join('；')
  const lines = [
    `围绕「${report.keyword}」制作一条面向 ${report.market} 市场的短视频。`,
    brief?.opening_instruction
      ? `开场要求：${brief.opening_instruction}`
      : report.summary.top_hook
        ? `开场要求：使用${report.summary.top_hook}`
        : '',
    sequence ? `镜头结构：\n${sequence}` : '',
    signals ? `可复用表达：${signals}` : '',
    guardrails ? `创作约束：${guardrails}` : '',
    '保持商品真实外观、材质、Logo 和包装文字一致，不虚构效果或用户证言。',
  ]
  return lines.filter(Boolean).join('\n').slice(0, 3000)
}

/** 生成跨平台安全的视频、字幕或配音下载文件名。 */
export function downloadFilename(
  project: MarketingVideoProject,
  extension: 'mp4' | 'srt' | 'mp3',
): string {
  const product = safeFilenamePart(
    project.product_name || project.title,
    '商品视频',
  )
  const platform = safeFilenamePart(project.platform, 'video')
  const labels = {
    mp4: '营销成片',
    srt: '营销成片字幕',
    mp3: 'AI配音',
  }
  return `${product}-${platform}-${labels[extension]}.${extension}`
}

/** 根据当前项目状态推导“方案、分镜、成片”三步流程。 */
export function buildMarketingPipeline(
  project: MarketingVideoProject,
): MarketingPipelineStep[] {
  const failed = project.status === 'failed' || project.status === 'canceled'
  const briefLabel = project.mode === 'script' ? '脚本文案' : '营销方案'
  if (project.status === 'brief_ready') {
    return [
      { id: 'brief', label: briefLabel, state: 'current' },
      { id: 'shots', label: '分镜生成', state: 'pending' },
      { id: 'assembly', label: '成片合成', state: 'pending' },
    ]
  }
  if (project.status === 'rendering') {
    return [
      { id: 'brief', label: briefLabel, state: 'complete' },
      { id: 'shots', label: '分镜生成', state: 'current' },
      { id: 'assembly', label: '成片合成', state: 'pending' },
    ]
  }
  if (project.status === 'succeeded') {
    return [
      { id: 'brief', label: briefLabel, state: 'complete' },
      { id: 'shots', label: '分镜生成', state: 'complete' },
      { id: 'assembly', label: '成片合成', state: 'complete' },
    ]
  }
  return [
    { id: 'brief', label: briefLabel, state: 'complete' },
    { id: 'shots', label: '分镜生成', state: failed ? 'failed' : 'current' },
    { id: 'assembly', label: '成片合成', state: failed ? 'pending' : 'current' },
  ]
}
