# VeyaShip Design System

## North Star

VeyaShip 是 AI 出海工作台：以中性近黑层级、纸白命令和低饱和琥珀信号，把选品决策与营销增长组织成一条可执行链路。出海验证、创意趋势、受控投放和营销决策作为支持模块，围绕两条主线提供证据和执行能力。

## Product Truth

- Audience: 想把产品、硬件、软件或服务带向海外市场的商家、运营者和出海团队。
- Primary job: 判断一个选品或市场机会是否值得做，并把结论转成营销方案、营销视频、受控投放和持续复盘。
- Platform: React Web 应用，同时服务桌面与 390px 移动端。
- Core surfaces: 仪表盘、出海验证、商品库、Listing 中心、AI 助手、图片工作台、视频工作台、投放中心、素材中心、运营监控、合规工作台、营销决策、渠道发布、账单与设置。
- What must survive: 现有路由、鉴权、业务接口、导航入口、琥珀色品牌识别和全部数据能力。

## Principles

1. 每个屏幕只允许一个主角和一个主操作。公开首页以选品决策与营销增长为双主线；总览的主角是商品经营链路，不是欢迎语或快捷入口宫格。
2. 用层级、留白和发丝线组织信息。卡片只用于真实对象、浮层和重复项，不用于每个页面区块。
3. 状态色只表达状态。纸白表示执行，琥珀表示 AI/选中/运行，薄荷表示完成，珊瑚表示需要人处理。
4. 中文优先系统字体栈，西文和数字使用 Inter，编号、金额、SKU、耗时使用 JetBrains Mono。
5. 动效只解释状态和空间关系，不装饰高频工作流。

## Visual Direction

- Protagonist: 当前商品的经营链路与待决策事实。
- Primary action: 继续处理当前阻断，或开始一条新的商品到上架链路。
- Character: 安静、精密、可信、长期使用不疲劳。
- Signature: 石墨工作台上的反相纸白命令，以及低饱和琥珀运行信号。
- Material: 真实商品、价格、库存、渠道、合规与 AI 任务状态，不使用装饰性抽象图形。

## Tokens

### Colour roles

#### Theme modes

| Mode | Role |
| --- | --- |
| `graphite` | Default theme. Preserves the existing graphite workspace and amber signal. |
| `paper` | Optional white theme for daytime and general operations. |
| `harbor` | Optional teal theme for logistics, compliance and multi-channel operations. |
| `system` | Optional mode. Dark resolves to graphite, light resolves to paper. |

- Theme changes only replace semantic tokens; layout, type, spacing, radii and component dimensions stay fixed.
- `graphite` remains the fallback when no valid preference exists.
- Theme choice is persisted locally and applied before React starts to prevent flashing.
- Arbitrary user-defined colors are not supported.

| Role | Value | Use |
| --- | --- | --- |
| Canvas | `#0D0E0E` | 页面底色 |
| Sidebar | `#101110` | 完整侧栏 |
| Panel | `#151615` | 工作面、输入区 |
| Raised | `#1B1C1A` | 浮层、下拉、次级面板 |
| Line | `rgba(243,242,237,.09)` | 发丝线、边界 |
| Ink | `#F3F2ED` | 主文字与主按钮 |
| Muted ink | `#B4B0A8` | 次文字 |
| Faint ink | `#8F8C85` | 元信息 |
| Accent | `#D8B56D` | AI、运行、选中和关键状态 |
| Mint | `#9DBBAD` | 完成状态 |
| Coral | `#D98B70` | 风险、失败和需人工处理 |

### Type

- Chinese UI: macOS/iOS 优先 `"PingFang SC"`，Windows 优先 `"Microsoft YaHei UI"` / `"Microsoft YaHei"`；仅在缺少系统中文能力的平台异步加载自托管 `"Noto Sans SC"`。
- Noto Sans SC 使用自托管可变字体与 `unicode-range` 分片；不得在 Windows、macOS 或 Android 首屏预加载整套 Noto CSS，只有缺失系统中文的平台按需加载。
- Latin and normal numbers: self-hosted `Inter`.
- IDs, SKU, amounts, credits and durations: self-hosted `JetBrains Mono`, loaded on demand without a first-screen preload.
- Page title: 28-32px / 600 / 1.4.
- Section title: 16-20px / 600.
- Body: 14px / 400 / 1.64.
- Metadata: 12px / 400 / 1.5.
- Nothing readable below 11px; no negative letter spacing; no oblique Chinese.

### Space and shape

- Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64.
- Desktop frame: 232px sidebar, 58px top bar, 24-32px canvas gutters.
- Mobile frame: 16px gutters, 44px minimum touch target.
- Radius: cards 8px, controls 6px, chips 4px.
- Elevation: only menus, dialogs and genuinely floating AI surfaces may use shadow.
- Icon family: Lucide, 14-18px in navigation and 12-16px inline.

## Layout and Navigation

- Mobile model: 58px top bar, drawer navigation, single-column content, no horizontal page scroll.
- Desktop model: 232px labelled sidebar, 58px top bar, continuous graphite work surface.
- Standard menu pages use one `PageHeader` rule: 27–30px / 600 / 0 letter spacing, no decorative leading icon or page-specific `tracking-tight` heading.
- Primary navigation groups: 经营（今日 Agent、出海验证、商品库、Listing 中心、仪表盘）、AI 创作（AI 助手、图片工作台、视频工作台、投放中心、素材中心）、运营（运营监控、合规工作台、营销决策、店铺与渠道）、账户（账单、设置）。
- Notification center opens from the top-bar bell; channel publishing opens from 店铺与渠道 instead of occupying a second peer navigation item.
- Today Agent uses the daily greeting, the most important task, a compact Agent composer and the work timeline as its hierarchy. All-zero KPI strips are hidden.
- Batch import is an action inside 商品库; AI Listing generation is an action inside Listing 中心; upgrade approval is an admin action in the account menu.
- 出海验证负责定义证据门槛和停止条件，创意生成与投放执行分别下放到营销 Agent 和投放中心。
- Mobile companion boundary: App 可查看出海验证列表/详情、生成最新结论、查看投放状态、处理待确认动作和紧急暂停，也可离线查看合规结论、风险发现和政策来源；实验编辑、验证页编辑、广告账户配置、人工合规复核与立即复检保留在 Web。
- 合规工作台以当前报告和风险发现为主角，支持选择当前 Listing、营销文案或直接粘贴内容发起检查；系统结论与人工复核分开记录，硬阻断不能由人工直接放行，页面上的悬浮入口不得遮挡复检信息。
- 营销决策以待处理决策为主角，跨活动和渠道展示统一事实、数据健康与证据，不复制单活动效果面板。
- What is intentionally not navigation: onboarding hints, recent products, billing upgrades and provider configuration stay inside their owning surface.
- Safe areas and keyboard behaviour: `min-h-[100dvh]`, safe-area insets, visible focus rings and keyboard reachable controls.

## Admin Operations

- 管理员使用独立 `/admin` 壳层，沿用 232px 石墨侧栏和 58px 顶栏，但不复用卖家工作台导航。
- 管理员页面是高密度运营工具：KPI 使用一组分隔条，不堆叠图标卡片；表格用行规则和对齐，图表只保留一个数据色。
- 页面主角是待处理运营事实，主操作是审核、发布或处理反馈；管理页面不使用营销页式 Hero、装饰性渐变或动效入场。
- 移动端侧栏折叠为顶部菜单抽屉，数据表在自身容器内处理溢出，页面不允许横向滚动。

## Components

- Button: paper-white default for primary commands, outlined or ghost for secondary; 34px desktop height and 44px mobile touch area.
- Repeating card actions such as 1688 source selection use a content-width button aligned to the trailing edge, never a full-row command inside every repeated item.
- Card: opaque panel with 1px hairline; no blur, glow or hover lift at rest.
- Input: opaque field on panel, 6px radius, visible label and brand focus ring.
- Sidebar: neutral active fill and text weight change; no coloured pill and no left accent bar.
- Header: shows current workspace group and page title; keeps App download visible, places credits, language, theme and store switching in the tools menu, and keeps account as the final action.
- Header tools menu提供移动端“打开小 Veya”入口；已有行内 Agent 入口的页面不再显示悬浮按钮。
- Brand mark: 透明底的 V 路线与一条底线，使用 `currentColor` 跟随页面文字色，右上保留固定琥珀星芒；不再内嵌黑色圆形底板。侧栏副标题为 `AI 出海工作台`。
- Mobile in-app brand assets use transparent marks (`sign-in-mark@3x.png` / `sign-in-mark.png`). App Store、Android adaptive icon、favicon 等系统图标继续保留实心背景，以保证桌面图标可识别。
- Agent mark: 方案 A「白瓷灵伴」机器人吉祥物，使用白瓷实心外壳、石墨面罩、琥珀眼睛与星芒天线。它独立于公司 V 标，不用细线描边；头像、欢迎区和悬浮按钮不写死黑色底，优先透出页面背景或使用主题语义面。
- AI launcher: desktop uses one quiet 56px icon button only on pages without inline Agent entry; mobile never renders a floating launcher over content.
- Pipeline: ordered operational steps with completed, running, blocked and waiting states.
- AI status: model/tool activity is shown only where it helps the current decision.
- Login and registration: split-page authentication with a quiet Web workbench identity on the left and one focused form on the right. The left side states that product listing, creative, distribution and business data are managed in one workbench; it must not reuse App-only "always with you" or "leave the computer" positioning. Mobile keeps the brand and compact Web claim above the complete form.

## Content and States

- Empty state: preserves the frame, states the current fact and gives one next action.
- Loading: final layout with flat value placeholders; refresh keeps existing content.
- Error: local to the failed block, says what failed, preserves prior values and offers retry.
- Offline: existing content remains readable; write actions explain that connection is required.
- Long content: one-line truncation with accessible full value, or explicit wrapping for descriptions.

## Motion

- Duration/easing: 120-220ms, `cubic-bezier(0.23, 1, 0.32, 1)`.
- Allowed motion: pressed feedback, menu/dialog origin, state transitions and status pulse.
- Reduced motion: remove travel, pulse and stagger while preserving state feedback.

## Prohibited Patterns

- Aurora, glow orbs, decorative gradients, gradient buttons and gradient text.
- Default glassmorphism, backdrop blur on resting surfaces and card-inside-card nesting.
- Rows of identical rounded cards as page structure.
- Emoji greetings or emoji navigation.
- Purple or electric-blue AI palettes and high-saturation fluorescent accents on near-black.
- Coloured left bars or inset left lines for selected navigation, cards or list rows.
- Inter-first Chinese rendering or full Chinese webfont downloads.
- Using the company V mark as the Agent avatar, thin line-art robot icons for Veya, oversized gold-ring AI launchers, or permanent decorative online dots.
- Hard-coded black circles or black tiles behind in-page company/Agent logos that do not follow the current page surface.

## Verification

- Target viewports: 1440×1000, 768×1024 and 390×844.
- Required screenshots: 总览桌面、总览移动端、商品列表、商品详情、设置页、视频工作台、素材中心桌面与移动端。
- Automated checks: `npx tsc -p tsconfig.tscheck.json --noEmit`, `npm test`, `npm run build`.
- Manual checks: keyboard focus, reduced motion, text overflow, long Chinese copy and contrast.
- Last verified: 2026-12-19, production build verified at 1440, 768, 390 and 375 widths; Agent identity, typography, menu-page headers, compliance, billing and the Web-only login/registration entry checked in the real browser.

## Change Policy

Ordinary feature work preserves this system. A redesign requires explicit user intent and a before/after review. Do not reintroduce multi-theme palettes, decorative AI gradients or glass surfaces without changing this document first.
