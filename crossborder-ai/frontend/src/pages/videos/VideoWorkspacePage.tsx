/** 视频工作台入口：在营销成片、专业分镜和商品图生视频之间切换。 */
import { useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/layout/PageHeader'
import { AssistantMark } from '@/components/brand/AssistantMark'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  VIDEO_WORKSPACE_TABS,
  videoTabFromSearch,
  type VideoWorkspaceTab,
} from '@/lib/navigation'
import { useAgentPageContext } from '@/lib/agent/useAgentPageContext'
import { useAgentSidecarStore } from '@/stores/agentSidecarStore'
import MarketingVideosPage from './MarketingVideosPage'
import ProfessionalStoryboardPage from './ProfessionalStoryboardPage'
import VideosPage from './VideosPage'


export default function VideoWorkspacePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const openAgentSidecar = useAgentSidecarStore((state) => state.open)
  const tab = videoTabFromSearch(searchParams.toString())
  const tabLabel =
    VIDEO_WORKSPACE_TABS.find((item) => item.id === tab)?.label || '营销成片'

  useAgentPageContext({
    route: '/app/videos',
    page: '视频工作台',
    details: [tabLabel],
    video_tab: tab,
  })

  const switchTab = (value: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('tab', value as VideoWorkspaceTab)
    setSearchParams(next, { replace: true })
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      <PageHeader
        title="视频工作台"
        description="在营销成片、专业分镜和商品图生视频之间切换，所有模式共用商品素材与服务状态。"
        actions={
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={openAgentSidecar}
          >
            <AssistantMark className="mr-2 h-4 w-4" />
            问 AI
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={switchTab}>
        <TabsList className="grid h-auto w-full grid-cols-3 items-stretch gap-1 overflow-visible rounded-lg p-1 sm:inline-grid sm:w-auto">
          {VIDEO_WORKSPACE_TABS.map((item) => (
            <TabsTrigger
              key={item.id}
              value={item.id}
              className="min-h-11 min-w-0 rounded-md px-2 text-[13px] text-[var(--factory-muted)] transition-colors hover:text-foreground data-[state=active]:bg-[color-mix(in_srgb,var(--factory-ink)_9%,var(--factory-panel))] data-[state=active]:text-foreground sm:min-w-28 sm:px-3 sm:text-sm"
            >
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="marketing" className="mt-4">
          <MarketingVideosPage embedded />
        </TabsContent>
        <TabsContent value="storyboard" className="mt-4">
          <ProfessionalStoryboardPage />
        </TabsContent>
        <TabsContent value="single" className="mt-4">
          <VideosPage embedded />
        </TabsContent>
      </Tabs>
    </motion.div>
  )
}
