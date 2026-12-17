# VeyaShip 项目约定

## 项目定位

跨境电商 AI SaaS 平台。面向**跨境卖家**（非技术用户），所有功能必须开箱即用，无需配置 API Key、env 文件、服务器等。

## 默认 UI 与生产级页面门禁（强制，无需用户提醒）

所有新增、改版和迁移页面一律按“用户审美 + iOS 极简 + AI 原生 + 可正式生产”的标准设计、实现和验收。禁止等用户指出字体、留白、布局、遮挡或廉价感问题后才处理；开发者必须提前自检并主动修正。

### 设计判断

- 先阅读 `DESIGN.md` 和 `ai-ui-taste` 规则，沿用平台语义 token、字体、图标和组件，不自由发挥第二套视觉风格。
- 每个页面必须先明确视觉主角、唯一主操作、用户任务和信息层级；页面不能只是说明文字、相同卡片和功能入口的堆叠。
- 面向访客或 C 端用户的页面必须使用目标用户语言，禁止直接展示内部字段、技术术语、数据库状态和内部验证假设。
- CTA 文案必须与实际动作一致，不能用“预订/支付”等词包装普通留资。
- 保持信息克制，避免重复文案、无意义空白、模板化卡片宫格、装饰渐变、玻璃拟态和与任务无关的装饰。

### 字体与留白

- 中英文混排必须使用平台字体栈；英文内容明确使用拉丁字体，标题、正文、数值和元信息层级统一。
- 禁止无规律混用字号、字重和行高，禁止用过多字体堆砌制造“设计感”。
- 卡片、表单和页面边缘必须有稳定内边距；移动端正文不得贴边，主要卡片页头和正文建议使用 16 至 24px 内边距。
- 所有文案必须用真实中文、英文、长数字和窄屏检查，不得出现挤压换行、贴边、截断或重叠。

### 移动端与交互

- 390px 和 375px 手机宽度优先检查，所有可点击控件触控区域不小于 44px。
- 键盘弹起时页面可滚动，主要提交操作不能被遮挡或挤出视口。
- 固定或悬浮入口不得遮挡表单、按钮、编辑区或正文；发生遮挡时必须调整位置、移入页面布局或提供不遮挡的等价入口。
- 必须完整处理空、加载、失败、取消、重试、权限缺失和成功状态，失败时保留用户已有内容。
- AI Agent 页面以当前工作上下文、任务输入和结果为视觉主角，不堆砌管理看板和功能入口。

### 交付门禁

- 必须使用真实浏览器或真机截图检查 1440、768、390 和 375 宽度（按页面适用范围），并自行检查截图，不得只凭代码或构建通过宣称视觉完成。
- 交付前必须主动自查字体协调、留白、触控尺寸、遮挡、溢出、层级、空状态、错误状态和文案一致性，发现问题先修正。
- 视觉验收与 TDD、类型检查、构建、包体积检查同级，不能因为功能测试通过而跳过。

## 执行行为（对话模式控制）

> ⚠️ 模式切换规则
>
> - **默认模式（无用户显式指令）**：使用 Claude Code 标准工作模式。可以中途询问方案、确认子步骤、对不确定点进行提问，正常交互推进任务。遵循本项目 SDD+TDD 流程。
> - **激进执行模式触发条件**：当用户明确说出「一次性全部实现」「端到端完整实现」「不要分步确认」类指令时，才启用下面激进执行约束；没有明确触发语句，绝不启用激进执行模式。

### 激进执行模式（需用户显式触发才生效）

- 拿到需求后端到端完整完成任务，**执行中途不要向用户确认中间方案与子步骤**。
- 不确定信息尽量在任务开始前一次性询问完毕；进入执行阶段后，基于合理技术假设继续推进。
- 仅当要执行删除大量文件、修改生产配置等高风险、超出当前任务范围的操作，才暂停提醒用户。
- 直接产出完整代码变更，完成后输出变更摘要，不要把实现拆成多轮确认对话。

## 开发规范：SDD + TDD（必须）

任何 AI coding 开发（功能/修复/重构）必须遵循全局 skill `sdd-tdd`：

1. **SDD 规格先行**：先写行为规格（能力点 + 需求场景），用户确认后再动手。
2. **TDD 测试先行**：先写失败测试（RED）→ 最小实现（GREEN）→ 重构（IMPROVE）。
3. 后端测试用 pytest（`backend/tests/`，17 个文件 / 119 个用例）。**前端目前无单元测试运行器**，前端 TDD 落地前需先补 vitest。

## 技术栈

- **后端**: Python 3.12+ / FastAPI / SQLAlchemy 2.0 async / asyncpg / JWT / DeepSeek API / 阿里云通义万相(DashScope) / Replicate(降级) / LangChain+LangGraph
- **前端**: React 18 + TypeScript + Vite 5 + Tailwind CSS 3.4 + Shadcn/ui + Zustand + TanStack React Query + react-i18next
- **数据库**: PostgreSQL（生产）/ SQLite（开发，USE_SQLITE=true）
- **基础设施**: Docker + docker-compose / Nginx

---

## 目录结构

```
crossborder-ai/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI 入口，注册路由
│   │   ├── core/
│   │   │   ├── config.py         # pydantic-settings 环境变量
│   │   │   ├── database.py       # 异步数据库引擎 + 会话
│   │   │   └── security.py       # JWT + bcrypt
│   │   ├── models/               # SQLAlchemy 数据模型
│   │   ├── schemas/              # Pydantic 请求/响应校验
│   │   ├── routers/              # API 路由（按功能分文件）
│   │   ├── services/             # 业务逻辑层
│   │   │   ├── ai/               # AI 服务（DeepSeek / 通义万相 / Replicate 降级 / RAG / Agent）
│   │   │   ├── crawler/          # 爬虫服务（1688 / Shopify）
│   │   │   ├── scraper.py        # 1688 抓取核心
│   │   │   └── ...
│   │   └── dependencies.py       # FastAPI 依赖注入（鉴权）
│   ├── migrations/               # Alembic 数据库迁移
│   └── tests/                    # pytest 测试
├── frontend/
│   ├── src/
│   │   ├── api/                  # Axios API 客户端
│   │   ├── components/
│   │   │   ├── ui/               # Shadcn UI 组件
│   │   │   └── layout/           # 布局组件（Sidebar / Header / RootLayout）
│   │   ├── pages/                # 页面组件（按功能分文件夹）
│   │   ├── stores/               # Zustand 状态管理
│   │   ├── types/                # TypeScript 类型定义
│   │   ├── utils/                # 工具函数 / 主题配置
│   │   ├── i18n/                 # 多语言翻译
│   │   └── lib/ai/               # AI Prompt 构建工具
│   ├── tailwind.config.js
│   └── vite.config.ts
└── docker-compose.yml
```

---

## 后端编码规范

### API 路由

- 所有路由在 `routers/` 下按功能分文件
- 路由 prefix 统一：`/auth`、`/products`、`/content`、`/settings` 等
- 在 `main.py` 注册：`app.include_router(xxx.router, prefix=API_PREFIX)`
- 每个路由函数必须有类型注解和 docstring（中文）
- 错误返回：统一用 `HTTPException`，中文错误信息

### 数据模型

- 主键用 UUID（`uuid.uuid4`）
- 时间戳用 `server_default=func.now()`，不用 Python 生成
- 每新增模型要在 `models/__init__.py` 注册
- 模型字段要加中文注释

### 数据库操作

- 通过 `Depends(get_db)` 获取会话
- 查询用 `await db.execute(select(...))`
- 写入用 `db.add(obj)` + `await db.flush()`
- 事务自动管理：`get_db` 成功 commit，失败 rollback
- 并发扣减用 `select_for_update()` 行级锁

### API 设计原则

- **服务商配置**：DeepSeek / 阿里云通义万相 / Onebound 等 API Key 由平台配置，用户无感知
- **错误信息**：对终端用户展示中文、可理解的提示，不暴露技术细节
- **积分系统**：每次 AI 生成 / 抓取消耗 1 积分

---

## 前端编码规范

### React 组件

- 页面组件放在 `pages/{功能名}/PageName.tsx`
- UI 组件放在 `components/ui/`
- 布局组件放在 `components/layout/`
- 使用函数组件 + TypeScript

### 状态管理

- 全局状态用 Zustand（`stores/`）
- 服务端状态用 TanStack React Query（useQuery / useMutation）
- API 调用封装在 `api/` 目录

### 样式

- Tailwind CSS 类名优先
- 主题色通过 CSS 变量控制，不硬编码颜色值
- 组件使用 Shadcn/ui 基础组件（Button / Card / Input 等）

### 多语言

- 使用 `react-i18next` + `useTranslation()`
- 所有用户可见文本使用 `t('key')`，不硬编码中文或英文
- 翻译文件在 `i18n/locales/{lang}.json`
- **已知技术债**：9 种语言资源文件已就位，但仍有部分页面文案是硬编码、未接入 `t()`。新增/改动页面时按规范接入，不要沿用旧页面的硬编码写法。

---

## 功能模块清单（F1-F9）

| 模块         | 路由                                       | 说明                            |
| ------------ | ------------------------------------------ | ------------------------------- |
| F1 Canvas    | `/dashboard`                               | 仪表盘，中央输入框，积分显示    |
| F2 Refinery  | `/products/scrape` + `/content/generate`   | 1688 抓取 + DeepSeek 文案生成   |
| F3 Generator | `/images/generate`                         | 通义万相文生图（FLUX 降级）     |
| F4 Batch     | `/batch/*`                                 | CSV 批量任务                    |
| F5 Persona   | `/settings/persona`                        | 品牌调性配置                    |
| F6 Radar     | `/radar/scrape`                            | 竞品分析                        |
| F7 Concierge | `/shopify/orders` + `/shopify/auto-refund` | Shopify 订单 + 自动退款         |
| F8 Publisher | `/shopify/*` + compliance                  | Shopify OAuth + 发布 + 合规审查 |
| F9 Ledger    | `/ledger/calculate`                        | 净利计算                        |

---

## 最近进展（2026-08）

- **整店巡检闭环**：定时巡检 + 手动巡检 + 看板展示
- **ReAct + Function Calling Agent** + **Self-reflection agent 4.2**（`backend/app/services/ai/`）
- **Store health check closed loop**：店铺健康检查闭环
- **登录/注册 401 修复**、**前端构建改 vite build**、**GitHub Actions deploy.yml 部署**

> 与 i面试 共享阿里云服务器，nginx 路径隔离：crossborder 用 `/`、`/api/`，i面试 用 `/interview/`。改 nginx 前必须确认不劫持对方路径。

## 关键规则

1. **不要提 `.env`、`backend/`、API Key 给终端用户看** — 用户是跨境卖家，不是开发者
2. **实现后必须功能测试** — 不能只看编译通过
3. **改 bug 要先说原因再修** — 说明 root cause 再改代码
4. **所有用户可见文案用中文** — 系统提示、错误信息等
5. **API Key 通过网页设置页面配置** — 不改文件，不重启服务
