/** 营销利润口径与广告报表同步控制。 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Calculator,
  CheckCircle2,
  Coins,
  Plus,
  RefreshCw,
  Settings2,
} from 'lucide-react'
import apiClient from '@/api/client'
import { Button } from '@/components/ui/button'
import { toErrorMessage } from '@/utils/errorMessage'

interface ProfitSettings {
  platform_fee_rate: number
  payment_fee_rate: number
  payment_fee_fixed: number
  default_fulfillment_cost: number
  default_other_cost: number
  auto_sync_orders: boolean
}

interface MarketingProfitControlsProps {
  from: string
  to: string
  baseCurrency: string
}

const DEFAULT_SETTINGS: ProfitSettings = {
  platform_fee_rate: 0,
  payment_fee_rate: 0,
  payment_fee_fixed: 0,
  default_fulfillment_cost: 0,
  default_other_cost: 0,
  auto_sync_orders: true,
}

export function MarketingProfitControls({
  from,
  to,
  baseCurrency,
}: MarketingProfitControlsProps) {
  const queryClient = useQueryClient()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [feeForm, setFeeForm] = useState(DEFAULT_SETTINGS)
  const [fxForm, setFxForm] = useState({
    source_currency: 'CNY',
    target_currency: baseCurrency || 'USD',
    rate_date: to,
    rate: '',
  })
  const [costForm, setCostForm] = useState({
    sku: '',
    currency: 'CNY',
    unit_cogs: '',
    inbound_shipping: '0',
    packaging: '0',
    other_cost: '0',
    effective_from: `${from}T00:00:00Z`,
  })
  const [settingsLoaded, setSettingsLoaded] = useState(false)

  useQuery<ProfitSettings>({
    queryKey: ['marketing-profit-settings'],
    queryFn: async () => {
      const response = await apiClient.get('/marketing/profit/settings')
      if (!settingsLoaded) {
        setFeeForm(response.data)
        setSettingsLoaded(true)
      }
      return response.data
    },
  })

  const invalidateProfit = () => {
    queryClient.invalidateQueries({ queryKey: ['marketing-profit-overview'] })
  }

  const settingsMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.put(
        '/marketing/profit/settings',
        feeForm,
      )
      return response.data
    },
    onMutate: () => {
      setError('')
      setMessage('')
    },
    onSuccess: () => {
      setMessage('费用口径已保存，后续同步订单会使用新版本。')
      invalidateProfit()
    },
    onError: (reason) =>
      setError(toErrorMessage(reason, '费用口径保存失败')),
  })

  const fxMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.put('/marketing/profit/fx-rates', {
        ...fxForm,
        rate: Number(fxForm.rate),
      })
      return response.data
    },
    onMutate: () => {
      setError('')
      setMessage('')
    },
    onSuccess: () => {
      setMessage('汇率已保存，缺失汇率的数据会自动重新判断。')
      invalidateProfit()
    },
    onError: (reason) => setError(toErrorMessage(reason, '汇率保存失败')),
  })

  const costMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post('/marketing/profit/costs', {
        ...costForm,
        unit_cogs: Number(costForm.unit_cogs),
        inbound_shipping: Number(costForm.inbound_shipping),
        packaging: Number(costForm.packaging),
        other_cost: Number(costForm.other_cost),
      })
      return response.data
    },
    onMutate: () => {
      setError('')
      setMessage('')
    },
    onSuccess: () => {
      setMessage(`SKU ${costForm.sku || ''} 成本版本已保存。`)
      invalidateProfit()
    },
    onError: (reason) => setError(toErrorMessage(reason, 'SKU 成本保存失败')),
  })

  const syncMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post(
        '/ad-launches/youtube/sync-metrics',
        {
          start_date: from,
          end_date: to,
          currency: baseCurrency || 'USD',
        },
      )
      return response.data as { upserted: number; incomplete: number }
    },
    onMutate: () => {
      setError('')
      setMessage('')
    },
    onSuccess: (data) => {
      setMessage(
        `已同步 ${data.upserted} 条广告事实${
          data.incomplete ? `，${data.incomplete} 条等待补全汇率` : ''
        }。`,
      )
      invalidateProfit()
    },
    onError: (reason) =>
      setError(toErrorMessage(reason, 'YouTube 广告报表同步失败')),
  })

  const materializeMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post('/marketing/profit/materialize', {
        from,
        to,
      })
      return response.data as { upserted: number; incomplete: number }
    },
    onMutate: () => {
      setError('')
      setMessage('')
    },
    onSuccess: (data) => {
      setMessage(
        `已重建 ${data.upserted} 条利润日事实${
          data.incomplete ? `，${data.incomplete} 条待补全` : ''
        }。`,
      )
      invalidateProfit()
    },
    onError: (reason) =>
      setError(toErrorMessage(reason, '利润日事实重建失败')),
  })

  return (
    <section className="border border-border bg-[var(--factory-panel)]">
      <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-border px-4">
        <div className="flex items-center gap-2">
          <Settings2 className="h-4 w-4 text-[var(--factory-accent)]" />
          <h2 className="text-sm font-semibold">利润口径</h2>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            className="min-h-9"
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending}
          >
            <RefreshCw
              className={`mr-1.5 h-4 w-4 ${
                syncMutation.isPending ? 'animate-spin' : ''
              }`}
            />
            同步 YouTube
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="min-h-9"
            onClick={() => materializeMutation.mutate()}
            disabled={materializeMutation.isPending}
          >
            <RefreshCw
              className={`mr-1.5 h-4 w-4 ${
                materializeMutation.isPending ? 'animate-spin' : ''
              }`}
            />
            重建日事实
          </Button>
        </div>
      </div>

      <div className="space-y-3 p-4 text-xs">
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-muted-foreground">平台费率</span>
            <input
              type="number"
              min="0"
              max="1"
              step="0.001"
              value={feeForm.platform_fee_rate}
              onChange={(event) =>
                setFeeForm((current) => ({
                  ...current,
                  platform_fee_rate: Number(event.target.value),
                }))
              }
              className="h-9 w-full border border-border bg-background px-2"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">支付费率</span>
            <input
              type="number"
              min="0"
              max="1"
              step="0.001"
              value={feeForm.payment_fee_rate}
              onChange={(event) =>
                setFeeForm((current) => ({
                  ...current,
                  payment_fee_rate: Number(event.target.value),
                }))
              }
              className="h-9 w-full border border-border bg-background px-2"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">支付固定费</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={feeForm.payment_fee_fixed}
              onChange={(event) =>
                setFeeForm((current) => ({
                  ...current,
                  payment_fee_fixed: Number(event.target.value),
                }))
              }
              className="h-9 w-full border border-border bg-background px-2"
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">单笔履约成本</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={feeForm.default_fulfillment_cost}
              onChange={(event) =>
                setFeeForm((current) => ({
                  ...current,
                  default_fulfillment_cost: Number(event.target.value),
                }))
              }
              className="h-9 w-full border border-border bg-background px-2"
            />
          </label>
        </div>
        <Button
          size="sm"
          className="min-h-9 w-full"
          onClick={() => settingsMutation.mutate()}
          disabled={settingsMutation.isPending}
        >
          <Calculator className="mr-1.5 h-4 w-4" />
          保存费用口径
        </Button>

        <details className="border-t border-border pt-3">
          <summary className="cursor-pointer font-medium">汇率</summary>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input
              value={fxForm.source_currency}
              onChange={(event) =>
                setFxForm((current) => ({
                  ...current,
                  source_currency: event.target.value.toUpperCase(),
                }))
              }
              className="h-9 border border-border bg-background px-2"
              aria-label="源币种"
            />
            <input
              value={fxForm.target_currency}
              onChange={(event) =>
                setFxForm((current) => ({
                  ...current,
                  target_currency: event.target.value.toUpperCase(),
                }))
              }
              className="h-9 border border-border bg-background px-2"
              aria-label="目标币种"
            />
            <input
              type="date"
              value={fxForm.rate_date}
              onChange={(event) =>
                setFxForm((current) => ({
                  ...current,
                  rate_date: event.target.value,
                }))
              }
              className="h-9 border border-border bg-background px-2"
              aria-label="汇率日期"
            />
            <input
              type="number"
              min="0.000001"
              step="0.000001"
              value={fxForm.rate}
              onChange={(event) =>
                setFxForm((current) => ({
                  ...current,
                  rate: event.target.value,
                }))
              }
              placeholder="1 目标币 = ? 源币"
              className="h-9 border border-border bg-background px-2"
              aria-label="汇率"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            className="mt-2 min-h-9 w-full"
            onClick={() => fxMutation.mutate()}
            disabled={fxMutation.isPending}
          >
            <Coins className="mr-1.5 h-4 w-4" />
            保存汇率
          </Button>
        </details>

        <details className="border-t border-border pt-3">
          <summary className="cursor-pointer font-medium">SKU 成本</summary>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input
              value={costForm.sku}
              onChange={(event) =>
                setCostForm((current) => ({
                  ...current,
                  sku: event.target.value,
                }))
              }
              placeholder="SKU"
              className="h-9 border border-border bg-background px-2"
            />
            <input
              value={costForm.currency}
              onChange={(event) =>
                setCostForm((current) => ({
                  ...current,
                  currency: event.target.value.toUpperCase(),
                }))
              }
              className="h-9 border border-border bg-background px-2"
              aria-label="成本币种"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              value={costForm.unit_cogs}
              onChange={(event) =>
                setCostForm((current) => ({
                  ...current,
                  unit_cogs: event.target.value,
                }))
              }
              placeholder="采购成本"
              className="h-9 border border-border bg-background px-2"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              value={costForm.inbound_shipping}
              onChange={(event) =>
                setCostForm((current) => ({
                  ...current,
                  inbound_shipping: event.target.value,
                }))
              }
              placeholder="头程物流"
              className="h-9 border border-border bg-background px-2"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            className="mt-2 min-h-9 w-full"
            onClick={() => costMutation.mutate()}
            disabled={costMutation.isPending}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            保存成本版本
          </Button>
        </details>

        {message && (
          <p className="flex items-start gap-1.5 text-[11px] leading-5 text-[var(--factory-mint)]">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {message}
          </p>
        )}
        {error && (
          <p className="text-[11px] leading-5 text-[var(--factory-coral)]">
            {error}
          </p>
        )}
      </div>
    </section>
  )
}
