// Facebook 公共内容创意趋势的数据契约，与后端 result_json 保持 snake_case。

export interface CreativeTrendFormatMetrics {
  sample_size: number
  median_engagement: number | null
  median_reactions?: number | null
  comments_total?: number
  top_post_id?: string
}

export interface CreativeTrendPattern {
  key: string
  label: string
  description: string
  support_count: number
  evidence_post_ids?: string[]
}

export interface CreativeTrendCommentSignal {
  key: string
  label: string
  count: number
  examples?: string[]
}

export interface CreativeTrendEvidencePost {
  post_id: string
  url: string
  message: string
  published_at?: string | null
  media_type: 'video' | 'image' | 'text' | string
  video_thumbnail_url?: string | null
  image_url?: string | null
  reactions_count?: number | null
  comments_count?: number
  reshare_count?: number
  engagement_score?: number
  hook_pattern?: string
  author?: {
    id?: string | null
    name?: string | null
    url?: string | null
  }
}

export interface CreativeTrendBrief {
  format?: string
  hook_pattern?: string
  opening_instruction?: string
  visual_sequence?: string[]
  copy_signals?: string[]
  comment_follow_up?: string[]
  guardrails?: string[]
}

export interface CreativeTrendReport {
  status: 'completed' | 'insufficient_data'
  provider: string
  platform: string
  keyword: string
  market: string
  language: string
  window: {
    start: string
    end: string
  }
  observed_at?: string
  summary: {
    sample_size: number
    comments_sampled: number
    top_format: string | null
    top_format_median_engagement?: number | null
    top_hook: string | null
  }
  format_breakdown: Record<string, CreativeTrendFormatMetrics>
  observed_patterns: CreativeTrendPattern[]
  comment_signals: CreativeTrendCommentSignal[]
  top_terms?: Array<{ label: string; count: number }>
  recommended_video_brief?: CreativeTrendBrief | null
  evidence_posts: CreativeTrendEvidencePost[]
  data_quality: {
    provider: string
    sample_size: number
    video_sample_size?: number
    comments_sampled?: number
    engagement_coverage_pct?: number
    completeness?: string
    engagement_score_formula?: string
    limitations?: string[]
  }
}
