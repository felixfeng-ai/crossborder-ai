import { NavLink, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Package,
  Image,
  ShoppingBag,
  CreditCard,
  Settings,
  ChevronLeft,
  X,
  Layers,
  Activity,
  Clapperboard,
  Megaphone,
  Rocket,
  ScanSearch,
  ChartNoAxesCombined,
  ShieldCheck,
  FolderOpen,
  BookOpenText,
  MessageSquareText,
  CalendarDays,
  Bell,
  BellRing,
  Store,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/utils/cn'
import { Button } from '@/components/ui/button'
import { useState } from 'react'
import { BrandMark } from '@/components/brand/BrandMark'
import { AssistantMark } from '@/components/brand/AssistantMark'
import { NAVIGATION_GROUPS } from '@/lib/navigation'

const NAV_ICONS: Record<string, LucideIcon> = {
  '/app/dashboard': LayoutDashboard,
  '/app/today': CalendarDays,
  '/app/activity': Bell,
  '/app/notification-settings': BellRing,
  '/app/stores': Store,
  '/app/products': Package,
  '/app/validation': ScanSearch,
  '/app/catalog': Layers,
  '/app/marketing-agent': Megaphone,
  '/app/images': Image,
  '/app/videos': Clapperboard,
  '/app/advertising': Rocket,
  '/app/assets': FolderOpen,
  '/app/operations': Activity,
  '/app/marketing': ChartNoAxesCombined,
  '/app/compliance': ShieldCheck,
  '/app/shopify': ShoppingBag,
  '/app/billing': CreditCard,
  '/app/tutorial': BookOpenText,
  '/app/feedback': MessageSquareText,
  '/app/settings': Settings,
}

export function Sidebar({ onClose }: { onClose?: () => void }) {
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(false)

  return (
    <aside
      className={cn(
        'flex h-full flex-col border-r border-border bg-[var(--factory-side)]',
        collapsed ? 'w-16' : 'w-[232px]',
      )}
    >
      {/* Logo */}
      <div className="flex h-[58px] items-center justify-between border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
            <BrandMark className="h-8 w-8 text-foreground" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <span className="block whitespace-nowrap text-[14px] font-semibold leading-5">
                VeyaShip
              </span>
              <span className="block whitespace-nowrap text-[11px] leading-4 text-muted-foreground">
                AI 出海工作台
              </span>
            </div>
          )}
        </div>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={onClose}
            aria-label="关闭导航"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2 py-2">
        {NAVIGATION_GROUPS.map((group, groupIndex) => (
          <section
            key={group.id}
            className={cn(
              groupIndex > 0 && 'mt-2 border-t border-border/60 pt-2',
            )}
          >
            {!collapsed && (
              <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-medium leading-4 text-[var(--factory-faint)]">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = NAV_ICONS[item.path]
                if (!Icon && item.path !== '/app/agent') return null
                const listingRouteActive =
                  item.path === '/app/catalog' &&
                  location.pathname.startsWith('/app/content')
                const todayRouteActive =
                  item.path === '/app/today' &&
                  location.pathname.startsWith('/app/tasks/')
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={onClose}
                    title={item.label}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-10 items-center gap-3 rounded px-2.5 text-[14px] leading-5',
                        isActive || listingRouteActive || todayRouteActive
                          ? 'bg-secondary font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                        collapsed && 'justify-center px-2',
                      )
                    }
                  >
                    {item.path === '/app/agent' ? (
                      <AssistantMark className="h-5 w-5 shrink-0" />
                    ) : Icon ? (
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : null}
                    {!collapsed && <span>{item.label}</span>}
                  </NavLink>
                )
              })}
            </div>
          </section>
        ))}
      </nav>

      {/* Collapse toggle */}
      <div className="border-t border-border p-2">
        <Button
          variant="ghost"
          size="icon"
          className={cn('w-full', collapsed && 'mx-auto')}
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
        >
          <ChevronLeft
            className={cn(
              'h-4 w-4 transition-transform duration-150',
              collapsed && 'rotate-180',
            )}
          />
        </Button>
      </div>
    </aside>
  )
}
