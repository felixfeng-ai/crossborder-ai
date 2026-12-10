# VeyaShip Web + App 当前功能与关键代码地图

> 文档日期：2026-12-11
> 适用范围：`frontend/`、`mobile/`、`backend/`、调度服务、数据库迁移与部署入口。
> 文档目的：帮助研发快速理解当前 Web、App 和共享后端有哪些功能、关键逻辑位于哪里、一次请求如何流转，以及哪些能力已经代码完成但尚未完成真实生产验收。
> 状态基准：功能边界以 `specs/mobile-app-launch/final-technical-spec.md` 为准，生产就绪度以
> `specs/mobile-app-launch/production-mainline-checklist.md` 为准，历史变化以
> `VeyaShip_CHANGE_REPORT.md` 为准。本文不替代这些文件，也不替代自动化测试和真实验收。

## 一、项目定位

VeyaShip 是一套面向个人跨境卖家和小团队的 AI 运营系统，由两个使用面和一个共享后端组成：

- **Web 工作台**：完整经营后台，负责复杂配置、商品与 Listing、图片和视频生产、批量操作、运营监控、账单、设置和管理员后台。
- **App**：Agent-first 的随身工作入口。首页是 Agent 时间线，不是 Web 仪表盘的移动缩略版。
- **共享后端与调度服务**：保存工作区、Agent 任务、工作项、动作运行、平台信号、通知、账务和媒体数据，并执行受控平台动作。

产品的最终目标不是让用户“在手机上看结果”，而是让个人卖家或运营者在离开电脑后，仍能由 Agent 完成当天必须完成的选品、上架、发货、客服、售后和运营调整。

## 二、整体架构

```text
Web React
  frontend/src
      |
      | /api/v1
      v
FastAPI 模块化单体
  backend/app
      |- 认证与工作区
      |- Agent Turn / AgentTask
      |- WorkItem / ActionRun
      |- 平台适配器
      |- 每日计划 / 通知
      |- 账务与额度
      |- 调度与集成事件
      |
      +--> PostgreSQL
      +--> 本地或 S3 兼容对象存储
      +--> Shopify / Amazon / Temu / 邮件 / Judge.me
      +--> Expo Push
      ^
      | /api/mobile/v1
      |
App Expo React Native
  mobile/src
```

### 2.1 后端入口

- `backend/app/main.py`
  - 创建 FastAPI 应用。
  - 注册 Web 路由 `/api/v1` 和移动聚合路由 `/api/mobile/v1`。
  - 启动时验证数据库 schema，然后启动 `SchedulerService`。
  - 提供请求 ID、统一日志、Sentry、安全异常响应和 `/health`。
- `deploy.sh`
  - 生产部署先执行 Alembic 迁移，再启动后端、前端和 Nginx。
  - 最后检查容器状态和后端健康接口。

### 2.2 标准请求路径

1. 客户端携带访问令牌发起请求。
2. `backend/app/dependencies.py` 校验 JWT 中的用户 ID 和设备会话 `sid`。
3. 工作区接口再校验用户是否为当前工作区有效成员。
4. 路由调用领域服务。
5. 领域服务通过 SQLAlchemy 访问 PostgreSQL，或通过适配器访问外部平台。
6. 写操作写入事件和审计信息，客户端通过详情查询或 SSE 获取最终状态。

## 三、Web 工作台主要功能

Web 路由总入口在 `frontend/src/App.tsx`，侧边栏分组在
`frontend/src/lib/navigation.ts`。

| 功能域 | 当前主要能力 | 页面与关键代码 |
| --- | --- | --- |
| 官网、登录与合规 | 首页、登录、注册、邮箱所有权验证、未验证登录拦截、忘记密码、一次性邮件重置密码、条款、隐私、AI 披露、安全和服务报告 | `frontend/src/pages/landing/`、`frontend/src/pages/auth/`、`frontend/src/pages/legal/`、`frontend/src/lib/legal.ts` |
| 仪表盘 | 经营总览、待办和引导 | `frontend/src/pages/dashboard/DashboardPage.tsx`、`frontend/src/components/dashboard/` |
| 商品库 | 商品列表、详情、SKU、素材、平台连接状态 | `frontend/src/pages/products/`、`backend/app/routers/products.py`、`backend/app/routers/product_variants.py` |
| Listing 中心 | Listing 草稿、发布就绪、合规与内容生成入口 | `frontend/src/pages/catalog/`、`frontend/src/pages/content/`、`backend/app/routers/catalog.py`、`backend/app/routers/listings.py` |
| AI Listing 内容 | 标题、描述、卖点、SEO、知识产权与合规检查 | `frontend/src/pages/content/ContentPage.tsx`、`backend/app/routers/content.py`、`backend/app/services/ai/compliance.py` |
| AI 决策助手 | 会话式经营判断、Agent 侧栏、结构化报告和执行计划 | `frontend/src/pages/agent/AgentPage.tsx`、`frontend/src/components/agent/AgentSidecar.tsx`、`frontend/src/stores/agentSidecarStore.ts` |
| 营销 Agent | 营销活动、文案、图片套图、投放与优化 | `frontend/src/pages/agent/AgentPage.tsx`、`frontend/src/components/agent/`、`backend/app/routers/marketing_*.py` |
| 图片工作台 | 生成、编辑、参考图、任务轮询和历史图 | `frontend/src/pages/images/ImagesPage.tsx`、`frontend/src/components/images/`、`backend/app/routers/images.py` |
| 视频工作台 | 营销成片、专业分镜、商品图生视频 | `frontend/src/pages/videos/VideoWorkspacePage.tsx`、`frontend/src/pages/videos/ProfessionalStoryboardPage.tsx`、`backend/app/routers/videos.py`、`backend/app/routers/marketing_videos.py` |
| 素材中心 | 图片、视频和生成物统一管理 | `frontend/src/pages/assets/MaterialsPage.tsx`、`backend/app/routers/images.py`、`backend/app/routers/videos.py` |
| 运营监控 | SKU、库存、订单、退款和经营风险 | `frontend/src/pages/operations/OperationsPage.tsx`、`backend/app/routers/operations.py`、`backend/app/services/operations_monitor.py` |
| 渠道发布 | Shopify 连接、商品发布和渠道状态 | `frontend/src/pages/shopify/ShopifyPage.tsx`、`backend/app/routers/shopify.py`、`backend/app/routers/platforms.py` |
| 批量与雷达 | 批量 Listing、商品抓取和经营雷达 | `frontend/src/pages/batch/`、`frontend/src/pages/radar/`、`backend/app/routers/batch.py`、`backend/app/routers/radar.py` |
| 账单与账本 | 套餐、积分、账单和额度流水 | `frontend/src/pages/billing/`、`frontend/src/pages/ledger/`、`backend/app/routers/billing.py`、`backend/app/routers/ledger.py` |
| 教程与反馈 | 使用教程、问题反馈和处理状态 | `frontend/src/pages/tutorial/`、`frontend/src/pages/feedback/`、`backend/app/routers/feedback.py` |
| 设置 | Persona、平台、服务商、自动化、工作区与账号安全；登录用户可重新验证历史邮箱、校验当前密码后更换登录邮箱、修改密码 | `frontend/src/pages/settings/SettingsPage.tsx`、`frontend/src/components/settings/AccountSecurityPanel.tsx`、`frontend/src/components/settings/EmailSettingsCard.tsx`、`frontend/src/components/settings/SecuritySettingsCard.tsx`、`backend/app/routers/settings.py` |
| 管理员后台 | 总览、分析、性能、套餐、订单、反馈、审计、服务商和策略 | `frontend/src/pages/admin/`、`backend/app/routers/admin_*.py` |

### 3.1 Web 关键前端逻辑

- `frontend/src/api/client.ts`
  - Axios 客户端。
  - 401 后自动刷新访问令牌。
  - 使用全局 `refreshPromise` 合并同标签页的并发刷新。
- `frontend/src/stores/authStore.ts`
  - 管理访问令牌、刷新令牌、用户信息和退出状态。
- `frontend/src/components/layout/root-layout.tsx`
  - 应用壳、全局 QueryClient、Agent Sidecar 和移动宽度侧栏。
- `frontend/src/stores/agentSidecarStore.ts`
  - 跨页面保持 Agent 侧栏打开状态和页面上下文。
- `frontend/src/lib/agent/useAgentPageContext.ts`
  - 把当前页面对象、筛选条件和业务上下文交给 Agent。

## 四、App 主要功能

App 路由入口在 `mobile/src/app/_layout.tsx`，服务端状态集中在
`mobile/src/api/queries.ts`。

| 页面或能力 | 当前主要功能 | 关键文件 |
| --- | --- | --- |
| 登录与注册 | 登录、注册、用户名检查、双令牌会话恢复；登录页可跳转 Web 找回密码 | `mobile/src/app/sign-in.tsx`、`mobile/src/api/client.ts`、`mobile/src/stores/auth.ts` |
| Agent 首页 | 晨报、重点任务、完成结果、时间线、快捷开工、文字/语音/图片/链接输入 | `mobile/src/app/index.tsx`、`mobile/src/components/Composer.tsx`、`mobile/src/api/queries.ts` |
| 今日计划 | 决策、自动、监控和延续事项，按业务日组织 | `mobile/src/app/plan.tsx`、`mobile/src/components/PlanAgenda.tsx`、`mobile/src/components/TimeAxis.tsx` |
| 任务详情 | Agent 理解、证据、风险、动作预览、确认/选择/补充/重试、客户上下文、订单选择、附件和生成媒体 | `mobile/src/app/task/[workItemId].tsx` |
| Agent 执行结果 | 指令、执行步骤、失败恢复和待确认工作项 | `mobile/src/app/agent/[turnId].tsx` |
| 功能入口 | 按当前任务和通知动态生成快捷入口 | `mobile/src/app/functions.tsx`、`mobile/src/features/function-hub/catalog.ts` |
| 通知中心 | 通知分组、单条已读、全部已读、深链打开任务 | `mobile/src/app/activity.tsx`、`mobile/src/features/activity/notification-groups.ts`、`mobile/src/notifications/deepLink.ts` |
| 素材库 | 工作区图片列表、分类、排序、上传、替换、删除 | `mobile/src/app/library.tsx`、`mobile/src/api/client.ts` |
| 账号页 | 账号信息、工作区切换、暂停 Agent、通知入口、修改密码、退出当前或全部设备 | `mobile/src/app/account.tsx`、`mobile/src/app/change-password.tsx` |
| 通知设置 | 通知类型、安静时段和时区 | `mobile/src/app/notification-settings.tsx`、`mobile/src/features/notifications/preference-form.ts` |
| 法律文档 | 条款、隐私和合规文档原生展示 | `mobile/src/app/legal/`、`mobile/src/features/legal/` |
| 实时事件 | 工作区 SSE、断线重连和查询失效 | `mobile/src/api/events.ts`、`mobile/src/components/WorkspaceEventBridge.tsx` |
| 弱网状态 | 全局离线提示和重试 | `mobile/src/components/OfflineBanner.tsx`、`mobile/src/features/connectivity/useNetworkStatus.ts` |

### 4.1 App 关键客户端逻辑

- `mobile/src/api/queries.ts`
  - Query Key 全部带工作区维度。
  - 时间线和任务详情保留低频轮询，SSE 断开时仍能恢复。
  - 确认动作会同时失效时间线和工作项缓存。
- `mobile/src/api/events.ts`
  - 使用 `XMLHttpRequest` 保持 SSE 连接。
  - 事件只作为“有变更”的提示，客户端收到后重新拉取权威详情。
- `mobile/src/stores/workspace.ts`
  - 保存当前工作区和渠道筛选。
- `mobile/src/api/preview.ts`
  - 仅由显式的预览构建开关启用，用于页面、状态和截图预览。

## 五、共享后端主要领域

### 5.1 认证、设备会话和工作区

- `backend/app/routers/auth.py`
  - 注册、登录、刷新、退出当前设备、退出全部设备、会话列表、改密和注销。
  - 找回密码申请和一次性令牌确认接口。
- `backend/app/services/password_reset.py`
  - 令牌使用高熵随机值，数据库只保存 SHA-256。
  - 令牌 30 分钟过期、只能消费一次，新申请会作废旧令牌。
  - 消费令牌时锁定用户、更新密码哈希并撤销全部设备会话。
- `backend/app/services/system_email.py`
  - 通过 Resend HTTPS API 发送平台认证邮件。
  - 认证邮件与卖家客服 IMAP/SMTP 渠道完全隔离。
- `backend/app/services/email_verification.py`
  - 注册后签发一次性邮箱验证令牌，数据库只保存 SHA-256。
  - 令牌默认 24 小时有效，只能消费一次；重复发送有冷却时间。
  - 验证成功后写入 `email_verified_at`，再创建工作区并发放初始额度。
  - 支持重新验证历史邮箱和更换邮箱；换绑时旧邮箱在确认前继续有效。
- `backend/app/models/email_verification_token.py`
  - 保存验证令牌哈希、过期时间、消费时间、申请 IP 哈希和邮件消息 ID。
- `backend/app/models/password_reset_token.py`
  - 保存令牌哈希、过期时间、消费时间、申请 IP 哈希和邮件服务消息 ID。
- `backend/migrations/versions/088_email_verification.py`
  - 增加用户邮箱验证时间和验证令牌表。
  - 历史账号按迁移前状态回填为已验证，避免上线后突然全员锁定。
- `backend/migrations/versions/089_email_management.py`
  - 增加邮箱验证来源，区分历史导入、注册待验证和邮件链接验证。
  - 验证令牌增加用途和目标邮箱，用于重新验证当前邮箱及安全换绑。
- `backend/migrations/versions/087_password_reset_tokens.py`
  - 生产迁移链当前为 `086_marketing_decision -> 087_password_reset_tokens`。
- `backend/app/services/auth_sessions.py`
  - 15 分钟访问令牌。
  - 30 天一次性刷新令牌。
  - 数据库只保存刷新令牌 SHA-256。
  - 刷新令牌轮换、重放检测、会话撤销和原子条件更新。
- `backend/app/models/user_session.py`
  - 设备会话、过期时间和撤销原因。
- `backend/migrations/versions/079_user_sessions.py`
  - 设备会话表和索引。
- `backend/app/dependencies.py`
  - 解析用户 ID 和 `sid`，校验会话未被撤销。
- `backend/app/services/workspaces.py`
  - 个人工作区创建、成员关系和工作区生命周期。
- `backend/app/services/workspace_scope.py`
  - 统一工作区访问过滤器。

### 5.2 Agent 输入、任务与工作项

- `backend/app/routers/mobile.py`
  - App 聚合 API，包括 bootstrap、时间线、每日计划、工作项、命令、Agent Turn、素材、语音、通知、设备、客服和 SSE。
- `backend/app/services/agent_turns.py`
  - 把文字、语音、图片和链接输入转换为持久 `AgentTurn`、`AgentTask` 和 `WorkItem`。
  - 校验输入素材必须属于当前用户和工作区。
  - 对相同幂等键的输入做一致性检查。
- `backend/app/services/work_items.py`
  - 创建工作项和用户通知。
  - 按业务日、渠道和优先级查询。
  - 使用 `expected_version` 防止并发覆盖。
  - 相同幂等键必须对应完全相同的请求。
  - 接受用户命令并创建动作运行。
- `backend/app/services/agent_task_executor.py`
  - 后台执行 Agent 任务。
  - 从任务、Agent Turn 或个人工作区取得可信工作区。
  - 生成待确认工作项，并把 Agent 成功/失败同步回用户可见工作项。
- `backend/app/services/agent_signals.py`
  - 把平台同步产生的业务信号转换为去重后的工作项。

### 5.3 动作运行时

- `backend/app/services/action_runtime.py`
  - 动作注册表、风险级别、预检、计划、确认、排队、执行、回读和状态转换。
  - 当前动作包括 Listing 发布和更新、Amazon/Temu 履约、价格、库存、退款、客服回复、评价回复和媒体生成。
- `backend/app/services/action_previews.py`
  - 生成 App 可展示的安全动作预览。
  - 只展示白名单业务字段，不返回平台凭据。
- `backend/app/services/action_dispatcher.py`
  - 根据动作 ID 分发到 Shopify、Amazon、Temu、媒体、客服或评价适配器。
- `backend/app/services/action_runtime.py` 中的核心原则：
  - 平台请求成功不等于任务成功。
  - 写操作必须回读平台真实状态。
  - 高风险动作必须确认。
  - 命令必须带版本和幂等键。
  - 失败必须进入可重试、阻塞或补偿状态。

### 5.4 平台接入与适配器

| 平台 | 当前主要能力 | 关键文件 |
| --- | --- | --- |
| Shopify | 商品发布和更新、媒体附加、价格、库存、履约、取消、退款、订单与库存信号同步 | `backend/app/services/shopify_*` |
| Amazon | OAuth、Listing 发布和更新、库存、价格、FBM 订单、履约、图片绑定和内容回读 | `backend/app/services/amazon_*` |
| Temu | US/EU/GLOBAL 授权、scope 能力矩阵、商品和订单只读、订单巡检、自发货、商品提交、库存和价格 | `backend/app/services/temu_*` |
| 邮件客服 | IMAP 收件、SMTP 回复、附件、退信和客户会话 | `backend/app/services/email_channel_service.py`、`customer_reply_worker.py`、`customer_reply_adapter.py` |
| Judge.me | 评价同步、回复和回读 | `backend/app/services/judge_me_review_service.py` |
| 媒体生成 | DeepSeek、阿里云、Replicate、即梦、MiniMax 等图片、视频和语音能力 | `backend/app/services/ai/`、`image_provider.py`、`video_provider.py` |

### 5.5 调度、同步与事件

- `backend/app/services/scheduler.py`
  - APScheduler 启动入口。
  - 当前任务包括 Agent 分发、动作分发、客服入队、图片和视频任务、通知投递、Shopify/Amazon/Temu 信号同步、账务对账和清理。
- `backend/app/services/integration_events.py`
  - 集成事件持久化、重试和死信处理。
- `backend/app/services/mobile_events.py`
  - 把 `WorkItemEvent` 转换为稳定 SSE 事件。
  - 事件只带标识和变更信息，不成为第二套业务接口。
- 各平台 `*_signal_sync.py`
  - 读取外部平台数据。
  - 归一化业务字段。
  - 去重和幂等。
  - 写入信号和工作项。
  - 失败时隔离单个店铺和渠道。

### 5.6 每日计划与通知

- `backend/app/services/daily_plan.py`
  - 从真实工作项生成早晨计划和日结。
  - 分类为 `decision`、`auto`、`monitor` 和 `carryover`。
  - 每项保留来源工作项和原因，避免模型自由编造。
- `backend/app/services/notifications.py`
  - 设备注册、通知偏好、安静时段、Outbox 和 Expo Push。
  - 通知载荷只包含必要标识和深链。
- `mobile/src/app/activity.tsx`
- `mobile/src/app/notification-settings.tsx`

### 5.7 账务与额度

- `backend/app/services/workspace_billing.py`
  - 工作区钱包和订阅是权威账务来源。
- `backend/app/services/personal_billing.py`
  - 旧个人账务字段与工作区钱包之间的兼容镜像。
- `backend/app/services/workspace_billing_reconciliation.py`
  - 差异对账、止付和人工修复流程。
- `backend/app/routers/billing.py`
- `backend/app/routers/ledger.py`
- `frontend/src/pages/billing/`
- `frontend/src/pages/ledger/`

## 六、关键逻辑改动与对应文件

### 6.1 全链路工作区隔离

解决的问题：

- 旧系统主要按用户归属数据。
- 加入团队工作区后，用户同时拥有多个工作区，单个用户 ID 已不能表达资源所有权。

关键逻辑：

- 工作区成为商品、Listing、媒体、营销、Agent、运营、客服、动作和额度的所有权边界。
- 显式指定工作区时严格匹配。
- 默认个人工作区仅对历史空归属数据保留有限兼容。
- 后台任务和 SSE 也必须带工作区条件。

关键文件：

- `backend/app/models/workspace.py`
- `backend/app/services/workspaces.py`
- `backend/app/services/workspace_scope.py`
- `backend/app/dependencies.py`
- `backend/migrations/versions/050_workspace_core.py`
- `backend/migrations/versions/062_workspace_product_scope.py` 至 `081_work_item_channel_scope.py`
- `backend/tests/test_workspace_core.py`
- `backend/tests/test_*_workspace_scope.py`

### 6.2 可撤销设备会话

解决的问题：

- 长期不可撤销 JWT 无法支持退出设备、退出全部设备和即时封禁。

关键逻辑：

- 访问令牌短期有效并绑定 `sid`。
- 刷新令牌一次使用并轮换。
- 重放旧刷新令牌会撤销整个会话。
- 所有受保护请求校验数据库会话状态。
- Web 与 App 支持自动续期。

关键文件：

- `backend/app/models/user_session.py`
- `backend/app/services/auth_sessions.py`
- `backend/app/routers/auth.py`
- `backend/app/dependencies.py`
- `backend/migrations/versions/079_user_sessions.py`
- `frontend/src/api/client.ts`
- `frontend/src/stores/authStore.ts`
- `mobile/src/api/client.ts`
- `mobile/src/stores/auth.ts`
- `backend/tests/test_auth_sessions.py`
- `frontend/src/api/client.test.ts`
- `mobile/src/stores/auth.test.ts`

### 6.3 Agent Turn、AgentTask 和 WorkItem 分层

解决的问题：

- 用户输入、后台执行和用户需要处理的任务不是同一个对象。
- 一次输入可能产生多个待确认事项，异步执行也可能在页面关闭后继续。

关键逻辑：

- `AgentTurn` 表示一次输入。
- `AgentTask` 表示一次后台 Agent 执行。
- `WorkItem` 表示用户需要查看、确认或继续处理的工作。
- 素材输入必须属于当前用户和工作区。
- 相同幂等键不能对应不同输入。

关键文件：

- `backend/app/models/agent_work.py`
- `backend/app/models/agent_task.py`
- `backend/app/services/agent_turns.py`
- `backend/app/services/work_items.py`
- `backend/app/services/agent_task_executor.py`
- `backend/app/routers/mobile.py`
- `backend/app/routers/agent.py`
- `backend/migrations/versions/051_agent_work_items.py`
- `backend/migrations/versions/074_agent_workspace_idempotency.py`
- `backend/tests/test_agent_pending_work.py`
- `backend/tests/test_work_items.py`
- `backend/tests/test_mobile_work_item_api.py`

### 6.4 受控动作运行时

解决的问题：

- 模型不能直接决定并执行退款、履约、改价、库存和客服发送。
- 外部平台返回 200 不能证明业务状态已经正确。

关键逻辑：

- 模型只负责理解、计划和解释。
- 代码负责权限、风险、自主策略、参数、幂等、并发、平台调用和回读核验。
- 动作从计划到完成经过状态机。
- App 确认时必须提交版本和幂等键。
- 平台写操作完成后必须回读。

关键文件：

- `backend/app/models/action_run.py`
- `backend/app/services/action_runtime.py`
- `backend/app/services/action_dispatcher.py`
- `backend/app/services/action_previews.py`
- `backend/app/services/agent_policy.py`
- `backend/app/services/media_action_results.py`
- `backend/tests/test_action_runtime.py`
- `backend/tests/test_action_previews.py`
- `backend/tests/test_agent_policy.py`

### 6.5 平台同步、业务信号和工作项

解决的问题：

- 平台原始事件不能直接变成用户任务。
- 同一订单变化不能在每次轮询时重复创建工作项。

关键逻辑：

- 平台响应先归一化为业务信号。
- 信号按工作区、渠道、来源对象和指纹去重。
- 满足风险条件后才创建或更新工作项。
- 平台撤回风险后关闭旧工作项。
- 单个店铺失败不阻塞其他店铺。

关键文件：

- `backend/app/models/agent_signal.py`
- `backend/app/services/agent_signals.py`
- `backend/app/services/scheduler.py`
- `backend/app/services/shopify_order_signal_sync.py`
- `backend/app/services/shopify_inventory_signal_sync.py`
- `backend/app/services/amazon_orders.py`
- `backend/app/services/temu_order_signal_sync.py`
- `backend/app/services/temu_order_read.py`
- `backend/tests/test_shopify_order_signal_sync.py`
- `backend/tests/test_shopify_inventory_signal_sync.py`
- `backend/tests/test_amazon_order_monitoring.py`
- `backend/tests/test_temu_order_monitoring.py`

### 6.6 每日计划、通知和实时事件

解决的问题：

- App 需要在不依赖 Web 仪表盘的情况下看到当天优先事项。
- 页面关闭、网络中断和应用重启后，状态不能丢失。

关键逻辑：

- 每日计划从开放工作项生成，不从模型自由生成。
- 通知使用 Outbox、去重键和安静时段。
- SSE 事件只提示变化，客户端收到后重新拉取权威详情。
- 客户端保留低频轮询作为 SSE 断线兜底。

关键文件：

- `backend/app/models/daily_plan.py`
- `backend/app/models/notification.py`
- `backend/app/services/daily_plan.py`
- `backend/app/services/notifications.py`
- `backend/app/services/mobile_events.py`
- `mobile/src/app/plan.tsx`
- `mobile/src/app/activity.tsx`
- `mobile/src/components/WorkspaceEventBridge.tsx`
- `mobile/src/api/events.ts`
- `backend/tests/test_daily_plan.py`
- `backend/tests/test_notifications.py`

### 6.7 工作区账务单一事实源

解决的问题：

- 旧个人积分字段和新工作区钱包并存时可能出现重复补发、余额不一致和跨工作区扣费错误。

关键逻辑：

- 工作区钱包和工作区订阅是权威数据。
- 旧个人字段只做兼容镜像。
- 差异检测、止付、人工修复和对账报告形成闭环。

关键文件：

- `backend/app/models/workspace_credit_wallet.py`
- `backend/app/models/workspace_subscription.py`
- `backend/app/models/billing_reconciliation_case.py`
- `backend/app/services/workspace_billing.py`
- `backend/app/services/personal_billing.py`
- `backend/app/services/workspace_billing_reconciliation.py`
- `backend/app/services/billing_observation.py`
- `backend/migrations/versions/064_workspace_billing_core.py`
- `backend/migrations/versions/066_workspace_subscription.py`
- `backend/migrations/versions/073_personal_billing_source.py`
- `backend/tests/test_workspace_billing_core.py`
- `backend/tests/test_personal_billing_single_source.py`
- `backend/tests/test_workspace_billing_reconciliation.py`

### 6.8 生产启动与部署门禁

解决的问题：

- 生产环境如果启动时自动建表或自动 `stamp`，会掩盖迁移缺失和 schema 漂移。

关键逻辑：

- SQLite 开发模式允许 `create_all`。
- PostgreSQL 生产模式只允许当前唯一 Alembic head。
- 部署顺序固定为数据库迁移成功后再启动后端。
- 健康检查同时验证进程和数据库连接。

关键文件：

- `backend/app/core/database.py`
- `backend/app/main.py`
- `deploy.sh`
- `backend/Dockerfile`
- `backend/scripts/check_production_cutover.py`
- `docs/production-cutover-runbook.md`
- `backend/tests/test_production_startup_schema_gate.py`
- `backend/tests/test_production_deployment_contract.py`

## 七、核心数据流

### 7.1 App 发起一次 Agent 工作

```text
App Composer
  -> POST /api/mobile/v1/workspaces/{workspace_id}/agent-turns
  -> AgentTurn + AgentTurnInput + AgentTask + WorkItem
  -> Scheduler 分发 AgentTask
  -> AgentTaskExecutor
  -> AgentOrchestrator
  -> 生成结果、待确认 WorkItem 或 ActionRun
  -> WorkItemEvent
  -> SSE / 详情轮询
  -> App 刷新时间线和工作项详情
```

关键代码：

- `mobile/src/app/index.tsx`
- `mobile/src/api/client.ts`
- `backend/app/routers/mobile.py`
- `backend/app/services/agent_turns.py`
- `backend/app/services/agent_task_executor.py`
- `backend/app/services/ai/agent_orchestrator.py`

### 7.2 用户确认高风险动作

```text
App 任务详情
  -> POST work-items/{id}/commands
  -> 校验工作区、成员、expected_version 和幂等键
  -> 创建或复用 ActionRun
  -> Scheduler 分发 ActionRun
  -> 平台适配器执行 preflight / execute
  -> 回读平台真实状态
  -> WorkItemEvent / Notification
  -> App 查详情确认成功、阻塞或可重试
```

关键代码：

- `mobile/src/app/task/[workItemId].tsx`
- `mobile/src/api/queries.ts`
- `backend/app/services/work_items.py`
- `backend/app/services/action_runtime.py`
- `backend/app/services/action_dispatcher.py`
- 平台 `*_adapter.py`

### 7.3 后台平台巡检

```text
Scheduler
  -> 平台信号同步服务
  -> 读取店铺和增量数据
  -> 字段白名单归一化
  -> AgentSignal
  -> WorkItem
  -> Notification Outbox
  -> Expo Push / App 时间线
```

关键代码：

- `backend/app/services/scheduler.py`
- `backend/app/services/*_signal_sync.py`
- `backend/app/services/agent_signals.py`
- `backend/app/services/notifications.py`

### 7.4 Web 请求

```text
Web React
  -> /api/v1
  -> JWT + UserSession
  -> WorkspaceContext
  -> 路由
  -> 领域服务
  -> 数据库或平台适配器
```

Web 的优势是完整运营配置和批量工作；日常手机闭环应优先通过 App 和 Agent 完成。

## 八、建议阅读顺序

第一次深入项目，建议按以下顺序阅读：

1. `README.md`
2. `specs/mobile-app-launch/final-technical-spec.md`
3. `specs/mobile-app-launch/production-mainline-checklist.md`
4. `frontend/src/App.tsx`
5. `mobile/src/app/_layout.tsx`
6. `mobile/src/api/queries.ts`
7. `backend/app/main.py`
8. `backend/app/dependencies.py`
9. `backend/app/services/agent_turns.py`
10. `backend/app/services/work_items.py`
11. `backend/app/services/action_runtime.py`
12. `backend/app/services/scheduler.py`
13. 对应平台的 `*_signal_sync.py`、`*_adapter.py`
14. `backend/app/services/workspace_billing.py`
15. 每个领域对应的测试文件

如果只想理解用户主路径，优先看：

```text
mobile/src/app/index.tsx
mobile/src/app/task/[workItemId].tsx
backend/app/routers/mobile.py
backend/app/services/agent_turns.py
backend/app/services/work_items.py
backend/app/services/action_runtime.py
backend/app/services/scheduler.py
```

如果只想理解 Web 工作台，优先看：

```text
frontend/src/App.tsx
frontend/src/lib/navigation.ts
frontend/src/pages/
frontend/src/components/agent/AgentSidecar.tsx
frontend/src/api/client.ts
```

## 九、当前状态与风险

### 9.1 当前代码事实

- 当前数据库迁移 head：`081_work_item_channel_scope`。
- Web、App、后端、调度、平台适配器、账务和迁移代码都已进入仓库。
- 最新已提交版本在本次文档生成时包含移动端法律文档原生渲染提交。
- App 的 Agent 主路径不是演示数据依赖；正式查询通过 `/api/mobile/v1`。
- Preview 模式只在显式配置时启用，不能作为生产功能完成的证据。

### 9.2 必须区分“代码完成”和“生产完成”

以下能力仍需要真实平台、真机或生产环境证据：

- 真实 Shopify 测试店的完整商品、订单、履约、取消和退款闭环。
- Amazon 和 Temu 的官方沙箱或真实测试店铺验收。
- IMAP/SMTP 真实收件、送达和退信。
- iOS/Android 真实设备上的登录、上报、通知、深链、相机、麦克风、相册和弱网恢复。
- APNs/FCM 凭据和 Expo Push 真实送达。
- 对象存储、CDN、签名 URL 和生命周期策略。
- 生产 PostgreSQL 迁移窗口、备份恢复、回滚和连续账期观察。

### 9.3 已知实现风险

- **App 刷新并发**：Web 的 `frontend/src/api/client.ts` 有共享 `refreshPromise`；App 的
  `mobile/src/stores/auth.ts` 当前没有同等的全局单飞刷新 Promise。多个请求同时收到
  401 时，可能提交同一枚一次性刷新令牌，触发服务端重放撤销。需要在 App 会话层补单飞。
- **规格文档漂移**：主技术方案中的“当前已实施”和“尚未实施”章节存在过期内容，例如
  认证会话已经实现但部分文字仍显示未完成。判断当前状态时应以代码、测试和
  `production-mainline-checklist.md` 为准。
- **真实外部集成未验收**：适配器和测试通过不等同于真实店铺、真实邮件和真实推送完成。
- **移动端发布审计**：`docs/mobile-internal-testing-readiness-2026-11-22.md` 记录了
  内测前的安全、原生依赖、EAS、真机和发布链路问题。在该文档问题关闭前，不能把
  App 定义为可分发内测版本。

## 十、常用验证命令

后端定向测试：

```powershell
cd D:\Project\crossborder-ai\backend
.\.venv\Scripts\python.exe -m pytest tests\test_auth_sessions.py -q
.\.venv\Scripts\python.exe -m pytest tests\test_work_items.py tests\test_action_runtime.py -q
```

Web：

```powershell
cd D:\Project\crossborder-ai\frontend
npm test
npm run typecheck
npm run build
```

App：

```powershell
cd D:\Project\crossborder-ai\mobile
npm test
npm run typecheck
npm run lint
```

数据库迁移 head：

```powershell
cd D:\Project\crossborder-ai\backend
.\.venv\Scripts\alembic.exe heads
```

## 十一、相关文档

- 产品与技术总基线：`specs/mobile-app-launch/final-technical-spec.md`
- 生产检查表：`specs/mobile-app-launch/production-mainline-checklist.md`
- 历史变更记录：`VeyaShip_CHANGE_REPORT.md`
- 动作覆盖：`specs/mobile-app-launch/action-coverage.md`
- 动作运行时：`specs/mobile-app-launch/action-runtime.md`
- 工作区迁移：`specs/mobile-app-launch/workspace-migration.md`
- 认证会话：`specs/mobile-app-launch/auth-session-lifecycle.md`
- 生产切换手册：`docs/production-cutover-runbook.md`
- 移动端内测审计：`docs/mobile-internal-testing-readiness-2026-11-22.md`
