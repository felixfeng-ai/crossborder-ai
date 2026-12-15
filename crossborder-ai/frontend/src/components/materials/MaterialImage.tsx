/** 素材图片统一加载组件，按使用场景选择缩略图或详情预览图。 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { resolveMediaUrl } from '@/lib/apiUrl'
import {
  imageCandidateSignature,
  imagePlaceholderUrl,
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
  const imageRef = useRef<HTMLImageElement | null>(null)
  const previousSignatureRef = useRef('')
  const source = candidates[candidateIndex]
  const signature = useMemo(
    () => imageCandidateSignature(candidates),
    [candidates],
  )
  const placeholderSource = imagePlaceholderUrl(material, purpose)

  // 只有真实 URL 集合变化才重置；素材对象重建但地址相同必须保留加载状态。
  useEffect(() => {
    if (!previousSignatureRef.current) {
      previousSignatureRef.current = signature
      return
    }
    if (previousSignatureRef.current === signature) return
    previousSignatureRef.current = signature
    setCandidateIndex(0)
    setLoaded(false)
  }, [signature])

  // 浏览器缓存可能在新节点挂载前已经完成加载，用 complete 补一次可见状态。
  useEffect(() => {
    const image = imageRef.current
    if (image?.complete && image.naturalWidth > 0) {
      setLoaded(true)
    }
  }, [source])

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
      {placeholderSource && source && !loaded && (
        <img
          src={resolveMediaUrl(placeholderSource)}
          alt=""
          aria-hidden="true"
          loading="eager"
          decoding="async"
          className="absolute inset-0 h-full w-full object-contain p-3 opacity-80"
        />
      )}
      {!loaded && source && !placeholderSource && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-white/[0.035] motion-reduce:animate-none"
        />
      )}
      {source ? (
        <img
          ref={imageRef}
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
