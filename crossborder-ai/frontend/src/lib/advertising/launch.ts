/** 广告投放草稿的稳定展示规则，避免页面各处重复解释预算和状态。 */

export interface AdAudience {
  country_codes: string[]
  age_min: number
  age_max: number
  languages: string[]
  interests: string[]
  exclusions: string[]
}

const COUNTRY_LABELS: Record<string, string> = {
  US: '美国',
  GB: '英国',
  DE: '德国',
  JP: '日本',
  SG: '新加坡',
  AE: '阿联酋',
  CA: '加拿大',
  AU: '澳大利亚',
  FR: '法国',
}

const LANGUAGE_LABELS: Record<string, string> = {
  en: '英语',
  de: '德语',
  ja: '日语',
  'zh-CN': '中文',
  es: '西班牙语',
  fr: '法语',
}

const DRAFT_STATUS_LABELS: Record<string, string> = {
  draft: '投放草稿',
  submitting: '正在提交渠道',
  active: '投放中',
  paused: '已暂停',
  failed: '提交失败',
  video_uploaded: '视频已上传',
  validated: '构建校验通过',
  paused_ready: '暂停草稿已创建',
  build_failed: '构建失败',
}

const MISSING_REQUIREMENT_LABELS: Record<string, string> = {
  creative: '待选择已完成视频',
  connection: '待完成渠道授权',
  video_upload: '待上传 YouTube 视频',
  account: '待选择广告账户',
  budget: '待确认预算',
  audience: '待确认受众',
}

/** 日预算乘以投放天数；页面展示与确认快照都使用这个结果。 */
export function totalAdBudget(dailyBudget: number, durationDays: number): number {
  return Math.round(Math.max(0, dailyBudget) * Math.max(0, durationDays) * 100) / 100
}

/** 将结构化受众压缩成用户最终确认时看到的一行摘要。 */
export function audienceSummary(audience: AdAudience): string {
  const countries = audience.country_codes
    .map((code) => COUNTRY_LABELS[code] || code)
    .join('、')
  const languages = audience.languages
    .map((code) => LANGUAGE_LABELS[code] || code)
    .join('、')
  const parts = [
    countries,
    `${audience.age_min}-${audience.age_max} 岁`,
    languages,
    audience.interests.join('、'),
  ].filter(Boolean)
  return parts.join(' · ')
}

/** 把接口返回的缺失条件转为结果区可读文案。 */
export function missingRequirementLabels(requirements: string[]): string[] {
  return requirements.map(
    (item) => MISSING_REQUIREMENT_LABELS[item] || item,
  )
}

/** 未识别的后端状态保持中性，不把未知状态误报成成功。 */
export function adLaunchStatusLabel(status: string): string {
  return DRAFT_STATUS_LABELS[status] || '状态待确认'
}

