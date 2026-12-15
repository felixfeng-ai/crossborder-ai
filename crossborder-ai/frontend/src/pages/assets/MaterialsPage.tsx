/** 素材中心：聚合图片、单镜视频和营销成片，提供筛选、预览与删除。 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { motion } from 'framer-motion'
import {
  Clock3,
  Download,
  FolderOpen,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Play,
  Trash2,
  Video,
} from 'lucide-react'
import apiClient from '@/api/client'
import { resolveMediaUrl } from '@/lib/apiUrl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import MaterialImage from '@/components/materials/MaterialImage'
import { WorkspaceImageLibrary } from '@/components/materials/WorkspaceImageLibrary'
import {
  MATERIAL_IMAGE_PAGE_SIZE,
  buildImageMaterials,
  buildVideoMaterials,
  formatMaterialDateTime,
  imageSourceLabel,
  materialQueryPlan,
  type GeneratedImageHistoryInput,
  type ImageAssetListPayload,
  type ImageMaterial,
  type MaterialTab,
  type MarketingProjectInput,
  type VideoMaterial,
  type VideoTaskInput,
} from '@/lib/assets/materials'
import { formatFileSize } from '@/lib/images/workbench'
import { safeFilenamePart } from '@/lib/videos/marketing'
import { toErrorMessage } from '@/utils/errorMessage'
import { cn } from '@/utils/cn'


type ImageFilter = 'all' | ImageMaterial['source']
type VideoFilter = 'all' | VideoMaterial['source']

const preloadedPreviewImages = new Map<string, HTMLImageElement>()

/** 悬停、聚焦或触摸按下时预取详情图，让点击选择更快命中缓存。 */
function preloadMaterialPreview(material: ImageMaterial) {
  if (typeof window === 'undefined') return
  const source = material.previewUrl || material.url
  if (!source) return
  const resolved = resolveMediaUrl(source)
  if (preloadedPreviewImages.has(resolved)) return
  if (preloadedPreviewImages.size >= 128) preloadedPreviewImages.clear()
  const image = new window.Image()
  image.decoding = 'async'
  image.onerror = () => preloadedPreviewImages.delete(resolved)
  image.src = resolved
  preloadedPreviewImages.set(resolved, image)
}

export default function MaterialsPage() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<MaterialTab>('images')
  const [imageFilter, setImageFilter] = useState<ImageFilter>('all')
  const [videoFilter, setVideoFilter] = useState<VideoFilter>('all')
  const [selectedImageId, setSelectedImageId] = useState('')
  const [selectedVideoId, setSelectedVideoId] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ImageMaterial | VideoMaterial | null>(null)
  const [actionError, setActionError] = useState('')

  // 图片和视频按当前 Tab 独立加载，避免视频接口拖住图片首屏。
  const queryPlan = materialQueryPlan(tab)
  const assetsQuery = useInfiniteQuery({
    queryKey: ['material-image-assets', imageFilter],
    enabled: queryPlan.imageAssets,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const response = await apiClient.get<ImageAssetListPayload>('/images/assets', {
        params: {
          limit: MATERIAL_IMAGE_PAGE_SIZE,
          cursor: pageParam,
          kind: imageFilter === 'all' ? undefined : imageFilter,
        },
      })
      return {
        items: response.data.items || [],
        total: response.data.total || 0,
        has_more: Boolean(response.data.has_more),
        next_cursor: response.data.next_cursor || null,
      }
    },
    getNextPageParam: (lastPage) => (
      lastPage.has_more && lastPage.next_cursor
        ? lastPage.next_cursor
        : undefined
    ),
  })

  const imageHistoryQuery = useQuery<GeneratedImageHistoryInput[]>({
    queryKey: ['material-image-history'],
    enabled:
      queryPlan.imageHistory &&
      (imageFilter === 'all' || imageFilter === 'generated'),
    queryFn: async () => {
      const response = await apiClient.get('/images/history')
      return response.data || []
    },
  })

  const singleVideoQuery = useQuery<VideoTaskInput[]>({
    queryKey: ['material-single-videos'],
    enabled: queryPlan.singleVideos,
    queryFn: async () => {
      const response = await apiClient.get('/videos/history')
      return response.data || []
    },
  })

  const marketingVideoQuery = useQuery<MarketingProjectInput[]>({
    queryKey: ['material-marketing-videos'],
    enabled: queryPlan.marketingVideos,
    queryFn: async () => {
      const response = await apiClient.get('/marketing-videos/projects')
      return response.data || []
    },
  })

  const loadedAssets = useMemo(
    () => assetsQuery.data?.pages.flatMap((page) => page.items) || [],
    [assetsQuery.data],
  )
  // 上传/白底筛选由服务端处理；只有全部或 AI 生成才合并未入库历史图。
  const historyForMaterials = useMemo(
    () => (
      imageFilter === 'all' || imageFilter === 'generated'
        ? imageHistoryQuery.data || []
        : []
    ),
    [imageFilter, imageHistoryQuery.data],
  )

  // 把不同来源映射成统一素材项，并依靠来源字段保留删除与预览语义。
  const images = useMemo(
    () => buildImageMaterials(loadedAssets, historyForMaterials),
    [historyForMaterials, loadedAssets],
  )
  const videos = useMemo(
    () => buildVideoMaterials(
      singleVideoQuery.data || [],
      marketingVideoQuery.data || [],
    ),
    [marketingVideoQuery.data, singleVideoQuery.data],
  )
  const visibleImages = images
  const visibleVideos = videoFilter === 'all'
    ? videos
    : videos.filter((item) => item.source === videoFilter)
  const selectedVideo = videos.find((item) => item.id === selectedVideoId) || null
  const selectedImage = images.find((item) => item.id === selectedImageId) || null

  // 当前选中项可能在刷新后消失，必须回退到仍然存在的素材。
  useEffect(() => {
    if (selectedVideoId && !videos.some((item) => item.id === selectedVideoId)) {
      setSelectedVideoId('')
    }
  }, [selectedVideoId, videos])

  useEffect(() => {
    if (!images.length) {
      if (selectedImageId) setSelectedImageId('')
      return
    }
    if (!images.some((item) => item.id === selectedImageId)) {
      setSelectedImageId(images[0].id)
    }
  }, [images, selectedImageId])

  // 删除端点由素材来源提前生成，避免在前端猜测不同类型对应的 API。
  const deleteMutation = useMutation({
    mutationFn: async (target: ImageMaterial | VideoMaterial) => {
      await apiClient.delete(target.deleteEndpoint)
    },
    onMutate: () => setActionError(''),
    onSuccess: () => {
      setDeleteTarget(null)
      setSelectedImageId('')
      setSelectedVideoId('')
      queryClient.invalidateQueries({ queryKey: ['material-image-assets'] })
      queryClient.invalidateQueries({ queryKey: ['material-image-history'] })
      queryClient.invalidateQueries({ queryKey: ['material-single-videos'] })
      queryClient.invalidateQueries({ queryKey: ['material-marketing-videos'] })
      queryClient.invalidateQueries({ queryKey: ['image-assets'] })
      queryClient.invalidateQueries({ queryKey: ['video-history'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, '删除素材失败')),
  })

  // 图片资产先展示；历史生成图即使较慢也只在返回后增量合并。
  const imagesLoading = queryPlan.imageAssets && assetsQuery.isLoading
  const videosLoading =
    (queryPlan.singleVideos && singleVideoQuery.isLoading) ||
    (queryPlan.marketingVideos && marketingVideoQuery.isLoading)
  const imagesError = queryPlan.imageAssets && assetsQuery.isError
  const videosError =
    (queryPlan.singleVideos && singleVideoQuery.isError) ||
    (queryPlan.marketingVideos && marketingVideoQuery.isError)
  const imageListComplete =
    assetsQuery.isSuccess && !assetsQuery.hasNextPage
  const imageTotal = assetsQuery.data?.pages[0]?.total ?? images.length
  const videosLoaded =
    singleVideoQuery.isSuccess && marketingVideoQuery.isSuccess
  const imageFilterCount = (source: ImageFilter): number | null => {
    if (source === imageFilter) return imageTotal
    if (imageFilter === 'all' && imageListComplete) {
      return source === 'all'
        ? imageTotal
        : images.filter((item) => item.source === source).length
    }
    return null
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <FolderOpen className="h-6 w-6 text-primary" />
            素材中心
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            集中查找和复用商品原图、白底图、AI 图片、商品图生视频与营销成片。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {assetsQuery.data && (
            <Badge variant="outline" className="metric-number">
              {images.length} 张图片
            </Badge>
          )}
          {videosLoaded && (
            <Badge variant="outline" className="metric-number">
              {videos.length} 视频
            </Badge>
          )}
        </div>
      </div>

      {actionError && (
        <div className="border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {actionError}
        </div>
      )}

      <section className="border border-border bg-[var(--factory-panel)]">
        <Tabs value={tab} onValueChange={(value) => setTab(value as MaterialTab)}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <TabsList>
              <TabsTrigger value="images">图片</TabsTrigger>
              <TabsTrigger value="workspace">工作区图片</TabsTrigger>
              <TabsTrigger value="videos">视频</TabsTrigger>
            </TabsList>
            <p className="text-xs text-muted-foreground">
              仅展示当前账号已完成的素材
            </p>
          </div>

          <TabsContent value="images" className="m-0">
            {imagesLoading ? (
              <MaterialQueryState loading />
            ) : imagesError ? (
              <MaterialQueryState
                label="图片素材加载失败"
                onRetry={() => {
                  void assetsQuery.refetch()
                  void imageHistoryQuery.refetch()
                }}
              />
            ) : (
              <>
                <div className="flex flex-wrap gap-1 border-b border-border px-4 py-2">
                  <FilterButton
                    active={imageFilter === 'all'}
                    onClick={() => setImageFilter('all')}
                  >
                    全部
                    {imageFilterCount('all') != null
                      ? ` ${imageFilterCount('all')}`
                      : ''}
                  </FilterButton>
                  {(['upload', 'processed', 'generated'] as const).map((source) => (
                    <FilterButton
                      key={source}
                      active={imageFilter === source}
                      onClick={() => setImageFilter(source)}
                    >
                      {imageSourceLabel(source)}
                      {imageFilterCount(source) != null
                        ? ` ${imageFilterCount(source)}`
                        : ''}
                    </FilterButton>
                  ))}
                </div>
                <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_360px]">
                  <div className="border-b border-border p-4 xl:border-b-0 xl:border-r">
                    <ImageGrid
                      items={visibleImages}
                      selectedId={selectedImageId}
                      onSelect={setSelectedImageId}
                      onDelete={setDeleteTarget}
                      hasMore={Boolean(assetsQuery.hasNextPage)}
                      loadingMore={assetsQuery.isFetchingNextPage}
                      onLoadMore={() => {
                        if (
                          assetsQuery.hasNextPage &&
                          !assetsQuery.isFetchingNextPage
                        ) {
                          void assetsQuery.fetchNextPage()
                        }
                      }}
                    />
                  </div>
                  <ImageDetail
                    material={selectedImage}
                    onDelete={setDeleteTarget}
                  />
                </div>
              </>
            )}
          </TabsContent>

          <TabsContent value="videos" className="m-0">
            {videosLoading ? (
              <MaterialQueryState loading />
            ) : videosError ? (
              <MaterialQueryState
                label="视频素材加载失败"
                onRetry={() => {
                  void singleVideoQuery.refetch()
                  void marketingVideoQuery.refetch()
                }}
              />
            ) : (
              <>
                <div className="flex flex-wrap gap-1 border-b border-border px-4 py-2">
                  <FilterButton
                    active={videoFilter === 'all'}
                    onClick={() => setVideoFilter('all')}
                  >
                    全部 {videos.length}
                  </FilterButton>
                  <FilterButton
                    active={videoFilter === 'marketing'}
                    onClick={() => setVideoFilter('marketing')}
                  >
                    营销成片 {videos.filter((item) => item.source === 'marketing').length}
                  </FilterButton>
                  <FilterButton
                    active={videoFilter === 'single'}
                    onClick={() => setVideoFilter('single')}
                  >
                    商品图生视频 {videos.filter((item) => item.source === 'single').length}
                  </FilterButton>
                </div>
                <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_360px]">
                  <div className="border-b border-border p-4 xl:border-b-0 xl:border-r">
                    {visibleVideos.length > 0 ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {visibleVideos.map((videoItem) => (
                          <VideoRow
                            key={videoItem.id}
                            item={videoItem}
                            selected={selectedVideoId === videoItem.id}
                            onSelect={() => setSelectedVideoId(videoItem.id)}
                            onDelete={() => setDeleteTarget(videoItem)}
                          />
                        ))}
                      </div>
                    ) : (
                      <EmptyMaterials label="当前分类还没有视频素材" />
                    )}
                  </div>
                  <VideoPreview
                    material={selectedVideo}
                    onDelete={setDeleteTarget}
                  />
                </div>
              </>
            )}
          </TabsContent>
          <TabsContent value="workspace" className="m-0">
            <WorkspaceImageLibrary />
          </TabsContent>
        </Tabs>
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.type === 'video' ? '删除视频素材？' : '删除图片素材？'}
        description={
          deleteTarget
            ? `将永久删除“${deleteTarget.name}”${
                deleteTarget.type === 'video' ? '及其本地视频文件' : '及对应素材记录'
              }，此操作不可恢复。`
            : ''
        }
        pending={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget)
        }}
      />
    </motion.div>
  )
}


/** 图片网格负责缩略图选择和来源标签，不直接修改素材。 */
function ImageGrid({
  items,
  selectedId,
  onSelect,
  onDelete,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  items: ImageMaterial[]
  selectedId: string
  onSelect: (id: string) => void
  onDelete: (item: ImageMaterial) => void
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const node = sentinelRef.current
    if (
      !node ||
      !hasMore ||
      loadingMore ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) onLoadMore()
      },
      { rootMargin: '240px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, onLoadMore])

  if (!items.length) {
    return <EmptyMaterials label="当前分类还没有图片素材" />;
  }
  return (
    <div className="grid grid-cols-2 gap-3 p-4 md:grid-cols-3 xl:grid-cols-5">
      {items.map((item, index) => (
        <article
          key={item.id}
          className={cn(
            'relative overflow-hidden border bg-background',
            selectedId === item.id
              ? 'border-[color:var(--factory-accent)] ring-1 ring-[color:var(--factory-accent)]'
              : 'border-border',
          )}
        >
          <button
            type="button"
            className="group block w-full text-left"
            onPointerEnter={() => preloadMaterialPreview(item)}
            onPointerDown={() => preloadMaterialPreview(item)}
            onFocus={() => preloadMaterialPreview(item)}
            onClick={() => onSelect(item.id)}
          >
            <div className="block aspect-square overflow-hidden bg-[var(--factory-raised)]">
              <MaterialImage
                key={item.id}
                material={item}
                purpose="grid"
                alt={item.name}
                eager={index < 5 || selectedId === item.id}
              />
            </div>
            <div className="space-y-1.5 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-medium">{item.name}</p>
                <Badge variant="outline" className="shrink-0 text-[11px]">
                  {imageSourceLabel(item.source)}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span className="metric-number truncate">
                  {item.width && item.height
                    ? `${item.width} × ${item.height}`
                    : item.model || '图片素材'}
                </span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </div>
            </div>
          </button>
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-2 top-2 z-10 h-8 w-8 bg-background/90"
            aria-label={`删除 ${item.name}`}
            title="删除素材"
            onClick={() => onDelete(item)}
          >
            <Trash2 className="h-3.5 w-3.5 text-destructive" />
          </Button>
        </article>
      ))}
      {hasMore && (
        <div
          ref={sentinelRef}
          className="col-span-full flex h-10 items-center justify-center"
          aria-hidden="true"
        >
          {loadingMore && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          )}
        </div>
      )}
    </div>
  )
}


/** 详情区展示可追溯元数据，并提供复制、下载和删除入口。 */
function ImageDetail({
  material,
  onDelete,
}: {
  material: ImageMaterial | null
  onDelete: (item: ImageMaterial) => void
}) {
  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="micro-label">图片详情</p>
        {material && (
          <div className="flex items-center gap-1">
            <a
              href={resolveMediaUrl(material.url)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 w-8 items-center justify-center text-muted-foreground hover:text-foreground"
              aria-label="打开原图"
              title="打开原图"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
            <Button
              variant="ghost"
              size="icon"
              aria-label="删除图片素材"
              title="删除素材"
              onClick={() => onDelete(material)}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )}
      </div>
      <div className="mt-3 flex min-h-[360px] items-center justify-center border border-border bg-[var(--factory-raised)]">
        {material ? (
          <MaterialImage
            key={material.id}
            material={material}
            purpose="detail"
            alt={material.name}
            priority
            className="min-h-[360px]"
          />
        ) : (
          <div className="text-center text-xs text-muted-foreground">
            <ImageIcon className="mx-auto mb-2 h-6 w-6" />
            选择一个图片素材
          </div>
        )}
      </div>
      {material && (
        <div className="mt-3 space-y-3">
          <div>
            <p className="truncate text-sm font-medium">{material.name}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {imageSourceLabel(material.source)}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="border border-border p-2">
              <dt className="text-muted-foreground">尺寸</dt>
              <dd className="metric-number mt-1">
                {material.width && material.height
                  ? `${material.width} × ${material.height}`
                  : '-'}
              </dd>
            </div>
            <div className="border border-border p-2">
              <dt className="text-muted-foreground">文件</dt>
              <dd className="metric-number mt-1">
                {formatFileSize(material.fileSize)}
              </dd>
            </div>
            <div className="border border-border p-2">
              <dt className="text-muted-foreground">模型</dt>
              <dd className="mt-1 truncate">{material.model || '-'}</dd>
            </div>
            <div className="border border-border p-2">
              <dt className="text-muted-foreground">创建时间</dt>
              <dd className="mt-1">{new Date(material.createdAt).toLocaleDateString('zh-CN')}</dd>
            </div>
          </dl>
          {material.prompt && (
            <div className="border border-border bg-background p-2.5">
              <p className="text-[11px] text-muted-foreground">生成提示词</p>
              <p className="mt-1 whitespace-pre-wrap text-xs leading-5">{material.prompt}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}


/** 视频行统一展示本地生成和营销成片的来源与状态。 */
function VideoRow({
  item,
  selected,
  onSelect,
  onDelete,
}: {
  item: VideoMaterial
  selected: boolean
  onSelect: () => void
  onDelete: () => void
}) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false)

  return (
    <article
      className={cn(
        'relative flex min-h-24 items-center gap-3 border p-3 text-left transition-colors',
        selected
          ? 'border-[color:var(--factory-accent)] bg-[color:var(--factory-accent)]/5'
          : 'border-border hover:bg-accent/50',
      )}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
        onClick={onSelect}
      >
        <span className="relative flex aspect-[9/16] w-12 shrink-0 items-center justify-center overflow-hidden border border-border bg-secondary">
          {item.thumbnailUrl && !thumbnailFailed ? (
            <img
              src={resolveMediaUrl(item.thumbnailUrl)}
              alt={`${item.name} 封面`}
              loading="lazy"
              className="h-full w-full object-cover"
              onError={() => setThumbnailFailed(true)}
            />
          ) : (
            <Video className="h-4 w-4 text-muted-foreground" />
          )}
          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white">
              <Play className="ml-0.5 h-3 w-3 fill-current" />
            </span>
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate pr-7 text-sm font-medium">{item.name}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            <span>{item.source === 'marketing' ? '营销成片' : '商品图生视频'}</span>
            <span>·</span>
            <span className="metric-number">{item.duration}s</span>
            <span>·</span>
            <span className="metric-number">{item.resolution}</span>
          </span>
          <span className="mt-1 block text-[11px] text-muted-foreground">
            生成于 {formatMaterialDateTime(item.createdAt)}
          </span>
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-2 top-2 h-8 w-8"
        aria-label={`删除 ${item.name}`}
        title="删除视频"
        onClick={onDelete}
      >
        <Trash2 className="h-3.5 w-3.5 text-destructive" />
      </Button>
    </article>
  )
}


/** 视频预览区负责鉴权播放、下载和错误提示。 */
function VideoPreview({
  material,
  onDelete,
}: {
  material: VideoMaterial | null
  onDelete: (item: VideoMaterial) => void
}) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    setError('')
    setUrl('')
    if (!material) return
    const controller = new AbortController()
    let objectUrl = ''
    apiClient
      .get(material.fileEndpoint, {
        responseType: 'blob',
        signal: controller.signal,
      })
      .then((response) => {
        objectUrl = URL.createObjectURL(response.data)
        setUrl(objectUrl)
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setError(toErrorMessage(reason, '视频加载失败'))
        }
      })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [material])

  const download = async () => {
    if (!material) return
    setDownloading(true)
    setError('')
    try {
      const response = await apiClient.get(material.fileEndpoint, {
        responseType: 'blob',
      })
      const objectUrl = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = `${safeFilenamePart(material.name, '商品视频')}-${
        material.source === 'marketing' ? '营销成片' : '商品图生视频'
      }.mp4`
      link.click()
      URL.revokeObjectURL(objectUrl)
    } catch (reason) {
      setError(toErrorMessage(reason, '视频下载失败'))
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="micro-label">视频预览</p>
        {material && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={download}
              disabled={downloading}
              aria-label="下载视频"
              title="下载视频"
            >
              {downloading
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <Download className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onDelete(material)}
              aria-label="删除视频素材"
              title="删除视频"
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )}
      </div>
      <div className="mt-3 flex min-h-[360px] items-center justify-center border border-border bg-[var(--factory-ground)]">
        {!material ? (
          <div className="text-center text-xs text-muted-foreground">
            <Video className="mx-auto mb-2 h-6 w-6" />
            选择一个视频素材
          </div>
        ) : error ? (
          <p className="px-6 text-center text-xs text-destructive">{error}</p>
        ) : url ? (
          <video
            key={url}
            src={url}
            controls
            playsInline
            className="max-h-[520px] w-full bg-black object-contain"
          />
        ) : (
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        )}
      </div>
      {material && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
            <span className="truncate">{material.name}</span>
            <span className="metric-number shrink-0 flex items-center gap-1">
              <Clock3 className="h-3 w-3" />
              {material.duration}s · {material.resolution}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="border border-border p-2">
              <p className="text-muted-foreground">素材来源</p>
              <p className="mt-1">
                {material.source === 'marketing' ? '营销成片项目' : '商品图生视频任务'}
              </p>
            </div>
            <div className="border border-border p-2">
              <p className="text-muted-foreground">模型</p>
              <p className="mt-1 truncate">{material.model}</p>
            </div>
            <div className="border border-border p-2">
              <p className="text-muted-foreground">创建时间</p>
              <p className="mt-1">{formatMaterialDateTime(material.createdAt)}</p>
            </div>
            <div className="border border-border p-2">
              <p className="text-muted-foreground">文件</p>
              <p className="mt-1">MP4</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}


/** 图片与视频接口按区域独立展示 loading 和重试，避免互相阻塞。 */
function MaterialQueryState({
  loading = false,
  label = '',
  onRetry,
}: {
  loading?: boolean
  label?: string
  onRetry?: () => void
}) {
  if (loading) {
    return (
      <div className="flex min-h-80 items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
      </div>
    )
  }
  return (
    <div className="flex min-h-80 flex-col items-center justify-center gap-3 text-center">
      <p className="text-sm text-muted-foreground">{label}</p>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          重试
        </Button>
      )}
    </div>
  )
}


/** 来源筛选按钮切换查询条件，图片筛选由服务端分页返回。 */
function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="sm"
      className="h-7 px-2.5 text-xs"
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}


/** 空状态明确当前分类没有素材，而不是把它当成加载失败。 */
function EmptyMaterials({ label }: { label: string }) {
  return (
    <div className="flex min-h-44 flex-col items-center justify-center text-center">
      <ImageIcon className="mb-3 h-7 w-7 text-muted-foreground/50" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  )
}
