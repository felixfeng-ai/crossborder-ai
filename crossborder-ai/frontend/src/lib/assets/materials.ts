export interface ImageAssetInput {
  id: string
  name: string
  kind: 'upload' | 'processed' | 'generated'
  image_url: string
  thumbnail_url?: string | null
  preview_url?: string | null
  width: number
  height: number
  file_size: number
  platform?: string | null
  generation_task_id?: string | null
  variant_index?: number | null
  created_at: string
}

export interface ImageAssetListPayload {
  items: ImageAssetInput[]
  total: number
  has_more?: boolean
  next_cursor?: string | null
}

export interface GeneratedImageHistoryInput {
  task_id: string
  prompt: string
  image_urls: string[]
  model_used: string
  status: string
  created_at: string
}

export interface VideoTaskInput {
  id: string
  status: string
  model: string
  resolution: string
  duration: number
  ratio: string
  prompt: string
  credits_cost: number
  thumbnail_url?: string | null
  created_at: string
}

export interface MarketingProjectInput {
  id: string
  title: string
  status: string
  duration: number
  template_id: string
  model: string
  resolution: string
  thumbnail_url?: string | null
  created_at: string
}

export interface ImageMaterial {
  id: string
  type: 'image'
  source: 'upload' | 'processed' | 'generated'
  name: string
  url: string
  thumbnailUrl?: string | null
  previewUrl?: string | null
  createdAt: string
  width?: number
  height?: number
  prompt?: string
  model?: string
  fileSize?: number
  platform?: string | null
  deleteEndpoint: string
}

export type MaterialTab = 'images' | 'workspace' | 'videos'

export const MATERIAL_IMAGE_PAGE_SIZE = 24

export interface VideoMaterial {
  id: string
  type: 'video'
  source: 'single' | 'marketing'
  name: string
  createdAt: string
  duration: number
  model: string
  resolution: string
  thumbnailUrl?: string | null
  fileEndpoint: string
  deleteEndpoint: string
}

const IMAGE_SOURCE_LABELS: Record<ImageMaterial['source'], string> = {
  upload: '上传原图',
  processed: '白底图',
  generated: 'AI 生成图',
}

export function imageSourceLabel(source: ImageMaterial['source']): string {
  return IMAGE_SOURCE_LABELS[source]
}

/** 按当前 Tab 决定要启动的查询，避免视频接口阻塞图片首屏。 */
export function materialQueryPlan(tab: MaterialTab) {
  return {
    imageAssets: tab === 'images',
    imageHistory: tab === 'images',
    singleVideos: tab === 'videos',
    marketingVideos: tab === 'videos',
  }
}

/** 返回图片地址的降级顺序，去空并防止同一地址重复尝试。 */
export function imageSourceCandidates(
  material: Pick<ImageMaterial, 'url' | 'thumbnailUrl' | 'previewUrl'>,
  purpose: 'grid' | 'detail',
): string[] {
  const ordered = purpose === 'grid'
    ? [material.thumbnailUrl, material.previewUrl, material.url]
    : [material.previewUrl, material.url]
  return [...new Set(ordered.filter((value): value is string => Boolean(value)))]
}

/** 用实际 URL 集合识别变化，素材对象重建但地址未变时不能重置加载状态。 */
export function imageCandidateSignature(candidates: readonly string[]): string {
  return candidates.join('\u0000')
}

/** 详情预览完成前使用已缓存的网格缩略图占位。 */
export function imagePlaceholderUrl(
  material: Pick<ImageMaterial, 'thumbnailUrl' | 'previewUrl'>,
  purpose: 'grid' | 'detail',
): string | null {
  if (purpose !== 'detail') return null
  const thumbnail = material.thumbnailUrl || null
  if (!thumbnail || thumbnail === material.previewUrl) return null
  return thumbnail
}

export function buildImageMaterials(
  assets: ImageAssetInput[],
  history: GeneratedImageHistoryInput[],
): ImageMaterial[] {
  const local: ImageMaterial[] = assets.map((asset) => ({
    id: asset.id,
    type: 'image',
    source: asset.kind,
    name: asset.name,
    url: asset.image_url,
    thumbnailUrl: asset.thumbnail_url || null,
    previewUrl: asset.preview_url || null,
    createdAt: asset.created_at,
    width: asset.width,
    height: asset.height,
    fileSize: asset.file_size,
    platform: asset.platform,
    deleteEndpoint: `/images/assets/${asset.id}`,
  }))
  const materializedVariants = new Set(
    assets
      .filter((asset) => asset.generation_task_id && asset.variant_index != null)
      .map((asset) => `${asset.generation_task_id}-${asset.variant_index}`),
  )
  const generated: ImageMaterial[] = history.flatMap((task) =>
    (task.image_urls || []).flatMap((url, index) => {
      if (materializedVariants.has(`${task.task_id}-${index}`)) return []
      return [{
        id: `${task.task_id}-${index}`,
        type: 'image' as const,
        source: 'generated' as const,
        name: 'AI 生成图',
        url,
        createdAt: task.created_at,
        prompt: task.prompt,
        model: task.model_used,
        deleteEndpoint: `/images/history/${task.task_id}`,
      }]
    }),
  )
  return [...local, ...generated].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )
}

export function buildVideoMaterials(
  singleClips: VideoTaskInput[],
  marketingProjects: MarketingProjectInput[],
): VideoMaterial[] {
  const single: VideoMaterial[] = singleClips
    .filter((task) => task.status === 'succeeded')
    .map((task) => ({
      id: task.id,
      type: 'video',
      source: 'single',
      name: `单镜头 · ${task.model}`,
      createdAt: task.created_at,
      duration: task.duration,
      model: task.model,
      resolution: task.resolution,
      thumbnailUrl: task.thumbnail_url || null,
      fileEndpoint: `/videos/tasks/${task.id}/file`,
      deleteEndpoint: `/videos/tasks/${task.id}`,
    }))
  const marketing: VideoMaterial[] = marketingProjects
    .filter((project) => project.status === 'succeeded')
    .map((project) => ({
      id: project.id,
      type: 'video',
      source: 'marketing',
      name: project.title,
      createdAt: project.created_at,
      duration: project.duration,
      model: project.model,
      resolution: project.resolution,
      thumbnailUrl: project.thumbnail_url || null,
      fileEndpoint: `/marketing-videos/projects/${project.id}/file`,
      deleteEndpoint: `/marketing-videos/projects/${project.id}`,
    }))
  return [...marketing, ...single].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )
}

export function formatMaterialDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const pad = (part: number) => String(part).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}
