# 工作台首屏性能优化

## 目标

降低登录后首次进入 `/app/today` 的 FCP 和 LCP，重点消除与今日工作无关的脚本、字体和接口请求，让工作台结构尽早出现。

## P0：切断无关首屏依赖

- `RootLayout` 不再通过 `AgentSidecar` 静态携带 `AgentPage`、Markdown、代理请求库和图片选择器。
- `AgentPage` 只在侧栏首次打开后动态加载；已打开过之后保持原有运行中任务不中断行为。
- Header 的 App 下载弹窗改为点击后才加载，二维码和 Dialog 依赖不得进入首屏。
- 登录后工作台静态 JS/CSS 初始体积目标不超过 `220 KB gzip`。

## P1：减少串行请求与字体竞争

- `RootLayout` 先渲染侧栏、顶栏和主区域，`WorkspaceGate` 只约束工作区内容，不再用全屏等待页阻塞整个 Shell。
- Web 首屏改用聚合接口 `/api/mobile/v1/workbench/initial`，一次返回工作区、今日计划和最近工作流。
- 聚合接口必须按当前用户可访问工作区隔离，并保持原 bootstrap、daily-plan、timeline 接口兼容。
- Header 的通知、店铺和钱包查询延后到浏览器空闲或菜单打开后；不得与今日计划争夺首屏带宽。
- Windows 和 Apple 平台优先使用系统中文，不下载 Noto 分片；仅缺少系统中文能力的平台异步加载 Noto CSS。
- JetBrains Mono 不再首屏预加载，仅在实际显示代码/数据标识时加载。

## P2：削减入口与后台开销

- 入口 i18n 仅静态打包中文和英文，其余语言按需动态加载。
- 今日计划、时间线和通知轮询在页面不可见时暂停。

## 第二阶段：网络与构建层优化

- 构建产物将应用 CSS 内联到 HTML，移除渲染阻塞的外部样式表请求。
- 仅当当前路径属于 `/app/*` 时，提前 modulepreload RootLayout、TodayPage 及其静态依赖。
- 将 Axios、Zustand 和 i18n 合并为 `data-core`，TanStack Query 合并为懒加载的 `query-core`，减少小 Chunk 且不扩大公开首页首屏。
- 香港 Nginx 对公共 SPA HTML 使用 30 秒边缘缓存和 60 秒 `stale-while-revalidate`，API、登录态数据仍禁止缓存。
- 继续保留旧 hashed 资源 14 天，避免发布期间旧标签页懒加载失败。
- 不直接启用 HTTP/3；目标服务器是否支持 QUIC 模块未确认，配置错误会阻断 Nginx 启动。

## 验收

- 单元测试禁止静态导入 AgentPage、静态导入下载弹窗、全屏阻塞 Shell、全语言静态入口、首屏 Noto/JetBrains 预加载。
- 后端测试覆盖聚合接口一次返回工作区、今日计划和最近工作流，且跨工作区隔离。
- 构建门禁同时约束落地页与工作台静态入口体积。
- 构建门禁验证 CSS 已内联，并确认存在 `/app/*` 条件预加载脚本。
- 真实浏览器重新测量冷启动 FCP/LCP、请求数、脚本数和字体传输量，并与优化前基线对比。
