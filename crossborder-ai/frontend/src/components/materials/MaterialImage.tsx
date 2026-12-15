/** 素材图片统一加载组件，按使用场景选择缩略图或详情预览图。 */
import { useEffect, useMemo, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { resolveMediaUrl } from '@/lib/apiUrl'
import {
  imageSourceCandidates,
  type ImageMaterial,
} from '@/lib/assets/materials'
import { cn } from '@/utils/cn'


export default function MaterialImage({
  material,
  purpose,
  alt,
  eager = false,
  priority = false,
  className,
  imageClassName,
}: {
  material: Pick<ImageMaterial, 'url' | 'thumbnailUrl' | 'previewUrl'>
  purpose: 'grid' | 'detail'
  alt: string
  eager?: boolean
  priority?: boolean
  className?: string
  imageClassName?: string
}) {
  const candidates = useMemo(
    () => imageSourceCandidates(material, purpose),
    [material, purpose],
  )
  const [candidateIndex, setCandidateIndex] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const source = candidates[candidateIndex]

  // 地址列表变化时重新从首选规格开始，避免沿用上一个素材的失败状态。
  useEffect(() => {
    setCandidateIndex(0)
    setLoaded(false)
  }, [candidates])

  const handleFailure = () => {
    setLoaded(false)
    setCandidateIndex((current) => Math.min(current + 1, candidates.length))
  }

  return (
    <span
      className={cn(
        'relative flex h-full w-full items-center justify-center overflow-hidden',
        className,
      )}
    >
      {!loaded && source && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-white/[0.035] motion-reduce:animate-none"
        />
      )}
      {source ? (
        <img
          src={resolveMediaUrl(source)}
          alt={alt}
          loading={priority || eager ? 'eager' : 'lazy'}
          decoding="async"
          className={cn(
            'relative motion-reduce:transition-none',
            purpose === 'grid'
              ? 'h-full w-full object-contain p-2 transition-[opacity,transform] duration-200 group-hover:scale-[1.02]'
              : 'max-h-[520px] w-full object-contain p-3 transition-opacity duration-200',
            loaded ? 'opacity-100' : 'opacity-0',
            imageClassName,
          )}
          onLoad={() => setLoaded(true)}
          onError={handleFailure}
        />
      ) : (
        <ImageIcon
          aria-label={`${alt} 加载失败`}
          className="h-6 w-6 text-muted-foreground"
        />
      )}
    </span>
  )
}
