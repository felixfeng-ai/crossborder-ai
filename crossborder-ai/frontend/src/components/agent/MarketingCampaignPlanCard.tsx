import {
  BarChart3,
  ChevronDown,
  ListChecks,
  Megaphone,
  Route,
  ShieldAlert,
  Target,
  Users,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export interface MarketingCampaignPlan {
  title: string
  product_name: string
  objective: string
  platform: string
  market: string
  language: string
  audience: string
  positioning: string
  campaign_goal?: string
  value_props: string[]
  channel_plan: Array<{
    channel: string
    role: string
    formats: string[]
    cadence: string
  }>
  content_plan: Array<{
    stage: string
    assets: string[]
    message: string
  }>
  launch_steps: string[]
  metrics: string[]
  assumptions: string[]
}

/** 营销方案卡：首屏先给决策摘要，渠道和执行细节按需展开。 */
export function MarketingCampaignPlanCard({
  plan,
}: {
  plan: MarketingCampaignPlan
}) {
  return (
    <Card className="overflow-hidden border-[var(--factory-line-strong)] bg-background">
      <CardHeader className="border-b border-border px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="gap-1 border-[var(--factory-accent)]/35 bg-[var(--factory-accent)]/8 text-xs text-[var(--factory-accent)]"
          >
            <Megaphone className="h-3.5 w-3.5" />
            营销方案
          </Badge>
          <span className="text-xs text-muted-foreground">
            {plan.platform} · {plan.market} · {plan.objective}
          </span>
        </div>
        <CardTitle className="mt-3 text-xl font-semibold leading-7">
          {plan.title}
        </CardTitle>
        <p className="mt-1 text-xs text-muted-foreground">
          {plan.product_name}
        </p>
      </CardHeader>

      <CardContent className="space-y-4 p-5">
        <section className="grid gap-3 md:grid-cols-2">
          <SummaryBlock
            icon={Users}
            title="目标人群"
            text={plan.audience}
          />
          <SummaryBlock
            icon={Target}
            title="市场定位"
            text={plan.positioning}
          />
        </section>

        {plan.value_props.length > 0 && (
          <section className="border-t border-border pt-4">
            <SectionTitle icon={Megaphone} title="核心信息" />
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {plan.value_props.map((item) => (
                <div
                  key={item}
                  className="flex gap-2 border border-border bg-[var(--factory-panel)] px-3 py-2 text-sm leading-6"
                >
                  <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--factory-accent)]" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {plan.metrics.length > 0 && (
          <section className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <SectionTitle icon={BarChart3} title="衡量指标" />
            <div className="flex flex-wrap gap-1.5">
              {plan.metrics.map((item) => (
                <Badge key={item} variant="outline" className="font-normal">
                  {item}
                </Badge>
              ))}
            </div>
          </section>
        )}

        <details className="group border-t border-border pt-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              <Route className="h-4 w-4 text-[var(--factory-accent)]" />
              查看渠道、内容与执行计划
            </span>
            <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>

          <div className="mt-4 space-y-4">
            {plan.channel_plan.length > 0 && (
              <section>
                <SectionTitle icon={Route} title="渠道与节奏" />
                <div className="mt-2 space-y-2">
                  {plan.channel_plan.map((item) => (
                    <div
                      key={`${item.channel}-${item.role}`}
                      className="border-l-2 border-[var(--factory-accent)]/45 pl-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{item.channel}</span>
                        <span className="text-xs text-muted-foreground">
                          {item.cadence}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {item.role}
                        {item.formats.length > 0
                          ? ` · ${item.formats.join(' / ')}`
                          : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {plan.content_plan.length > 0 && (
              <section className="border-t border-border pt-3">
                <SectionTitle icon={Megaphone} title="内容节奏" />
                <div className="mt-2 space-y-2">
                  {plan.content_plan.map((item) => (
                    <div
                      key={`${item.stage}-${item.message}`}
                      className="flex flex-wrap gap-x-2 text-sm leading-6"
                    >
                      <span className="font-medium">{item.stage}</span>
                      <span className="text-muted-foreground">
                        {item.message}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {plan.launch_steps.length > 0 && (
              <section className="border-t border-border pt-3">
                <SectionTitle icon={ListChecks} title="执行顺序" />
                <ol className="mt-2 space-y-2">
                  {plan.launch_steps.map((item, index) => (
                    <li key={item} className="flex gap-2.5 text-sm leading-6">
                      <span className="metric-number flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-medium">
                        {index + 1}
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {plan.assumptions.length > 0 && (
              <section className="border-t border-border pt-3">
                <SectionTitle icon={ShieldAlert} title="执行前提" />
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                  {plan.assumptions.join('；')}
                </p>
              </section>
            )}
          </div>
        </details>
      </CardContent>
    </Card>
  )
}

function SummaryBlock({
  icon: Icon,
  title,
  text,
}: {
  icon: typeof Users
  title: string
  text: string
}) {
  return (
    <div className="border border-border bg-[var(--factory-panel)] p-3.5">
      <SectionTitle icon={Icon} title={title} />
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{text}</p>
    </div>
  )
}

function SectionTitle({
  icon: Icon,
  title,
}: {
  icon: typeof Users
  title: string
}) {
  return (
    <div className="flex items-center gap-1.5 text-sm font-medium">
      <Icon className="h-4 w-4 text-[var(--factory-accent)]" aria-hidden="true" />
      {title}
    </div>
  )
}
