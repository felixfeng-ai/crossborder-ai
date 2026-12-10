/** 正式版本公告详情：从通知进入，展示用户可见的功能和修复。 */
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  Loader2,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import apiClient from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { toErrorMessage } from '@/utils/errorMessage'


interface ReleaseSection {
  kind?: 'new' | 'improved' | 'fixed'
  title: string
  items: string[]
}

interface ReleaseDetail {
  id: string
  version: string
  released_at: string
  title: string
  summary: string
  sections: ReleaseSection[]
}

function SectionIcon({
  kind,
  title,
}: {
  kind?: ReleaseSection['kind']
  title: string
}) {
  if (kind === 'fixed' || title === '修复') {
    return <CircleAlert className="h-4 w-4" />
  }
  if (kind === 'improved' || title === '改进') {
    return <Wrench className="h-4 w-4" />
  }
  if (kind === 'new' || title === '新增') {
    return <Sparkles className="h-4 w-4" />
  }
  return <CheckCircle2 className="h-4 w-4" />
}

export default function ReleaseNotesPage() {
  const { version = '' } = useParams()
  const query = useQuery<ReleaseDetail>({
    queryKey: ['release-note', version],
    queryFn: async () => {
      const response = await apiClient.get(
        `/releases/${encodeURIComponent(version)}`,
      )
      return response.data
    },
    enabled: Boolean(version),
    retry: false,
  })

  if (query.isLoading) {
    return (
      <div className="grid min-h-[420px] place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--factory-accent)]" />
      </div>
    )
  }

  if (query.isError || !query.data) {
    return (
      <div className="mx-auto max-w-2xl border border-border bg-[var(--factory-panel)] p-6">
        <CircleAlert className="h-5 w-5 text-[var(--factory-coral)]" />
        <h1 className="mt-3 text-lg font-semibold">版本公告暂时无法读取</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {toErrorMessage(query.error, '该版本可能尚未发布或公告内容不完整')}
        </p>
        <Button asChild variant="outline" className="mt-5">
          <Link to="/app/activity">
            <ArrowLeft className="mr-2 h-4 w-4" />
            返回通知
          </Link>
        </Button>
      </div>
    )
  }

  const release = query.data
  const [year, month, day] = release.released_at.split('-')
  return (
    <article className="mx-auto max-w-3xl">
      <Link
        to="/app/activity"
        className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        返回通知
      </Link>

      <header className="mt-5 border-y border-border py-7">
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="outline">{release.version}</Badge>
          <span className="text-xs text-muted-foreground">
            {year} 年 {Number(month)} 月 {Number(day)} 日发布
          </span>
        </div>
        <p className="mt-5 text-xs font-medium text-muted-foreground">
          本次更新
        </p>
        <h1 className="page-title mt-2">{release.title}</h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-7 text-muted-foreground">
          {release.summary}
        </p>
      </header>

      <div className="divide-y divide-border">
        {release.sections.map((section) => (
          <section key={section.title} className="grid gap-4 py-6 sm:grid-cols-[150px_minmax(0,1fr)]">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <span className="text-[var(--factory-accent)]">
                <SectionIcon kind={section.kind} title={section.title} />
              </span>
              {section.title}
            </h2>
            <ul className="space-y-3 text-sm leading-6 text-foreground">
              {section.items.map((item) => (
                <li key={item} className="flex gap-3">
                  <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-[var(--factory-accent)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-5 text-xs text-muted-foreground">
        <span>版本变化已同步到通知中心</span>
        <Button asChild variant="ghost" size="sm">
          <Link to="/app/today">回到今日工作</Link>
        </Button>
      </footer>
    </article>
  )
}
