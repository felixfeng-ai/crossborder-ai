import { describe, expect, it } from 'vitest'
import {
  buildImageMaterials,
  buildVideoMaterials,
  formatMaterialDateTime,
  imageCandidateSignature,
  imagePlaceholderUrl,
  imageSourceCandidates,
  materialQueryPlan,
} from './materials'


describe('material center normalization', () => {
  it('聚合上传、白底和 AI 图片', () => {
    const items = buildImageMaterials(
      [
        {
          id: 'upload-1',
          name: '商品原图',
          kind: 'upload',
          image_url: '/api/v1/images/assets/upload-1/file',
          width: 800,
          height: 800,
          file_size: 1200,
          created_at: '2026-11-11T10:00:00Z',
        },
        {
          id: 'white-1',
          name: '白底图',
          kind: 'processed',
          image_url: '/api/v1/images/assets/white-1/file',
          width: 1000,
          height: 1000,
          file_size: 1600,
          created_at: '2026-11-11T11:00:00Z',
        },
      ],
      [
        {
          task_id: 'ai-1',
          prompt: 'studio product photo',
          image_urls: ['https://cdn.example.com/ai.webp'],
          model_used: 'wanx',
          status: 'completed',
          created_at: '2026-11-11T12:00:00Z',
        },
      ],
    )

    expect(items).toHaveLength(3)
    expect(items[0]).toMatchObject({
      type: 'image',
      source: 'generated',
      name: 'AI 生成图',
      deleteEndpoint: '/images/history/ai-1',
      prompt: 'studio product photo',
    })
    expect(items.every((item) => item.type === 'image')).toBe(true)
  })

  it('只聚合已完成的单镜头和营销成片', () => {
    const items = buildVideoMaterials(
      [
        {
          id: 'single-1',
          status: 'succeeded',
          model: 'MiniMax-H3-Lite',
          resolution: '480P',
          duration: 4,
          ratio: '9:16',
          prompt: 'single',
          credits_cost: 10,
          thumbnail_url: '/api/v1/videos/tasks/single-1/thumbnail',
          created_at: '2026-11-11T10:00:00Z',
        },
        {
          id: 'single-running',
          status: 'running',
          model: 'MiniMax-H3-Lite',
          resolution: '480P',
          duration: 4,
          ratio: '9:16',
          prompt: 'running',
          credits_cost: 10,
          created_at: '2026-11-11T11:00:00Z',
        },
      ],
      [
        {
          id: 'marketing-1',
          title: 'Terra campaign',
          status: 'succeeded',
          duration: 15,
          template_id: 'presenter_demo',
          model: 'MiniMax-H3-Lite',
          resolution: '480P',
          thumbnail_url: '/api/v1/marketing-videos/projects/marketing-1/thumbnail',
          created_at: '2026-11-11T12:00:00Z',
        },
        {
          id: 'marketing-failed',
          title: 'Failed campaign',
          status: 'failed',
          duration: 15,
          template_id: 'presenter_demo',
          model: 'MiniMax-H3-Lite',
          resolution: '480P',
          created_at: '2026-11-11T13:00:00Z',
        },
      ],
    )

    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      type: 'video',
      source: 'marketing',
      name: 'Terra campaign',
      thumbnailUrl: '/api/v1/marketing-videos/projects/marketing-1/thumbnail',
      deleteEndpoint: '/marketing-videos/projects/marketing-1',
    })
    expect(items[1]).toMatchObject({
      type: 'video',
      source: 'single',
      thumbnailUrl: '/api/v1/videos/tasks/single-1/thumbnail',
      deleteEndpoint: '/videos/tasks/single-1',
    })
  })

  it('展示到分钟的生成时间', () => {
    expect(formatMaterialDateTime('2026-11-11T10:05:00')).toBe('2026-11-11 10:05')
  })

  it('已入库生成图不会和生成历史重复', () => {
    const items = buildImageMaterials(
      [
        {
          id: 'generated-asset',
          name: 'AI 生成 · product photo',
          kind: 'generated',
          image_url: '/api/v1/images/assets/generated-asset/file',
          width: 1024,
          height: 1024,
          file_size: 180000,
          generation_task_id: 'task-1',
          variant_index: 0,
          created_at: '2026-11-11T12:00:00Z',
        },
      ],
      [
        {
          task_id: 'task-1',
          prompt: 'studio product photo',
          image_urls: ['https://cdn.example.com/ai.webp'],
          model_used: 'wanx',
          status: 'completed',
          created_at: '2026-11-11T12:00:00Z',
        },
      ],
    )

    expect(items).toHaveLength(1)
    expect(items[0].id).toBe('generated-asset')
  })

  it('图片素材保留网格、详情和原图三个层次的地址', () => {
    const items = buildImageMaterials(
      [
        {
          id: 'asset-1',
          name: '商品图',
          kind: 'upload',
          image_url: '/api/v1/images/assets/asset-1/file?token=1',
          thumbnail_url: '/api/v1/images/assets/asset-1/thumbnail?token=1',
          preview_url: '/api/v1/images/assets/asset-1/preview?token=1',
          width: 1600,
          height: 1200,
          file_size: 240000,
          created_at: '2026-12-15T10:00:00Z',
        },
      ],
      [],
    )

    expect(items[0]).toMatchObject({
      url: '/api/v1/images/assets/asset-1/file?token=1',
      thumbnailUrl: '/api/v1/images/assets/asset-1/thumbnail?token=1',
      previewUrl: '/api/v1/images/assets/asset-1/preview?token=1',
    })
  })

  it('网格按缩略图、预览图、原图降级，详情只使用预览图和原图', () => {
    const material = buildImageMaterials(
      [
        {
          id: 'asset-1',
          name: '商品图',
          kind: 'upload',
          image_url: '/original.webp',
          thumbnail_url: '/thumbnail.webp',
          preview_url: '/preview.webp',
          width: 1600,
          height: 1200,
          file_size: 240000,
          created_at: '2026-12-15T10:00:00Z',
        },
      ],
      [],
    )[0]

    expect(imageSourceCandidates(material, 'grid')).toEqual([
      '/thumbnail.webp',
      '/preview.webp',
      '/original.webp',
    ])
    expect(imageSourceCandidates(material, 'detail')).toEqual([
      '/preview.webp',
      '/original.webp',
    ])
    expect(
      imageSourceCandidates(
        { ...material, thumbnailUrl: null, previewUrl: null },
        'grid',
      ),
    ).toEqual(['/original.webp'])
  })

  it('只有当前 Tab 需要的接口才参与首屏请求', () => {
    expect(materialQueryPlan('images')).toEqual({
      imageAssets: true,
      imageHistory: true,
      singleVideos: false,
      marketingVideos: false,
    })
    expect(materialQueryPlan('videos')).toEqual({
      imageAssets: false,
      imageHistory: false,
      singleVideos: true,
      marketingVideos: true,
    })
    expect(materialQueryPlan('workspace')).toEqual({
      imageAssets: false,
      imageHistory: false,
      singleVideos: false,
      marketingVideos: false,
    })
  })

  it('素材对象重建但 URL 未变时详情候选签名保持稳定', () => {
    const material = {
      url: '/original.webp',
      thumbnailUrl: '/thumbnail.webp',
      previewUrl: '/preview.webp',
    }
    const rebuilt = { ...material }
    const first = imageSourceCandidates(material, 'detail')
    const second = imageSourceCandidates(rebuilt, 'detail')

    expect(second).not.toBe(first)
    expect(imageCandidateSignature(second)).toBe(imageCandidateSignature(first))
    expect(
      imageCandidateSignature(
        imageSourceCandidates({ ...material, previewUrl: '/preview-v2.webp' }, 'detail'),
      ),
    ).not.toBe(imageCandidateSignature(first))
  })

  it('详情优先把网格缩略图作为预览占位，网格本身不需要占位', () => {
    const material = {
      url: '/original.webp',
      thumbnailUrl: '/thumbnail.webp',
      previewUrl: '/preview.webp',
    }

    expect(imagePlaceholderUrl(material, 'detail')).toBe('/thumbnail.webp')
    expect(imagePlaceholderUrl({ ...material, thumbnailUrl: null }, 'detail')).toBeNull()
    expect(imagePlaceholderUrl(material, 'grid')).toBeNull()
  })
})
