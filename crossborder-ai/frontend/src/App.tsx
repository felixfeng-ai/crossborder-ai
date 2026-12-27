import { Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { RouteFallback } from '@/components/common/RouteFallback'
import { useAuthStore } from '@/stores/authStore'
import { AdminGuard } from '@/pages/admin/AdminGuard'
import { lazyWithRetry } from '@/lib/performance/lazyLoad'
import { Toaster } from '@/components/ui/Toaster'

const PUBLIC_LEGAL_PATHS = [
  '/terms',
  '/privacy',
  '/data-processing',
  '/ai-disclosure',
  '/security',
  '/report',
  '/contact',
]

const RootLayout = lazyWithRetry(() =>
  import('@/components/layout/root-layout').then((module) => ({
    default: module.RootLayout,
  })),
)
const LandingPage = lazyWithRetry(() => import('@/pages/landing/LandingPage'))
const LoginPage = lazyWithRetry(() => import('@/pages/auth/LoginPage'))
const RegisterPage = lazyWithRetry(() => import('@/pages/auth/RegisterPage'))
const DashboardPage = lazyWithRetry(() => import('@/pages/dashboard/DashboardPage'))
const ProductsPage = lazyWithRetry(() => import('@/pages/products/ProductsPage'))
const ProductDetailPage = lazyWithRetry(() => import('@/pages/products/ProductDetailPage'))
const SettingsPage = lazyWithRetry(() => import('@/pages/settings/SettingsPage'))
const ContentPage = lazyWithRetry(() => import('@/pages/content/ContentPage'))
const BillingPage = lazyWithRetry(() => import('@/pages/billing/BillingPage'))
const AdminUpgradesPage = lazyWithRetry(() => import('@/pages/billing/AdminUpgradesPage'))
const ShopifyPage = lazyWithRetry(() => import('@/pages/shopify/ShopifyPage'))
const BatchPage = lazyWithRetry(() => import('@/pages/batch/BatchPage'))
const RadarPage = lazyWithRetry(() => import('@/pages/radar/RadarPage'))
const LedgerPage = lazyWithRetry(() => import('@/pages/ledger/LedgerPage'))
const AgentPage = lazyWithRetry(() => import('@/pages/agent/AgentPage'))
const ImagesPage = lazyWithRetry(() => import('@/pages/images/ImagesPage'))
const VideoWorkspacePage = lazyWithRetry(() => import('@/pages/videos/VideoWorkspacePage'))
const AdvertisingPage = lazyWithRetry(() => import('@/pages/advertising/AdvertisingPage'))
const MaterialsPage = lazyWithRetry(() => import('@/pages/assets/MaterialsPage'))
const CatalogPage = lazyWithRetry(() => import('@/pages/catalog/CatalogPage'))
const OperationsPage = lazyWithRetry(() => import('@/pages/operations/OperationsPage'))
const MarketingDecisionPage = lazyWithRetry(() => import('@/pages/marketing/MarketingDecisionPage'))
const ComplianceWorkbenchPage = lazyWithRetry(
  () => import('@/pages/compliance/ComplianceWorkbenchPage'),
)
const TutorialPage = lazyWithRetry(() => import('@/pages/tutorial/TutorialPage'))
const TodayPage = lazyWithRetry(() => import('@/pages/agent-work/TodayPage'))
const MarketValidationPage = lazyWithRetry(() => import('@/pages/validation/MarketValidationPage'))
const PublicValidationPage = lazyWithRetry(() => import('@/pages/validation/PublicValidationPage'))
const WorkItemPage = lazyWithRetry(
  () => import('@/pages/agent-work/WorkItemPage'),
)
const TaskCenterPage = lazyWithRetry(
  () => import('@/pages/tasks/TaskCenterPage'),
)
const ActivityPage = lazyWithRetry(
  () => import('@/pages/notifications/ActivityPage'),
)
const NotificationSettingsPage = lazyWithRetry(
  () => import('@/pages/notifications/NotificationSettingsPage'),
)
const ReleaseNotesPage = lazyWithRetry(
  () => import('@/pages/releases/ReleaseNotesPage'),
)
const StoresPage = lazyWithRetry(() => import('@/pages/stores/StoresPage'))
const LegalDocumentPage = lazyWithRetry(() => import('@/pages/legal/LegalPage'))
const FeedbackPage = lazyWithRetry(() => import('@/pages/feedback/FeedbackPage'))
const AdminLayout = lazyWithRetry(() => import('@/pages/admin/AdminLayout'))
const AdminOverviewPage = lazyWithRetry(() => import('@/pages/admin/AdminOverviewPage'))
const AdminAnalyticsPage = lazyWithRetry(() => import('@/pages/admin/AdminAnalyticsPage'))
const AdminPerformancePage = lazyWithRetry(() => import('@/pages/admin/AdminPerformancePage'))
const AdminPlansPage = lazyWithRetry(() => import('@/pages/admin/AdminPlansPage'))
const AdminFeedbackPage = lazyWithRetry(() => import('@/pages/admin/AdminFeedbackPage'))
const AdminExecutionQuotesPage = lazyWithRetry(
  () => import('@/pages/admin/AdminExecutionQuotesPage'),
)
const AdminAuditPage = lazyWithRetry(() => import('@/pages/admin/AdminAuditPage'))
const AdminProvidersPage = lazyWithRetry(() => import('@/pages/admin/AdminProvidersPage'))
const AdminPoliciesPage = lazyWithRetry(() => import('@/pages/admin/AdminPoliciesPage'))
const AdminAccessPage = lazyWithRetry(() => import('@/pages/admin/AdminAccessPage'))

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore()
  if (!isAuthenticated) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function App() {
  return (
    <>
      <Suspense fallback={<RouteFallback fullScreen />}>
        <Routes>
      {/* 公开页面 */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/v/:publicId" element={<PublicValidationPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      {PUBLIC_LEGAL_PATHS.map((path) => (
        <Route
          key={path}
          path={path}
          element={<LegalDocumentPage path={path} />}
        />
      ))}

      {/* 独立管理员后台 */}
      <Route
        path="/admin"
        element={
          <AdminGuard>
            <AdminLayout />
          </AdminGuard>
        }
      >
        <Route index element={<Navigate to="/admin/overview" replace />} />
        <Route path="overview" element={<AdminOverviewPage />} />
        <Route path="analytics" element={<AdminAnalyticsPage />} />
        <Route path="performance" element={<AdminPerformancePage />} />
        <Route path="plans" element={<AdminPlansPage />} />
        <Route path="orders" element={<AdminUpgradesPage />} />
        <Route path="feedback" element={<AdminFeedbackPage />} />
        <Route path="execution-quotes" element={<AdminExecutionQuotesPage />} />
        <Route path="audit" element={<AdminAuditPage />} />
        <Route path="providers" element={<AdminProvidersPage />} />
        <Route path="policies" element={<AdminPoliciesPage />} />
        <Route path="access" element={<AdminAccessPage />} />
      </Route>

      {/* 应用页面（需登录） */}
      <Route
        path="/app"
        element={
          <ProtectedRoute>
            <RootLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/app/today" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="today" element={<TodayPage />} />
        <Route path="task-center" element={<TaskCenterPage />} />
         <Route path="validation" element={<MarketValidationPage />} />
        <Route path="tasks/:workItemId" element={<WorkItemPage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="releases/:version" element={<ReleaseNotesPage />} />
        <Route
          path="notification-settings"
          element={<NotificationSettingsPage />}
        />
        <Route path="stores" element={<StoresPage />} />
        <Route path="agent" element={<AgentPage />} />
        <Route path="marketing-agent" element={<AgentPage mode="marketing" />} />
        {/* 合规模式复用同一 AgentPage，仅切换角色提示和合规工具白名单。 */}
        <Route
          path="compliance-agent"
          element={<AgentPage mode="compliance" />}
        />
        <Route path="products" element={<ProductsPage />} />
        <Route path="products/:id" element={<ProductDetailPage />} />
        <Route path="content" element={<ContentPage />} />
        <Route path="images" element={<ImagesPage />} />
        <Route path="videos" element={<VideoWorkspacePage />} />
         <Route path="advertising" element={<AdvertisingPage />} />
        <Route
          path="marketing-videos"
          element={<Navigate to="/app/videos?tab=marketing" replace />}
        />
        <Route path="assets" element={<MaterialsPage />} />
        <Route path="catalog" element={<CatalogPage />} />
        <Route path="operations" element={<OperationsPage />} />
         <Route path="marketing" element={<MarketingDecisionPage />} />
        <Route path="compliance" element={<ComplianceWorkbenchPage />} />
        <Route path="shopify" element={<ShopifyPage />} />
        <Route path="batch" element={<BatchPage />} />
        <Route path="radar" element={<RadarPage />} />
        <Route path="ledger" element={<LedgerPage />} />
        <Route path="billing" element={<BillingPage />} />
        <Route path="tutorial" element={<TutorialPage />} />
         <Route path="feedback" element={<FeedbackPage />} />
         <Route
           path="admin/upgrades"
           element={<Navigate to="/admin/orders" replace />}
         />
        <Route path="settings" element={<SettingsPage />} />
      </Route>

      {/* 未匹配 → 跳首页 */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <Toaster />
    </>
  )
}
