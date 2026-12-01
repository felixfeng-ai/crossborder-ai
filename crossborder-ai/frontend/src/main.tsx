import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import ErrorBoundary from '@/components/common/ErrorBoundary'
import { TelemetryTracker } from '@/components/telemetry/TelemetryTracker'
import './styles/globals.css'
import './i18n'
import { bootstrapTheme } from '@/stores/themeStore'
import { installClientVersionRefresh } from '@/lib/runtime/clientVersion'

bootstrapTheme() // 恢复主题并监听系统变化
installClientVersionRefresh() // 发布新构建后自动替换长期停留的旧标签页

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <TelemetryTracker />
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>,
)
