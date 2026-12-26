import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { BrandMark } from '@/components/brand/BrandMark'

const webCapabilities = [
  { title: '商品与上架', detail: '选品分析到平台发布' },
  { title: '素材与投放', detail: '图片、视频、活动管理' },
  { title: '数据与利润', detail: '成本、销量、回报追踪' },
]

/**
 * 登录与注册共用的极简品牌入口。
 *
 * 表单是页面主角；左侧只保留品牌、Web 工作台定位和三条核心能力，
 * 不再重复官网的执行链、编号步骤和大面积营销文案。
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main
      data-auth-layout="graphite-ai-decision"
      className="grid min-h-[100dvh] bg-background text-foreground lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)]"
    >
      <section
        aria-label="VeyaShip 品牌与工作区说明"
        className="flex min-w-0 flex-col border-b border-border bg-[var(--factory-side)] px-5 py-5 sm:px-8 lg:border-b-0 lg:border-r lg:px-[clamp(32px,5vw,72px)] lg:py-8"
      >
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2.5"
          aria-label="返回 VeyaShip 首页"
        >
          <BrandMark className="h-8 w-8 shrink-0" />
          <span>
            <span className="block font-latin text-[15px] font-semibold leading-5">
              VeyaShip
            </span>
            <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">
              AI 出海工作台
            </span>
          </span>
        </Link>

        <div className="flex flex-1 items-center py-8 lg:py-12">
          <div className="w-full max-w-[540px]">
            <h2 className="text-[28px] font-semibold leading-[1.25] sm:text-[36px] lg:text-[40px]">
              跨境运营，
              <br />
              在一个工作台完成。
            </h2>
            <p className="mt-4 hidden max-w-[32rem] text-pretty text-sm leading-6 text-muted-foreground sm:block">
              选品、上架、素材、投放与经营数据，统一管理。
            </p>

            <dl className="mt-8 hidden grid-cols-3 gap-5 border-t border-border pt-5 sm:grid">
              {webCapabilities.map((point) => (
                <div key={point.title} className="min-w-0">
                  <dt className="text-xs font-medium text-foreground">
                    {point.title}
                  </dt>
                  <dd className="mt-1 text-xs leading-5 text-muted-foreground">
                    {point.detail}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section className="flex min-h-[calc(100dvh-220px)] items-start justify-center bg-background px-5 py-8 sm:px-8 lg:min-h-0 lg:items-center lg:px-12 xl:px-16">
        <div className="w-full max-w-[400px]">{children}</div>
      </section>
    </main>
  )
}
