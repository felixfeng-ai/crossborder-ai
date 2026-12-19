/** 广告投放中心：统一管理 Meta、YouTube 权限状态与投放草稿。 */
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  ExternalLink,
  Facebook,
  FileVideo2,
  Link2,
  Loader2,
  LockKeyhole,
  Megaphone,
  OctagonAlert,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Save,
  ShieldCheck,
  UploadCloud,
  X,
  Youtube,
} from 'lucide-react'
import apiClient from '@/api/client'
import { AssistantMark } from '@/components/brand/AssistantMark'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  adLaunchActionLabel,
  adLaunchStatusLabel,
  audienceSummary,
  missingRequirementLabels,
  totalAdBudget,
  type AdAudience,
} from '@/lib/advertising/launch'
import { toErrorMessage } from '@/utils/errorMessage'
import { cn } from '@/utils/cn'
import { useAgentSidecarStore } from '@/stores/agentSidecarStore'


interface PermissionItem {
  key: string
  label: string
  scope: string
  kind: string
  configured: boolean
}

interface AdChannel {
  channel: 'meta' | 'youtube'
  name: string
  description: string
  oauth_scopes: string[]
  permission_items: PermissionItem[]
  required_accounts: string[]
  app_credentials_configured: boolean
  test_publish_enabled?: boolean
  live_publish_enabled: boolean
  controlled_activation_enabled?: boolean
  state: string
}

interface AdLaunchOverview {
  channels: AdChannel[]
  total_channels: number
  live_channels: number
}

interface AdLaunchDraft {
  id: string
  channel: 'meta' | 'youtube'
  status: string
  title: string
  objective: string
  creative_video_project_id: string | null
  marketing_campaign_id: string | null
  validation_experiment_id: string | null
  validation: ValidationLink | null
  delivery: DeliverySummary | null
  market: string
  language: string
  daily_budget: number
  currency: string
  duration_days: number
  total_budget: number
  audience: AdAudience
  missing_requirements: string[]
  external_campaign_id: string | null
  external_ad_group_id: string | null
  external_creative_id: string | null
  external_url: string | null
  provider_status: string | null
  provider_version: number
  status_synced_at: string | null
  activation_blockers: string[]
  activation_ready: boolean
  available_actions: string[]
  latest_action: AdActionSummary | null
  error: string | null
  created_at: string
}

interface ValidationLink {
  experiment_id: string
  product_name: string
  market: string
  language: string
  status: string
  test_budget: number
  budget_currency: string
  committed_budget: number
  provider_spend: number
  remaining_budget: number
}

interface DeliverySummary {
  linked_draft_count: number
  provider_spend: number
  impressions: number
  clicks: number
  remaining_budget: number
  budget_currency: string
  landing_page_published: boolean
  public_path: string | null
}

interface AdActionSummary {
  id: string
  work_item_id: string
  action_id: string
  status: string
  risk_level: string
  error_code: string | null
  confirmed_at: string | null
  preview?: {
    title: string
    fields: Array<{ label: string; value: string; emphasis?: boolean }>
  } | null
}

interface ValidationAdvertisingContext {
  id: string
  campaign_id: string | null
  product_name: string
  market: string
  language: string
  hypothesis: string
  status: string
  delivery: {
    remaining_budget: number
    budget_currency: string
    landing_page_published: boolean
    public_path: string | null
  }
}

interface MarketingVideoOption {
  id: string
  title: string
  product_name: string
  status: string
  duration: number
  created_at: string
}

interface YouTubeAdsAccount {
  id: string
  name: string
  currency_code: string
  time_zone: string
  manager: boolean
  status: string
}

interface YouTubeConnection {
  connected: boolean
  status:
    | 'connected'
    | 'pending_selection'
    | 'needs_ads_account'
    | 'needs_reconnect'
    | 'not_connected'
  access_state?: string
  channel_id: string | null
  channel_title: string | null
  channels?: Array<{ id: string; title: string }>
  ads_accounts?: YouTubeAdsAccount[]
  scopes?: string[]
  customer_ids?: string[]
  selected_channel_id?: string | null
  selected_customer_id?: string | null
  ads_account_error?: string | null
  token_expires_at?: number | null
}

interface AdActionDialogState {
  draft: AdLaunchDraft
  action: 'activate' | 'pause' | 'update_budget'
}

const MARKET_OPTIONS = [
  { value: 'US', label: '美国' },
  { value: 'GB', label: '英国' },
  { value: 'DE', label: '德国' },
  { value: 'JP', label: '日本' },
  { value: 'SG', label: '新加坡' },
  { value: 'AE', label: '阿联酋' },
  { value: 'CA', label: '加拿大' },
  { value: 'AU', label: '澳大利亚' },
]

const LANGUAGE_OPTIONS = [
  { value: 'en', label: '英语' },
  { value: 'de', label: '德语' },
  { value: 'ja', label: '日语' },
  { value: 'fr', label: '法语' },
  { value: 'es', label: '西班牙语' },
]

const OBJECTIVE_OPTIONS = [
  { value: 'sales', label: '促进成交' },
  { value: 'traffic', label: '引入流量' },
  { value: 'awareness', label: '品牌认知' },
  { value: 'leads', label: '获取询盘' },
]

const CURRENCY_OPTIONS = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY']


/** 渠道图标是唯一允许的渠道识别色，页面其余层级继续使用设计令牌。 */
function ChannelIcon({ channel }: { channel: AdChannel['channel'] }) {
  if (channel === 'meta') {
    return <Facebook className="h-5 w-5 shrink-0" aria-hidden="true" />
  }
  return <Youtube className="h-5 w-5 shrink-0" aria-hidden="true" />
}

function formatCurrency(total: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: currency === 'JPY' ? 0 : 2,
    maximumFractionDigits: currency === 'JPY' ? 0 : 2,
  }).format(total)
}

function formatGoogleAdsCustomerId(value: string): string {
  const digits = value.replace(/\D/g, '')
  if (digits.length !== 10) return value
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
}

function googleAdsAccountOptionLabel(
  customerId: string,
  accounts: YouTubeAdsAccount[],
): string {
  const account = accounts.find((item) => item.id === customerId)
  return [
    account?.name || 'Google Ads',
    formatGoogleAdsCustomerId(customerId),
    account?.currency_code,
    account?.manager ? '经理账户' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function channelStatusLabel(channel: AdChannel): string {
  if (channel.live_publish_enabled) return '可创建真实投放'
  if (channel.test_publish_enabled) return '可创建暂停草稿'
  if (channel.app_credentials_configured) return '应用凭据已配置，权限待确认'
  return '待申请渠道权限'
}

function draftCreatives(videos: MarketingVideoOption[]) {
  return videos.filter((video) => video.status === 'succeeded')
}

function draftActionPending(draft: AdLaunchDraft): boolean {
  return Boolean(
    draft.latest_action &&
      ['queued', 'running', 'awaiting_confirmation'].includes(
        draft.latest_action.status,
      ),
  )
}


export default function AdvertisingPage() {
  const queryClient = useQueryClient()
  const openAgentSidecar = useAgentSidecarStore((state) => state.open)
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedChannel = searchParams.get('channel')
  const requestedProject = searchParams.get('project') || ''
  const validationExperimentId =
    searchParams.get('validation_experiment_id') || ''
  const [selectedChannelId, setSelectedChannelId] = useState<'meta' | 'youtube'>(
    requestedChannel === 'youtube' ? 'youtube' : 'meta',
  )
  const [selectedProjectId, setSelectedProjectId] = useState(requestedProject)
  const [title, setTitle] = useState('')
  const [objective, setObjective] = useState('sales')
  const [market, setMarket] = useState('US')
  const [language, setLanguage] = useState('en')
  const [dailyBudget, setDailyBudget] = useState('35')
  const [currency, setCurrency] = useState('USD')
  const [durationDays, setDurationDays] = useState('7')
  const [ageMin, setAgeMin] = useState('18')
  const [ageMax, setAgeMax] = useState('45')
  const [interests, setInterests] = useState('')
  const [budgetConfirmed, setBudgetConfirmed] = useState(false)
  const [audienceConfirmed, setAudienceConfirmed] = useState(false)
  const [actionError, setActionError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [selectedYouTubeChannelId, setSelectedYouTubeChannelId] = useState('')
  const [selectedYouTubeCustomerId, setSelectedYouTubeCustomerId] = useState('')
  const [actionDialog, setActionDialog] = useState<AdActionDialogState | null>(
    null,
  )
  const [actionDailyBudget, setActionDailyBudget] = useState('')
  const [actionBudgetCap, setActionBudgetCap] = useState('')
  const [actionBudgetConfirmed, setActionBudgetConfirmed] = useState(false)
  const [actionAudienceConfirmed, setActionAudienceConfirmed] = useState(false)

  const overviewQuery = useQuery<AdLaunchOverview>({
    queryKey: ['ad-launch-overview'],
    queryFn: async () => {
      const response = await apiClient.get('/ad-launches/overview')
      return response.data
    },
  })

  const draftsQuery = useQuery<{ total: number; items: AdLaunchDraft[] }>({
    queryKey: ['ad-launch-drafts', validationExperimentId],
    queryFn: async () => {
      const response = await apiClient.get('/ad-launches', {
        params: validationExperimentId
          ? { validation_experiment_id: validationExperimentId }
          : undefined,
      })
      return response.data
    },
    refetchInterval: (query) =>
      query.state.data?.items.some((item) =>
        item.latest_action &&
        ['queued', 'running', 'awaiting_confirmation'].includes(
          item.latest_action.status,
        ),
      )
        ? 3000
        : false,
  })

  const validationContextQuery = useQuery<ValidationAdvertisingContext>({
    queryKey: ['ad-launch-validation-context', validationExperimentId],
    queryFn: async () => {
      const response = await apiClient.get(
        `/market-validations/${validationExperimentId}`,
      )
      return response.data
    },
    enabled: Boolean(validationExperimentId),
  })

  const videosQuery = useQuery<MarketingVideoOption[]>({
    queryKey: ['marketing-video-projects'],
    queryFn: async () => {
      const response = await apiClient.get('/marketing-videos/projects')
      return response.data || []
    },
  })

  const youtubeConnectionQuery = useQuery<YouTubeConnection>({
    queryKey: ['youtube-ads-connection'],
    queryFn: async () => {
      const response = await apiClient.get('/ad-launches/youtube/connection')
      return response.data
    },
  })

  useEffect(() => {
    const connection = youtubeConnectionQuery.data
    if (connection?.status !== 'pending_selection') return
    const channelIds = (connection.channels || []).map((item) => item.id)
    const customerIds = connection.customer_ids || []
    setSelectedYouTubeChannelId((current) =>
      channelIds.includes(current)
        ? current
        : connection.selected_channel_id || channelIds[0] || '',
    )
    setSelectedYouTubeCustomerId((current) =>
      customerIds.includes(current)
        ? current
        : connection.selected_customer_id || customerIds[0] || '',
    )
  }, [youtubeConnectionQuery.data])

  const channels = overviewQuery.data?.channels || []
  const validationContext = validationContextQuery.data || null
  const completedVideos = useMemo(
    () => draftCreatives(videosQuery.data || []),
    [videosQuery.data],
  )
  const selectedChannel =
    channels.find((channel) => channel.channel === selectedChannelId) || null
  const selectedVideo =
    completedVideos.find((video) => video.id === selectedProjectId) || null
  const budgetNumber = Number(dailyBudget) || 0
  const daysNumber = Number(durationDays) || 0
  const calculatedBudget = totalAdBudget(budgetNumber, daysNumber)
  const audience: AdAudience = {
    country_codes: [market],
    age_min: Number(ageMin) || 18,
    age_max: Number(ageMax) || 45,
    languages: [language],
    interests: interests
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter(Boolean),
    exclusions: [],
  }

  useEffect(() => {
    if (!validationContext) return
    setSelectedChannelId('youtube')
    setMarket(validationContext.market)
    setLanguage(validationContext.language)
    setCurrency(validationContext.delivery.budget_currency)
    setTitle((current) =>
      current.trim()
        ? current
        : `${validationContext.product_name} · ${validationContext.market} 验证投放`,
    )
  }, [validationContext?.id])

  useEffect(() => {
    if (searchParams.get('youtube_connected') === '1') {
      setSuccessMessage('YouTube 已连接，可以上传视频并验证暂停广告草稿。')
      queryClient.invalidateQueries({ queryKey: ['youtube-ads-connection'] })
      queryClient.invalidateQueries({ queryKey: ['ad-launch-overview'] })
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.delete('youtube_connected')
        return next
      }, { replace: true })
      return
    }
    if (searchParams.get('youtube_selection') === 'required') {
      setSuccessMessage('Google 授权完成，请一次性选择 YouTube 频道和 Google Ads 账户。')
      queryClient.invalidateQueries({ queryKey: ['youtube-ads-connection'] })
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.delete('youtube_selection')
        return next
      }, { replace: true })
      return
    }
    if (searchParams.get('youtube_ads_account') === 'missing') {
      setActionError('Google 授权完成，但当前账号没有可访问的 Google Ads 账户。')
      queryClient.invalidateQueries({ queryKey: ['youtube-ads-connection'] })
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.delete('youtube_ads_account')
        return next
      }, { replace: true })
      return
    }
    const youtubeError = searchParams.get('youtube_error')
    if (youtubeError) {
      setActionError(`YouTube 连接失败：${youtubeError}`)
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.delete('youtube_error')
        return next
      }, { replace: true })
    }
  }, [queryClient, searchParams, setSearchParams])

  useEffect(() => {
    if (requestedChannel === 'meta' || requestedChannel === 'youtube') {
      setSelectedChannelId(requestedChannel)
    }
  }, [requestedChannel])

  useEffect(() => {
    if (requestedProject) {
      setSelectedProjectId(requestedProject)
      return
    }
    if (!selectedProjectId && completedVideos[0]) {
      setSelectedProjectId(completedVideos[0].id)
    }
  }, [completedVideos, requestedProject, selectedProjectId])

  useEffect(() => {
    if (!selectedVideo) return
    if (!title.trim()) {
      setTitle(`${selectedVideo.product_name || selectedVideo.title} · ${market} 投放`)
    }
  }, [market, selectedVideo, title])

  const createMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post<AdLaunchDraft>(
        '/ad-launches',
        {
          channel: selectedChannelId,
          title: title.trim(),
          objective,
          creative_video_project_id: selectedProjectId || null,
          validation_experiment_id: validationExperimentId || undefined,
          market,
          language,
          daily_budget: budgetNumber,
          currency,
          duration_days: daysNumber,
          audience,
          budget_confirmed: budgetConfirmed,
          audience_confirmed: audienceConfirmed,
        },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      )
      return response.data
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: (draft) => {
      setSuccessMessage(
        `${selectedChannel?.name || '渠道'}投放草稿已保存，${draft.missing_requirements.length ? '仍有条件待完成' : '参数已齐全'}`,
      )
      setBudgetConfirmed(false)
      setAudienceConfirmed(false)
      queryClient.invalidateQueries({ queryKey: ['ad-launch-drafts'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, '投放草稿保存失败')),
  })

  const connectYouTubeMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.get<{ auth_url: string }>(
        '/ad-launches/youtube/authorize',
        {
          params: {
            return_to: `${window.location.pathname}${window.location.search}`,
          },
        },
      )
      return response.data
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: ({ auth_url }) => {
      window.location.assign(auth_url)
    },
    onError: (error) => setActionError(toErrorMessage(error, 'YouTube 连接失败')),
  })

  const selectYouTubeMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post<YouTubeConnection>(
        '/ad-launches/youtube/select',
        {
          channel_id: selectedYouTubeChannelId,
          customer_id: selectedYouTubeCustomerId,
        },
      )
      return response.data
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: () => {
      setSuccessMessage('YouTube 频道和 Google Ads 账户已连接，可以继续投放。')
      queryClient.invalidateQueries({ queryKey: ['youtube-ads-connection'] })
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '保存 Google 连接选择失败')),
  })

  const refreshYouTubeMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post<YouTubeConnection>(
        '/ad-launches/youtube/refresh',
      )
      return response.data
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: (connection) => {
      if (connection.status === 'connected') {
        setSuccessMessage('Google 账号资源已重新检查，YouTube 和 Google Ads 已连接。')
      } else if (connection.status === 'pending_selection') {
        setSuccessMessage('已发现新的 Google 资源，请完成一次账户选择。')
      } else {
        setActionError('当前 Google 账号仍未发现可访问的 Google Ads 账户。')
      }
      queryClient.invalidateQueries({ queryKey: ['youtube-ads-connection'] })
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '重新检查 Google 账号资源失败')),
  })

  const uploadYouTubeMutation = useMutation({
    mutationFn: async (draft: AdLaunchDraft) => {
      const response = await apiClient.post(
        '/ad-launches/youtube/upload',
        {
          draft_id: draft.id,
          description: draft.title,
          tags: [draft.market, draft.language, 'VeyaShip'],
        },
      )
      return response.data as { video_id: string; url: string }
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: ({ video_id }) => {
      setSuccessMessage(`视频已上传到 YouTube：${video_id}`)
      queryClient.invalidateQueries({ queryKey: ['ad-launch-drafts'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, 'YouTube 视频上传失败')),
  })

  const buildYouTubeMutation = useMutation({
    mutationFn: async ({
      draft,
      mode,
    }: {
      draft: AdLaunchDraft
      mode: 'validate' | 'paused'
    }) => {
      const response = await apiClient.post('/ad-launches/youtube/build', {
        draft_id: draft.id,
        mode,
      })
      return response.data as {
        mode: 'validate' | 'paused'
        customer_id: string
        campaign_id?: string | null
        campaign_paused: boolean
        idempotent_replay?: boolean
      }
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: (result) => {
      setSuccessMessage(
        result.mode === 'validate'
          ? `Google Ads ${result.customer_id} 构建校验通过，未创建资源。`
          : result.idempotent_replay
            ? `Google Ads 暂停草稿已存在${result.campaign_id ? `：Campaign ${result.campaign_id}` : ''}，未重复创建。`
            : `已在 Google Ads ${result.customer_id} 创建暂停草稿${result.campaign_id ? `：Campaign ${result.campaign_id}` : ''}，不会产生曝光和费用。`,
      )
      queryClient.invalidateQueries({ queryKey: ['ad-launch-drafts'] })
    },
    onError: (error) => setActionError(toErrorMessage(error, 'Google Ads 草稿构建失败')),
  })

  const syncStatusMutation = useMutation({
    mutationFn: async (draft: AdLaunchDraft) => {
      const response = await apiClient.post(
        `/ad-launches/${draft.id}/sync-status`,
      )
      return response.data as AdLaunchDraft
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: (draft) => {
      setSuccessMessage(
        `平台状态已同步：${draft.provider_status || '待确认'}`,
      )
      queryClient.invalidateQueries({ queryKey: ['ad-launch-drafts'] })
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '同步 Google Ads 状态失败')),
  })

  const adActionMutation = useMutation({
    mutationFn: async (input: {
      draft: AdLaunchDraft
      action: 'activate' | 'pause' | 'update_budget'
      dailyBudget?: number
      maxDailyBudget?: number
      budgetConfirmed: boolean
      audienceConfirmed: boolean
    }) => {
      const response = await apiClient.post(
        `/ad-launches/${input.draft.id}/actions`,
        {
          action: input.action,
          daily_budget: input.dailyBudget,
          max_daily_budget: input.maxDailyBudget,
          budget_confirmed: input.budgetConfirmed,
          audience_confirmed: input.audienceConfirmed,
          confirm: true,
        },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      )
      return response.data as {
        action_run_id: string
        status: string
      }
    },
    onMutate: () => {
      setActionError('')
      setSuccessMessage('')
    },
    onSuccess: (result, input) => {
      setSuccessMessage(
        `${adLaunchActionLabel(input.action)}已提交，动作状态：${result.status}`,
      )
      setActionDialog(null)
      setActionBudgetConfirmed(false)
      setActionAudienceConfirmed(false)
      queryClient.invalidateQueries({ queryKey: ['ad-launch-drafts'] })
    },
    onError: (error) =>
      setActionError(toErrorMessage(error, '投放动作提交失败')),
  })

  const openActionDialog = (
    draft: AdLaunchDraft,
    action: 'activate' | 'pause' | 'update_budget',
  ) => {
    setActionDialog({ draft, action })
    setActionDailyBudget(String(draft.daily_budget))
    setActionBudgetCap(String(draft.daily_budget))
    setActionBudgetConfirmed(false)
    setActionAudienceConfirmed(false)
    setActionError('')
    setSuccessMessage('')
  }

  const chooseChannel = (channel: AdChannel['channel']) => {
    setSelectedChannelId(channel)
    setSuccessMessage('')
    setActionError('')
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.set('channel', channel)
      return next
    }, { replace: true })
  }

  const canSaveDraft =
    Boolean(selectedChannel) &&
    title.trim().length > 0 &&
    budgetNumber > 0 &&
    daysNumber > 0 &&
    budgetConfirmed &&
    audienceConfirmed &&
    !createMutation.isPending
  const actionBudgetNumber = Number(actionDailyBudget) || 0
  const actionCapNumber = Number(actionBudgetCap) || 0
  const canSubmitAdAction =
    Boolean(actionDialog) &&
    !adActionMutation.isPending &&
    (actionDialog?.action === 'pause' ||
      (actionDialog?.action === 'activate' &&
        actionBudgetConfirmed &&
        actionAudienceConfirmed) ||
      (actionDialog?.action === 'update_budget' &&
        actionBudgetConfirmed &&
        actionBudgetNumber > 0 &&
        actionCapNumber >= actionBudgetNumber))
  const youtubeConnectionStatus =
    youtubeConnectionQuery.data?.status || 'not_connected'
  const youtubeConnected = youtubeConnectionStatus === 'connected'
  const youtubeNeedsSelection = youtubeConnectionStatus === 'pending_selection'
  const youtubeNeedsAdsAccount =
    youtubeConnectionStatus === 'needs_ads_account'
  const youtubeNeedsReconnect =
    youtubeConnectionStatus === 'needs_reconnect'
  const youtubeChannels = youtubeConnectionQuery.data?.channels || []
  const youtubeCustomerIds = youtubeConnectionQuery.data?.customer_ids || []
  const youtubeAdsAccounts = youtubeConnectionQuery.data?.ads_accounts || []
  const connectedAdsAccount = youtubeAdsAccounts.find(
    (item) => item.id === youtubeConnectionQuery.data?.selected_customer_id,
  )
  const youtubeConnectionError = youtubeConnectionQuery.isError
    ? toErrorMessage(youtubeConnectionQuery.error, 'YouTube 授权状态读取失败')
    : ''

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">投放中心</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            选择已完成视频，确认渠道、预算和受众，再把投放任务交给 Meta 或 YouTube。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={openAgentSidecar}
          >
            <AssistantMark className="mr-2 h-4 w-4" />
            问 AI
          </Button>
          <div className="hidden min-h-9 items-center gap-2 border border-border px-3 text-xs text-muted-foreground sm:flex">
            <ShieldCheck className="h-4 w-4 text-[color:var(--factory-mint)]" />
            真实发布由应用审批状态控制
          </div>
        </div>
      </header>

      {validationContext && (
        <section className="flex flex-wrap items-center justify-between gap-4 border border-border bg-[var(--factory-panel)] px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">当前验证实验</p>
            <p className="mt-1 truncate text-sm font-medium">
              {validationContext.product_name} · {validationContext.market}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <span className="text-muted-foreground">
              剩余预算
              <strong className="metric-number ml-2 text-foreground">
                {formatCurrency(
                  validationContext.delivery.remaining_budget,
                  validationContext.delivery.budget_currency,
                )}
              </strong>
            </span>
            <Badge
              variant={
                validationContext.delivery.landing_page_published
                  ? 'success'
                  : 'warning'
              }
            >
              {validationContext.delivery.landing_page_published
                ? '验证页已发布'
                : '验证页待发布'}
            </Badge>
          </div>
        </section>
      )}

      {actionError && (
        <div className="flex items-start gap-2 border border-[color:rgba(217,139,112,0.35)] bg-[rgba(217,139,112,0.08)] px-3 py-2 text-sm text-[color:var(--factory-coral)]">
          <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {successMessage && (
        <div className="flex items-start gap-2 border border-[color:rgba(157,187,173,0.35)] bg-[rgba(157,187,173,0.08)] px-3 py-2 text-sm text-[color:var(--factory-mint)]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      <section className="grid grid-cols-3 divide-x divide-border border border-border bg-[var(--factory-panel)]">
        <div className="px-4 py-3">
          <p className="text-[11px] text-muted-foreground">渠道</p>
          <p className="metric-number mt-1 text-xl">{overviewQuery.data?.total_channels || 2}</p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] text-muted-foreground">真实发布已开启</p>
          <p className="metric-number mt-1 text-xl">{overviewQuery.data?.live_channels || 0}</p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] text-muted-foreground">投放草稿</p>
          <p className="metric-number mt-1 text-xl">{draftsQuery.data?.total || 0}</p>
        </div>
      </section>

      <section className="border border-border bg-[var(--factory-panel)]">
        <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-border px-4">
          <div>
            <h2 className="text-sm font-semibold">广告渠道</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">选择本次投放使用的渠道</p>
          </div>
          <span className="text-[11px] text-muted-foreground">平台只使用用户自己的广告账户</span>
        </div>

        {overviewQuery.isLoading ? (
          <div className="grid min-h-36 place-items-center text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <div className="divide-y divide-border">
            {channels.map((channel) => {
              const selected = selectedChannelId === channel.channel
              return (
                <div
                  key={channel.channel}
                  className={cn(
                    'grid gap-4 px-4 py-4 transition-colors lg:grid-cols-[minmax(0,1fr)_320px_auto] lg:items-center',
                    selected && 'bg-secondary/55',
                  )}
                >
                  <button
                    type="button"
                    className="flex min-h-11 min-w-0 items-start gap-3 text-left"
                    onClick={() => chooseChannel(channel.channel)}
                    aria-pressed={selected}
                  >
                    <span className="mt-0.5 text-foreground">
                      <ChannelIcon channel={channel.channel} />
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{channel.name}</span>
                        <Badge variant={channel.live_publish_enabled ? 'success' : 'warning'}>
                          {channelStatusLabel(channel)}
                        </Badge>
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                        {channel.description}
                      </span>
                    </span>
                  </button>

                  <details className="group min-w-0 text-xs">
                    <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 text-muted-foreground marker:content-none">
                      <span>{channel.permission_items.length} 项权限与账户条件</span>
                      <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="mt-2 space-y-1.5 border-t border-border pt-2">
                      {channel.permission_items.map((item) => (
                        <div key={item.key} className="flex items-start justify-between gap-3">
                          <span className="min-w-0 text-muted-foreground">{item.label}</span>
                          <span className={cn(
                            'shrink-0 text-[11px]',
                            item.configured
                              ? 'text-[color:var(--factory-mint)]'
                              : 'text-[color:var(--factory-coral)]',
                          )}>
                            {item.configured ? '应用已配置' : '待申请'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </details>

                  <Button
                    type="button"
                    variant={selected ? 'default' : 'outline'}
                    className="min-h-11 w-full lg:w-auto"
                    onClick={() => chooseChannel(channel.channel)}
                  >
                    {selected ? '正在准备' : '准备投放'}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="border border-border bg-[var(--factory-panel)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-[color:var(--factory-accent)]" />
              <h2 className="text-sm font-semibold">{selectedChannel?.name || '投放草稿'}</h2>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {selectedChannelId === 'youtube'
                ? '视频会先上传为不公开素材，再通过 Google Ads 创建广告。'
                : '选择公共主页、广告账户与 Pixel 后创建 Meta 广告。'}
            </p>
          </div>
          <Badge variant={selectedChannel?.live_publish_enabled ? 'success' : 'outline'}>
            {selectedChannel ? channelStatusLabel(selectedChannel) : '读取渠道状态'}
          </Badge>
        </div>

        {selectedChannelId === 'youtube' && (
          <div className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Link2 className="h-4 w-4 shrink-0 text-[color:var(--factory-accent)]" />
                {youtubeConnectionQuery.isLoading ? (
                  <span className="text-muted-foreground">正在读取 Google 连接...</span>
                ) : youtubeConnectionError ? (
                  <span className="text-[color:var(--factory-coral)]">
                    {youtubeConnectionError}
                  </span>
                ) : youtubeNeedsSelection ? (
                  <span className="text-muted-foreground">
                    Google 授权已完成，请选择一次 YouTube 频道和 Google Ads 账户。
                  </span>
                ) : youtubeNeedsAdsAccount ? (
                  <span className="text-[color:var(--factory-coral)]">
                    {youtubeConnectionQuery.data?.ads_account_error ||
                      '未发现可访问的 Google Ads 账户。'}
                  </span>
                ) : youtubeConnected ? (
                  <span className="min-w-0">
                    已连接
                    <strong className="ml-1 font-medium">
                      {youtubeConnectionQuery.data?.channel_title}
                    </strong>
                    <span className="ml-2 text-muted-foreground">
                      {connectedAdsAccount?.name || 'Google Ads'}{' '}
                      {formatGoogleAdsCustomerId(
                        youtubeConnectionQuery.data?.selected_customer_id || '',
                      )}
                      {connectedAdsAccount?.currency_code
                        ? ` · ${connectedAdsAccount.currency_code}`
                        : ''}
                    </span>
                  </span>
                ) : youtubeNeedsReconnect ? (
                  <span className="text-[color:var(--factory-coral)]">
                    Google 授权已失效，请重新连接。
                  </span>
                ) : selectedChannel?.test_publish_enabled === false ? (
                  <span className="text-[color:var(--factory-coral)]">
                    YouTube 授权服务尚未配置完成，请检查生产环境 Google OAuth 配置。
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    使用 Google 账号连接 YouTube 频道和 Google Ads 广告账户。
                  </span>
                )}
              </div>

              {youtubeNeedsSelection ? (
                <Button
                  type="button"
                  size="sm"
                  className="min-h-11 sm:min-h-8"
                  onClick={() => selectYouTubeMutation.mutate()}
                  disabled={
                    selectYouTubeMutation.isPending ||
                    !selectedYouTubeChannelId ||
                    !selectedYouTubeCustomerId
                  }
                >
                  {selectYouTubeMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                  )}
                  保存连接选择
                </Button>
              ) : youtubeNeedsAdsAccount ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    className="min-h-11 sm:min-h-8"
                    asChild
                  >
                    <a
                      href="https://ads.google.com/nav/selectaccount?sf=mt:"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="mr-2 h-4 w-4" />
                      打开 Google Ads
                    </a>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    className="min-h-11 sm:min-h-8"
                    onClick={() => refreshYouTubeMutation.mutate()}
                    disabled={refreshYouTubeMutation.isPending}
                  >
                    {refreshYouTubeMutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    重新检查
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 sm:min-h-8"
                  onClick={() => connectYouTubeMutation.mutate()}
                  disabled={connectYouTubeMutation.isPending}
                >
                  {connectYouTubeMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Link2 className="mr-2 h-4 w-4" />
                  )}
                  {youtubeConnected || youtubeNeedsReconnect
                    ? '切换 Google 账号'
                    : '连接 Google 广告账号'}
                </Button>
              )}
            </div>

            {youtubeNeedsSelection && (
              <div className="grid gap-3 border-t border-border bg-secondary/20 px-4 py-3 md:grid-cols-2">
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium">YouTube 频道</span>
                  <select
                    value={selectedYouTubeChannelId}
                    onChange={(event) => setSelectedYouTubeChannelId(event.target.value)}
                    className="min-h-10 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                  >
                    {youtubeChannels.map((channel) => (
                      <option key={channel.id} value={channel.id}>
                        {channel.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium">Google Ads 账户</span>
                  <select
                    value={selectedYouTubeCustomerId}
                    onChange={(event) => setSelectedYouTubeCustomerId(event.target.value)}
                    className="min-h-10 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                  >
                    {youtubeCustomerIds.map((customerId) => (
                      <option key={customerId} value={customerId}>
                        {googleAdsAccountOptionLabel(
                          customerId,
                          youtubeAdsAccounts,
                        )}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-[11px] leading-4 text-muted-foreground md:col-span-2">
                  选择会保存到当前工作区，后续投放不需要再次确认。
                </p>
              </div>
            )}
          </div>
        )}

        <div className="grid xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-5 border-b border-border p-4 xl:border-b-0 xl:border-r">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="ad-launch-title">投放名称</Label>
                <Input
                  id="ad-launch-title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="例如：身体油美国市场测试"
                  maxLength={255}
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="ad-creative">已完成视频</Label>
                <select
                  id="ad-creative"
                  value={selectedProjectId}
                  onChange={(event) => setSelectedProjectId(event.target.value)}
                  className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                >
                  <option value="">
                    {videosQuery.isLoading ? '读取视频中' : '暂不选择，先保存草稿'}
                  </option>
                  {completedVideos.map((video) => (
                    <option key={video.id} value={video.id}>
                      {video.product_name || video.title} · {video.duration}s
                    </option>
                  ))}
                </select>
                {!videosQuery.isLoading && !completedVideos.length && (
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    暂无已完成视频，可以先保存参数，视频生成完成后再回来关联。
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ad-objective">广告目标</Label>
                <select
                  id="ad-objective"
                  value={objective}
                  onChange={(event) => setObjective(event.target.value)}
                  className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                >
                  {OBJECTIVE_OPTIONS.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ad-market">目标市场</Label>
                <select
                  id="ad-market"
                  value={market}
                  onChange={(event) => {
                    setMarket(event.target.value)
                    setAudienceConfirmed(false)
                  }}
                  className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                >
                  {MARKET_OPTIONS.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ad-language">广告语言</Label>
                <select
                  id="ad-language"
                  value={language}
                  onChange={(event) => {
                    setLanguage(event.target.value)
                    setAudienceConfirmed(false)
                  }}
                  className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                >
                  {LANGUAGE_OPTIONS.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ad-daily-budget">日预算</Label>
                <Input
                  id="ad-daily-budget"
                  type="number"
                  min="1"
                  step="1"
                  inputMode="decimal"
                  value={dailyBudget}
                  onChange={(event) => {
                    setDailyBudget(event.target.value)
                    setBudgetConfirmed(false)
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ad-duration">投放天数</Label>
                <Input
                  id="ad-duration"
                  type="number"
                  min="1"
                  max="365"
                  inputMode="numeric"
                  value={durationDays}
                  onChange={(event) => {
                    setDurationDays(event.target.value)
                    setBudgetConfirmed(false)
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ad-currency">币种</Label>
                <select
                  id="ad-currency"
                  value={currency}
                  disabled={Boolean(validationContext)}
                  onChange={(event) => {
                    setCurrency(event.target.value)
                    setBudgetConfirmed(false)
                  }}
                  className="min-h-11 w-full border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring sm:min-h-9"
                >
                  {CURRENCY_OPTIONS.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="border-t border-border pt-4">
              <h3 className="text-sm font-semibold">受众</h3>
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ad-age-min">最小年龄</Label>
                  <Input
                    id="ad-age-min"
                    type="number"
                    min="13"
                    max="65"
                    value={ageMin}
                    onChange={(event) => {
                      setAgeMin(event.target.value)
                      setAudienceConfirmed(false)
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ad-age-max">最大年龄</Label>
                  <Input
                    id="ad-age-max"
                    type="number"
                    min="13"
                    max="65"
                    value={ageMax}
                    onChange={(event) => {
                      setAgeMax(event.target.value)
                      setAudienceConfirmed(false)
                    }}
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="ad-interests">兴趣方向，可选</Label>
                  <Input
                    id="ad-interests"
                    value={interests}
                    onChange={(event) => {
                      setInterests(event.target.value)
                      setAudienceConfirmed(false)
                    }}
                    placeholder="例如：beauty, wellness, skincare"
                  />
                </div>
              </div>
            </div>
          </div>

          <aside className="space-y-4 p-4">
            <div>
              <h3 className="text-sm font-semibold">确认摘要</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
               Agent 可以准备参数，但费用和受众必须由你确认。
              </p>
            </div>

            <div className="space-y-2 border-y border-border py-3 text-xs">
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">渠道</span>
                <span className="text-right font-medium">{selectedChannel?.name || '—'}</span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">素材</span>
                <span className="max-w-[190px] truncate text-right">
                  {selectedVideo?.product_name || selectedVideo?.title || '待选择视频'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">受众</span>
                <span className="max-w-[210px] text-right leading-5">
                  {audienceSummary(audience)}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">总预算</span>
                <span className="metric-number text-right text-base font-medium">
                  {formatCurrency(calculatedBudget, currency)}
                </span>
              </div>
            </div>

            <label className="flex min-h-11 cursor-pointer items-start gap-3 border border-border px-3 py-2.5">
              <input
                type="checkbox"
                checked={budgetConfirmed}
                onChange={(event) => setBudgetConfirmed(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--factory-accent)]"
              />
              <span>
                <span className="block text-xs font-medium">确认预算</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                  允许按 {formatCurrency(calculatedBudget, currency)} 的上限准备投放，不包含后续 Agent 自动加价。
                </span>
              </span>
            </label>

            <label className="flex min-h-11 cursor-pointer items-start gap-3 border border-border px-3 py-2.5">
              <input
                type="checkbox"
                checked={audienceConfirmed}
                onChange={(event) => setAudienceConfirmed(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--factory-accent)]"
              />
              <span>
                <span className="block text-xs font-medium">确认受众</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                  首次投放使用上方国家和年龄范围；后续改变核心受众时需要重新确认。
                </span>
              </span>
            </label>

            <Button
              type="button"
              className="min-h-11 w-full"
              onClick={() => createMutation.mutate()}
              disabled={!canSaveDraft}
            >
              {createMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              {createMutation.isPending ? '正在保存' : '保存投放草稿'}
            </Button>

            {!selectedChannel?.live_publish_enabled && (
              <div className="flex items-start gap-2 text-[11px] leading-4 text-muted-foreground">
                <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--factory-accent)]" />
                渠道权限完成前只保存草稿，不会创建真实广告，也不会产生广告费。
              </div>
            )}
          </aside>
        </div>
      </section>

      <section className="border border-border bg-[var(--factory-panel)]">
        <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-border px-4">
          <div>
            <h2 className="text-sm font-semibold">投放草稿</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">已确认预算和受众的任务</p>
          </div>
          <span className="metric-number text-xs text-muted-foreground">
            {draftsQuery.data?.total || 0} 条
          </span>
        </div>

        {draftsQuery.isLoading ? (
          <div className="grid min-h-32 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : draftsQuery.data?.items.length ? (
          <div className="divide-y divide-border">
            {draftsQuery.data.items.slice(0, 6).map((draft) => (
              <div
                key={draft.id}
                className="grid gap-3 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_150px_minmax(280px,auto)] md:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{draft.title}</span>
                    <Badge variant="outline">{adLaunchStatusLabel(draft.status)}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {draft.channel === 'meta' ? 'Meta 广告' : 'YouTube 广告'} · {draft.market} · {draft.duration_days} 天
                  </p>
                  {draft.missing_requirements.length > 0 && (
                    <p className="mt-1 text-[11px] leading-4 text-[color:var(--factory-coral)]">
                      {missingRequirementLabels(draft.missing_requirements).join('；')}
                    </p>
                  )}
                  {draft.external_campaign_id && (
                    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                      Google Ads Campaign ID：{draft.external_campaign_id}
                    </p>
                  )}
                  {draft.validation && (
                    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                      验证剩余预算{' '}
                      {formatCurrency(
                        draft.validation.remaining_budget,
                        draft.validation.budget_currency,
                      )}{' '}
                      · 已承诺{' '}
                      {formatCurrency(
                        draft.validation.committed_budget,
                        draft.validation.budget_currency,
                      )}
                    </p>
                  )}
                  {(draft.provider_status || draft.status_synced_at) && (
                    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                      Google Ads：{draft.provider_status || '待同步'}
                      {draft.status_synced_at
                        ? ` · ${new Date(draft.status_synced_at).toLocaleString('zh-CN')}`
                        : ''}
                    </p>
                  )}
                  {draft.latest_action && (
                    <p className="mt-1 text-[11px] leading-4 text-[var(--factory-accent)]">
                      最近动作：{draft.latest_action.action_id} · {draft.latest_action.status}
                    </p>
                  )}
                  {draft.error && (
                    <p className="mt-1 break-words text-[11px] leading-4 text-[color:var(--factory-coral)]">
                      {draft.error}
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">确认预算</p>
                  <p className="metric-number mt-0.5 text-sm">
                    {formatCurrency(draft.total_budget, draft.currency)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 md:justify-end">
                  <span className="text-[11px] text-muted-foreground">
                    {new Date(draft.created_at).toLocaleDateString('zh-CN')}
                  </span>
                  {draft.channel === 'youtube' ? (
                    !youtubeConnected ? (
                      youtubeNeedsSelection || youtubeNeedsAdsAccount ? (
                        <span className="inline-flex min-h-9 items-center border border-border px-3 text-xs text-muted-foreground">
                          请先完成上方连接
                        </span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          onClick={() => connectYouTubeMutation.mutate()}
                        >
                          <Link2 className="mr-1.5 h-4 w-4" />
                          连接 Google 广告账号
                        </Button>
                      )
                    ) : !draft.external_creative_id ? (
                      <Button
                        size="sm"
                        type="button"
                        onClick={() => uploadYouTubeMutation.mutate(draft)}
                        disabled={uploadYouTubeMutation.isPending}
                      >
                        {uploadYouTubeMutation.isPending ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <UploadCloud className="mr-1.5 h-4 w-4" />
                        )}
                        上传视频
                      </Button>
                    ) : ['paused_ready', 'paused', 'active'].includes(
                      draft.status,
                    ) ? (
                      <>
                        {draft.status === 'active' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            type="button"
                            className="min-h-11 sm:min-h-8"
                            disabled={draftActionPending(draft)}
                            onClick={() => openActionDialog(draft, 'pause')}
                          >
                            <PauseCircle className="mr-1.5 h-4 w-4" />
                            暂停投放
                          </Button>
                        ) : draft.activation_ready ? (
                          <Button
                            size="sm"
                            type="button"
                            className="min-h-11 sm:min-h-8"
                            disabled={
                              draftActionPending(draft) ||
                              !youtubeConnected
                            }
                            onClick={() => openActionDialog(draft, 'activate')}
                          >
                            <PlayCircle className="mr-1.5 h-4 w-4" />
                            确认并启用
                          </Button>
                        ) : (
                          <span className="inline-flex min-h-11 items-center border border-border px-3 text-xs text-muted-foreground sm:min-h-8">
                            {missingRequirementLabels(
                              draft.activation_blockers || [],
                            )[0] || '等待启用条件'}
                          </span>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          className="min-h-11 sm:min-h-8"
                          disabled={syncStatusMutation.isPending}
                          onClick={() => syncStatusMutation.mutate(draft)}
                        >
                          <RefreshCw
                            className={cn(
                              'mr-1.5 h-4 w-4',
                              syncStatusMutation.isPending && 'animate-spin',
                            )}
                          />
                          同步状态
                        </Button>
                        {draft.available_actions.includes('update_budget') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            type="button"
                            className="min-h-11 sm:min-h-8"
                            disabled={draftActionPending(draft)}
                            onClick={() =>
                              openActionDialog(draft, 'update_budget')
                            }
                          >
                            <Save className="mr-1.5 h-4 w-4" />
                            修改日预算
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          onClick={() =>
                            buildYouTubeMutation.mutate({ draft, mode: 'validate' })
                          }
                          disabled={buildYouTubeMutation.isPending}
                        >
                          <ShieldCheck className="mr-1.5 h-4 w-4" />
                          验证构建
                        </Button>
                        <Button
                          size="sm"
                          type="button"
                          onClick={() =>
                            buildYouTubeMutation.mutate({ draft, mode: 'paused' })
                          }
                          disabled={buildYouTubeMutation.isPending}
                        >
                          <PauseCircle className="mr-1.5 h-4 w-4" />
                          创建暂停草稿
                        </Button>
                      </>
                    )
                  ) : (
                    <Button variant="ghost" size="sm" type="button" disabled>
                      等待授权
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex min-h-32 items-center gap-3 px-4 text-sm text-muted-foreground">
            <FileVideo2 className="h-5 w-5" />
            还没有投放草稿。完成视频后在上方选择渠道并确认预算。
          </div>
        )}
      </section>

      {actionDialog && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !adActionMutation.isPending) {
              setActionDialog(null)
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="ad-action-dialog-title"
            className="max-h-[calc(100dvh-32px)] w-full max-w-[560px] overflow-y-auto border border-[var(--factory-line-strong)] bg-[var(--factory-panel)] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">Google Ads 受控动作</p>
                <h2
                  id="ad-action-dialog-title"
                  className="mt-1 text-base font-semibold"
                >
                  {adLaunchActionLabel(actionDialog.action)}
                </h2>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {actionDialog.draft.title}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11 shrink-0"
                aria-label="关闭投放动作确认"
                disabled={adActionMutation.isPending}
                onClick={() => setActionDialog(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="space-y-4 p-5">
              {actionDialog.action !== 'pause' && (
                <div className="grid grid-cols-2 gap-3 border border-border bg-background p-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">日预算</p>
                    <p className="metric-number mt-1 font-medium">
                      {formatCurrency(
                        actionDialog.action === 'update_budget'
                          ? actionBudgetNumber
                          : actionDialog.draft.daily_budget,
                        actionDialog.draft.currency,
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">投放总预算</p>
                    <p className="metric-number mt-1 font-medium">
                      {formatCurrency(
                        actionDialog.action === 'update_budget'
                          ? totalAdBudget(
                              actionBudgetNumber,
                              actionDialog.draft.duration_days,
                            )
                          : actionDialog.draft.total_budget,
                        actionDialog.draft.currency,
                      )}
                    </p>
                  </div>
                  {actionDialog.draft.validation && (
                    <div className="col-span-2 border-t border-border pt-3">
                      <p className="text-muted-foreground">验证实验剩余预算</p>
                      <p className="metric-number mt-1 font-medium">
                        {formatCurrency(
                          actionDialog.draft.validation.remaining_budget,
                          actionDialog.draft.validation.budget_currency,
                        )}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {actionDialog.action === 'update_budget' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="ad-action-daily-budget">新的日预算</Label>
                    <Input
                      id="ad-action-daily-budget"
                      type="number"
                      min="1"
                      value={actionDailyBudget}
                      onChange={(event) => setActionDailyBudget(event.target.value)}
                      className="h-11"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ad-action-budget-cap">预算上限</Label>
                    <Input
                      id="ad-action-budget-cap"
                      type="number"
                      min="1"
                      value={actionBudgetCap}
                      onChange={(event) => setActionBudgetCap(event.target.value)}
                      className="h-11"
                    />
                  </div>
                </div>
              )}

              {actionDialog.action === 'activate' && (
                <div className="space-y-2 border-y border-border py-3 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-muted-foreground">Google Ads 账户</span>
                    <span className="text-right font-medium">
                      {connectedAdsAccount?.name || '已连接账户'}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-muted-foreground">验证落地页</span>
                    <span className="max-w-[320px] break-all text-right font-mono text-[11px]">
                      {actionDialog.draft.delivery?.public_path || '待确认'}
                    </span>
                  </div>
                </div>
              )}

              {actionDialog.action === 'pause' ? (
                <p className="text-sm leading-6 text-muted-foreground">
                  确认后会写入 Google Ads 并回读暂停状态。暂停期间不会继续产生新的曝光。
                </p>
              ) : (
                <div className="space-y-2">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 border border-border bg-background px-3 text-xs">
                    <input
                      type="checkbox"
                      checked={actionBudgetConfirmed}
                      onChange={(event) =>
                        setActionBudgetConfirmed(event.target.checked)
                      }
                      className="h-4 w-4 accent-[var(--factory-accent)]"
                    />
                    确认预算上限与投放天数
                  </label>
                  {actionDialog.action === 'activate' && (
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 border border-border bg-background px-3 text-xs">
                      <input
                        type="checkbox"
                        checked={actionAudienceConfirmed}
                        onChange={(event) =>
                          setActionAudienceConfirmed(event.target.checked)
                        }
                        className="h-4 w-4 accent-[var(--factory-accent)]"
                      />
                      确认受众、视频与验证落地页
                    </label>
                  )}
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={adActionMutation.isPending}
                  onClick={() => setActionDialog(null)}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  className="min-h-11"
                  disabled={!canSubmitAdAction}
                  onClick={() =>
                    adActionMutation.mutate({
                      draft: actionDialog.draft,
                      action: actionDialog.action,
                      dailyBudget:
                        actionDialog.action === 'update_budget'
                          ? actionBudgetNumber
                          : undefined,
                      maxDailyBudget:
                        actionDialog.action === 'update_budget'
                          ? actionCapNumber
                          : undefined,
                      budgetConfirmed:
                        actionDialog.action === 'pause'
                          ? true
                          : actionBudgetConfirmed,
                      audienceConfirmed:
                        actionDialog.action === 'activate'
                          ? actionAudienceConfirmed
                          : true,
                    })
                  }
                >
                  {adActionMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="mr-2 h-4 w-4" />
                  )}
                  {actionDialog.action === 'activate'
                    ? '确认并启用'
                    : adLaunchActionLabel(actionDialog.action)}
                </Button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

