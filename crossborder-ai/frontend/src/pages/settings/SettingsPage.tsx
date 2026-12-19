import { useState, useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import {
  CheckCircle2,
  Palette,
  X,
  Link2,
  RefreshCw,
  Clock3,
  ShieldCheck,
  CircleAlert,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHeader } from '@/components/layout/PageHeader'
import { AccountSecurityPanel } from '@/components/settings/AccountSecurityPanel'
import apiClient from '@/api/client'
import { cn } from '@/utils/cn'
import {
  BRAND_TONE_OPTIONS,
  brandToneLabel,
} from '@/features/settings/brandTone'
import {
  AUTOMATION_FIELD_BY_TASK,
  automationStatusLabel,
  effectiveAutomationEnabled,
  type AutomationSettingsResponse,
  type AutomationTask,
} from '@/lib/settings/automation'

const AUTOMATION_FIELDS = [
  'daily_store_check',
  'daily_operations_monitor',
  'shopify_auto_sync',
  'ab_auto_pause',
] as const

type AutomationDraft = Record<(typeof AUTOMATION_FIELDS)[number], boolean>

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState(() => {
    // Amazon OAuth 回调会带 amazon_connected=1，默认打开平台连接页。
    return new URLSearchParams(window.location.search).has('amazon_connected')
      ? 'connections'
      : 'persona'
  })

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="系统设置"
        description="管理品牌表达、自动化、平台授权与账号安全。"
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="persona">品牌调性</TabsTrigger>
          <TabsTrigger value="automation">自动化</TabsTrigger>
          <TabsTrigger value="connections">平台连接</TabsTrigger>
          <TabsTrigger value="account">账号安全</TabsTrigger>
        </TabsList>

        <TabsContent value="persona" className="space-y-4">
          <PersonaForm />
        </TabsContent>
        <TabsContent value="automation" className="space-y-4">
          <AutomationSettings />
        </TabsContent>
        <TabsContent value="connections" className="space-y-4">
          <PlatformConnections />
        </TabsContent>
        <TabsContent value="account" className="space-y-4">
          <AccountSecurityPanel />
        </TabsContent>
      </Tabs>
    </motion.div>
  )
}

function AutomationSettings() {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<AutomationDraft>({
    daily_store_check: true,
    daily_operations_monitor: true,
    shopify_auto_sync: true,
    ab_auto_pause: true,
  })

  const { data, isLoading } = useQuery<AutomationSettingsResponse>({
    queryKey: ['automation-settings'],
    queryFn: async () => {
      const response = await apiClient.get('/settings/automation')
      return response.data
    },
  })

  useEffect(() => {
    if (!data) return
    const next = { ...draft }
    for (const task of data.tasks) {
      const field = AUTOMATION_FIELD_BY_TASK[task.key]
      next[field] = task.enabled
    }
    setDraft(next)
    // 仅在服务端配置变化时重置草稿。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.put('/settings/automation', draft)
      return response.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automation-settings'] })
    },
  })

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          加载自动化设置...
        </CardContent>
      </Card>
    )
  }

  const tasks = data?.tasks || []
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            业务自动化
          </CardTitle>
          <CardDescription>
            控制当前账号的巡检、监控、店铺同步和 A/B 自动暂停。
            系统任务队列、计费、数据保留和 Webhook 不受这里影响。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!data?.eligible && (
            <div className="flex gap-2 border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Standard 及以上套餐才能实际执行定时业务自动化。
            </div>
          )}

          {tasks.map((task) => (
            <AutomationTaskRow
              key={task.key}
              task={task}
              eligible={Boolean(data?.eligible)}
              checked={effectiveAutomationEnabled(
                data?.plan || '',
                draft[AUTOMATION_FIELD_BY_TASK[task.key]],
              )}
              onChange={(checked) => setDraft((current) => ({
                ...current,
                [AUTOMATION_FIELD_BY_TASK[task.key]]: checked,
              }))}
            />
          ))}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-[11px] text-muted-foreground">
              关闭自动任务后，原有手动操作入口仍然可用。
            </p>
            <Button
              size="sm"
              onClick={() => saveMutation.mutate()}
              disabled={!data?.eligible || saveMutation.isPending}
            >
              {saveMutation.isPending ? '保存中...' : '保存自动化设置'}
            </Button>
          </div>
          {saveMutation.isSuccess && (
            <p className="flex items-center gap-1 text-xs text-[var(--factory-success)]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              自动化设置已保存，下一次调度立即生效
            </p>
          )}
          {saveMutation.isError && (
            <p className="text-xs text-destructive">
              自动化设置保存失败，请稍后重试。
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function AutomationTaskRow({
  task,
  eligible,
  checked,
  onChange,
}: {
  task: AutomationTask
  eligible: boolean
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const statusVariant =
    task.status === 'failed'
      ? 'destructive'
      : task.status === 'success'
        ? 'secondary'
        : 'outline'
  return (
    <div className="grid gap-3 border border-border p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">{task.title}</p>
          <Badge variant="outline" className="gap-1">
            <Clock3 className="h-3 w-3" />
            {task.schedule}
          </Badge>
          <Badge variant={statusVariant}>
            {automationStatusLabel(task.status)}
          </Badge>
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {task.description}
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {task.last_run_at
            ? `最近执行：${formatAutomationTime(task.last_run_at)}`
            : '最近执行：暂无记录'}
          {task.error ? ` · ${task.error}` : ''}
        </p>
      </div>
      <div className="flex justify-end sm:justify-self-end">
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={`${task.title}${checked ? '已开启' : '已关闭'}`}
          disabled={!eligible}
          onClick={() => onChange(!checked)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 ${
            checked
              ? 'border-[var(--factory-accent)] bg-[var(--factory-accent)]'
              : 'border-border bg-muted'
          }`}
        >
          <span
            className={`absolute h-4 w-4 rounded-full bg-background transition-transform ${
              checked ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </div>
  )
}

function formatAutomationTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function PlatformConnections() {
  const queryClient = useQueryClient()
  const amazonConnected = new URLSearchParams(window.location.search).get('amazon_connected') === '1'
  const { data, isLoading } = useQuery({
    queryKey: ['platform-connections'],
    queryFn: async () => {
      const response = await apiClient.get('/platforms/connections')
      return response.data.connections as Array<{
        id: string
        platform: string
        account_name: string
        external_account_id: string
        marketplace_id: string | null
        status: string
      }>
    },
  })

  const connectMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post('/platforms/amazon/connect-url')
      return response.data as { auth_url: string }
    },
    onSuccess: (response) => {
      window.location.href = response.auth_url
    },
  })

  const testMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post('/platforms/amazon/test')
      return response.data
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['platform-connections'] }),
  })

  const amazon = data?.find((item) => item.platform === 'amazon')

  if (isLoading) {
    return <Card><CardContent className="py-8 text-sm text-muted-foreground">加载平台连接中...</CardContent></Card>
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Link2 className="h-4 w-4" />Amazon 店铺
        </CardTitle>
        <CardDescription>
          通过 Amazon SP-API 授权并开通 Listings Items 权限后，可预览和发布 Listing。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {amazonConnected && (
          <p className="text-sm text-[var(--factory-success)] flex items-center gap-1">
            <CheckCircle2 className="h-4 w-4" />Amazon 店铺授权成功
          </p>
        )}
        {amazon ? (
          <div className="rounded-lg border p-4 space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-medium text-sm">{amazon.account_name}</p>
              <Badge variant={amazon.status === 'active' ? 'secondary' : 'destructive'}>
                {amazon.status === 'active' ? '已连接' : '授权异常'}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Seller ID：{amazon.external_account_id} · Marketplace：{amazon.marketplace_id || '-'}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => testMutation.mutate()}
                disabled={testMutation.isPending}
              >
                <RefreshCw className={`h-4 w-4 mr-1 ${testMutation.isPending ? 'animate-spin' : ''}`} />
                测试连接
              </Button>
              <Button size="sm" onClick={() => connectMutation.mutate()}>
                重新授权
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-lg border p-4">
            <div>
              <p className="text-sm font-medium">尚未连接 Amazon</p>
              <p className="text-xs text-muted-foreground mt-1">需要管理员先配置 Amazon SP-API 应用参数</p>
            </div>
            <Button
              size="sm"
              onClick={() => connectMutation.mutate()}
              disabled={connectMutation.isPending}
            >
              连接 Amazon
            </Button>
          </div>
        )}
        {connectMutation.isError && (
          <p className="text-sm text-destructive">发起 Amazon 授权失败，请检查应用配置。</p>
        )}
        {testMutation.isSuccess && (
          <p className="text-sm text-[var(--factory-success)]">Amazon 授权验证成功</p>
        )}
        {testMutation.isError && (
          <p className="text-sm text-destructive">Amazon 授权验证失败，请重新授权。</p>
        )}
      </CardContent>
    </Card>
  )
}

function PersonaForm() {
  const queryClient = useQueryClient()
  const [brandName, setBrandName] = useState('')
  const [tagline, setTagline] = useState('')
  const [description, setDescription] = useState('')
  const [tone, setTone] = useState('professional')
  const [toneCustom, setToneCustom] = useState('')
  const [bannedWords, setBannedWords] = useState<string[]>([])
  const [newWord, setNewWord] = useState('')

  const { data } = useQuery({
    queryKey: ['persona'],
    queryFn: async () => { const r = await apiClient.get('/settings/persona'); return r.data },
  })

  useEffect(() => {
    if (data) {
      setBrandName(data.brand_name || '')
      setTagline(data.tagline || '')
      setDescription(data.description || '')
      setTone(data.tone || 'professional')
      setToneCustom(data.tone_custom || '')
      setBannedWords(data.banned_words || [])
    }
  }, [data])

  const saveMutation = useMutation({
    mutationFn: async (body: any) => { const r = await apiClient.put('/settings/persona', body); return r.data },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['persona'] }),
  })

  const addWord = () => {
    const w = newWord.trim()
    if (w && !bannedWords.includes(w)) { setBannedWords([...bannedWords, w]); setNewWord('') }
  }

  const handleSave = () => {
    saveMutation.mutate({
      brand_name: brandName, tagline, description, tone,
      tone_custom: tone === 'custom' ? toneCustom : '',
      banned_words: bannedWords,
    })
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-base flex items-center gap-2"><Palette className="h-4 w-4" />品牌调性</CardTitle>
      <CardDescription>配置后，AI 生成的内容会自动按品牌风格输出</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label>品牌名</Label><Input value={brandName} onChange={e => setBrandName(e.target.value)} placeholder="如：ABC Store" /></div>
          <div className="space-y-2"><Label>标语</Label><Input value={tagline} onChange={e => setTagline(e.target.value)} placeholder="如：Quality You Can Trust" /></div>
        </div>
        <div className="space-y-2"><Label>品牌描述</Label>
          <textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="简单描述你的品牌定位、目标客户..."
            className="flex min-h-[80px] w-full rounded-md border bg-background px-3 py-2 text-sm" />
        </div>
        <div className="space-y-2">
          <Label>默认语气</Label>
          <div
            role="radiogroup"
            aria-label="默认语气"
            className="grid gap-2 sm:grid-cols-2"
          >
            {BRAND_TONE_OPTIONS.map((option) => {
              const selected = tone === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setTone(option.value)}
                  className={cn(
                    'min-h-11 rounded-md border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? 'border-[var(--factory-accent)] bg-[color:color-mix(in_srgb,var(--factory-accent)_9%,var(--factory-panel))]'
                      : 'border-border bg-background hover:border-[var(--factory-line-strong)] hover:bg-[var(--factory-raised)]',
                  )}
                >
                  <span className="block text-sm font-medium text-foreground">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                    {option.description}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            当前使用：{brandToneLabel(tone)}
          </p>
          {tone === 'custom' && (
            <Input
              value={toneCustom}
              onChange={(e) => setToneCustom(e.target.value)}
              placeholder="例如：像一位懂材质的设计师，克制但亲切"
            />
          )}
        </div>
        <div className="space-y-2">
          <Label>违禁词（AI 生成时会自动避免使用）</Label>
          <div className="flex gap-2">
            <Input value={newWord} onChange={e => setNewWord(e.target.value)} onKeyDown={e => e.key === 'Enter' && addWord()} placeholder="输入违禁词，回车添加" />
            <Button variant="outline" onClick={addWord}>添加</Button>
          </div>
          {bannedWords.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {bannedWords.map((w, i) => (
                <Badge key={i} variant="secondary" className="gap-1">
                  {w}
                  <X className="h-3 w-3 cursor-pointer" onClick={() => setBannedWords(bannedWords.filter((_, j) => j !== i))} />
                </Badge>
              ))}
            </div>
          )}
        </div>
        <Button onClick={handleSave} disabled={saveMutation.isPending}>
          {saveMutation.isPending ? '保存中...' : '保存品牌配置'}
        </Button>
        {saveMutation.isSuccess && <p className="text-sm text-[var(--factory-success)] flex items-center gap-1"><CheckCircle2 className="h-4 w-4" />已保存</p>}
      </CardContent>
    </Card>
  )
}

