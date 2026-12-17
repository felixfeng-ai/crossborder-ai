import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  AudioLines,
  Bot,
  Camera,
  CheckCircle2,
  CircleAlert,
  Coins,
  Link2,
  Loader2,
  MessageSquareText,
  ScanLine,
  X,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import apiClient from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  buildAgentTurnPayload,
  canSubmitAgentDraft,
  type AgentComposerMode,
} from '@/features/agent-work/composer'
import {
  createOperationIdempotencyKey,
  useAgentTurnQuery,
  useSubmitAgentTurnMutation,
  useTranscribeAgentAudioMutation,
  useUploadAgentImageMutation,
} from '@/features/agent-work/queries'
import type { ImageAsset } from '@/features/agent-work/types'
import {
  clearPendingAgentPrompt,
  readPendingAgentPrompt,
  savePendingAgentPrompt,
} from '@/features/agent-launch/pendingPrompt'
import { toErrorMessage } from '@/utils/errorMessage'

interface AgentQuote {
  action: string
  feature: string
  estimated_credits: number
  available_credits: number
  plan: string
  entitled: boolean
  sufficient_credits: boolean
  can_execute: boolean
  blocking_code: string | null
  blocking_reason: string | null
}

const MODES: Array<{
  id: AgentComposerMode
  label: string
  icon: typeof MessageSquareText
}> = [
  { id: 'text', label: '文字', icon: MessageSquareText },
  { id: 'link', label: '商品链接', icon: Link2 },
  { id: 'order', label: '订单号', icon: ScanLine },
]

interface CrossSurfaceComposerProps {
  workspaceId: string
}

export function CrossSurfaceComposer({
  workspaceId,
}: CrossSurfaceComposerProps) {
  const navigate = useNavigate()
  const [pendingInitial] = useState(() => readPendingAgentPrompt())
  const [mode, setMode] = useState<AgentComposerMode>('text')
  const [text, setText] = useState(pendingInitial)
  const [restoredFromLanding, setRestoredFromLanding] = useState(
    Boolean(pendingInitial),
  )
  const [images, setImages] = useState<ImageAsset[]>([])
  const [audioAssetId, setAudioAssetId] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [recordedSeconds, setRecordedSeconds] = useState(0)
  const [error, setError] = useState('')
  const [quote, setQuote] = useState<AgentQuote | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState('')
  const [turnId, setTurnId] = useState<string | null>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const mediaRecorder = useRef<MediaRecorder | null>(null)
  const mediaStream = useRef<MediaStream | null>(null)
  const audioChunks = useRef<BlobPart[]>([])
  const recordStartedAt = useRef(0)
  const submitKey = useRef('')
  const mounted = useRef(true)

  const uploadImage = useUploadAgentImageMutation(workspaceId)
  const transcribeAudio = useTranscribeAgentAudioMutation(workspaceId)
  const submitTurn = useSubmitAgentTurnMutation(workspaceId)
  const turn = useAgentTurnQuery(workspaceId, turnId)
  const draft = {
    mode,
    text,
    imageAssetIds: images.map((image) => image.id),
    audioAssetId,
    recording,
  }
  const canSubmit =
    canSubmitAgentDraft(draft) &&
    !uploadImage.isPending &&
    !transcribeAudio.isPending &&
    !submitTurn.isPending
  const originalInputSummary =
    text.trim() ||
    [
      images.length ? `${images.length} 张图片` : '',
      audioAssetId ? '语音转写内容' : '',
    ]
      .filter(Boolean)
      .join('、')

  useEffect(() => {
    // 输入变化后必须重新核对积分和执行资格。
    setQuote(null)
    setQuoteError('')
  }, [text, mode, images.length, audioAssetId])

  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => {
      setRecordedSeconds(
        Math.floor((Date.now() - recordStartedAt.current) / 1000),
      )
    }, 250)
    return () => window.clearInterval(timer)
  }, [recording])

  useEffect(
    () => () => {
      mounted.current = false
      mediaRecorder.current?.stop()
      mediaStream.current?.getTracks().forEach((track) => track.stop())
    },
    [],
  )

  const pickImages = async (files: FileList | null) => {
    if (!files?.length) return
    setError('')
    try {
      for (const file of Array.from(files).slice(0, 4)) {
        if (!file.type.startsWith('image/')) continue
        const asset = await uploadImage.mutateAsync(file)
        setImages((current) =>
          current.length >= 4 ? current : [...current, asset],
        )
      }
    } catch {
      setError('图片没有上传成功，请检查文件格式和网络后重试')
    } finally {
      if (imageInput.current) imageInput.current.value = ''
    }
  }

  const startRecording = async () => {
    if (recording || transcribeAudio.isPending) return
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('当前浏览器不支持录音，请改用音频文件或文字输入')
      return
    }
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      mediaStream.current = stream
      const recorder = new MediaRecorder(stream)
      mediaRecorder.current = recorder
      audioChunks.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) audioChunks.current.push(event.data)
      }
      recorder.onstop = () => {
        const durationMs = Math.max(500, Date.now() - recordStartedAt.current)
        if (!mounted.current) return
        const blob = new Blob(audioChunks.current, {
          type: recorder.mimeType || 'audio/webm',
        })
        const file = new File([blob], `voice-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        })
        stream.getTracks().forEach((track) => track.stop())
        mediaStream.current = null
        void transcribeAudio
          .mutateAsync({
            file,
            durationMs,
            idempotencyKey: createOperationIdempotencyKey(),
          })
          .then((result) => {
            setAudioAssetId(result.asset_id)
            setText((current) =>
              current.trim() ? `${current}\n${result.transcript}` : result.transcript,
            )
          })
          .catch(() => {
            setError('语音识别失败，可以重录或改用文字输入')
          })
      }
      recordStartedAt.current = Date.now()
      setRecordedSeconds(0)
      recorder.start()
      setRecording(true)
    } catch {
      setError('没有获得麦克风权限，可以改用音频文件或文字输入')
    }
  }

  const stopRecording = () => {
    if (!recording) return
    setRecording(false)
    mediaRecorder.current?.stop()
  }

  const requestQuote = async () => {
    if (!canSubmit || quoteLoading) return
    setError('')
    setQuoteError('')
    setQuoteLoading(true)
    try {
      const instruction =
        originalInputSummary || '分析当前上传内容并给出下一步建议'
      const response = await apiClient.post<AgentQuote>('/agent/quote', {
        instruction,
        workspace: 'general',
      })
      setQuote(response.data)
    } catch (error) {
      setQuoteError(toErrorMessage(error, '暂时无法核对积分，请稍后重试'))
    } finally {
      setQuoteLoading(false)
    }
  }

  const submit = async () => {
    if (!canSubmit || submitTurn.isPending) return
    if (!quote?.can_execute) {
      setQuoteError(quote?.blocking_reason || '请先核对积分和套餐权限')
      return
    }
    setError('')
    if (!submitKey.current) submitKey.current = createOperationIdempotencyKey()
    try {
      const response = await submitTurn.mutateAsync({
        payload: buildAgentTurnPayload(draft),
        idempotencyKey: submitKey.current,
      })
      submitKey.current = ''
      setTurnId(response.agent_turn_id)
      setText('')
      clearPendingAgentPrompt()
      setRestoredFromLanding(false)
      setImages([])
      setAudioAssetId(null)
      setMode('text')
      setQuote(null)
    } catch (error) {
      setError(
        toErrorMessage(
          error,
          'Agent 没有接收这次工作，请刷新或检查网络后重试',
        ),
      )
      setQuote(null)
    }
  }

  return (
    <section
      className="border border-border bg-[var(--factory-panel)]"
      data-cross-surface-composer="true"
    >
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-background text-[var(--factory-accent)]">
            <Bot className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-sm font-medium">交给小 Veya</span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">
              文字、链接、订单号、图片或语音都可以
            </span>
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          {MODES.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`inline-flex h-8 items-center gap-1.5 border px-2.5 text-[11px] ${
                  mode === item.id
                    ? 'border-[var(--factory-accent)] bg-[color:color-mix(in_srgb,var(--factory-accent)_10%,transparent)] text-foreground'
                    : 'border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="p-3 sm:p-4">
        {restoredFromLanding && (
          <div className="mb-3 border border-[color:rgba(216,181,109,0.32)] bg-[color:rgba(216,181,109,0.08)] px-3 py-2 text-xs leading-5 text-muted-foreground">
            已恢复你从首页输入的内容，确认后将创建同一 Agent 任务。
          </div>
        )}
        <textarea
          value={text}
          onChange={(event) => {
            const next = event.target.value
            setText(next)
            if (restoredFromLanding) savePendingAgentPrompt(next)
          }}
          rows={2}
          placeholder={
            mode === 'link'
              ? '粘贴 1688、Shopify、Amazon 或 Temu 商品链接'
              : mode === 'order'
                ? '输入订单号、物流单号或买家问题'
                : '告诉 Agent 今天要处理什么'
          }
          className="min-h-[72px] w-full resize-y border border-border bg-background px-3 py-2.5 text-sm leading-6 outline-none focus:border-[var(--factory-accent)]"
        />

        {!!images.length && (
          <div className="mt-3 flex flex-wrap gap-2">
            {images.map((image) => (
              <span
                key={image.id}
                className="inline-flex items-center gap-1.5 border border-border bg-background px-2 py-1 text-[11px]"
              >
                <Camera className="h-3.5 w-3.5" />
                <span className="max-w-36 truncate">{image.name}</span>
                <button
                  type="button"
                  aria-label={`移除 ${image.name}`}
                  onClick={() =>
                    setImages((current) =>
                      current.filter((entry) => entry.id !== image.id),
                    )
                  }
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {audioAssetId && (
          <div className="mt-3 flex items-center justify-between gap-3 border border-[color:rgba(157,187,173,0.3)] bg-[color:rgba(157,187,173,0.08)] px-3 py-2 text-xs text-[var(--factory-mint)]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              语音已转写，提交时会发送给同一 Agent turn
            </span>
            <button
              type="button"
              onClick={() => setAudioAssetId(null)}
              aria-label="移除语音"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {error && (
          <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-[var(--factory-coral)]">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </p>
        )}
        {quoteError && (
          <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-[var(--factory-coral)]">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {quoteError}
          </p>
        )}
        {quote && (
          <div className="mt-3 border border-border bg-background p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-muted-foreground">原始输入</p>
                <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-6">
                  {originalInputSummary}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="flex items-center justify-end gap-1.5 text-xs">
                  <Coins className="h-3.5 w-3.5 text-[var(--factory-accent)]" />
                  预计消耗
                  <span className="metric-number font-semibold">
                    {quote.estimated_credits}
                  </span>
                  积分
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  当前余额 {quote.available_credits} · {quote.plan}
                </p>
              </div>
            </div>
            {!quote.can_execute && quote.blocking_reason && (
              <p
                role="alert"
                className="mt-3 border-t border-border pt-3 text-xs leading-5 text-[var(--factory-coral)]"
              >
                {quote.blocking_reason}
              </p>
            )}
            <div className="mt-2 flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-11"
                onClick={() => setQuote(null)}
              >
                修改内容
              </Button>
            </div>
          </div>
        )}

        <input
          ref={imageInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(event) => void pickImages(event.target.files)}
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              disabled={uploadImage.isPending || images.length >= 4}
              onClick={() => imageInput.current?.click()}
            >
              {uploadImage.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Camera className="mr-2 h-4 w-4" />
              )}
              图片
            </Button>
            <Button
              type="button"
              size="sm"
              variant={recording ? 'destructive' : 'outline'}
              className="min-h-11"
              disabled={transcribeAudio.isPending}
              onClick={() =>
                recording ? stopRecording() : void startRecording()
              }
            >
              {transcribeAudio.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <AudioLines className="mr-2 h-4 w-4" />
              )}
              {transcribeAudio.isPending
                ? '正在转写'
                : recording
                  ? `结束录音 ${recordedSeconds}s`
                  : '语音'}
            </Button>
          </div>

          {quote ? (
            <Button
              onClick={() => void submit()}
              disabled={!canSubmit || !quote.can_execute}
              className="min-h-11 min-w-32"
            >
              {submitTurn.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-2 h-4 w-4" />
              )}
              确认开始分析
            </Button>
          ) : (
            <Button
              onClick={() => void requestQuote()}
              disabled={!canSubmit || quoteLoading}
              className="min-h-11 min-w-32"
            >
              {quoteLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <ArrowUp className="mr-2 h-4 w-4" />
              )}
              {quoteLoading ? '正在核对' : '开始处理'}
            </Button>
          )}
        </div>
      </div>

      {turnId && (
        <div className="border-t border-border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium">
                {turn.data?.status === 'failed'
                  ? 'Agent 没有完成任务'
                  : turn.data?.status === 'succeeded'
                    ? 'Agent 已接收并完成一轮处理'
                    : 'Agent 正在处理'}
              </p>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                {turn.data?.error ||
                  turn.data?.result_summary ||
                  '任务状态会与 App 同步。'}
              </p>
            </div>
            {!!turn.data?.created_work_item_ids.length && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  navigate(`/app/tasks/${turn.data?.created_work_item_ids[0]}`)
                }
              >
                查看任务
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
