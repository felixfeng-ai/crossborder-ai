# VeyaShip 变更报告

本文件统一记录 App、Web 与后端的生产变更，版本按时间倒序追加。

## v1.12.10 - 2026-12-31

### 交付主题

在今日工作与 App 今日计划中新增用户手动待办，支持未来日期、逾期结转、完成/重开/延期/删除和只读 AI 分析建议。

### 业务变化

- Web 今日工作新增“今天要做”独立分组，不再把手动待办混入 Agent 主决策黑卡。
- App 今日计划新增“今天要做”和 44pt 添加待办入口，支持在手机记录工厂、物流、投放、合规等事项。
- 手动待办按工作区时区在到期当天进入今日工作；逾期未完成会继续结转并标记“已逾期”。
- 支持查看未来待办、编辑标题和说明、调整日期时间、完成、重新打开和软删除。
- 新建待办先成功保存，再异步给出 AI 分类、优先级、检查清单、关联商品/活动建议和“交给小 Veya”提示。
- AI 建议不会自动修改待办、扣积分、创建 Agent 任务或执行任何外部动作。

### 技术与数据

- 复现有 `WorkItem / WorkItemEvent / WorkItem.version`，手动待办使用 `source=manual`、`kind=manual_todo`；复用现有索引，无数据库迁移。
- 新增 `manual_todos.py` 服务与路由，提供列表、创建、修改、完成、重开、延期、删除和分析接口，严格按工作区与当前用户隔离。
- 每日计划接口新增 `manual_items`、`manual_count`、`manual_overdue_count`；手动待办实时并入，不依赖上午计划快照，因此当天新增后会立即出现。
- Timeline 查询排除 `manual_todo`，避免手动待办在“今日工作”和“最近工作流”重复展示。
- 新增 `manual_todo_analysis.py`：DeepSeek 严格 JSON 分析，模型不可用或输出非法时回退保守规则；未知商品/活动 ID 会被丢弃。
- Web 新增待办弹窗、独立列表、AI 建议区和手动待办详情；App 新增创建/编辑弹层、计划分组与详情操作。

### 验证

- 后端专项：`test_manual_todos.py`、`test_manual_todo_analysis.py`、`test_daily_plan.py`、`test_mobile_work_item_api.py`、`test_work_items.py` 共 48 项通过。
- Web 全量：`110 files / 402 tests passed`；TypeScript 类型检查与 Vite 生产构建通过。
- App 全量：`53 files / 173 tests passed`；TypeScript、ESLint 通过。
- 覆盖时区转换、同键幂等、当天计划快照后新增、未来日期不提前出现、逾期结转、版本冲突、跨工作区隔离、模型非法输出回退、零积分扣费。

### 当前边界

- 本轮不包含重复日程、自然语言自动拆解多级任务、团队指派流转和外部日历同步。
- Web 的 `npm run lint` 仍因项目未安装 ESLint 依赖而无法执行；以 TypeScript、402 项测试、生产构建和 bundle 门禁作为 Web 静态验证。

## v1.12.9 - 2026-12-29

### 交付主题

修复营销视频成片预览超时与 AI 配音不可用问题，并将营销视频配音切换到火山/豆包 V3 TTS。

### 根因

- 成片预览此前通过 Axios 将完整 MP4 下载为 Blob 后再交给 `<video>`；大文件或较慢网络会命中全局 30 秒超时，页面因此提示“请求超时，请稍后重试”，但视频生成实际已经成功。
- 营销视频配音仍调用 MiniMax，并要求额外的 `GroupId`；现有火山即梦 Key 无法被该链路复用，导致页面显示“语音服务未配置 GroupId”并禁用配音按钮。
- 前端直接展示服务端配音不可用原因，把 `GroupId` 等内部配置字段暴露给了卖家。

### 业务变化

- 已完成成片改为短期签名地址直接流式预览，浏览器按播放进度读取文件，不再先下载完整 MP4。
- 视频下载和配音请求使用独立长超时，避免被普通接口的 30 秒超时误截断。
- AI 配音改为火山/豆包 V3 TTS，默认使用 `zh_female_shuangkuaisisi_moon_bigtts` 音色；未单独配置配音 Key 时复用现有即梦 Ark Key。
- 配音不可用时统一显示“AI 配音暂不可用，请稍后重试”，不再向卖家暴露服务商配置字段；用户可见的服务能力提示同步改为业务语言。
- 后台服务商配置新增“豆包语音合成”，MiniMax 配置页不再把旧配音字段展示为当前配音入口。

### 技术与数据

- 新增 `backend/app/services/doubao_tts.py`：构造 V3 请求、订阅 SSE、校验业务码、解析 `352` 音频分片并拼接 MP3；会话完成码支持 `20000000`，错误事件和非法音频不会返回伪成功。
- 新增 `DOUBAO_TTS_API_KEY`、`DOUBAO_TTS_BASE_URL`、`DOUBAO_TTS_RESOURCE_ID`、`DOUBAO_TTS_VOICE_ID`、`DOUBAO_TTS_TIMEOUT_SECONDS` 环境配置，以及 `provider:doubao_tts:*` 管理端配置。
- `provider_config.py` 增加 `doubao_tts` 配置组，并支持独立 Key、环境变量、管理端即梦运行 Key 的优先级回退。
- `marketing_videos.py` 的项目响应新增 `video_stream_url`；新增 `GET /api/v1/marketing-videos/projects/{project_id}/stream`，使用绑定项目、用户和工作区的短时媒体令牌，支持 Range 流式读取。
- 配音能力接口与 `POST /projects/{project_id}/voiceover` 全部切换到豆包 TTS；上游失败仍在扣积分前返回 502，不产生错误扣费。
- `MarketingVideosPage.tsx` 预览改用 `video_stream_url`，下载设为 5 分钟超时，配音设为 2 分钟超时；`MarketingCapabilities.voice.reason` 在前端再做一层展示净化。
- 无数据库迁移。

### 验证

- 后端专项：`test_doubao_tts.py`、`test_minimax_tts.py`、`test_provider_config.py`、`test_marketing_video_agent.py`、`test_release_notification_center.py` 共 53 项通过。
- 签名视频流验证：匿名访问返回 401，有效签名 `Range: bytes=0-3` 返回 206；视频文件缺失时 `video_stream_url` 为 `null`。
- 豆包 TTS 验证：覆盖即梦 Key 回退、V3 请求头与请求体、SSE base64 音频拼接、错误事件拒绝、配置缺失不扣积分、成功后仅扣一次积分。
- 前端全量：`109 files / 398 tests passed`，`npm run typecheck` 通过。
- 生产构建：`npm run build` 通过。

### 当前边界

- 本次使用豆包 V3 SSE 适配，默认音色来自官方 V3 音色表；不同火山账号如未开通 `seed-tts-2.0` 资源，仍需在管理端“豆包语音合成”确认资源 ID 和已开通权限。
- 真实账号的端到端配音仍需在生产环境配置完成后用一条短视频脚本做一次验收；本工作区未包含生产密钥，因此未在工作区内直接消耗线上额度。
- `npm run lint` 当前因 `frontend/package.json` 未安装 `eslint` 依赖而无法执行；本次已通过 TypeScript 校验、398 项前端测试、生产构建与 bundle 预算检查。

## v1.12.8 - 2026-12-28

### 交付主题

修复官网二维码下载 APK 后手机提示“解析失败”的分发链路问题。

### 根因

- APK 本体校验正常：v2 签名有效、ZIP 对齐通过、包含 `arm64-v8a` / `armeabi-v7a` / `x86` / `x86_64` 四套 ABI，SHA-256 与 EAS 产物一致。
- 香港边缘 Nginx 的通用 `location /` 把 145MB APK 纳入 1GB 静态缓存；Build 24 首次访问返回 `X-Cache-Status: STALE`，跨境回源上海速度仅约 14KB/s。
- 手机浏览器在超时或中断后得到不完整文件，Android PackageInstaller 因此提示“解析失败”；Build 19 之前已命中缓存，所以没有暴露该问题。

### 业务变化

- 保持官网下载 URL 仍为 `https://veyaship.com/downloads/veyaship-1.0.0-24.apk`，新增 `?source=web-download` 版本参数绕过香港边缘旧缓存。
- 源站对该下载路径返回 302 到 EAS 构建产物 CDN，手机直接走 CDN 获取完整 APK，不再经过香港边缘回源大文件。
- 下载弹层、二维码版本的版本号、APK 文件名和按钮文案保持不变，用户不需要重新理解入口。
- 同时保留 GitHub Release 资产 `mobile-v1.0.0-24` 作为备份分发，但当前线上主下载路径使用 EAS CDN。

### 技术与数据

- `frontend/src/lib/mobileDownload.ts`、`.env.production`、`.env.example` 的下载 URL 增加 `?source=web-download`；测试同步更新。
- `deploy/veyaship/cicd-deploy.sh` 新增幂等 Nginx 配置同步：在源站为 `/downloads/veyaship-1.0.0-24.apk` 写入 302 跳转，并保留配置校验失败自动回滚。
- 生产源站 Nginx 已立即更新并 `nginx -t` 通过；香港边缘旧缓存 URL 不再被新二维码使用。
- 无数据库迁移，无 APK 包内容改动。

### 验证

- APK 本机校验：`apksigner verify --verbose` 通过 v2，`zipalign -c 4` 通过，`aapt dump badging` 确认 `com.veyaship.agent` 1.0.0 (24)。
- 公网新下载路径跳转链：`HTTP/2 302 → 307 → 307 → 200`，最终 `content-length: 151117269`，目标为 EAS CDN APK。
- Web 全量：`109 files / 397 tests passed`；`npm run typecheck` 与 `npm run build` 通过。
- 线上源站 `nginx -t` 与 reload 成功；公网 `?source=web-download` 路径缓存状态为 `MISS`，不再命中香港边缘旧大文件缓存。

### 当前边界

- EAS CDN 产物链接存在有效期；当前 Build 24 链接有效期至 2027-01-10 左右，后续发布新版本或到期前需更新源站跳转目标。
- GitHub Release 备份地址为 `https://github.com/felixfeng-ai/crossborder-ai/releases/download/mobile-v1.0.0-24/veyaship-1.0.0-24.apk`，可作为长期备份但国内网络速度不稳定。

## v1.12.7 - 2026-12-27

### 交付主题

构建并发布 Android 内测版 1.0.0 (24)，将官网 App 下载二维码切换到最新稳定安装包。

### 业务变化

- 官网二维码和“直接下载 APK”主按钮切换为 `https://veyaship.com/downloads/veyaship-1.0.0-24.apk`，版本标签更新为 `Android 内测版 · 1.0.0 (24)`。
- Build 24 基于最新 `main`，包含流式语音草稿确认、图片上传修复、任务积分确认/停止/重试、账号自助、离线恢复、工作区时区和版本更新公告等移动端改动。
- 新增用户更新公告 `v1.4.29`，说明 Build 24 已上线和下载二维码修复。
- Expo Web 手机版继续保留为下载弹层内的次级入口，不改变主二维码的 APK 下载语义。

### 技术与数据

- 通过 GitHub Actions `Mobile Release` 触发 EAS `preview` Android APK 构建，EAS Build ID 为 `2cecc844-ea37-4d3b-9110-2977d69e24aa`，版本号 `1.0.0 (24)`。
- 修复 `mobile-release.yml`：Node 版本升级到 24 以解析 `app.config.ts`，发布 job 增加 `npm ci` 避免 EAS 找不到 `expo-router` 插件。
- 配置仓库 `EXPO_TOKEN` Secret，并在根 `.easignore` 明确排除 `dist-web*` 与 `coverage`，避免 Web 导出物进入 EAS 构建包。
- 生产服务器 `https://veyaship.com/downloads/veyaship-1.0.0-24.apk` 已保存安装包，服务器侧完成 ZIP/APK 结构校验（1530 个条目，含 `AndroidManifest.xml`、`classes.dex`、`assets/index.android.bundle`），SHA-256 为 `57c09b6dee53cf34a019c11ca5f2459e6b329e6b37d547ee014eae36e885947d`。
- Web 下载配置、测试与公告同步更新到 Build 24；无数据库迁移。

### 验证

- 移动端全量：`51 files / 169 tests passed`；类型检查、ESLint 通过。
- EAS Build 24 状态 `FINISHED`，产物下载成功；GitHub Actions `Mobile Release`（run `52145452197`）成功。
- 生产服务器 APK 完整性校验通过；公网 `https://veyaship.com/downloads/veyaship-1.0.0-24.apk` 返回 `HTTP/2 200`，`content-type: application/octet-stream`，`content-length: 151117269`。
- Web 全量：`109 files / 397 tests passed`；`npm run typecheck` 与 `npm run build` 通过。
- 后端版本公告专项：`6 passed`。
- GitHub Actions `Deploy to Production`（run `52148998834` attempt 2）部署成功；线上 `DownloadAppDialog-CfW43LNj.js` 已包含 Build 24 下载地址、APK 二维码标题、“直接下载 APK”和“打开手机网页版”次级入口。

### 当前边界

- 本次发布为 Android 内测 APK；iOS 正式签名与分发仍需 Apple Developer 凭据。
- 二维码只负责下载 APK，用户安装后首次打开仍需允许浏览器安装未知来源应用。

## v1.12.6 - 2026-12-27

### 交付主题

修正官网 App 下载二维码语义：二维码与主按钮恢复为 Android APK 下载，Expo Web 手机版降为次级入口。

### 业务变化

- 官网下载弹层二维码重新指向 `https://veyaship.com/downloads/veyaship-1.0.0-19.apk`，手机扫码会进入 Android 安装包下载，不再打开 Expo Web 页面。
- 弹层标题、状态标签和主按钮统一改为“扫码下载 Android 版”“Android 内测版 · 1.0.0 (19)”“直接下载 APK”。
- 顶栏、落地页和教程入口恢复为“下载 App / 下载 Android 内测版 / 打开下载二维码”。
- 保留 Expo Web 手机版作为弹层内的次级链接“打开手机网页版”，满足不想安装 APK 的用户。

### 技术与数据

- `DownloadAppDialog.tsx` 的 `QRCodeSVG` 与主按钮改用 `MOBILE_APP_DOWNLOAD_URL`，次级链接继续使用 `MOBILE_APP_WEB_URL`。
- `header.tsx`、`LandingPage.tsx`、`TutorialPage.tsx` 同步恢复 App 下载文案；`brandCopy.test.ts` 改为断言二维码和主按钮指向 APK、次级链接指向 Expo Web。
- 无后端、数据库或 Expo Web 产物变更。

### 验证

- Web 专项：`mobileDownload.test.ts`、`brandCopy.test.ts`、`performanceContract.test.ts` 全部通过。
- Web 全量：`109 files / 397 tests passed`；`npm run typecheck` 与 `npm run build` 通过。
- GitHub Actions `Deploy to Production`（run `52135887800`）与 `CI`（run `52135887829`）均已完成并成功。

### 当前边界

- 当前稳定 APK 仍为 EAS Build 19；如果要用二维码分发包含最新移动端功能的安装包，需要重新构建并发布下一版 APK 后再切换二维码地址。

## v1.12.5 - 2026-12-27

### 交付主题

修复 Agent 经营预警结果向卖家暴露内部字段的问题，统一 Web、App 和历史对话的用户可读表达。

### 业务变化

- 经营预警表格中的 `critical/error/warning/info` 统一转换为“需立即处理 / 需要关注 / 一般提醒”。
- Agent 最终回答不再展示商品 UUID、`商品 ID` 行、`详情链接` 行或 `/app/...` 内部路由。
- 经营预警动作和详情入口继续通过界面上的“查看运营预警”按钮承载，不要求用户复制 ID 或路径。
- Web 与 App 都会净化历史对话中的旧结果，已经产生的旧消息也不再显示内部字段。
- Agent 步骤名称由通用“执行任务”改为“整理经营预警”。

### 技术与数据

- `build_system_prompt` 新增用户可见输出约束，禁止模型输出内部字段名、英文等级代码、数据库 UUID、接口或页面路径、工具名和 JSON。
- `get_operations_digest` 的工具上下文改为只提供中文优先级、事项、当前问题和建议动作；不再把 `product_id`、`variant_id`、`sku`、`severity`、`action_href` 交给模型。
- 后端新增 `sanitize_user_facing_agent_text`，对最终回答执行字段映射、UUID 清理、路由替换和空行收敛。
- Web 新增 `sanitizeAgentReply` 展示兜底，App 复用 `result-presentation.ts` 中的同名净化函数。
- App ESLint 忽略 Expo Web 生产导出目录，避免本地构建产物被误当作源码检查。
- `user_release_notes.json` 新增 `v1.4.28` 用户更新公告。

### 验证

- 合并主线后后端 Agent 输出净化、工具上下文、任务中心、素材复盘、运营预警和版本公告组合：52 项通过。
- 合并主线后 Web 全量：109 个文件 397 项通过；TypeScript 检查与生产构建通过。
- App 全量：51 个文件 169 项通过；TypeScript 与 ESLint 通过。
- 截图中的原始回答经过净化后不再包含 `error/critical/warning`、商品 UUID、`商品 ID` 或 `/app/...` 路径。

### 当前边界

- 本轮只净化 Agent 经营预警结果的用户可见文本；其他后台页面已有的技术字段仍按各自业务页面用途保留。

## v1.12.4 - 2026-12-27

### 交付主题

完成 P1-5 营销效果回流素材生成：按周聚合活动利润事实，输出继续投放、重做素材和下一轮测试建议，并把接受动作转成可追踪任务。

### 业务变化

- 营销决策页新增“素材复盘与下一轮”区块，复用当前利润日期范围展示建议、依据、花费、净收入、贡献利润、ROI、订单和数据质量。
- 贡献利润为正且 ROI 达到参考线时建议继续投放；贡献利润为负时建议重做素材；成本、归因或样本不完整时建议下一轮小预算测试，不按零值误判。
- 接受建议只创建 `marketing_creative_review` 工作项并跳转任务详情，不自动调用图片或视频 Provider，也不扣除积分。
- 同一工作区、同一周期的复盘使用稳定 `dedupe_key` 幂等更新；已接受建议不会被周期重跑覆盖，周期变化后未处理建议自动失效。
- 调度器新增每周一 04:00 的素材周复盘任务，仅处理 Standard / Professional 工作区；单工作区异常不会阻塞其他工作区。

### 技术与数据

- 复用 `MarketingDecisionRecommendation`、`WorkItem` 和营销利润事实，不新增数据库迁移。
- 新增 `GET /api/v1/marketing/creative-reviews`、`POST /api/v1/marketing/creative-reviews/run`、`POST /api/v1/marketing/creative-reviews/{id}/accept`。
- 新增前端素材复盘数据契约与面板，核心逻辑补充中文意图注释。
- 新增隔离验收脚本 `backend/scripts/seed_marketing_creative_review_e2e.py` 和 `backend/scripts/verify_marketing_creative_review_e2e.py`，覆盖三类建议、接受状态、工作项持久化和积分流水核验。
- 新增行为规格：`specs/marketing-creative-backflow/spec.md`。

### 验证结果

- 后端素材复盘与调度回归：`16 passed`
- 前端全量：`108 files / 395 tests passed`
- Web TypeScript：通过
- Web 生产构建：通过
- 真实页面验收：1440px 生成 3 条建议、接受亏损素材建议、进入新建任务详情；390px 无横向溢出
- 持久化核验：3 种建议类型、1 条已接受建议、对应工作项存在、素材复盘积分流水为 0
- 截图：`desktop-creative-review.png`、`desktop-creative-review-task.png`、`mobile-creative-review-panel.png`

### 已知边界

- 素材复盘只生成经营建议和待处理任务，不会自动重写脚本、调用媒体模型或发布广告。
- 当前仓库未安装 `eslint`，因此本阶段未能执行 `npm run lint`；已通过 TypeScript、构建、单测和真实页面验收覆盖主要风险。

### 下一步

继续 P1-6 自动化频率、时区和通知渠道配置，让用户可控制定时任务触发时间与结果送达方式。

## v1.12.3 - 2026-12-27

### 交付主题

新增 P1-4 统一任务中心，把 Agent、图片、视频、营销成片、批量任务、Listing、合规、发布和商品上架任务汇总到同一视图。

### 业务变化

- 新增 `/app/task-center` 任务中心，展示任务来源、状态、关联商品、失败原因、结果入口和更新时间。
- 支持按状态、来源和商品筛选；支持状态概览和分页。
- Agent 和批量失败任务可从任务中心安全重试；图片、视频、发布等计费或外部动作仍需回到原工作台确认，不能绕过报价。
- 商品 360 增加“查看全部任务”入口，按当前商品过滤任务中心。

### 技术与数据

- 新增 `task_center` 只读聚合服务，复用现有任务表，不新增数据库迁移。
- 所有来源按当前工作区过滤，单来源查询失败时返回 `partial_errors`，不伪装成空数据。
- 新增 `GET /api/v1/task-center` 和受控 `POST /api/v1/task-center/{source_type}/{source_id}/retry`。
- 前端新增任务中心页面、任务类型与状态标签；核心逻辑已补充中文意图注释。

### 验证结果

- 后端任务中心及关联回归：`31 passed`
- 前端全量：`107 files / 391 tests passed`
- Web TypeScript：通过
- Web 生产构建：通过
- 真实页面验收：1440px 任务中心、失败/来源筛选、390px 移动端无横向溢出
- 截图：`desktop-task-center.png`、`mobile-task-center.png`

### 已知边界

- 当前任务中心是只读聚合，不新增通用任务表；重试只开放 Agent 和批量任务。
- 图片、视频、发布等任务的重新提交仍需回到对应工作台并按积分报价确认。

### 下一步

继续 P1-5 营销效果回流到素材生成，再处理 P1-6 自动化频率、时区和通知渠道配置。

## v1.12.2 - 2026-12-27

### 交付主题

基于最新 `main` 重新构建并发布 Expo Web 手机版，确认官网二维码与“打开手机版”入口继续指向最新稳定生产地址。

### 业务变化

- Expo Web 手机版重新导出并发布到 `https://veyaship-agent.expo.app`，包含当前主线的登录、今日工作、商品经营与 Agent 能力。
- 官网二维码和“在手机上打开 Veya”继续使用稳定生产地址，不因每次 EAS 临时部署地址变化而失效。
- 官网 Android 内测包下载仍与 Expo Web 手机版保持独立入口。

### 技术与数据

- 使用 `EXPO_PUBLIC_API_URL=https://veyaship.com`、`EXPO_PUBLIC_PREVIEW_MODE=0`、`EXPO_PUBLIC_REQUIRE_REMOTE_API=1` 执行 Expo Web 生产导出。
- 导出目录为 `mobile/dist-web-production-20261227`，通过 `eas-cli deploy --prod --non-interactive` 创建并提升为生产部署。
- Expo 生产部署记录：`https://expo.dev/projects/85dd918e-3671-4472-be2b-dcdb951c3930/hosting/deployments`。

### 验证

- EAS 生产部署提升成功，Production URL：`https://veyaship-agent.expo.app`。
- `https://veyaship-agent.expo.app` 返回 `200`，页面标题为 `VeyaShip Agent`，入口 bundle 与本次导出哈希一致。
- 官网生产页面返回 `200`；线上 `DownloadAppDialog-l5JnXagg.js` 包含 `https://veyaship-agent.expo.app`、二维码标题“扫描打开 VeyaShip 手机版”和“在手机上打开 Veya”。
- GitHub Actions 生产部署与 CI 均成功；生产健康检查返回数据库 `connected`。

### 当前边界

- 二维码内容使用稳定生产域名，因此本次只更新 Expo Web 产物，不修改二维码 URL。
- Expo Web 原生推送、后台杀进程恢复和系统级相机/麦克风体验仍弱于原生 APK。

## v1.12.1 - 2026-12-27

### 交付主题

补齐移动端 P0 发布门禁的原生 Maestro 自动化矩阵，使登录、报价预留、余额阻断、停止重试、同一会话追问、通知深链、离线冷启动和账号自服务可以在统一命令下重复验收。

### 业务变化

- 固定测试数据新增一条等待用户补充信息的 Agent 任务；App 可从该任务进入真实追问输入框，验证文字补充、积分确认和同一会话继续创建任务。
- 回归流程覆盖运行中停止、积分释放和重新处理，不再把“查看完整记录”误当成追问入口。
- 通知流程改为真实点击版本公告、任务和今日计划通知，走 App 自身的深链解析与页面跳转。
- 系统通知权限已授予时直接验证“通知已开启”；未授予时仍执行主动开启和系统弹窗授权分支。
- 离线流程在飞行模式下杀进程冷启动，验证问候、今日计划、店铺与离线缓存提示恢复。
- 账号流程覆盖找回密码、修改密码、注销账号，并确认最终回到登录页。

### 技术与数据

- 扩展 `backend/scripts/seed_mobile_e2e.py`，写入 `Conversation`、`AgentTurn`、`AgentTurnInput`、`AgentTask` 和关联 `WorkItem` 的等待补充夹具；`followUpTurnId` 由脚本动态输出给 Maestro。
- 更新 `mobile/e2e/test-data.json` 和 `mobile/e2e/run-mobile-e2e.ps1`，新增 `FOLLOW_UP_TURN_ID` 环境变量，并修正 Maestro `test` 子命令参数顺序。
- 修正 7 条 Maestro 流程：软键盘收起、包含式正则、账号页滚动、通知真实点击、飞行模式枚举、修改密码二次确认与注销前滚动。
- 新增 `design-previews/2026-12-27-mobile-maestro-e2e/acceptance-result.json` 和 `验收记录.md`，保存完整原生矩阵结果与边界说明。

### 验证

- Maestro CLI：`2.14.0`。
- 后端隔离数据脚本、JSON 语法与 Python 编译检查通过。
- 后端 P0 契约：`6 passed`。
- App 纯逻辑：`5 files / 16 tests passed`。
- Android 15 模拟器 `emulator-5554`：7 条 Maestro 流程统一执行全部通过，最终输出 `Mobile E2E passed.`。
- 本轮修复了实际运行中发现的 runner 参数顺序、等待补充夹具、脚本断言和滚动定位问题；未放宽任何生产业务校验。

### 当前边界

- 完整矩阵中的系统通知授权条件分支因模拟器已授权而跳过；主动申请、拒绝状态和系统设置恢复由前序 `mobile-mcp` 记录覆盖。
- 本轮仍使用本地隔离 SQLite 测试后端与测试签名 APK，未替代生产远程 Push、物理 Android 多机型或 iOS 真机验收。

## v1.12.0 - 2026-12-27

### 交付主题

完成 P0 商品经营执行闭环：商品全链路进度与可恢复上架任务、今日工作“下一步最佳动作”中心，以及 AI 决策助手、营销 Agent、合规 Agent 的统一上下文交接。

### 业务变化

- 商品抓取或自有货源录入成功后自动生成唯一 `product_launch` 工作项，展示 8 个真实经营阶段、完成度、缺失项、下一步和积分预估。
- 商品 360 支持刷新恢复上架任务，任务详情展示阶段快照、缺失项、最近 Agent 任务和继续处理入口。
- 商品旅程修复站内上传图片的 `/api/v1/images/assets/...` 相对地址识别，避免上传图片后仍误报缺少静态商品图。
- 今日工作升级为“下一步最佳动作”中心，展示预计结果、风险提示和需要用户决定的内容；空工作区提供导入商品、验证一个想法、检查主图、分析最近活动四个起点。
- 新增 `/app/compliance-agent` 合规专业模式，复用同一 AgentPage 和合规体系，只开放合规、IP、政策和 Listing 相关工具，不输出法律结论、不自动修改或发布。
- 商品 360、完整 Agent 页面和全局侧边栏交接时保留商品、Listing、合规报告、素材和工作项 ID；不携带完整聊天记录或登录凭据。
- 后端按当前工作区重新读取并格式化商品、Listing、合规报告、素材和工作项，外部工作区或无效引用不会进入模型上下文。

### 技术与数据

- 新增 `product_journey` 只读聚合服务和 `product_launch` 任务服务，复用 `WorkItem`、`AgentTask`、`WorkItemEvent`，不新增数据库迁移。
- 商品上架任务使用商品行锁和活动任务查询保证幂等；快照排除易变时间字段，重复刷新不递增版本、不重复写事件。
- 新增 `agent_handoff_context` 服务，在 `AgentTaskExecutor` 注入可信任务上下文；Agent 成功、失败、部分完成和取消均回写商品任务。
- `AgentPageContext` 增加 `work_item_id`、`listing_id`、`compliance_report_id`、`asset_ids`，后端 Pydantic 限制长度和数量。
- `AgentOrchestrator` 增加 `COMPLIANCE_ALLOWED_TOOLS`；`agent_context` 增加合规角色与法律边界提示。
- 前端增加统一 `handoff.ts`、合规 Agent 路由、导航项和侧栏上下文能力；核心业务代码已补充中文意图注释。
- 新增行为规格：`specs/product-journey-actions/spec.md`、`specs/product-launch-recovery/spec.md`、`specs/today-best-action-center/spec.md`、`specs/unified-agent-handoff/spec.md`。

### 主要文件

- `backend/app/services/product_journey.py`
- `backend/app/services/product_launch_service.py`
- `backend/app/services/agent_handoff_context.py`
- `backend/app/routers/products.py`
- `backend/app/routers/mobile.py`
- `backend/app/routers/agent.py`
- `backend/app/services/agent_context.py`
- `backend/app/services/agent_task_executor.py`
- `backend/app/services/ai/agent_orchestrator.py`
- `frontend/src/pages/products/ProductDetailPage.tsx`
- `frontend/src/pages/agent-work/TodayPage.tsx`
- `frontend/src/pages/agent-work/WorkItemPage.tsx`
- `frontend/src/pages/agent/AgentPage.tsx`
- `frontend/src/lib/agent/handoff.ts`
- `frontend/src/lib/agent/sidecar.ts`
- `frontend/src/lib/agent/workspace.ts`
- `frontend/src/App.tsx`
- `frontend/src/lib/navigation.ts`
- `backend/tests/test_product_journey.py`
- `backend/tests/test_product_launch_task.py`
- `backend/tests/test_agent_unified_context.py`

### 验证结果

- 后端 P0 相关回归：`54 passed`
- 前端全量：`106 files / 389 tests passed`
- 后端关键测试：`13 passed`
- 前端关键测试：`6 files / 17 passed`
- Web TypeScript：通过
- Web 生产构建：通过
- `git diff --check`：通过
- 真实页面验收：独立 SQLite 后端 + 临时 Vite，完成商品 360、任务详情、今日空状态、最佳动作、合规 Agent、侧边栏上下文和 390px 移动端验收。
- 真实页面验收中商品页、任务页、交接页无横向溢出；Agent 外呼在验收中被主动拦截，不产生真实模型调用。

### 已知边界

- `npm run lint` 未执行：当前仓库前端缺少 `eslint` 可执行文件。
- 合规 Agent 只做风险初筛和整改建议，不替代法律意见，也不自动修改或发布。
- 商品详情页当前默认带入商品和工作项引用；真实素材 ID 由页面上报上下文或后端按商品图数量补充。

### 下一步

继续 P1 的统一任务中心与营销效果回流：把图片、视频、Listing、合规、批量任务和发布任务集中展示进度、失败原因、重试和结果，并把营销活动版本、投放数据和订单贡献利润接回素材生成。
## v1.11.1 - 2026-12-26

### 交付主题

补齐随身处境 Agent App 的生产 P0 闭环：提交前报价与积分预留、工作区业务时区、通知权限与深链、离线冷启动、账号自服务、任务停止重试和多模态追问，并交付可重复的移动端端到端测试脚本与固定测试数据。

### 业务变化

- App 在文字、语音、图片和链接提交前统一读取工作区报价；余额不足或套餐不支持时不创建任务，并用系统原生确认框展示预计消耗与可用积分。
- 任务创建前锁定积分，任务成功后转为真实扣费，失败、部分完成或取消时释放预留；同一工作区并发提交不会击穿余额。
- 今日计划、时间线、晨报、日结和通知统一使用工作区业务时区；旅行跨时区时设备当地时间不再改变“今天”。
- 登录后不再自动申请系统推送权限；通知设置页说明四类通知用途，用户主动点击后才申请，被拒绝时可跳转系统设置恢复。
- 通知深链支持 `/app/today`、`/app/tasks/:id`、`/app/releases/:version`、`/app/validations`、`/app/advertising`、`/app/compliance`，登录前点击仍会暂存并在登录后恢复。
- 新增 App 原生版本公告页，版本通知不再跳入风格不一致的外部页面。
- 离线冷启动可恢复 bootstrap、时间线、今日计划、通知摘要和最近工作区，首页显示缓存同步时间；没有昵称时使用中性称呼。
- 账号页新增修改密码、注销账号入口；登录页新增忘记密码；退出全部设备改为二次确认；正式包不再显示“预览版”。
- Agent 结果页在运行中可以停止，停止或失败后可以重新处理且沿用原会话与工作项；追问支持文字、语音和图片，普通成员只读。
- App 启动时读取最低支持版本，区分建议更新和强制更新；配置 OTA 更新地址、运行时版本和脱敏客户端事件上报。
- 模拟器验收后补充修复：离线横幅避开 Android 状态栏，离线缓存时间固定为中文 24 小时格式，离线状态不再显示绿色在线圆点。
- 推送权限正确区分 Android 13 首次未申请与用户明确拒绝；系统授权成功后即使推送令牌注册失败，也只影响远程推送注册，不再误报成权限失败。
- 同步合入主线统一执行报价与流式语音能力：Web 付费入口必须携带已确认报价，App 继续使用工作区实时报价与积分预留；任务、积分流水和后台对账页共享同一报价引用。
- 合并后补齐团队工作区与移动端接口测试夹具的套餐资格，确保账号级套餐、工作区套餐和零积分阻断均按当前工作区真实计算。

### 技术与数据

- 新增 `094_mobile_credit_reservations` 迁移，为 `workspace_credit_wallets` 与 `agent_tasks` 增加预留积分字段，并同步迁移 head、部署脚本和迁移测试。
- `agent_quote` 增加工作区报价；`workspace_billing` 增加预留、释放和消费能力；移动端、Web 和后台执行器共用同一计费服务。
- 合并主线 `092_execution_quotes`、`093_quote_settlement_links` 与当前 `094_mobile_credit_reservations`，形成 `091 → 092 → 093 → 094` 单一正式迁移链；Agent 任务同时保留 `execution_quote_id` 与 `reserved_credits`，扣费流水透传报价引用供后台核对未关联扣费。
- 移动端合并语音流式输入与 P0 报价确认：语音草稿先确认积分与文本，再创建带预留的 Agent 任务；取消、失败和部分完成会释放预留，Web 报价消费与移动端预留不会重复扣费。
- `093_quote_settlement_links` 增加历史表存在性与列存在性保护，避免被错误 stamp 到旧版本且缺少 `agent_tasks` 等表的数据库在升级时中断；旧 revision 快照测试同步记录工作区钱包的 `reserved_credits` 列。
- 新增 `workspace_time` 服务，统一解析和写入工作区业务时区；移动端时间线与每日计划忽略设备 `timezone` 查询参数。
- 新增一次性密码重置令牌和可选 Resend 邮件投递；密码变更后令牌自动失效，重置和改密会撤销旧会话与设备推送。
- App 离线缓存升级为 `veyaship.cache.v2`，增加账号/工作区作用域、会话级 bootstrap 缓存和离线状态存储。
- App 新增 `AppUpdateGate`、客户端遥测封装、推送权限服务、证书/重置/注销页面、原生版本公告页和结果页多模态闭包。
- 新增规格 `specs/mobile-production-p0/spec.md`、固定数据 `mobile/e2e/test-data.json`、7 条 Maestro 流程、隔离数据脚本 `backend/scripts/seed_mobile_e2e.py` 和统一执行脚本 `mobile/e2e/run-mobile-e2e.ps1`。
- 固定测试邮箱从保留域名 `.test` 调整为可被生产邮箱校验接受的 `example.com`；推送权限状态拆出纯函数并补充 Android 13 特例测试。

### 验证

- `python -m pytest tests/test_mobile_production_p0.py -q`：6 passed。
- 移动端、Agent、鉴权、生命周期、计费、每日计划、通知和投放状态相关后端组合回归：124 passed。
- 迁移 head 与 revision 长度测试通过；完整迁移链检查通过。
- App：`npm run typecheck`、`npm run lint`、`npm test -- --run`（40 files / 131 tests）全部通过。
- Expo Web 导出成功；`mobile/e2e/run-mobile-e2e.ps1 -SkipNative` 通过数据初始化、后端契约与 App 纯逻辑检查。
- 内置浏览器检查账号页、找回密码页、修改密码页、注销账号页、Agent 结果页、版本公告页和通知设置页；390 宽度下无横向溢出，底部操作区不遮挡正文，触控区域保持 44px 以上。
- Android 15 模拟器真机链路（`mobile-mcp 1.0.24` + `emulator-5554`）：完成真实登录、Agent 报价确认、积分预占、停止释放、重试、零积分阻断、找回密码、飞行模式冷启动、推送主动授权/拒绝状态、版本与任务深链、修改密码与注销页面检查；证据保存于 `design-previews/2026-12-26-mobile-p0-emulator/`。
- 模拟器交叉核对 SQLite：首次确认后任务 `pending/cost=1/reserved=1`、钱包 `reserved=1`；停止后任务 `cancelled/reserved=0`、钱包 `reserved=0`；重试后新增第二条任务并再次预占；零积分账号任务数保持 `0`；重置密码旧密码 `401`、新密码 `200`。
- 合并后后端分批回归：工作区计费与语音流 67 项、Agent 与工作区隔离 62 项、营销活动与投放 11 项通过；最终合并基线的对账与移动端组合 53 项通过。
- 合并后 App：`npm run typecheck`、`npm run lint`、`npm test -- --run`（51 files / 168 tests）全部通过。
- 合并后 Web：`npm test -- --run`（103 files / 381 tests）、两套 TypeScript 检查、Vite 生产构建与首屏预算检查全部通过；落地页首屏 `249 KB gzip`，工作台首屏 `209 KB gzip`。
- 后端全量首跑 `1365 passed, 4 skipped`，定位 3 个兼容问题；修复后迁移漂移、旧 revision 快照与公共图片发布三个测试文件共 16 项全部通过。
- 原生 Maestro 自动化矩阵尚未在本机执行，仍保留为真机/模拟器发布门禁。

### 当前边界

- Android 15 模拟器已验证核心 P0 链路；完整 Maestro 矩阵、物理 Android 多机型、iOS 与真实远程 Push 送达仍需发布阶段验收。
- 找回密码生产邮件需要配置 `RESEND_API_KEY` 和已验证发件域名。
- iOS Apple Developer、APNs、TestFlight、App Store 隐私信息和 EAS submit 凭据仍需外部配置。
- 崩溃平台生产 DSN、真实设备云和华为 EMUI 专项验证仍属于发布阶段外部验收。

## v1.11.0 - 2026-12-25

### 交付主题

Expo Web 手机版生产发布、官网二维码与手机版入口切换、第一方 CORS 域名放行。

### 业务变化

- Expo Web 手机版已发布到 EAS Hosting 稳定生产地址 `https://veyaship-agent.expo.app`，与 Web 共用同一账号、工作区和店铺权限。
- 官网顶栏、落地页和教程入口由“下载 App”统一调整为“手机版 / 打开手机版”；下载弹层二维码改为编码 Expo Web 绑定地址。
- 弹层主按钮改为“在手机上打开 Veya”；原 Android 内测包 `1.0.0 (19)` 保留为弹层内的二级下载链接，照顾需要本地安装的用户。
- 后端 CORS 白名单始终包含 `https://veyaship.com`、`https://www.veyaship.com` 与 `https://veyaship-agent.expo.app`，即使生产环境变量覆盖列表也不会误拦截手机版登录与接口请求。
- 同步修正 Web 视觉一致性契约测试，接受 Metro 基础文件名资源解析，避免 `@3x` 显式路径再次破坏 Expo Web。

### 技术与数据

- `frontend/src/lib/mobileDownload.ts` 新增 `DEFAULT_MOBILE_APP_WEB_URL`、`MOBILE_APP_WEB_URL`、`MOBILE_APP_WEB_LABEL` 与 HTTPS 校验；`.env.production` 和 `.env.example` 增加 `VITE_MOBILE_APP_WEB_URL`。
- `DownloadAppDialog.tsx` 的 `QRCodeSVG` 与主按钮改用 `MOBILE_APP_WEB_URL`，APK 下载使用 `MOBILE_APP_DOWNLOAD_URL`；`header.tsx`、`LandingPage.tsx`、`TutorialPage.tsx` 同步手机版文案。
- `backend/app/core/config.py` 抽出 `TRUSTED_FIRST_PARTY_CORS_ORIGINS` 与 `DEFAULT_BACKEND_CORS_ORIGINS`，在 CORS 环境变量解析后幂等补齐第一方域名。
- 新增 `backend/tests/test_cors_origins.py`，扩展 `mobileDownload.test.ts`、`brandCopy.test.ts`，更新 `visualConsistency.test.ts`。
- Expo Web 构建命令固定连接生产 API：`EXPO_PUBLIC_API_URL=https://veyaship.com`、`EXPO_PUBLIC_PREVIEW_MODE=0`、`EXPO_PUBLIC_REQUIRE_REMOTE_API=1`，导出后通过 `eas deploy --prod` 发布。

### 验证

- 移动端 rebase 后全量：`47 files / 155 tests passed`，`typecheck`、`lint` 通过。
- 后端 CORS 与安全专项：`12 passed`。
- Web 全量测试：`98 files / 366 tests passed`；`npm run typecheck`、`npm run build` 通过。
- Expo Web 生产导出成功；EAS Hosting 生产部署完成，`https://veyaship-agent.expo.app` 返回 `200 OK`，页面标题为 `VeyaShip Agent`。
- GitHub Actions `Deploy to Production`（run `51745263753`）与 `CI`（run `51745263790`）均已完成并成功。
- 生产跨域验证：`OPTIONS https://veyaship.com/api/v1/auth/login` 携带 `Origin: https://veyaship-agent.expo.app` 返回 `200 OK` 与 `access-control-allow-origin: https://veyaship-agent.expo.app`。
- 线上静态资源验证：`DownloadAppDialog-JFGoHzE7.js` 同时包含 `https://veyaship-agent.expo.app`、二维码标题“扫描打开 VeyaShip 手机版”、主按钮“在手机上打开 Veya”以及 Android 内测包下载地址。
- 说明：Web 项目 `npm run lint` 依赖的 `eslint` 未安装在当前工作区，无法本地执行；已由 `typecheck`、全量测试、生产构建覆盖验证。

### 当前边界

- 二维码现在打开 Expo Web 手机版，不再直接触发 APK 安装；Android 安装包仍可在弹层中单独下载。
- Expo Web 的原生推送、后台杀进程恢复和系统级相机/麦克风体验仍弱于原生 App；需要原生能力时继续使用 Android 安装包。
- 后端 CORS 已随 `1ec5aff` 生产部署生效，并完成跨域预检与线上资源验证。

## v1.10.2 - 2026-12-25

### 交付主题

独立模拟器 Preview APK 二次视觉复验，以及首页缩略图、剩余中文日期展示的生产体验修复。

### 业务变化

- 首页“新品 Listing 已准备”的预览缩略图在原生 APK 中正常显示耳机、水瓶和绿植，不再出现空白圆角方框；带缩略图的行优先完整显示摘要，避免被截成“· 1…”，相对时间仍保留在无障碍标签中。
- 合规报告列表、合规详情、出海验证详情与离线缓存提示统一显示确定性中文时间，例如“12月19日 10:10”，不再回落为 `12/19, 10:10 AM`。
- 在独立只读 Android 15 模拟器上使用 `mobile-mcp` 复验首页、今日计划、任务详情、全部功能六分组、素材库、营销活动、通知、店铺、账号、合规、出海验证、投放状态与评价候选订单页面；确认入口完整、中文时间一致、无文字重叠。

### 技术与数据

- 新增 `features/commerce/preview-thumbnail-data.ts`，把 Preview 专用三张缩略图转为内嵌 data URI；`QuietTaskRow.tsx` 增加 `thumbnailSource`，优先匹配预览资源，再兼容生产绝对 URL 与 API 同源相对路径。
- `features/activity/task-row-copy.ts` 增加可选 `includeRelativeTime` 参数；`QuietTaskRow` 可见文本使用紧凑摘要，无障碍标签保留完整时间。
- `app/compliance.tsx`、`app/compliance/[reportId].tsx`、`app/validation/[experimentId].tsx`、`components/OfflineReadNotice.tsx` 改用 `dateTimeText`，不再调用依赖设备 locale 的日期格式化。
- 新增 `quiet-task-row-contract.test.ts`、`locale-format-contract.test.ts`，扩展 `task-row-copy.test.ts` 回归覆盖面。
- 无后端、数据库或 Web 改动；不影响现有 Web 平台功能。

### 验证

- 移动端全量覆盖率：`45 files / 148 tests passed`；语句 88.47%、分支 78.16%、函数 91.86%、行 90.86%。
- 移动端 `npm run typecheck`、`npm run lint`、`git diff --check` 通过。
- 当前工作区 Preview APK 重打包并使用 `apksigner verify` 通过 v2/v3 签名校验；在 `emulator-5556` 安装启动后完成真实页面与截图复验，证据保存于 `design-previews/2026-12-25-mobile-e2e-visual-recheck/`。
- 后端本轮未改动，全量回归沿用前序结果：`1345 passed, 4 skipped`。

### 当前边界

- 本轮为 Preview 数据构建下的真机视觉与交互复验，未重复连接生产账号、外部平台 API、真实推送或对象存储；相关链路沿用前序版本验证结果。
- 本轮未重复验证原生麦克风采集与真实豆包 ASR 音频帧，环境限制见 `v1.10.0`。
- 为避免干扰另一会话，本轮使用独立 `emulator-5556` 只读实例；未修改或回退另一会话的工作区与安装包。

## v1.10.1 - 2026-12-25

### 交付主题

模拟器端到端走查后的移动端体验修复：任务中文时间格式、无障碍朗读文案、长语音转写草稿多行展示和全部功能分组回归护栏。

### 业务变化

- 任务详情的截止时间改为确定性中文格式（如 `12月25日 13:42`），不再依赖设备 locale 的 `Intl` 数据；失败时间统一为 `HH:mm`。
- 首页/计划中的普通任务行无障碍标签与可见文本复用同一份清洗后的描述，去掉摘要末尾标点，消除“回复草稿已写好。，4 小时前”这类重复标点朗读。
- 语音转写草稿确认时，输入框自动增高为多行（42–108px），长语音指令开头不再被单行横向滚动截断；取消、重录或发送后恢复单行高度。
- 全部功能分组增加回归测试，锁定商品、客户、订单、出海验证与投放、合规与风险、计划与设置六个分组及合规入口，避免后续构建缺失入口。

### 技术与数据

- `features/time/relative.ts` 新增 `dateTimeText`；`app/task/[workItemId].tsx` 替换 `toLocaleString/toLocaleTimeString` 的截止和失败时间展示。
- 新增 `features/activity/task-row-copy.ts`，`QuietTaskRow` 统一生成可见文本和无障碍标签。
- `Composer.tsx` 在 `voiceTranscript` 状态启用 `multiline`、`onContentSizeChange` 和高度夹取；保留文字输入单行发送行为。
- 新增 `relative.test.ts`、`task-row-copy.test.ts`，扩展 `catalog.test.ts` 与 `voice-composer-contract.test.ts`。
- 无后端和数据库改动。

### 验证

- 专项测试：`4 files / 16 tests passed`。
- 移动端全量覆盖率：`43 files / 145 tests passed`；语句 88.47%、分支 78.16%、函数 91.86%、行 90.86%。
- 移动端 `npm run typecheck`、`npm run lint`、`git diff --check` 通过。
- 后端全量回归沿用本版本前一次结果：`1345 passed, 4 skipped`（本轮未改后端）。
- 验收证据保存在 `design-previews/2026-12-25-mobile-e2e-functional/`。

### 当前边界

- 本轮修复基于真实模拟器走查结论和单测回归；由于另一个会话同时占用同一模拟器，修复后的 APK 尚未做二次真机视觉复核。
- 当前安装的其它构建中“全部功能”未展示出海验证/投放/合规分组，本工作区目录模型和回归测试已包含这些分组，需要用本工作区重新构建后确认入口可见。
- 生产测试账号会话在当前只读模拟器曾回退登录页，可能由 token 过期、其它会话登出或并发测试导致，仍需独立账号验证 refresh 流程。

## v1.10.0 - 2026-12-24

### 交付主题

App 主对话语音输入第二阶段：流式转写、临时字幕、松手快速定稿与第一阶段批处理自动兜底。

### 业务变化

- 按住说话时，原生 App 边说边显示临时字幕；松手后快速替换为最终文本，继续进入可编辑草稿确认，不自动创建 Agent Turn。
- 流式票据、WebSocket 连接、Provider 连接或定稿失败时，自动把同时录制的本地 WAV 交给第一阶段 `/audio/transcriptions`，卖家不需要重新说话。
- 无清晰人声、音频格式无效、超过 60 秒等终态错误不重复上传，直接展示与第一阶段一致的提示。
- 上滑取消、主动取消、切后台、切工作区或页面卸载会关闭流式连接、停止音频采集并清理临时录音，不创建 `AudioAsset` 或任务。
- 最终定稿的音频写入现有 `AudioAsset`，审计继续保存 ASR 原始转写和卖家确认文本，不改变 `AgentTurnInput` 与后续 Agent 链路。

### 技术与数据

- 新增移动端流式 BFF：`POST /api/mobile/v1/workspaces/{workspace_id}/audio/stream-tickets` 签发 60 秒 `voice_stream` 作用域临时票据；`/ws/mobile/v1/workspaces/{workspace_id}/audio/stream` 使用 `Sec-WebSocket-Protocol` 携带票据，不把长期 access token 放进 URL。
- 新增 `speech_stream_provider.py`：按火山引擎大模型流式 ASR 二进制协议实现 `bigmodel_async` 适配，使用 gzip payload、header/message type/sequence 解析，并支持热词 `corpus.context`。
- 新增 `speech_streaming.py`：累计 PCM16 单声道 16kHz 音频，限制 60 秒/大小上限，按 250ms 节流推送带 revision 的临时文本，定稿封装 WAV 写入私有对象存储并创建 `AudioAsset`。
- 新增 `routers/mobile_voice_stream.py` 路由与 `schemas/mobile_voice_stream.py` 响应模型，接入现有工作区角色鉴权、限流、热词上下文和 Nginx 现有 `/ws/` 代理。
- 新增配置：`MOBILE_VOICE_STREAMING_ENABLED`、`DOUBAO_STREAM_ASR_*`、`VOICE_STREAM_TICKET_TTL_SECONDS`、`VOICE_STREAM_IDLE_TIMEOUT_SECONDS`、`VOICE_STREAM_FINAL_TIMEOUT_SECONDS`、`VOICE_STREAM_CHUNK_MS`；流式票据每分钟 12 次、每日 240 次限流；`requirements.txt` 显式声明 `websockets`。
- 移动端新增 `voice-stream-client.ts`，负责 subprotocol 建连、二进制音频帧发送、revision 去重、定稿等待、取消、超时和错误归一化。
- 移动端新增 `voice-stream-recorder.ts`：原生使用 SDK 58 已内置的 `expo-audio` `useAudioStream` 输出 int16 PCM，同时 `startFileRecordingAsync` 写 WAV 兜底；Web 预览使用 Web Audio `ScriptProcessor` 输出同格式 PCM，便于真实浏览器验收。
- `Composer.tsx` 增加流式临时字幕条、流式录音分支与批处理静默回退；`app/index.tsx` 复用 `VoiceTranscriptDraft`，仍由用户确认后创建 Agent Turn；`api/client.ts` 增加票据请求与 WebSocket URL 解析。
- 修复 Android 首次麦克风授权/权限请求期间 `AppState` 短暂离开 `active` 导致录音会话被误取消的问题：权限请求期间豁免后台清理，权限返回后再次校验 `AppState.currentState`。
- 无数据库迁移；复用 `AudioAsset` 与现有 `/audio/transcriptions` 兜底接口。

### 验证

- 后端流式专项：`14 passed`（流式协议、票据、取消、超时、错误映射、存储失败与落库）。
- 后端逻辑层覆盖率：`speech_stream_provider.py` 87%、`speech_streaming.py` 80%，合计 83%。
- 后端全量：`1345 passed, 4 skipped`。
- 移动端全量覆盖率：`41 files / 140 tests passed`；语句 88.47%、分支 78.16%、函数 91.86%、行 90.86%；`voice-stream-client.ts` 语句覆盖率 81.42%。
- 移动端 `npm run typecheck`、`npm run lint`、`git diff --check` 通过。
- 真实页面验收（Expo Web + 无头 Chrome + 假麦克风 + 本地流式 WebSocket 测试服务）：14 项检查全部通过；流式 trace 收到 6 个二进制音频帧、24576 bytes PCM、partial 与 final 均送达；关闭流式服务后自动调用批处理接口并显示兜底草稿；编辑后发送请求为 `input_type=voice`、编辑文本和原音频素材 ID。
- 验收截图、WebSocket trace 和结果保存在 `design-previews/2026-12-24-mobile-voice-stream-phase2/`；可重复脚本为 `mobile/scripts/verify-voice-stream-phase2.mjs`、`mobile/scripts/voice-stream-test-server.py`。
- Android 15 模拟器真机链路（`mobile-mcp 1.0.24` + `emulator-5554`）：通过 mobile-mcp 完成登录、进入语音模式、长按说话；票据请求携带 Bearer Token，WebSocket 使用 `veyaship.voice.v1 + ticket.device-stream-ticket` subprotocol，服务端收到 `audio.end` 并下发 `transcript.final`，App 展示“语音已转写，可修改后发送”和最终文本，截图保存在 `device-mobile-mcp-draft.png`，trace 保存在 `device-server-log.json`。
- 真机模拟验证发现并修复权限弹窗引发的 AppState 误取消问题；复测中已授权场景可完成 ticket → WebSocket → final → 草稿。当前无头模拟器音频 HAL 报 `pcm_readi failed: cannot read/write stream data: I/O error`，导致 `binaryFrames=0`，原生 PCM 帧内容与真实 ASR 转写仍需在带麦克风的真机或有音频输入的模拟器复验。

### 当前边界

- 本机未调用真实豆包流式账号；生产需配置 `DOUBAO_STREAM_ASR_API_KEY`（或旧版 `DOUBAO_STREAM_ASR_APP_KEY + ACCESS_KEY`）及对应流式 `resource_id`。未配置或资源不可用时票据返回 `ASR_STREAM_NOT_CONFIGURED`，App 自动走第一阶段批处理。
- 原生 `AudioStream` 的无头模拟器音频帧投递受音频 HAL I/O error 限制，尚未以真实 PCM 内容完成验证；需在真机或有可用音频输入的模拟器上复验原生采集与批处理兜底。Web 预览端已用假麦克风完成端到端验证。
- 本轮未接入 TTS、连续语音对话、随时打断或端侧识别；未执行 `git commit`、`git push` 和生产部署。

## v1.9.12 - 2026-12-24

### 交付主题

App 主对话语音输入第一阶段生产加固：录音状态机、转写草稿确认、结构化错误与限流防护、动态业务热词和真实页面验收。

### 业务变化

- 卖家松手后先看到可编辑的转写草稿，不再自动创建 Agent 任务；可取消、重新录制，或修改文字后手动发送。
- 按住说话会展示准备、录音计时和停止状态；上滑 48px 或主动取消会丢弃本次录音，60 秒自动停止，录音或转写期间切到后台、切工作区或离开页面会中止任务并恢复音频模式。
- 转写失败按原因给出明确中文提示：未检测到人声、录音格式无效、语音过长或过大、服务未配置、服务暂时不可用、请求过于频繁、超时或取消。
- 只有网络抖动、超时或明确的临时服务故障才自动重试一次，并沿用同一个幂等键；静音、格式错误、配置错误和限流不会重复上传同一段录音。
- 转写确认后发送的 Agent Turn 使用卖家修改后的文本，同时保留原音频素材 ID；服务端审计记录同时保存 ASR 原始转写和卖家确认文本。
- 语音识别热词会注入当前工作区店铺名、近期商品名、SKU、平台授权账号名和当前活动标题，并过滤邮箱、电话和 URL。
- 语音入口增加每分钟 6 次、每日 60 次的服务端限流，以及 60 秒、10MB 上传边界；旧客户端的上传协议保持兼容。

### 技术与数据

- 移动端新增纯录音状态机 `voice-capture-state.ts` 和转写草稿模型 `voice-transcript.ts`，拒绝准备期间早松手后迟到的录音启动事件，避免偷偷录音和重复提交。
- `Composer.tsx` 接入状态机、取消手势、自动停止、后台清理与转写确认条；`app/index.tsx` 将转写和确认发送拆开，提交失败时保留转写稿和音频素材 ID。
- `api/client.ts` 增加 45 秒转写超时、`AbortController` 取消、结构化错误码解析和 `retryable` 字段；`upload-retry.ts` 优先遵循服务端可重试分类。
- 后端 `speech_transcription.py` 新增稳定错误码、HTTP 状态映射、总超时预算和豆包 Provider 进程内熔断器；豆包不可用时降级到 Qwen3-ASR-Flash。
- 新增 `speech_context.py` 构建最多 32 个去重动态热词；语音接口注入可选活动上下文，并校验文件签名、大小、时长和限流。
- `RateLimit` 增加可选结构化错误码参数，语音接口返回 `429 + code=RATE_LIMITED`，不改变其他接口原有字符串错误格式。
- 复用现有 `AudioAsset` 与 `AgentTurnInput` 的 `transcript`、`text_content` 字段，不新增数据库迁移。
- 修复 Web 预览中 `voiceSubmitError` 空字符串被当作裸文本节点导致的运行时报错，以及 Expo Web 无法解析显式 `@3x` 资源路径的问题。

### 验证

- 后端语音专项：`tests/test_speech_transcription.py`、`tests/test_speech_context.py` 共 `40 passed`；移动语音接口专项 `7 passed`；合计 `47 passed`。
- 后端逻辑层覆盖率：`speech_transcription.py` 92%、`speech_context.py` 98%，合计 93%。
- 后端全量：`1331 passed, 4 skipped`。
- 移动端全量覆盖率：`40 files / 136 tests passed`；语句 92.06%、分支 85.89%、函数 96.87%、行 94.59%。
- 移动端 `npm run typecheck`、`npm run lint` 通过；`git diff --check` 通过。
- 真实页面验收（Expo Web + CDP 无头 Chrome + 假麦克风）：按住录音、松手转写、草稿不自动创建 Turn、编辑文本、确认发送共 16 项检查全部通过，控制台零错误。
- 验收请求体确认：转写请求包含 `file`、`duration_ms`、Bearer Token 和 `Idempotency-Key`；Agent Turn 请求包含 `input_type=voice`、编辑后的 `text` 和原始 `audio_asset_id`。
- 验收截图与结果保存在 `design-previews/2026-12-19-mobile-voice-phase1/`，可重复执行脚本为 `mobile/scripts/verify-voice-phase1.mjs`。

### 当前边界

- 本轮不接入实时流式 ASR、WebSocket、TTS、连续语音对话或端侧语音识别模型。
- 豆包熔断器当前为单进程内存实现，多 worker 部署时各 worker 独立计数；如需全局共享可后续迁移到 Redis。
- 真实豆包和 Qwen 外部调用未在本机执行，页面验收使用受控 mock 响应；上线前仍需配置真实密钥并做一次供应商冒烟验证。
- 真机 iOS/Android 麦克风权限与音频格式转换未在本机执行，Web 端已使用假麦克风完成端到端交互验证。
- 本轮未执行 `git commit`、`git push` 和生产部署。

## v1.9.11 - 2026-12-19

### 交付主题

修复公开验证页中英文混排、长标题拥挤和文字行距不足的问题，并兼容已经保存的旧版混排文案。

### 业务变化

- 英语、德语、法语和西班牙语验证页不再把未翻译的中文商品名直接拼进标题和说明。
- 目标语言无法自然容纳中文商品名时，默认使用目标语言的新产品通用文案，保证整页语言一致。
- 中文和日文页面继续展示真实商品名；目标语言能容纳商品名时也继续使用真实名称。
- 已经发布或保存的旧版中英混排页面无需重新发布，公网页与工作台预览会立即按展示层兼容逻辑显示干净文案。
- 工作台编辑草稿时会读取兼容后的文案，卖家再次保存或点击“恢复建议文案”即可把新文案持久化。
- 公网页标题按语言调整层级：拉丁标题最高 `42px / 1.14` 行高，中日韩长标题最高 `38px / 1.34` 行高，避免长名称贴合或重叠。
- 公网页正文改为桌面 `16px / 28.8px`、移动端 `15px / 28px`，并允许长词与长商品名安全换行。

### 技术与数据

- `validationWorkspace` 新增中文检测、默认多语言通用文案和 `resolveLandingDisplayCopy` 旧页面展示兼容函数。
- `buildDefaultLandingPagePayload` 根据目标语言判断商品名是否可嵌入，避免新生成的验证页继续出现中英混排。
- `PublicValidationPage` 与 `MarketValidationPage` 统一使用展示兼容函数；主标题、描述、产品摘要及无主图标题同步调整排版。
- 无后端、数据库迁移或接口协议变更；旧数据不会被强制重写。

### 验证

- 相关专项：`2 files / 20 tests passed`。
- Web 全量：`98 files / 362 tests passed`。
- Web TypeScript 类型检查、Vite 生产构建与首屏资源门禁通过；工作台初始资源保持 `206 KB gzip`。
- 真实浏览器旧版英语页面：中文商品名不再出现在标题和说明中，标题实际 `42px / 47.88px`，正文 `16px / 28.8px`。
- 真实浏览器 390px 移动端：标题 `30px / 34.8px`，正文 `15px / 28px`，无横向溢出。
- 真实浏览器中文长标题：`38px / 50.92px`，三行排版无重叠。
- 验收截图保存在 `design-previews/2026-12-19-validation-copy-typography/`。
- `git diff --check`：通过。

### 当前边界

- 本轮修复 Web 公网页和工作台预览；其他直接读取数据库原始文案的外部消费者仍需在后续统一使用同一多语言规则。
- 本轮仅修改 Web 验证页文案生成、展示兼容、排版与测试，不涉及后端、数据库或 Nginx 配置。
- 生产发布由 GitHub Actions 的 `Deploy to Production` 工作流完成。

## v1.9.10 - 2026-12-19

### 交付主题

补齐验证页发布、下架的全局 Toast 反馈，在请求失败后回读真实状态，并阻止草稿链接被误点。

### 业务变化

- 点击“发布验证页”或“下架验证页”后，无论用户滚动到页面哪里，都能在视口右上方看到即时结果提示。
- 发布成功 Toast 提供“复制公开链接”动作，并提示浏览、点击和留资会自动进入证据回收。
- 发布失败 Toast 显示卖家可读原因；网络连接失败、30 秒超时、429 和 5xx 不再显示模糊的通用失败文案。
- 发布请求异常结束后仍会重新读取实验详情；如果服务端已经成功写入但响应超时或返回 5xx，界面会自动纠正为已发布，不再停留在假草稿状态。
- 验证页处于草稿时不再展示可点击公开链接，改为“发布后可访问”；只有服务端确认 `published` 后才开放外链。
- 页面顶部原有错误条和成功条继续保留，方便用户回看；Toast 负责当前位置的即时反馈。

### 技术与数据

- 新增全局 `toastStore` 与基于 `@radix-ui/react-toast` 的 `Toaster`，支持 default、success、error 三种状态、自动关闭、手动关闭、同业务 key 替换和最多三条并发提示。
- `App` 根部挂载全局 `Toaster`；提示区域带 `aria-live` 语义，关闭按钮保持 44px 触控热区。
- `MarketValidationPage` 发布 Mutation 新增 `onSettled` 状态回读，在错误分支继续以服务端详情作为最终事实，并在 reconcile 后替换错误 Toast。
- `toErrorMessage` 增加超时、网络错误、5xx、429、403、404 的中文可行动文案映射，仍保留后端中文字符串详情优先级。
- 新增验证工作台 Toast 契约测试、Toast 状态测试和错误映射测试。
- 无后端、数据库迁移或接口协议变更。

### 验证

- Web 全量：`98 files / 359 tests passed`。
- Web TypeScript 类型检查、Vite 生产构建和首屏资源门禁通过；工作台初始资源 `206 KB gzip`，仍在上限 `220 KB` 内。
- 真实浏览器正常发布：Toast 在滚动后的视口内可见，公开链接变为可点击，复制动作把完整 URL 写入剪贴板。
- 真实浏览器接口 500：Toast 显示“服务暂时不可用，请稍后重试”，按钮保持“发布验证页”，草稿不提供可点击外链。
- 真实浏览器响应失败但服务端已写入：回读后自动切换为“验证页已发布”，按钮切换为“下架验证页”，错误 Toast 被成功 Toast 替换。
- 验收截图保存在 `design-previews/2026-12-19-validation-publish-toast/`。
- `git diff --check`：通过。

### 当前边界

- 本轮修复前端反馈与状态一致性；若生产后端持续返回真实 5xx，用户会看到明确错误并保留可重试按钮，但上游 500 根因仍需结合服务端日志继续定位。
- 本轮仅修改 Web 前端交互、错误映射和契约测试，不涉及后端、数据库或 Nginx 配置。
- 生产发布由 GitHub Actions 的 `Deploy to Production` 工作流完成。

## v1.9.9 - 2026-12-19

### 交付主题

缩小 GitHub Actions 的生产部署传输包，修复上传整仓时超过 5 分钟导致的发布超时。

### 业务变化

- 生产发布不再向应用服务器传输移动端字体、历史设计截图、预览文件、文档和规格目录。
- Web 与后端部署内容保持完整，GitHub Actions 的 CI 仍继续覆盖移动端代码与构建检查。
- 上传部署包的步骤超时从 5 分钟调整为 10 分钟，降低跨境网络抖动导致的偶发发布失败。

### 技术与数据

- `.github/workflows/deploy.yml` 在生成 `deploy-artifact.tgz` 时排除 `mobile`、`design-previews`、`previews`、`docs` 与 `specs`。
- 仅裁剪服务器部署传输内容，不改变 `/opt/veyaship` 运行路径、数据库迁移、环境变量或前端构建流程。
- 本地等价压缩包从需要携带 21MB 移动字体与大量位图文档，缩减到约 10.4MB。

### 验证

- 失败运行 `50500102227` 的失败步骤确认是 `Upload deployment archive` 在 5 分钟后超时，服务器 SSH 部署脚本尚未执行。
- 使用与工作流相同排除规则生成压缩包：约 `10.4MB`，压缩命令成功。
- 新提交推送后通过 GitHub Actions 再次验证生产部署。

### 当前边界

- 本改动只提升发布传输可靠性，不改变任何线上业务功能。
- 历史设计截图仍保留在 Git 仓库中，只是不随每次生产部署传输到应用服务器。

## v1.9.8 - 2026-12-19

### 交付主题

修复商品图生视频双栏布局被等高拉伸后，预览区上下出现黑色与灰色两种背景的问题。

### 业务变化

- 商品图生视频的左侧预览卡按实际内容高度结束，不再被右侧较长的生成参数卡强行拉高。
- 预览画布下方直接延续页面深色画布，不再出现一整块与预览区不一致的灰色空白背景。
- 左右双栏仍从顶部对齐，右侧生成参数保持完整高度，不影响表单输入与滚动。

### 技术与数据

- `VideosPage` 主双栏网格增加 `items-start`，关闭 CSS Grid 默认的纵向等高拉伸。
- 新增视觉一致性契约测试，约束双栏顶部对齐与预览画布深色背景。
- 无后端、数据库、接口或业务流程变更。

### 验证

- `npm test -- --run src/lib/theme/visualConsistency.test.ts`：`9 passed`。
- Web 全量：`97 files / 354 tests passed`。
- Web TypeScript 类型检查、Vite 生产构建与首屏资源门禁通过；工作台初始资源保持 `201 KB gzip`。
- 真实浏览器 1440px：预览卡底部与预览画布底部仅相差 `1px` 边框，右侧参数栏继续独立延伸，控制台无渲染错误。
- 验收截图保存在 `design-previews/2026-12-19-video-preview-background/`。
- `git diff --check`：通过。

### 当前边界

- 本轮仅调整 Web 商品图生视频页面布局与对应契约测试，不涉及历史视频数据处理。

## v1.9.7 - 2026-12-19

### 交付主题

修复视频工作台“营销成片 / 专业分镜 / 商品图生视频”模式切换栏出现滚动条、选中背景不清晰的问题。

### 业务变化

- 视频工作台的三项模式切换改为自适应分段控件，桌面端保持紧凑宽度，移动端三等分铺满可用宽度。
- 移除横向滚动容器，切换栏不再出现横向或纵向滚动条。
- 选中项使用随主题变化的抬升背景和正文色，与未选中的弱化文字形成清晰层级。
- 三个模式都保留 44px 最小触控高度，在 320px、390px 与桌面宽度下均不产生溢出。

### 技术与数据

- `TabsList` 改为 `grid-cols-3 + h-auto + overflow-visible`，消除 36px 固定容器被 44px 子按钮撑出滚动区域的问题。
- 选中态背景改用 `color-mix` 混合 `--factory-ink` 与 `--factory-panel`，同步适配石墨、纯白和海港青主题。
- 新增视觉一致性契约测试，防止视频工作台切回横向滚动容器或页面底色选中态。
- 无后端、数据库迁移或接口变更。

### 验证

- `npm test -- --run src/lib/theme/visualConsistency.test.ts`：`8 passed`。
- Web 全量：`97 files / 353 tests passed`。
- Web TypeScript 类型检查、Vite 生产构建与首屏资源门禁通过；工作台初始资源保持 `201 KB gzip`。
- 真实浏览器 1440px、390px 与 320px：`scrollWidth = clientWidth`、`scrollHeight = clientHeight`，无切换栏滚动区域。
- 石墨与纯白主题选中背景、文字对比和圆角均正确，页面控制台错误数为 `0`。
- 验收截图保存在 `design-previews/2026-12-19-video-tabs-fix/`。
- `git diff --check`：通过。

### 当前边界

- 本轮仅修改 Web 视频工作台切换栏视觉与前端回归测试，不涉及后端、数据库或 Nginx 配置。
- 生产发布由 GitHub Actions 的 `Deploy to Production` 工作流完成。

## v1.9.6 - 2026-12-19

### 交付主题

补齐 12 月 19 日下午至晚间的版本公告，并修复同一天连续发布时只通知最后一个版本的问题。

### 业务变化

- 补发三条卖家可读更新公告：v1.4.24 工作台与 Agent 视觉统一、v1.4.25 合规直接输入、v1.4.26 工作台首屏性能优化。
- 同一天连续发布多个版本时，后台会补齐当天缺少的版本公告，不再只发送最后一个版本。
- 已通知版本继续按工作区、成员和版本幂等去重，重复调度不会再次打扰卖家。
- 最新版本发布超过一天后，新成员只接收当前最新版本，不补发更早的历史公告。

### 技术与数据

- 更新 `backend/app/data/user_release_notes.json`，新增 v1.4.24、v1.4.25、v1.4.26 三条只包含“新增、改进、修复”的用户公告。
- `sync_release_notifications` 在最新版本发布当日及次日读取同发布日整批公告，按从旧到新顺序补发。
- 保留显式 `release` 参数兼容旧调用；通知正文仍只保存摘要，详情使用 `/app/releases/{version}` 深链。
- 更新版本公告规格 `specs/release-notification-center/spec.md`，补充同批补发与历史隔离规则。

### 验证

- `python -m pytest tests/test_release_notification_center.py -q`：`6 passed`。
- 用户公告 JSON 解析、Python 语法检查与 `git diff --check`：通过。
- 新增回归测试覆盖同一天多个版本补发、历史版本不补发以及重复调度幂等。

### 当前边界

- 公告数据随本次代码发布，后台调度会在服务启动后自动创建缺失通知。
- 本轮不提供公告在线编辑后台；正式用户公告仍以 `user_release_notes.json` 为唯一来源。

## v1.9.5 - 2026-12-19

### 交付主题

优化登录后工作台首屏：切断无关 Agent 脚本，提前渲染 Shell，聚合首屏请求，减少字体与语言包竞争，降低 FCP 和 LCP。

### 业务变化

- 今日工作台不再预下载整套 Agent 页面；只有用户第一次打开小 Veya 侧栏后才加载 Agent、Markdown 和代理请求依赖。
- App 下载弹窗改为点击后加载，二维码与 Dialog 依赖不再进入工作台首屏。
- 工作台首次进入先显示侧栏、顶栏和主区域，工作区同步不再用全屏等待页阻塞整个 Shell。
- Web 首屏改用聚合接口一次返回工作区、今日计划和最近工作流，不再等待工作区后再串行请求两个今日接口。
- Header 通知、店铺和积分查询延后到首屏完成后或工具菜单打开后，不再与 LCP 争夺带宽。
- Windows、macOS 和 Android 使用系统中文；仅缺少系统中文的平台按需加载 Noto Sans SC。JetBrains Mono 不再首屏预加载。
- 入口只打包中文和英文，其余 7 种语言在选择时动态加载。
- 今日计划、时间线、工作项、Agent turn 和通知轮询在页面不可见时暂停。
- 构建时将应用 CSS 内联进 HTML，消除慢网下的外部阻塞样式请求。
- 仅在 `/app/*` 路由提前 modulepreload 工作台 Shell、TodayPage 和静态依赖，公开首页不额外加载。
- 公共 SPA HTML 使用 30 秒浏览器缓存和 60 秒 `stale-while-revalidate`，Nginx 边缘缓存 60 秒并后台刷新；API 保持禁止缓存。
- 不启用 HTTP/3，避免未经确认的 Nginx QUIC 模块阻断服务启动。

### 技术与数据

- `AgentSidecar` 使用 `React.lazy + Suspense` 延迟加载 `AgentPage`，首次打开后仍保持挂载，不中断运行中任务。
- Header 使用懒加载 `DownloadAppDialog`，并新增首屏延迟后的次级数据加载窗口。
- 新增 `GET /api/mobile/v1/workbench/initial`，返回 bootstrap、当前工作区、今日计划和 timeline；保留原 bootstrap、daily-plan 与 timeline 接口兼容。
- `WorkspaceGate` 将聚合结果写入 React Query 缓存后再激活工作区，Today 页面直接命中缓存。
- Vite 构建新增 CSS 内联插件与 `/app/*` 条件预加载插件，生成脚本自动携带 `data-inlined-critical-css` 和 `data-app-shell-preload` 标记。
- Axios、Zustand、i18n 合并为 `data-core`，TanStack Query 合并为懒加载 `query-core`，减少小 Chunk 且不扩大公开首页。
- 构建门禁新增工作台初始 JS/CSS 预算，限制在 `220 KB gzip` 内。
- 新增 `specs/workbench-first-load-performance/spec.md`，扩展性能、字体、视觉一致性、i18n 和后端接口测试。
- 无数据库迁移。

### 验证

- 工作台首屏静态 JS/CSS：从 `36` 个文件、`338 KB gzip` 降至 `21` 个文件、`201 KB gzip`。
- Slow 4G + 4× CPU 冷启动最终复测：FCP `1.16 s → 0.56 s`，LCP `5.43 s → 2.79 s`。
- 无节流冷启动最终复测：FCP `104 ms`，LCP `472 ms`。
- 实际资源：请求数 `49 → 24`，脚本数 `34 → 18`，外部阻塞 CSS `1 → 0`，传输量 `579 KB → 253 KB`，字体 `211 KB → 49 KB`。
- 首屏聚合后只发起 1 个 `workbench/initial` 请求；Header 次级请求在最终 LCP 之后才启动。
- 后端移动工作区、每日计划与店铺筛选组合：`36 passed`。
- Web 全量：`97 files / 352 tests passed`。
- 移动端全量：`37 files / 121 tests passed`，TypeScript 与 ESLint 通过。
- Web TypeScript 类型检查、Vite 生产构建通过；落地页首屏 `243 KB gzip`，工作台初始 `201 KB gzip`。
- 构建门禁验证 CSS 已内联、外部应用样式表为 0、`/app/*` 条件预加载脚本存在且无重复 `/assets/assets/` 路径。
- `git diff --check`：通过。

### 当前边界

- 本轮改动已于 2026-12-19 完成 GitHub Actions 的 `CI` 与 `Deploy to Production`，并部署到生产环境。
- 生产已登录页面仍需以上线后的真实用户 `web_vital` 数据复核不同地区网络表现。
- 本轮没有修改后端业务计算规则或移动 App 的页面逻辑。

## v1.9.4 - 2026-12-19

### 交付主题

合规工作台支持商家直接输入内容校验，收紧 1688 货源卡操作按钮比例，并更新 Web 使用教程。

### 业务变化

- 合规工作台“检查对象”新增“直接输入”，商家可直接粘贴 Listing 标题、卖点、商品说明或营销文案，无需先创建商品或营销活动。
- 直接输入支持 Amazon、TikTok Shop、Shopify 和通用规则，默认 Amazon；内容限制为 1～20,000 个字符。
- 直接输入复用平台极限词、工作区品牌禁词、IP 品牌词、授权声明和认证声明规则，并匹配所选平台的政策来源。
- 报告实时区分已检查、图片未检查、政策已匹配或未匹配；中风险可人工复核，高风险硬阻断不能人工放行。
- 同一句内容中互相包含的绝对化表述会合并为一条最长命中，不再重复显示多个相同风险。
- 手动输入原文只保存在报告证据中供立即复检和定时复检使用，报告 API 不回传完整原文。
- 同一工作区、平台和规范化内容重复提交时复用当前报告；规则或禁词变化后复检会生成递增版本并让旧快照退为历史。
- 1688 货源候选卡中的“用这个货源算利润”不再铺满整行，改为卡片底部右侧 44px 高紧凑按钮。
- Web 使用教程扩展为 7 步，新增“直接输入内容合规校验”独立步骤，说明平台选择、硬阻断和人工复核边界。
- App 合规列表、详情和来源标签同步把 `manual_text` 显示为“直接输入”。

### 技术与数据

- `POST /api/v1/compliance/reports` 新增 `manual_text + content + platform` 兼容载荷；原有 Listing 与营销文案请求不变。
- 新增稳定手动主体标识、隐藏原文序列化、原文恢复复检、重叠 IP 文本发现去重和调度器手动输入复检支持。
- 复用现有 `ComplianceReport`、`ComplianceFinding` 和 `ComplianceReview` 数据模型，无数据库迁移。
- 新增 `specs/compliance-direct-input/spec.md`，并扩展后端合规、前端契约、教程、货源卡和移动端标签测试。

### 验证

- 后端全量：`1318 passed, 4 skipped`。
- 合规报告专项（含直接输入与定时复检）：`10 passed`。
- Web 全量：`97 files / 345 tests passed`。
- Web TypeScript 类型检查、Vite 生产构建和首屏资源门禁通过；首屏 `249 KB gzip`。
- 移动端全量：`37 files / 121 tests passed`；TypeScript 类型检查和 ESLint 通过。
- 真实浏览器桌面 1440×1000 与移动 390×844：直接输入检查生成 3 项独立发现和 1 项硬阻断，无横向溢出，控制台错误数 `0`。
- 接口二次核验：报告 `subject_type=manual_text`、原文不回传、平台为 Amazon、手动内容覆盖率为 `checked`；隔离数据库保存原文以便复检。
- 货源卡实测：每个按钮 `148×44px`，仅占约 `1039px` 内容宽度的 `14%`，右对齐且不再铺满整行。
- 使用教程真实页面显示 `Web + App / 7 steps`，独立合规步骤和“打开合规工作台”入口可见。
- 验收截图保存在 `design-previews/2026-12-19-compliance-direct-input/`。
- `git diff --check`：通过。

### 当前边界

- 本轮改动尚未提交、推送和部署。
- 直接输入属于文本检查，不包含图片视觉复检；覆盖率会明确显示图片尚未检查。
- 直接输入不替代律师意见或平台最终审核结论。

## v1.9.3 - 2026-12-19

### 交付主题

将 Web 登录与注册页收敛为极简的跨境运营工作台入口，校正 Web 与 App 的定位边界，并补齐生产级表单交互。

### 业务变化

- 登录与注册左侧删除执行链、编号步骤、英文索引、装饰竖线和三组营销口号，收敛为品牌、标题与三条核心能力。
- Web 品牌区改为“跨境运营，在一个工作台完成。”，说明为“选品、上架、素材、投放与经营数据，统一管理。”，不再复用 App 的“今天的工作”“离开电脑”“小 Veya 继续处理”等随身 Agent 叙事。
- 三条能力改为“商品与上架 / 选品分析到平台发布”“素材与投放 / 图片、视频、活动管理”“数据与利润 / 成本、销量、回报追踪”，贴近 Web 工作台实际职责。
- 放宽品牌区说明行宽并启用中文优雅换行，桌面与移动端均不再在词中间断裂；移动端隐藏长说明和能力详述，只保留品牌与两行 Web 定位。
- 登录页移除眉标签、底部重复说明和重复“返回首页”，标题改为“登录 VeyaShip”，副文案改为“进入你的跨境运营工作台。”。
- 注册页同步移除眉标签与重复说明，副文案改为“创建你的工作区，开始管理跨境运营。”；保留两步注册、密码确认、法律同意和登录切换。
- 登录与注册输入框、按钮统一为 44px 高度和 6px 圆角；密码显隐按钮达到 44×44px 触控区，法务告知提升至 12px。
- 邮箱、用户名、密码和确认密码的校验错误通过 `aria-invalid` 与 `aria-describedby` 关联；切换登录/注册页时清除上一个认证表单遗留的服务端错误。
- 不伪造找回密码入口；当前 Web 后端未提供密码重置接口。

### 技术与数据

- 重构 `AuthLayout` 为登录与注册共用的极简 Web 品牌入口。
- 重写 `LoginPage`、`RegisterPage` 的标题层级、控件尺寸、错误关联和辅助文案，不改变现有认证接口、路由与权限。
- 更新 `LegalConsent` 的可读字号，保持统一的法律告知语义和链接行为。
- 新增 `auth-entry.test.ts`，并扩展 `designContract.test.ts`，以契约断言禁止旧营销结构、App 定位文案和残留错误跨页出现。
- 新增 `specs/auth-minimal-entry/spec.md`，明确 Web 与 App 登录文案不可复用。
- 无数据库迁移，不改变后端和移动 App。

### 验证

- Web 全量：`97 files / 344 tests passed`。
- Web TypeScript 类型检查：通过。
- Web Vite 生产构建：通过；首屏资源门禁 `249 KB gzip`。
- 真实浏览器桌面 1440×1000：登录、注册、空值校验、服务端错误、登录成功均正常，页面无横向溢出。
- 真实浏览器移动 390×844：登录、注册第一步和第二步均完整落在首屏内，无横向溢出，主按钮底部约 569～621px。
- 真实交互：密码显隐在 `password/text` 间切换，按钮为 44×44px；注册确认密码不一致提示正确；登录失败显示“邮箱或密码错误”；登录成功进入 `/app/today`，控制台错误数 `0`。
- 跨页错误：登录失败后切到注册，`alert` 数量为 `0`，旧错误不会残留。
- 隔离 SQLite 二次核验：测试用户与登录会话已持久化；API 日志确认注册 `201`、错误密码 `401`、正确登录 `200`。
- 验收截图保存在 `design-previews/2026-12-19-auth-minimal-entry/`。
- `git diff --check`：通过。

### 当前边界

- 本次整合随 `main` 一次性发布，部署结果以 GitHub Actions 运行状态为准。
- 仓库未安装 `eslint`，`npm run lint` 仍无法执行；类型检查、测试和构建均已通过。
- Web 密码找回能力仍需后端先提供重置接口，本轮未新增不可用的入口。

## v1.9.2 - 2026-12-19

### 交付主题

统一小 Veya 机器人形象、公司品牌标、中文字体、页面标题和全站 AI 入口，完成工作台视觉一致性与生产级细节精修。

### 业务变化

- 采用 Figma 方案 A「白瓷灵伴」作为小 Veya 机器人吉祥物：白瓷实心外壳、石墨面罩、琥珀眼睛和星芒天线，不使用细线描边。
- Web 对话头像、侧栏导航、欢迎区、今日 Agent 输入区、顶栏工具菜单、营销决策行内入口和桌面悬浮入口统一使用同一个机器人标识。
- 移动 App 的 `AgentAvatar` 同步使用方案 A 机器人矢量，不再回退为品牌 V 标。
- 公司品牌标 `BrandMark` 删除硬编码黑色圆形底板；V 与底线改用 `currentColor` 跟随当前主题文字色，星芒继续使用暖金色。
- 侧栏、登录注册、首页、公开验证页、法务页、运营后台、下载弹窗和加载页的品牌标同步移除黑圆，深浅主题都与页面背景融合。
- 移动端页面内品牌标改用透明资产；Android/App Store 图标和 favicon 继续保留实心背景，保证系统桌面图标可识别。
- 全局 AI 悬浮入口改为 `56px` 桌面图标按钮，按钮底色改用主题语义面；已有行内入口的页面不再显示悬浮球，移动端从顶栏工具菜单打开小 Veya。
- macOS/iOS 优先使用系统苹方，其他平台异步加载自托管 Noto Sans SC；西文和数字继续使用 Inter，标识与关键数字继续使用 JetBrains Mono。
- 商品库、Listing 中心、图片工作台、视频工作台、素材中心、运营监控、用户反馈、账单和设置统一使用 `PageHeader`，移除页面标题前的重复装饰图标和 24px/26px 标题特例。
- 系统设置默认语气改为卖家可读中文选项，超过协议值继续发送原有英文枚举，不改变后端保存格式。
- 营销决策页新增“今天先处理”摘要，优先呈现待处理决策、数据缺失和健康状态；贡献利润说明不再向卖家展示内部公式版本。
- AI 决策助手空态改为专属欢迎结构，包含小 Veya 身份、任务说明和四项能力摘要，不再使用普通聊天气泡。

### 技术与数据

- 新增 `AssistantMark` 方案 A 白瓷机器人矢量；Web 与移动端使用同一组实心路径和固定品牌色。
- 重构 `BrandMark` 为透明品牌标，V/底线绑定 `currentColor`，暖金星芒保持固定品牌色。
- 新增 `PageHeader`、`launcherVisibility.ts`、`resultLabels.ts`、`decisionCopy.ts`、`brandTone.ts` 及其契约测试。
- 新增 `AgentConversationControl`、`AgentWelcome`、`AgentCostQuoteCard`、`MarketingVideoPlanCard`，并将历史对话定位、结果卡和空态视觉统一到 Agent 页面。
- 新增自托管 Noto Sans SC 可变字体与 `unicode-range` 分片样式，通过异步样式表加载；Inter 和 JetBrains Mono 继续自托管。
- 工作台视觉契约覆盖公司标透明化、V 跟随主题、Agent 机器人实心矢量、移动端品牌资产、PageHeader、入口可见性和营销决策卖家语言。
- 无数据库迁移；本轮变更不改变 Web 现有接口、权限和业务数据。

### 验证

- Web 全量：`93 files / 334 tests passed`。
- 移动 App 全量：`36 files / 118 tests passed`。
- Web 与移动 App TypeScript 类型检查：通过。
- Web Vite 生产构建：通过；首屏资源门禁 `249 KB gzip`。
- 移动 App ESLint：通过。
- 真实浏览器石墨主题：1440px 与 390px 无横向溢出，公司品牌标无黑圆，Agent 机器人、侧栏、欢迎区、营销决策行内入口和悬浮入口均清晰可见。
- 真实浏览器纯白主题：品牌 V 自动切换为深色文字色，星芒保留暖金，页面内不出现固定黑色底板。
- 真实浏览器交互：营销决策页“问小 Veya”可打开侧栏；移动端工具菜单可打开小 Veya。
- 验收截图保存在 `design-previews/2026-12-19-workbench-visual-consistency/`；机器人标识探索保存在 `design-previews/2026-12-19-agent-logo-exploration/`。
- `git diff --check`：通过。

### 当前边界

- App Store/Android 原生启动图未执行真实设备构建验收；移动端已完成测试、类型检查和 ESLint。
- 方案 A 机器人标识使用 Figma AI credits 生成；如需继续调整，可直接从 Figma 源文件更新矢量路径。

## v1.9.1 - 2026-12-19

### 交付主题

完成批次四首批生产闭环：统一合规报告与工作台、Creem 续费/退款/拒付/宽限/乱序保护、在线订阅主动取消，并收口身份页与法务中的旧品牌口径。

### 业务变化

- 新增“合规工作台”，直接选择当前 Listing 或营销文案发起统一检查，不再要求用户手动填写内部编号。
- 合规报告聚合 Listing 禁用表达、IP 风险、营销文案规则、规则版本、政策清单版本、来源与覆盖范围；同一句文案中互相包含的重复命中会合并，只保留主命中项。
- 报告区分“已通过、待复核、已阻断”；中风险可由负责人或运营填写复核依据后确认，硬阻断必须先整改复检，人工不能直接放行。
- 报告保存下次复检时间，后台每 6 小时扫描到期报告；内容与规则未变化时只刷新检查时间，不生成重复快照；来源变化后保留旧快照并生成新的当前版本。
- 登录页、注册共用布局、Web 法务摘要和 App 法务离线正文统一为“AI 出海工作台”，移除“AI 跨境决策”旧口径。
- App 功能中心新增“合规报告”，可查看待处理数量、风险发现、检查覆盖、政策来源、复核记录和复检时间，并支持弱网/离线读取最近成功数据。
- App 详情不再把平台名和商品名挤在同一行；375px 宽度下平台名作为小标题，商品名独立排版，避免末字孤行。
- 账单页新增在线订阅管理：显示自动续费或到期后取消状态，允许管理员二次确认“取消自动续费”，当前周期权益保留到到期。
- Creem 计费事件现在会识别同套餐续费并从原到期日顺延；退款、拒付停止对应工作区权益；`past_due` 保留当前周期宽限，后续恢复为 active 可继续；旧事件不会覆盖新事件。
- Web 小屏顶栏把工作区切换收进工具菜单，释放标题空间；合规页隐藏全局悬浮 AI 球，避免遮挡复检信息。

### 技术与数据

- 新增 `backend/app/models/compliance.py`：`ComplianceReport`、`ComplianceFinding`、`ComplianceReview`，通过 `090_unified_compliance_reports` 迁移落库。
- 新增 `backend/app/services/compliance_service.py` 与 `backend/app/routers/compliance.py`，提供概况、候选对象、报告列表/详情、创建、复检和人工复核接口，严格按工作区隔离。
- `COMPLIANCE_RULESET` 升级为 `compliance-v1.1`，完整覆盖 Listing、IP、政策快照和去重发现项；旧报告在来源或规则版本变化后自动退为历史快照。
- 调度器新增 `compliance_recheck` 任务，单份报告使用保存点隔离失败，避免一份异常拖垮同批复检。
- Agent 新增 `build_compliance_report` 工具，直接复用统一合规服务并返回 `/app/compliance` 深链。
- `WorkspaceSubscription` 新增 `external_subscription_id`、`payment_state`、`cancel_at_period_end`、`canceled_at` 和事件水位；`PaymentInvoice` 增加工作区归属；新增 `BillingWebhookEvent` 轻量审计账本，不保存含个人信息的完整原始报文。
- 新增 `091_creem_billing_event_loop` 迁移，并对历史上缺少 `payment_invoices` 的漂移库做存在性保护，确保旧库仍可升级到 head。
- Creem Webhook 增加按提供方时间与 event_id 的单调顺序判断、同发票/付款 ID 幂等、续费顺延、套餐升级替换、退款/拒付回收、宽限恢复和到期后取消；新增 `POST /api/v1/payments/subscription/cancel`。
- 新增 Web 合规工作台 `/app/compliance`、合规展示纯函数与入口契约测试；新增账单自动续费确认弹窗；新增 App `/compliance`、`/compliance/[reportId]`、离线缓存和功能中心入口。

### 验证

- 后端合规、Creem 事件、既有支付与迁移组合定向测试通过；迁移链从空库和历史漂移基线均可升级到 `091_creem_billing_event_loop`。
- Web 品牌、法务、导航、合规、账单专项测试通过；TypeScript 类型检查通过。
- App 法务、合规展示、功能中心、离线查询专项测试通过；TypeScript 类型检查通过。
- 真实 Web 页面闭环：登录 → 合规工作台 → 选择 Listing 检查 → 待复核 → 填写依据确认通过 → 刷新后状态和复核记录保留 → 选择营销文案检查 → 已阻断且刷新后保留。
- Web 真实截图：1440×1000、390×844、375×812 无横向溢出；所有可见交互控件高度均不小于 44px；合规页无悬浮球遮挡，375 顶栏标题完整显示。
- 账单页真实截图：1440×1000 与 390×844 显示在线订阅和取消自动续费入口，移动端无横向溢出。
- App Expo Web 预览：390×844、375×812 无横向溢出，所有可见交互控件不小于 44px；离线列表正确显示缓存时间。
- 关键截图保存在 `C:\Users\siyua\.codex\visualizations\2026\12\19\batch4`。

### 当前边界

- Meta 仍等待 App Review、Business 验证和权限开放，Meta 真实投放适配器不在本次交付内。
- Google Ads 真实生产账户的启用、暂停、改预算和状态回读仍需外部账户验收。
- Creem 真实商品、生产密钥、退款/拒付真实回调与 `AUTO_PAYMENT_ENABLED` 开启仍需按生产清单验收；本批次不自动打开支付开关。
- 合规报告提供规则和证据辅助，不替代律师意见或平台最终审核结论。

## v1.9.0 - 2026-12-19

### 交付主题

重构营销 Agent 对话空间与结果呈现：顶部上下文可折叠、桌面画布加宽、结构化结果前置、原始 Markdown 降级为折叠说明。

### 业务变化

- 营销 Agent 顶部活动栏默认折叠为单行，展示当前活动、平台市场预算摘要、创作入口、新建和展开按钮。
- 展开后才显示活动选择、完整元数据、创作入口和活动素材；素材面板按需打开并限制高度内部滚动。
- 折叠状态按账号、工作区、模式和活动保存到本地，下次进入自动恢复。
- 全页 Agent 桌面画布从 768px 扩展到响应式宽画布，宽屏最高约 1180px；普通文字保持阅读宽度，结构化卡片使用完整宽度。
- 空对话保留快捷指令；已有对话后快捷指令退出，把底部空间还给结果和输入区。
- 对话历史选择与新建合并为紧凑控制并并入上下文栏，移除原先占整行的“新对话”表单条。
- 历史对话加载后直接定位到最新一轮结构化结果起点，实时任务仍跟随到底部，避免先看到报价尾部。
- 营销方案、营销视频方案、积分报价、选品报告、货源报告、政策依据和创意趋势优先作为专用卡片展示。
- 存在结构化成功结果时，原始 Markdown 默认折叠为“查看完整说明”；失败、缺少输入和无结构化兜底的确认内容继续直接展示。
- “查看完整说明”改为轻量文字入口，展开后才出现带细线的说明正文，不再保留空卡片式外框。
- 营销方案卡首屏突出目标人群、市场定位、核心信息和衡量指标，渠道、内容节奏、执行顺序和执行前提放入可展开详情。
- 新增营销视频方案卡：展示标题、平台、市场、时长、预计积分、当前阶段和真实项目入口。
- 新增积分报价卡：展示任务名称、预计积分、模式和真实确认入口，明确确认前不扣积分。
- 视频状态、图片模式、质量档和动作名称统一改为卖家可读中文，页面不再出现 `brief_ready`、`product_scene`、`standard` 或“生成图片资产”等内部值。
- 提升方案、报告、政策证据和 Markdown 标题、正文、表格字号层级，并继续使用既有琥珀、薄荷和珊瑚语义色。
- 决策 Agent 自动共享宽画布、结果优先、折叠说明和排版改动，但不复制营销活动栏。

### 技术与数据

- 新增 `AgentContextHeader` 与 `contextPreferences.ts`，统一管理折叠状态和本地存储。
- 新增 `AgentConversationControl`，统一紧凑对话选择和图标新建入口。
- 新增 `resultLabels.ts`，集中把视频状态、报价选项和动作参数转换为卖家中文字段。
- 新增 `MarketingVideoPlanCard`、`AgentCostQuoteCard`，重构 `MarketingCampaignPlanCard`。
- `AgentPage` 增加历史结果定位引用和结构化结果起点标记，区分历史首屏定位与实时任务跟随。
- `messageSteps.ts` 增加 `videoPlanSteps`、`quoteSteps`、`hasStructuredResults` 和 `shouldCollapseAgentText`，同时兼容旧消息按 action 映射。
- 后端 Agent 步骤支持可选 `presentation.kind` 与 `headline`，旧的 `steps` JSON 自动兼容，不需要数据库迁移。
- `create_marketing_campaign_plan` 返回短状态摘要，完整方案保留在 `data.plan`，原始 Markdown 保留在 `data.raw_markdown`。
- 营销方案回传给模型的工具上下文只包含方案概览、摘要和下一步，不再传完整 Markdown 与执行长文。
- `create_marketing_video_plan` 补充商品、平台、市场、创意、模板、质量档、状态、预计积分和已扣积分字段。
- 图片和视频待确认任务返回 `cost_quote` 展示类型；模型继续收到 `pending_action`，保持原有确认链路。

### 验证

- 后端全量（首阶段）：`1304 passed, 4 skipped`；第二轮前端精修未改动后端，展示契约、营销路由、活动方案和结构化专项复跑：`36 passed`。
- 前端全量：`89 files / 318 tests passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- 真实浏览器：1440px 视口折叠态保持单行，展开/收起正常，历史结果定位到结构化卡片起点，控制台错误数 `0`。
- 真实浏览器：营销方案、营销视频方案和积分报价三张结果卡优先展示，内部枚举全部中文化，原始说明使用轻量入口折叠。
- 真实浏览器：390px 视口 `scrollWidth=390`，无横向溢出，输入框始终可见，控制台错误数 `0`。
- 验收截图：`design-previews/2026-12-19-marketing-agent-results/marketing-agent-desktop.png` 与 `marketing-agent-mobile.png`。
- `git diff --check`：通过。

### 当前边界

- 真实 LLM 生成质量与外部渠道调用未重新执行；本轮使用隔离数据库和真实持久化步骤验证页面链路。
- 仓库未安装 `eslint`，`npm run lint` 仍无法执行。

## v1.8.9 - 2026-12-19

### 交付主题

完成 App 批次三和 P1 修复后的 Android 内测构建，更新官网二维码与稳定 APK 下载地址。

### 业务变化

- Android 内测安装包升级为 `1.0.0 (19)`，包含批次三移动验证/投放入口、离线读取、推送注销和 P1 安全修复。
- Web 下载弹窗、二维码和直接下载按钮统一指向 `https://veyaship.com/downloads/veyaship-1.0.0-19.apk`。
- 安装包继续使用官网稳定目录分发，不依赖会过期的 EAS 临时产物链接。

### 构建与产物

- EAS Build：`75872d27-f548-45c2-9968-176458aa6419`，状态成功。
- 构建档位：`preview`，Android internal distribution，版本 `1.0.0 (19)`。
- 构建提交：`40359d1`，Git ref `main`。
- 构建时长：总计 `25m 27s`；结果 Success。
- EAS 原始产物：`https://expo.dev/artifacts/eas/CWAREse9Cg8_Y6ePsAS0mgRgnCKVPykOuB2hAsXosGQ.apk`。
- 官网稳定产物：`https://veyaship.com/downloads/veyaship-1.0.0-19.apk`。
- 文件大小：`150,917,065` 字节。
- SHA-256：`3b17217e74d7e3c61d8ab3f66078bf0f05b8f253151a6b671694bc6d0f631685`。
- APK ZIP 结构校验：`1531` 个条目，`AndroidManifest.xml` 存在，包含 native `arm64-v8a` 库。
- 上传后服务端文件大小和 SHA-256 与本地一致，公网 HTTPS 返回 `application/octet-stream`。

### 验证

- GitHub Deploy run `50341862902`：成功。
- GitHub CI run `50341862987`：成功；包含移动端 TypeScript、Vitest、ESLint 新任务。
- 生产健康检查：`healthy`，数据库已连接。
- 新移动 API 已部署：未登录访问返回 401，不是 404。
- Web 下载地址测试、TypeScript、生产构建与二维码更新后回归通过。

### 当前边界

- 真机系统推送、权限弹窗、后台恢复和系统安全区仍需要安装 `1.0.0 (19)` 后验收。
- iOS 构建和 App Store 提交不在本次 Android 内测包范围内。

## v1.8.8 - 2026-12-18

### 交付主题

补随身 Agent App 的出海验证、投放状态、受控确认、离线读取和发布门禁，坚持手机只做查看、判断、确认和恢复，不把 Web 复杂编辑器搬进 App。

### 业务变化

- App 新增出海验证列表与详情，展示状态、假设、目标证据、E0-E4 数量、预算消耗、投放摘要、最近证据和最新结论。
- App 可根据当前证据生成最新决策快照；证据和结果未变化时复用最近快照，避免重复记录。
- App 新增投放状态页，展示草稿、平台状态、日预算、总预算、持续时间、关联验证和最新动作。
- 待确认投放动作直接进入现有任务确认页，继续复用 `WorkItem` 和 `ActionRun`。
- 已投放 YouTube 广告可在 App 内确认后紧急暂停，复用现有受控投放动作接口并携带工作区与幂等键。
- 功能中心增加“出海验证”和“投放待确认”，投放待确认数量来自真实待处理工作项。
- 通知深链支持验证列表、验证详情和投放状态，登录前仍暂存并在登录后恢复。
- App 退出登录、切换账号或注销全部设备时，停用当前推送设备，避免旧账号继续收到通知。
- 切换账号继续清空查询、工作区和输入区，并新增清空离线查询缓存。
- 离线缓存只对网络错误、429 和 5xx 回退；401、403、404 等业务错误直接失败，不读取旧账号或越权数据。
- 移动验证详情不返回证据凭证链接和内部备注，避免敏感业务内容写入未加密离线缓存。
- 当前设备注销失败时，服务端登出接口按 `device_id` 再次撤销；注销全部会话时同步停用该用户全部推送设备。

### 技术与数据

- 新增 `backend/app/services/mobile_outbound.py`，输出验证列表/详情、幂等决策快照和投放状态的移动投影，复用现有证据、预算与活动模型。
- `backend/app/routers/mobile.py` 新增验证、投放状态和设备注销接口；验证结论写入要求 owner/admin/operator 角色。
- 移动查询使用 `expo-sqlite` 缓存最近成功的验证和投放读取；Web 预览使用 `localStorage` 平台实现，避免把 SQLite WASM 带入 Expo Web。
- 缓存按工作区资源隔离，离线时返回最近成功数据并展示同步时间；缓存不包含 Token、联系方式或媒体原件。
- 新增移动展示纯函数、API 契约、功能入口、深链、缓存格式和账号清理测试。
- `mobile/app.config.ts` 固定 `runtimeVersion.policy = appVersion`，保证 OTA 不跨原生运行时。
- CI 新增移动端 TypeScript、Vitest 和 ESLint 任务；新增手动 `Mobile Release` 工作流支持 preview/production 构建与 OTA。
- 新增 `docs/mobile-release.md` 记录构建档位、OTA 回滚和 Android/iPhone 真机验收清单。
- `DESIGN.md` 明确 App 只承担查看、最新结论、待确认和紧急暂停，复杂配置继续留在 Web。

### 验证

- 后端移动、验证、投放、通知和 OpenAPI 契约组合：`75 passed`。
- App 全量：`35 files / 116 tests passed`；TypeScript、ESLint 通过。
- Web 全量：`87 files / 309 tests passed`；TypeScript、生产构建和首屏资源门禁通过，首屏 `249 KB gzip`。
- 后端新增批次三专项：验证列表/详情/幂等结论、投放状态/待确认工作项、设备注销和越权隔离 `3 passed`。
- P1 修复后组合回归：后端认证、会话、通知、移动、验证、投放和契约测试 `100 passed`；App `36 files / 118 tests passed`。
- Expo Web 真实页面检查：出海验证、验证详情、投放状态在 390 与 375 宽度无横向溢出，所有可见交互控件不小于 44px。
- 离线预览检查：验证列表展示离线提示和最近同步时间。
- 发布工作流 YAML 解析通过。

### 当前边界

- 真实 EAS 构建、OTA 下发和回滚需要仓库 `EXPO_TOKEN` 与账号权限，本轮未执行生产移动发布。
- Android/iPhone 真机上的系统推送、权限弹窗、后台恢复和原生安全区仍需要安装包验收。
- 实验编辑、验证页编辑、广告账户连接、受众和预算方案配置继续留在 Web。

## v1.8.7 - 2026-12-18

### 交付主题

将 Web 与 App 通知偏好中的时区输入改为可视化选项，用户不再需要记忆或输入 IANA 时区名称。

### 业务变化

- Web 通知偏好使用分组下拉菜单选择常用出海时区。
- App 通知偏好使用时区底部选择面板，展示当前选中的城市、IANA 标识和 UTC 偏移。
- App 时区面板显式读取底部安全区：设备安全距离与面板底部留白取较大值，并至少保留 16px，列表末尾再增加 16px 内容留白，避免最后一项贴住系统手势区。
- 亚洲、欧洲、美洲、大洋洲、非洲和 UTC 时区按常用出海地区分组展示。
- 历史上已保存但不在常用列表中的时区会保留在“当前设置”分组，不会静默覆盖用户配置。
- 当前时区为空时显示“请选择时区”，由用户主动选择。
- 页面提示改为面向用户的时间用途说明，不再显示 IANA 技术输入提示。
- App 的免打扰小时步进按钮和“关闭”按钮统一达到不少于 44px 的触控区域。

### 技术与实现

- Web 新增 `frontend/src/features/time/timezones.ts`，负责时区选项分组、有效性校验、UTC 偏移计算和历史值兼容。
- App 新增 `mobile/src/features/time/timezones.ts`，与 Web 保持同一组常用时区选项和显示规则。
- Web 使用原生分组 `<select>`，保留键盘、读屏和禁用状态。
- App 使用透明 Modal 与底部滚动选择面板，保持现有移动端轻量组件架构，不引入新依赖。
- Web 与 App 的时区校验统一提示“请选择一个有效时区”。
- 新增 `specs/notification-timezone-selector/spec.md` 及 Web、App 时区选项测试。

### 验证

- Web 全量测试：`87 files / 309 tests passed`。
- App 全量测试：`31 files / 104 tests passed`。
- Web 与 App TypeScript 类型检查：通过。
- Web 生产构建与首屏包体积门禁：通过，首屏 `249 KB gzip`。
- App ESLint：通过。
- 真实浏览器检查：Web 时区下拉显示 62 个选项和 6 个分组；历史 `Europe/Kyiv` 保留；选择 `America/New_York` 后保存请求值正确；390px 无横向溢出。
- Expo Web 预览检查：App 时区字段高度 `62px`，时区选项高度 `59px`，选择纽约后显示 `America/New_York · UTC-5`，无横向溢出。
- App 时区面板滚动到底后，最后一项距离视口底部 `60px`；真机还会叠加设备自身的底部安全区。

## v1.8.6 - 2026-12-18

### 交付主题

优化公开官网首页的内容层级与主题呈现，让“选品决策 + 营销增长”成为首屏和整页的清晰主线，并将出海验证等能力归位为支持模块。

### 业务变化

- 首页首屏调整为“先判断值不值得做，再让 AI 把营销跑起来”，不再以“从选品判断到合规上架”作为最终落点。
- 首页输入框支持商品链接、品类、市场想法或营销目标，并新增“做选品决策”“生成营销方案”两个快捷起点。
- 首页右侧示例同时展示选品结论与营销下一步，并提供与真实目的地一致的“用这张商品图生成营销视频”动作。
- 新增“一条任务，连接两次关键决定”分区，将选品判断与营销执行并列成两条核心主线。
- 新增营销增长分区，覆盖营销成片、专业分镜、商品图生视频，并准确说明 YouTube 受控投放和 Meta 权限边界。
- 创意趋势、出海验证、投放中心、营销决策、素材与合规统一归位为支持模块，出海验证不再占据首页主叙事。
- App 分区统一使用“一台手机，一个 Agent，一天的出海工作”，并说明选品、营销、订单、客服与任务上下文在两端接续。
- 移除重复功能卡片宫格和过时的功能数量统计，公开导航将主题切换收敛为紧凑图标入口。
- 套餐名称统一为首字母大写，定价区改为分组表格式对照，减少卡片堆叠。
- 更新公开页脚品牌定位为“AI 出海工作台”，同步更新设计文档中的产品定位与双主线原则。

### 技术与样式

- 新增 `specs/landing-homepage-refinement/spec.md` 规格文档与 `homepageRefreshContract.test.ts` 契约测试。
- 首页继续使用 `graphite` 默认主题，保留琥珀品牌信号，并验证 `paper`、`harbor` 主题下文字、面板和媒体叠层可读性。
- 新增首页媒体叠层语义 token，确保图片上的文字在不同主题下保持稳定对比度。
- 修复首页标题在桌面和手机宽度下的非预期折词，首屏标题在 1440、768、390、375 宽度下按两行呈现。
- 修复移动端首屏输入框在纵向 Flex 布局中的触控高度被压缩的问题。
- 首页根容器改为横向裁切，保留纵向滚动与吸顶导航。
- 公开法务页脚链接统一提供不小于 44px 的触控高度。

### 验证

- 首页、内容、主题、性能、法务与主链路专项测试：`48 passed`。
- 前端 TypeScript 类型检查：通过。
- 真实浏览器首轮验收：`1440×1000`、`768×1024`、`390×844`、`375×812` 无横向溢出，标题按两行呈现。
- 石墨、纯白纸张、海港青三套主题首屏截图检查通过。

### 当前边界

- 本轮先提交并部署公开首页首轮优化，手机端剩余细节将在部署后继续检查和处理。
- 登录后的工作台、业务接口、套餐接口、登录后输入恢复和任务链路未改变。

## v1.8.5 - 2026-12-18

### 交付主题

打通出海验证到 YouTube 受控投放的完整准备链路：验证工作台直接进入视频工作台，生成验证素材，创建受实验预算约束的暂停广告草稿，并通过 `ActionRun` 确认启用、暂停和同步真实状态。

### 业务变化

- 验证工作台投放准备区现在展示关联活动、投放草稿、平台消耗、剩余预算和草稿状态。
- 验证工作台新增“生成验证视频”直出入口，视频工作台自动带入实验商品、目标市场、语言和验证假设，不再跳转 Agent 对话。
- 视频项目保存验证实验对应的 `campaign_id`，成片成功后可直接进入该实验的投放准备。
- 投放草稿支持通过 `validation_experiment_id` 关联验证实验，市场、语言和预算币种必须与实验一致。
- 验证实验的草稿承诺预算和平台实际消耗不能突破测试总预算，超额创建或修改预算会被拒绝。
- 关联实验的 YouTube 投放最终落地页必须是已发布验证页，并经过第一方点击入口注入 `veya_click_id`。
- 投放中心展示验证剩余预算、已承诺预算、Google Ads Campaign、平台状态、最近同步时间和最新动作。
- YouTube 暂停草稿支持“确认并启用”“暂停投放”“修改日预算”“同步状态”，所有写操作均进入现有 `ActionRun`。
- 启用前确认层展示日预算、总预算、实验剩余预算、Google Ads 账户和验证落地页，并要求确认预算上限、受众与落地页。
- 同一次预算确认不会产生重复动作，平台状态只有回读为 `ENABLED` 或 `PAUSED` 后才更新。
- 平台广告消耗优先作为验证预算实际消耗；人工补录的广告费用不再与平台消耗重复计数，其他验证成本仍可单独计入。
- 视频工作台和投放中心将“问 AI”入口移至页头，并隐藏全局悬浮球，避免遮挡创作区、预算确认区和设置卡片。
- 视频工作台移动端 Tab、生成、下载、投放、时长、模板和引擎控件统一达到 44px 触控热区。
- Meta 继续明确显示权限待完成，不出现真实启用按钮。

### 技术与数据

- 新增 `ad_channel_adapter.py`，定义广告渠道同步协议和 Meta/YouTube 能力边界。
- 新增 `market_validation_delivery.py`，统一计算关联草稿、承诺预算、平台消耗、曝光、点击和剩余预算。
- 新增 `ad_launch_action_service.py`，通过现有 `WorkItem`、`ActionRun`、`ads.campaign.resume`、`ads.campaign.pause` 和 `ads.campaign.budget.update` 创建受控动作。
- 新增 `ad_launch_lifecycle.py`，统一处理 Google Ads `ENABLED`、`PAUSED`、`REMOVED` 回读和草稿状态映射。
- `AdLaunchDraft` 响应新增验证实验、交付摘要、平台状态、可执行动作、阻断原因和最新动作。
- 新增 `GET /ad-launches/{draft_id}`、`POST /ad-launches/{draft_id}/actions` 和 `POST /ad-launches/{draft_id}/sync-status`；草稿列表支持按 `validation_experiment_id` 过滤。
- `POST /ad-launches` 新增 `validation_experiment_id`，复用现有活动关联字段，不创建平行投放模型。
- `YouTubeAdActionAdapter` 增加版本并发校验、验证预算执行前复核、状态同步和回读后草稿状态回写。
- 既有 YouTube 指标同步任务增加投放状态回读，单条失败不影响其他草稿。
- `POST /marketing-videos/projects` 支持 `validation_experiment_id` 和 `campaign_id`，保存到已有 `MarketingVideoProject.campaign_id`，响应返回活动标识。
- 人工证据补录增加 `cost_kind` 元数据，区分 `ad_spend` 和 `other`。
- 验证证据摘要新增平台消耗、人工广告费用、人工其他成本、已承诺预算和可用预算字段。
- 复用现有模型字段，不新增数据库迁移。

### 验证

- 后端 R11 专项：`7 passed`。
- 后端 R10、R11、证据闭环、YouTube 投放动作和 OpenAPI 契约组合：`26 passed`。
- 后端 YouTube 同步、广告草稿、广告动作和契约最终组合：`32 passed`。
- 后端 YouTube 报表同步与利润闭环回归：`35 passed`。
- 营销视频 Agent 回归：`23 passed`。
- 前端全量：`85 files / 299 tests passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- 首屏资源体积门禁：通过（250 KB gzip，低于 256 KB 预算）。
- 真实浏览器验收：验证工作台投放摘要、视频工作台验证上下文、投放中心确认草稿和启用确认弹窗均完成 1440 与 390 视口检查。
- 真实浏览器状态检查：页面无横向溢出；手机端当前页面无低于 44px 的可见按钮；视频和投放中心无悬浮球遮挡。
- 关键截图：`validation-delivery-desktop.jpg`、`validation-delivery-mobile-390.jpg`、`video-validation-context-desktop.jpg`、`video-validation-context-mobile-390.jpg`、`advertising-validation-draft-desktop.jpg`、`advertising-draft-actions-desktop.jpg`、`advertising-draft-actions-mobile-390.jpg`、`advertising-enable-dialog-desktop.jpg`、`advertising-enable-dialog-mobile-390.jpg`。

### 当前边界

- 本地与自动测试使用模拟 Google Ads 响应验证启用、暂停、改预算和回读状态；真实 Google Ads 生产账户仍需执行一次端到端验收。
- Meta 继续保留 `permission_pending`，本轮只建立渠道协议，不开放真实启用。
- 广告曝光和点击只作为获客上下文，仍不能替代留资、承诺或付费证据。
- 所有改动仍在当前工作区，未提交远程、未推送、未部署生产。

## v1.8.4 - 2026-12-17

### 交付主题

补齐出海验证从定义、投放准备、证据回收到经营决策的跨页面闭环，并让今日 Agent 在创建任务前明确展示原始输入、积分和套餐资格。

### 业务变化

- 验证实验在计划态可调整产品、市场、语言、客户、假设、目标证据、渠道和预算；验证页发布后自动锁定目标证据和预算，避免中途改变判断标准。
- 验证工作台升级为“定义实验、素材与验证页、投放准备、证据回收、决策结论”五步流程，并按真实状态给出下一步动作。
- 投放准备区可幂等关联唯一营销活动，重复操作不会创建重复活动；关联后可直接进入营销 Agent 并带入实验背景。
- 公开验证页会读取广告落地页的 `veya_click_id`，仅保存同工作区、同活动且未过期的真实点击归因，无效值静默忽略。
- 营销决策中心会在真实投放建议下展示关联验证实验的最高证据、目标进度、事件数和继续/调整/停止结论，并可一键跳回对应实验。
- 今日 Agent 点击“开始处理”后先展示原始输入、预计消耗积分、当前余额和套餐资格；用户再次点击“确认开始分析”才会创建任务。
- 无 Agent 套餐权限或积分不足时，确认按钮不可执行并显示明确原因。
- 验证工作台将 AI 入口固定在流程区，全端隐藏全局悬浮球，避免遮挡计划栏和表单。
- 计划态实验配置改为独立弹窗编辑，保存后重算验证计划，不再拉长侧栏形成大片空白。
- 手机端顶栏按钮补齐 44px 触控热区，并压缩图标间距，保证“今日 Agent”等页面标题完整显示。

### 技术与数据

- 新增 `PATCH /api/v1/market-validations/{experiment_id}`，使用行级锁校验实验归属并重算确认指纹；`running` 后对目标证据、测试预算和预算币种返回 409。
- 新增幂等 `POST /api/v1/market-validations/{experiment_id}/campaign`，复用 `MarketingCampaign` 并通过实验 `campaign_id` 建立唯一关联。
- 新增迁移 `089_validation_click_link`，为 `validation_evidence_events` 增加可空、带索引的 `click_id`。
- 公开事件提交新增 `click_id`，服务端通过 `MarketingAttributionTouch` 校验工作区、活动和过期时间，客户端提交值不能绕过归属校验。
- 新增 `POST /api/v1/agent/quote`，复用统一 Agent 套餐与积分规则，无副作用地返回 `estimated_credits`、`available_credits`、`entitled`、`sufficient_credits`、`can_execute` 和阻断原因。
- `POST /api/v1/agent/run` 在真正创建任务前重新校验套餐和余额。
- 营销决策列表批量查询活动关联验证实验、证据事件和最近决策快照，避免前端为每条决策重复请求。
- 新增 `agent_quote` 和 `marketing_campaigns` 服务，统一报价规则与活动序列化。
- 验证工作台抽离 `buildValidationWorkflowSteps`、`nextValidationWorkflowAction` 和 `validationConfigLocked`，由纯函数生成五步状态和下一步动作。
- 实验配置使用无新增依赖的模态层，关闭按钮自动聚焦，支持遮罩与 Esc 关闭、独立滚动和 44px 热区；移动端弹窗宽度为 `calc(100% - 32px)`，不抬高首屏包体积。
- 正常 Agent turn 入队契约保持不变，避免改变既有移动端行为。
- 迁移正式 head、部署脚本和 head 测试同步更新到 `089_validation_click_link`。

### 验证

- 后端 R10 专项与迁移 head：`6 passed`；证据闭环、OpenAPI 契约、迁移清单与漂移专项合计：`21 passed`。
- 后端移动端 Agent turn 回归：`31 passed`。
- Agent 报价服务专项覆盖率：`100%`；营销活动服务覆盖率：`85%`。
- 前端全量：`85 files / 295 tests passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- 首屏资源体积门禁：通过。
- 迁移实测：SQLite 空库从 `001` 连续升级到 `089_validation_click_link` 通过。
- 真实浏览器闭环：计划态编辑预算 → 保存后重算计划 → 验证实验五步完成 → 进入营销决策查看关联验证 → 跳回实验 → 公开页点击归因数据可展示。
- 真实 Agent 确认链：点击“开始处理”后任务数仍为 `0`，页面展示原始输入和积分；点击“确认开始分析”后创建 1 条任务。
- 桌面 `1440×1000` 与手机 `390×844` 均无横向溢出；验证工作台无悬浮球遮挡，页面控件热区不低于 44px。
- 关键截图：`today-quote-confirm-desktop.jpg`、`today-quote-confirm-mobile-390.jpg`、`validation-top-desktop.jpg`、`validation-panels-desktop.jpg`、`validation-mobile-390.jpg`、`validation-edit-dialog-desktop.jpg`、`validation-edit-dialog-mobile-390.jpg`、`marketing-decision-desktop.jpg`、`marketing-decision-mobile-390.jpg`。

### 当前边界

- 本批次只完成验证到营销活动的关联与受控投放准备，未启用真实广告激活；Meta 适配继续保留权限边界。
- 移动端 Agent turn 仍按既有契约在入队时放行，报价确认由前端展示，`/agent/run` 在提交时强制复核套餐与余额。
- 本轮未实现移动端独立验证页、统一合规 Agent 和 Creem 自动支付。
- 所有改动仍在当前工作区，未提交远程、未推送、未部署生产。

## v1.8.3 - 2026-12-17

### 交付主题

打通首页到今日 Agent 的统一主入口，并把出海验证升级为可发布验证页、回收证据和生成决策快照的最小生产闭环。

### 业务变化

- 首页输入会保存在当前浏览器会话草稿中，跨注册、登录和页面刷新恢复到今日 Agent 输入区。
- 登录、注册和访问 `/app` 默认进入今日 Agent，仪表盘仍保留为显式导航入口。
- 出海验证工作台可以按验证计划生成公开验证页，并执行发布、下架和内容更新。
- 公开验证页无需登录即可访问，自动记录 E0 页面浏览、E1 CTA 点击和 E2 留资事件。
- 公开验证页按目标语言生成面向访客的标题、说明、CTA 和表单，不再直接展示内部验证假设与证据等级。
- 公开验证页支持真实产品主图；没有主图时展示真实产品、市场、计划价格和下一步信息的产品摘要。
- CTA 使用“申请资格/抢先体验”等诚实表达，并展示不收款、付款前确认条款、下一步说明和法务入口。
- 验证工作台新增四步工作流导航和“下一步”动作，修复列表空状态被右侧内容拉高的问题。
- 工作台可编辑客户可见标题、说明、CTA、主图和隐私提示；新增操作和表单控件在手机端均达到至少 44px。
- 验证工作台的手机端 AI 入口移入工作流按钮区，不再悬浮遮挡表单或编辑区。
- 客户页面预览统一英文拉丁字体、三级字号层级和 20/24px 卡片留白，避免中英混排不协调和文字贴边。
- 工作区可以补录 E3/E4 外部证据；没有凭证的事件保留为待核实，不进入合格证据计数。
- 新增决策快照，根据目标证据、合格样本和预算消耗给出继续、调整、停止或证据不足结论。

### 技术与数据

- 新增迁移 `088_validation_evidence_loop`，创建验证页、证据事件和决策快照表，并给验证实验增加营销活动关联字段。
- 新增验证页、证据事件、决策快照模型，均按用户和工作区隔离；公开事件写入幂等键。
- 公开留资联系方式使用现有敏感数据加密工具写入，接口响应、证据列表和日志不返回联系方式。
- 新增公开验证路由 `/api/v1/public/validations/{public_id}` 及事件提交接口，并配置匿名请求限流。
- 新增确定性证据摘要和决策服务，公开页只允许记录 E0-E2，不能伪造 E3/E4 转化。
- 前端新增首页草稿恢复工具和独立公开验证页；公开页不依赖后台查询客户端，不存在登录要求。
- 新增中文、英语、德语、日语、法语和西班牙语公开页文案字典，以及按目标语言生成验证页的默认文案。
- 验证页接口新增受控主图地址校验；工作区详情返回关联商品主图，公开页返回语言和主图地址。
- 工作台新增 `ValidationWorkflowRail`，用业务状态驱动步骤完成、当前和待开始状态。
- 公开验证页预览区分标题、主标题和正文层级；卡片页头与正文增加内边距，并缩短移动端说明避免挤压换行。
- `/app/validation` 手机端隐藏全局悬浮 AI 启动器，由工作流区提供 44px 的行内“问 AI”入口。
- 顶层 `CLAUDE.md` 增加所有新增和改版页面的默认审美与生产级质量门禁，后续开发无需用户再次提醒。
- 迁移正式 head 和部署脚本同步更新到 `088_validation_evidence_loop`。

### 验证

- 出海验证相关后端最终专项：`28 passed`；证据决策服务覆盖率：`97%`。
- 后端全量：`1283 passed, 4 skipped`；全量中 2 个失败已分别定位，OpenAPI 契约修复后通过，图片托管用例在缩短 Windows 临时路径后通过。
- 前端全量：`85 files / 289 tests passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- 首屏资源预算门禁：通过（总 gzip 资源不超过 256 KB）。
- Alembic SQLite 空白库升级到 `088_validation_evidence_loop`：通过。
- 真实浏览器闭环：首页输入 → 注册 → 今日 Agent 恢复 → 创建验证实验 → 生成并发布验证页 → 访客留资 → 补录凭证 → 生成“建议继续”决策 → 刷新后持久化。
- 新版真实浏览器：美国市场英文实验生成英语公开页，内部验证假设未泄露；客户文案可编辑并保存；桌面和 390px 手机视口无横向溢出。
- 最终截图：`public-desktop-1440.png`、`public-mobile-390.png`、`public-mobile-390-form.png`、`workbench-desktop-top-1440.png`、`workbench-desktop-panels-1440.png`、`workbench-mobile-top-390.png`、`workbench-mobile-panels-390-final.png`、`workbench-mobile-workflow-390-final.png`。

### 当前边界

- 本阶段未接通真实广告账户激活、营销活动自动关联和 Meta OAuth；仍按原投放中心边界明确显示权限缺口。
- 公开页自动回收 E0-E2；E3/E4 需要工作区补录并附凭证，未接入第三方支付或 CRM 回调。
- 当前改动仍在工作区，未提交远程、未部署生产。

## v1.8.2 - 2026-12-15

### 交付主题

修复素材中心右侧详情图加载后又被重置为不可见的问题，并优化详情预览等待体验。

### 业务变化

- 素材列表查询更新导致素材对象重建、但图片 URL 未变化时，详情图不再被错误重置为透明。
- 浏览器已从缓存完成加载的图片会通过 `img.complete` 恢复为可见，不再等待一次不会触发的 `onLoad`。
- 右侧 1280px 详情预览完成前，先显示网格已缓存的 480px 缩略图，不再出现大面积空白。
- 鼠标悬停、键盘聚焦或触摸按下素材卡时提前预取详情预览图，缩短点击后的等待时间。

### 技术与数据

- `MaterialImage` 使用候选 URL 签名判断是否真的切换素材，避免把新数组误判成新图片。
- 详情组件增加缩略图占位层，预览图加载完成后在原位置淡入。
- 新增详情预览预取缓存，最多保留 128 个图片对象，失败后自动移除以便重试。
- 前端专项用例增加候选签名稳定性和详情占位地址检查。
- 不需要数据库迁移或新增后端依赖。

### 验证

- 素材中心前端专项：`9 passed`。
- 前端全量：`82 files / 275 tests passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- 真实浏览器：切换素材并往返 Tab 后，详情预览保持可见，宽度 `1280`、`opacity=1`，控制台错误 `0`。
- 线上生产前端 chunk 已包含 `naturalWidth`、`complete`、`onPointerEnter` 与 `onPointerDown` 修复逻辑。
- `git diff --check`：通过。

### 当前边界

- 本轮修复已提交并推送 `main`，由 GitHub Actions 自动部署到生产。
- 线上旧素材仍建议在下次部署后执行派生图回填脚本，提前生成历史 `preview` 文件。
- 仓库未安装 `eslint`，`npm run lint` 仍无法执行。

## v1.8.1 - 2026-12-15

### 交付主题

素材中心图片加载性能：原图、详情预览图和网格缩略图分层加载，图片与视频接口按 Tab 隔离，并补齐素材游标分页。

### 业务变化

- 素材中心图片网格只加载 480px WebP 缩略图，不再为小卡片下载原始大图。
- 右侧图片详情加载 1280px WebP 预览图，“打开原图”和下载时才加载原图。
- 图片 Tab 只请求图片素材和图片历史；单镜视频与营销成片接口延迟到进入视频 Tab 才发起。
- 图片历史加载较慢时不再阻塞已返回的素材展示，视频接口加载状态也不会再占住图片区域。
- 缩略图加载失败会按预览图、原图进行一次降级，最终失败显示稳定占位。
- 素材中心每页加载 24 条，滚动到列表末端后继续加载，其他页面仍保持原全量列表行为。
- 旧素材无需数据库迁移，首次访问时自动生成派生图；也可以在上线后运行回填脚本批量补齐。

### 技术与数据

- 新增 `image_derivatives.py`，固定生成 `grid-480.webp` 和 `preview-1280.webp` 两种规格，保持比例、不放大、保留透明通道，并采用临时文件原子替换。
- 新增受保护接口 `/api/v1/images/assets/{id}/thumbnail` 和 `/preview`，继续校验短时媒体令牌、用户、资源和工作区归属。
- 上传、白底处理、AI 生成和移动端素材写入都会生成派生图；失败只记录日志，不阻断原图入库和访问。
- 派生接口返回 `Cache-Control: private, max-age=300` 和校验缓存头；异常回退原图时返回 `no-store`，避免把原图缓存成缩略图。
- 媒体签名改为 15 分钟时间桶，同一资源在时间桶内返回稳定 URL，权限声明和作用域不变。
- 媒体签名复用项目已声明的 `python-jose`，不新增运行时依赖。
- `/images/assets` 新增可选 `limit`、`cursor`，响应新增 `has_more`、`next_cursor`，按创建时间和 ID 倒序稳定分页。
- 新增 `backend/scripts/backfill_image_derivatives.py`，默认 dry-run，使用 `--apply` 幂等回填。

### 验证

- 后端新增 TDD 专项：`14 passed`；新增派生与媒体逻辑覆盖率：`93%`。
- 后端全量：`1276 passed, 4 skipped`。
- 前端全量：`81 files / 271 tests passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- 真实浏览器验收：首屏图片节点共 12 个，其中 11 个缩略图、1 个详情预览图、0 个原图，全部加载完成。
- 真实浏览器验收：图片 Tab 首屏未请求视频接口，切换视频 Tab 后才发起视频查询；控制台错误数 `0`。
- 验收截图：`design-previews/2026-12-15-materials-media-performance/materials-desktop.png` 与 `materials-mobile.png`，无横向溢出。
- 本地样例接口：原图 12,094B、缩略图 3,070B、预览图 7,910B；缩略图响应含 ETag。
- `python scripts/backfill_image_derivatives.py --help` 与 dry-run：通过。
- `git diff --check`：通过。

### 当前边界

- 仓库未安装 `eslint` 可执行文件，`npm run lint` 仍无法运行。
- 私有素材没有启用香港 Nginx 公共边缘缓存；当前依赖小尺寸文件、私有浏览器缓存和稳定时间桶 URL。
- 上线后需要在生产源站执行一次回填脚本；未执行前旧素材会在首次访问时按需生成，首次访问略慢。

## v1.8.0 - 2026-12-14

### 交付主题

营销利润生产闭环第二阶段：Shopify 点击归因、订单与退款即时利润、
利润日事实物化、数据新鲜度、利润建议和 App 经营摘要。

### 业务变化

- 新增 Shopify Theme App Extension，把广告落地页的 `veya_click_id`
  本地保存 7 天并写入 Cart Attributes，最终进入订单 Note Attributes。
- Shopify `orders/paid`、`orders/updated` 事件会即时更新订单利润事实，
  不再只依赖每 6 小时全量同步。
- `refunds/create` 事件会按订单 ID 读取真实订单并更新退款、净收入和利润。
- 利润日事实新增自动物化和手动重建，最近 7 天每 30 分钟自动重算。
- 广告事实超过 6 小时未更新时返回 `stale`，并显示最近广告同步与订单更新时间。
- 新增活动级利润建议：完整数据下负贡献利润建议暂停，高 ROI 且正贡献利润建议放量。
- 利润建议重复刷新保持幂等，不覆盖已接受或已拒绝历史。
- 新增 App 经营摘要接口，只返回一条结论、首要问题和最多两个动作。
- Web 营销决策页新增“利润建议”和“重建日事实”入口。

### 技术与数据

- `IntegrationEvent` Worker 现在把订单和退款事件直接接入订单利润事实层。
- Shopify 订单读取新增单订单 API，退款事件无需等待后续全量同步。
- 新增 `materialize_marketing_profit_facts`，按活动、投放、创意、日期和
  基准币幂等生成利润日事实。
- 调度器新增 `marketing_profit_materialize`，与其他节点使用跨进程锁隔离。
- `MarketingProfitDailyFact` 的利润和 ROI 字段支持 `null`，不完整数据
  不再写入虚假零利润。
- 新增利润决策服务，仅处理 `data_quality=complete` 的活动。
- 新增 `/marketing/profit/materialize`、`/decisions/refresh`、
  `/decisions` 和 `/app-summary` 接口。
- Shopify Theme Extension 不读取客户邮箱、电话、地址或支付信息。

### 验证

- TDD 第二阶段专项：`8 passed`。
- 新增与既有营销利润组合覆盖率：`82%`。
- 后端全量：`1261 passed, 4 skipped`。
- 前端全量：`81 files / 268 tests passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- Alembic 空库升级到 `087_marketing_profit`：通过。
- `git diff --check`：通过。

### 当前边界

- Shopify Theme App Extension 仍需在真实开发店铺安装并完成一次真实下单验收。
- Shopify Payments 实际 payout、手续费和 chargeback 的自动对账尚未接入，
  当前费用仍以配置费率作为估算依据。
- Google Ads 真实暂停、恢复和预算修改仍需生产广告账户验收。
- Meta、TikTok、Amazon Ads 尚未接入同一自动报表与利润适配器。
- `npm run lint` 仍因仓库未安装 `eslint` 无法执行。

## v1.7.0 - 2026-12-13

### 交付主题

营销投放利润闭环：把视频广告、店铺订单、退款、成本、汇率、归因和
受控广告动作连接成可审计的贡献利润链路。

### 业务变化

- 营销决策页新增“投放经营结果”，按日期范围展示广告花费、店铺净收入、
  贡献利润、ROAS、贡献利润 ROI、归因覆盖率和数据完整度。
- 利润未知时显示“待补全”，不再把缺失成本或汇率显示成零利润。
- 支持按活动与创意查看贡献利润，可定位拖累利润的素材。
- 新增利润口径配置，可设置平台费率、支付费率、固定费、履约成本、
  汇率和 SKU 成本版本。
- Shopify 订单自动进入利润事实层，同一店铺订单重复同步只更新原记录。
- YouTube/Google Ads 支持手动和每小时自动拉取日级报表，并同步视频观看
  与四分段完播指标。
- 广告最终 URL 使用第一方 `veya_click_id` 跳转，点击后记录触点和透传参数，
  Shopify 订单可按点击标识完成唯一主归因。
- 营销 Agent 新增真实利润查询工具，只能解释确定性结果，不能自行猜测 ROI。
- 新增暂停、恢复、修改日预算三个受控广告动作，执行前必须预检和确认，
  执行后必须回读 Google Ads 状态。

### 技术与数据

- 新增广告事实、订单利润、点击归因、汇率、SKU 成本、利润设置和日级利润
  事实表，迁移版本为 `087_marketing_profit`。
- 金额使用 `Numeric/Decimal` 保存，区分原币、基准币、汇率和来源。
- 广告平台收入仅作为诊断字段；贡献利润以交易平台订单和退款为收入事实。
- 贡献利润公式固定为 `profit-v1`：净收入减去商品、头程、包装、履约、
  平台费、支付费和其他变动成本，再减广告花费。
- 旧 `shopify_orders` 累计快照不再进入营销日事实刷新，避免 30 天窗口
  被重复累加。
- `AdLaunchDraft` 新增营销活动关联、平台状态、版本和状态同步时间。
- 广告动作复用 `ActionRun` 的预检、确认、执行、回读和幂等机制。
- 调度器新增 `youtube_ads_metrics_sync`，每小时同步最近两天并隔离账户失败。
- 修复 Windows 长路径导致的 App 图片和语音私有存储写入失败。

### 验证

- TDD 新增营销利润、订单同步、广告报表、归因、Agent、广告动作专项：
  `28 passed`。
- 新增逻辑层覆盖率：`82%`。
- 后端全量：`1252 passed, 4 skipped`。
- Windows 长临时目录下的公共图片用例已用短 basetemp 单独复跑通过。
- Alembic 从空 SQLite 数据库升级到 `087_marketing_profit`：通过。
- 前端全量：`80 files / 267 tests passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- `git diff --check`：通过。

### 当前边界

- 仓库 `npm run lint` 失败，原因是开发依赖未安装 `eslint`，不是本次代码报错。
- 真实 Google Ads 报表拉取、暂停、恢复和预算修改仍需生产广告账户验收。
- Meta、TikTok、Amazon Ads 尚未接入同一自动报表适配器。
- 当前 ROI 是已归因广告贡献利润 ROI；因果增量 ROI 仍需对照组或 holdout。

# Web 发布记录

## v1.4.15 - 2026-12-15

### 交付主题

统一 VeyaShip 的中文品牌表达，将“跨境运营台”调整为“AI 出海工作台”。

### 业务变化

- 侧栏品牌标签更新为“AI 出海工作台”。
- App 登录页与下载提示统一使用“一天的出海工作”。
- 中文品牌标语改为“一体化 AI 出海工作台”，覆盖商品、硬件、软件和服务。
- 行业介绍和 SEO 内容继续保留“跨境电商”关键词。

### 技术变化

- 统一 Web 侧栏、页面标题、Meta Description、下载提示和移动端登录页文案。
- 更新中文品牌标语和 `DESIGN.md` 品牌约束。
- 新增品牌文案契约测试，防止后续页面再次混用旧标签。

### 验证

- 品牌文案前端专项：`2 passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。

### 当前边界

- 仅调整品牌和中文展示文案，不改变功能、权限和接口。

## v1.4.14 - 2026-12-11

### 交付主题

版本公告改为用户可读的发布说明，不再向用户暴露内部技术变更。

### 业务变化

- 版本详情标题改为本次更新的用户价值，不再使用泛化的“版本更新”。
- 用户公告只展示“新增”“改进”“修复”，移除接口、调度器、worker、
  测试和文件路径等技术信息。
- 内部变更报告继续保留完整技术记录，与用户公告彻底分离。

### 技术变化

- 新增独立用户公告数据源 `backend/app/data/user_release_notes.json`。
- 内部报告解析仅用于审计和测试，不再直接生成用户页面和通知正文。
- 公告校验限制版本格式、发布日期和三类用户变更分组。
- 新版本由调度器每 5 分钟检查并按工作区幂等分发。

### 验证

- 用户公告、版本解析、通知分发与既有通知后端专项：`11 passed`。
- 通知、动作运行时、工作项与时区回归：`24 passed`。
- 版本分发与调度器注册专项：`21 passed`。
- 通知深链与版本详情前端专项：`6 passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。

### 当前边界

- 新版本用户公告需要在发布前维护独立公告文件。
- 内部变更报告继续由工程交付流程维护。
- 真实浏览器截图尚未执行。

## v1.4.13 - 2026-12-11

### 交付主题

修复通知详情跳转，并新增正式版本公告、自动通知和版本详情页。

### 业务变化

- 今日计划、日结和 Agent 工作项通知会打开对应详情，不再落到首页。
- 新版本发布后自动向工作区成员推送一条版本公告。
- 用户可以从通知直接查看版本号、发布日期、功能改进和问题修复。

### 技术变化

- 兼容 `/plan`、`/t/{id}`、`/task/{id}` 和 `veyaship://task/{id}` 历史深链。
- 从 `VeyaShip_CHANGE_REPORT.md` 顶部第一个正式版本解析公告内容。
- 新增受保护的版本列表、最新版本和指定版本详情接口。
- 调度器每 5 分钟同步最新版本，并在部署启动后立即检查一次。
- 按工作区、用户和版本幂等去重，重启和多 worker 不会重复通知。
- 日计划测试改用上海业务日，避免凌晨 0 至 8 点 CI 偶发误判为昨日。

### 验证

- 版本解析、通知分发与既有通知后端专项：`10 passed`。
- 通知、动作运行时和工作项回归：`20 passed`。
- 日计划时区回归：`3 passed`。
- 通知深链与版本详情前端专项：`6 passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。

### 当前边界

- 版本公告仍以变更报告为唯一事实源，不提供在线编辑后台。
- 仅同步报告顶部最新版本，历史版本不会因重复部署再次推送。
- 版本详情页已完成构建与静态契约测试，真实浏览器截图尚未执行。

## v1.4.12 - 2026-12-03

### 交付主题

简化 YouTube 与 Google Ads 连接流程，把自动发现、账户选择和恢复动作收口为
一次性体验。

### 业务变化

- 只有一个频道和一个 Google Ads 账户时，授权后自动完成连接，不再显示额外选择。
- 存在多个频道或广告账户时，只在页面选择一次，并保存到当前工作区。
- Google Ads 选项展示账户名称、Customer ID、币种和经理账户标识，不要求手填 ID。
- 没有广告账户时只显示“打开 Google Ads”和“重新检查”两个动作。
- “重新检查”复用已保存 Token，不会再次弹出 Google 授权。
- 授权成功或失败会返回原始投放页面和草稿查询参数。
- 同一用户切换到新 Google 连接后，旧连接保留记录但标记为 `superseded`。

### 关键逻辑

- OAuth 请求增加 `select_account`，允许用户主动选择 Google 登录身份。
- 回调读取全部 YouTube 频道和 Google Ads Customer ID，并查询广告账户详情。
- 单候选自动进入 `active`；多候选进入 `pending_selection`；无广告账户进入
  `needs_ads_account`。
- 用户提交的频道和 Customer ID 必须来自本次授权结果。
- 构建广告时优先使用用户选择的 Customer ID，环境变量只作为兜底。
- 只读刷新和重新授权严格分离，检查连接状态不会触发权限弹窗。

### 验证

- YouTube 连接、投放草稿和部署契约后端专项：`32 passed`。
- 广告中心、连接恢复、性能与客户端版本前端专项：`17 passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- Python 编译检查：通过。

### 当前边界

- 频道与 Google Ads 的关联状态仍由 Google Ads 创建草稿时做最终校验。
- Google OAuth 应用处于测试模式时，仅 Test users 可以完成授权。
- 真实 OAuth、账户候选读取和 Google Ads 草稿创建需要生产账号线上验收。

## v1.4.11 - 2026-12-01

### 交付主题

修复生产 YouTube 授权提示“Google OAuth 应用尚未配置完整”，并处理发布后
浏览器标签页长期运行旧前端的问题。

### 业务变化

- 生产部署会自动注入 Google OAuth Client、Client Secret、Callback 和
  Google Ads Customer ID。
- 缺少任一 OAuth 配置时部署直接失败，不再把错误留到用户点击授权后才暴露。
- 投放中心会直接显示“授权服务未配置”“连接读取失败”或
  “未发现可访问 Google Ads 账户”，不再只显示模糊的“没有权限”。
- 页面重新获得焦点时会检测新构建；发现入口 chunk 变化后自动刷新，
  避免继续运行旧版投放页。

### 技术变化

- GitHub Actions 新增 `GOOGLE_OAUTH_CLIENT_ID`、
  `GOOGLE_OAUTH_CLIENT_SECRET`、`GOOGLE_OAUTH_REDIRECT_URI` 和
  `GOOGLE_ADS_CUSTOMER_ID` Secret 注入。
- 部署脚本在启动前校验 `.env` 中三个 Google OAuth 字段非空。
- 新增客户端构建版本检测，通过比较当前模块入口与新 `index.html` 哈希入口
  判断标签页是否过期。
- 新增部署契约和客户端版本检测测试。

### 验证

- 后端相关专项：`26 passed`。
- 前端相关专项：`17 passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- 部署脚本与 GitHub Actions YAML 语法检查：通过。

### 当前边界

- Google OAuth 应用仍处于测试模式时，只有已加入 OAuth Test users 的 Google
  账号可以授权。
- 真实 Google Ads 创建仍只允许暂停草稿，不启用 Campaign，不产生广告费。

## v1.4.10 - 2026-11-30

### 交付主题

补齐 YouTube 暂停草稿的受众定向与重复提交保护，降低首次线上 Google Ads
真实创建失败的概率。

### 业务变化

- 用户确认的目标市场和广告语言会写入 Demand Gen 广告组正向定向，
  不再只保存在 VeyaShip 投放草稿里。
- 同一个草稿创建暂停草稿后再次提交，不重复创建第二套 Campaign。
- 投放列表显示 Google Ads Campaign ID 和具体失败原因。
- Google Ads 返回字段错误时，页面显示字段路径与错误码，便于线上定位。

### 技术变化

- 增加当前产品支持国家与语言到 Google Ads 常量的稳定映射。
- Demand Gen Ad Group 固定为 `ENABLED`，Campaign 仍由服务端固定为 `PAUSED`，
  不存在启用 Campaign 的代码路径。
- 移除创建请求中不可写的 `biddingStrategyType` 字段，继续使用 `targetCpa`。
- Mutate 响应改为按结果类型读取 Campaign、Ad Group 和 AdGroupAd，
  不再依赖容易受定向条件数量影响的固定下标。
- 新增 `paused_ready` 幂等回放，返回原 Campaign ID 并标记
  `idempotent_replay=true`。
- 新增受众数据损坏、国家或语言不受支持时的可读中文错误。

### 验证

- YouTube 广告与投放草稿后端专项：`23 passed`。
- 广告中心前端专项：`7 passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- Python 编译检查：通过。
- 真实 Google Ads Mutate 未在本地执行；由用户使用生产账号进行线上验收。

### 当前边界

- Google Ads 当前自动写入国家和语言定向；年龄和兴趣仍作为平台确认快照保存，
  尚未映射到 Google Ads 兴趣受众目录。
- Campaign 仍只能创建为暂停状态，不会产生曝光或广告费。

## v1.4.9 - 2026-11-30

### 交付主题

一次性接通 YouTube 广告第一阶段真实链路：Google OAuth、加密 Token、
YouTube 视频上传、Google Ads `validateOnly` 和暂停 Demand Gen 草稿。

### 业务变化

- 投放中心新增 Google 账号连接、重新连接和 YouTube 频道状态展示。
- 已完成营销视频可上传为 YouTube `unlisted` 视频。
- 保存的 YouTube 投放草稿支持“验证构建”和“创建暂停草稿”。
- `validate` 模式只验证请求，不创建 Google Ads 资源。
- `paused` 模式创建暂停 Campaign、Ad Group、视频/Logo Asset 和视频广告，
  不产生曝光或广告费。
- 页面明确提示当前只能创建暂停草稿，不存在启用广告的按钮。

### 技术变化

- 新增 `/api/v1/ad-launches/youtube` OAuth、连接、上传和构建接口。
- OAuth state 绑定用户和工作区，10 分钟过期。
- Google access/refresh token 使用 Fernet 密文写入 `platform_connections`。
- Token 到期前自动刷新；失效后标记 `needs_reconnect`。
- 断开连接调用 Google revoke 并标记本地连接撤销。
- YouTube 上传使用 Data API `videos.insert` resumable upload。
- Google Ads 使用 v26 REST `googleAds:mutate`，Campaign 状态在服务端固定为
  `PAUSED`，用户输入不能覆盖。
- Google Ads Customer ID 可通过配置指定，或自动读取当前 OAuth 用户可访问账户。
- 新增正式行为规格 `specs/youtube-ad-launch/spec.md`。

### 验证

- YouTube 广告与投放草稿后端专项：`20 passed`。
- 广告中心前端专项：`7 passed`。
- 前端 TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- 后端 Python 编译检查：通过。
- 真实 Google OAuth、上传和 Ads mutate 由用户在线上验证；本地不触发外部计费。

### 当前边界

- 不提供启用广告或真实发布开关的接口。
- Google Ads 只创建 Demand Gen 暂停草稿；真实投放需后续单独验收。
- Google Ads 预算金额按广告账户币种解释，当前不执行实时汇率换算。
- 外部测试账号或 OAuth Test users 的 refresh token 仍受 Google 测试模式限制。

## v1.4.8 - 2026-11-30

### 交付主题

修复营销成片合成时因镜头缺少音频流导致的“营销视频标准化失败”。

### 业务变化

- 无音频的 AI 镜头会自动补静音轨，不再导致整条营销视频失败。
- 有音频的镜头继续保留原音轨，并统一裁剪到目标镜头时长。
- 标准化失败时返回 FFmpeg 的具体错误，不再只显示笼统提示。

### 技术变化

- 新增镜头音频流探测。
- 多镜头 xfade/acrossfade 合成前补齐缺失音轨。
- 所有视频和音频先裁剪并重置时间轴，避免供应商时长偏差造成转场失败。
- 保留 H.264/AAC 和 `+faststart` 浏览器播放标准化。

### 验证

- 营销视频合成专项：`9 passed`。
- 真实 FFmpeg 测试：一个无音频镜头 + 一个有音频镜头成功合成
  `82,444 bytes` MP4。
- 按要求未运行全量测试。

## v1.4.7 - 2026-11-30

### 交付主题

修复视频供应商未配置时营销方案被错误拦截的问题，并确保成片渲染失败时不会
残留无效视频任务。

### 业务变化

- 未配置 MiniMax / 即梦时，营销方案和专业分镜仍可正常创建。
- 方案生成只扣除 1 积分，不再要求视频供应商已配置。
- 没有视频服务时，成片按钮显示“视频服务待配置”并禁用。
- 渲染阶段仍会阻止真实视频任务；未配置供应商时不创建任务、不扣视频积分。

### 技术变化

- 营销方案和专业分镜创建接口不再检查视频供应商配置。
- `start_marketing_project` 在创建任务前预检供应商，避免供应商未配置时写入残留任务。
- 新增纯函数 `canGenerateMarketingPlan`，让方案生成条件与成片渲染能力解耦。
- 新增后端回归测试，覆盖无视频供应商时方案/分镜可创建、渲染被拦截。

### 验证

- 营销视频与专业分镜测试：`34 passed`。
- Agent 能力循环与工作区隔离回归：`21 passed`。
- 前端全量：`77 files / 258 tests passed`。
- TypeScript 类型检查：通过。
- Vite 生产构建：通过。
- `npm run lint` 未执行成功：仓库未安装 `eslint` 命令，属于既有工具配置缺口。

## v1.4.6 - 2026-11-30

### 交付主题

新增 YouTube 投放与 Google Ads 个人开发者内部测试的完整申请清单，并根据 2026 年
官方变化修正 Developer Token 已停用后的接入流程。

### 文档变化

- 新增 `docs/integrations/YouTube投放与Google Ads内部测试申请清单-2026-11-30.md`。
- 清单覆盖 Google Cloud Project、OAuth Client、OAuth Scope、Test users、YouTube
  频道、Google Ads 测试经理/客户账户、频道关联、生产化权限和官方申请链接。
- 更新 `docs/integrations/meta-youtube-ads-permissions.md`，移除“新接入必须申请
  Developer Token”的过期前置条件，并增加新清单入口。
- 明确 External + Testing 的 refresh token 会在 7 天后过期，Google Ads 测试账户
  不产生真实曝光、花费和转化数据。

### 验证

- 已对照 Google 官方 Developer Token、Access Levels、Test Accounts、OAuth Audience
  和 YouTube Upload 文档核对当前流程。
- 本次仅修改 Markdown 文档，未修改运行时代码和环境变量。

### 当前边界

- OAuth callback、Token 交换与刷新、YouTube 上传 Adapter、Google Ads 测试广告
  Adapter 和效果回收仍未实现。
- 当前 `GOOGLE_ADS_DEVELOPER_TOKEN` 仍是代码中的遗留配置，后续实现需改为 Cloud
  Project access level 和相关 OAuth/账户检查。

## v1.4.5 - 2026-11-30

### 交付主题

新增 P0 营销决策中心，把单活动效果快照汇总为跨活动、跨渠道营销事实，
并生成可确认的放量、暂停、创意优化和继续观察建议。

### 业务变化

- 运营侧栏新增“营销决策”，路由 `/app/marketing`。
- 页面以待处理决策为主角，展示建议、原因、置信度、花费、收入、ROAS 和 CVR。
- 支持接受或暂不采用建议；本轮不会修改真实广告或自动扣费。
- 新增营销效果汇总和数据健康，区分无数据、正常和过期状态。
- 展示 Meta、TikTok 等渠道的花费、收入、ROAS、订单、曝光和点击。
- 展示归因窗口、基础币种、时区、ROAS 止损线和最小样本口径。

### 技术变化

- 新增 `MarketingPerformanceDailyFact`、`MarketingDecisionRecommendation`
  和 `MarketingReportingSettings` 模型。
- 新增 `086_marketing_decision` 迁移。
- 新增 `POST /api/v1/marketing/decisions/refresh`、
  `GET /api/v1/marketing/overview`、`GET /api/v1/marketing/decisions`、
  `PATCH /api/v1/marketing/decisions/{id}` 和报表设置接口。
- 旧 `marketing_performance_snapshots` 可幂等归一化到统一事实表。
- 规则引擎先检查样本门槛，再根据 ROAS、CVR、点击和订单生成决策。
- 决策保存证据 JSON、严重度、置信度、确认人和确认时间。
- 新增行为规格 `specs/marketing-decision-center/spec.md`。

### 验证

- 营销决策专项后端：`5 passed`。
- 后端 P0 逻辑覆盖率：`94%`。
- 前端营销决策规则覆盖率：`89.36%`。
- 前端营销决策、导航专项：`10 passed`。
- 营销决策、出海验证、投放中心和迁移门禁组合回归：`31 passed`。
- 前端全量：`77 files / 257 tests passed`。
- TypeScript、Vite 生产构建、设计源码 lint：通过。
- 后端全量：`1174 passed / 6 failed / 4 skipped`。6 个失败均为
  可独立复现的既有 Windows 临时文件路径和每日计划用例，与营销决策中心无关。
- 真实浏览器：`1440 × 1000`、`390 × 844`；
  手机页面与文档宽度均为 `390`，无横向溢出。
- 已真实验证：两条旧快照汇总为 2 条营销事实、总收入 `$465`、
  总花费 `$210`、ROAS `2.21×`，生成 1 条放量和 1 条止损建议，
  接受建议后状态持久化。
- 页面控制台错误数：`0`。
- Alembic 唯一 head：`086_marketing_decision`。

### 当前边界

- P0 只使用已有活动效果快照、CSV 和手工录入数据。
- 平台归因收入与店铺确认收入分别保存，尚未执行订单级去重。
- 尚未自动修改广告预算、受众或暂停广告。
- Google Ads / YouTube 自动效果回收和验证页转化事件仍属 P1。

## v1.4.4 - 2026-11-30

### 交付主题

新增通用“出海验证”一级入口，用最低成本验证硬件、实体商品、软件或服务是否值得继续出海。

### 业务变化

- 经营侧栏在“今日 Agent”之后新增“出海验证”。
- 用户可按商品类型、目标市场、价格、目标客户、验证假设、证据等级和测试预算创建实验。
- 高客单硬件默认使用可退款预订，实体商品、美妆、软件和服务分别使用不同的承接动作。
- 每个实验自动生成痛点场景、真实演示和使用结果三个创意方向。
- 自动生成目标证据、必需素材、继续/调整/停止条件和测试预算停止线。
- 商品详情新增“验证市场”，可直接带入当前商品创建实验。
- 实验保存后可刷新读取，并显示历史实验和当前验证计划。

### 技术变化

- 新增 `MarketValidationExperiment` 模型和 `085_market_validation` 迁移。
- 新增 `GET /api/v1/market-validations`、`POST /api/v1/market-validations`
  和 `GET /api/v1/market-validations/{id}`。
- 创建接口要求 `Idempotency-Key`，同键同内容返回原实验，同键不同内容返回 409。
- 新增确定性验证计划生成器，不依赖外部模型即可生成商品类型化承接动作和停止条件。
- 商品关联只接受当前用户、当前工作区商品；越权按不存在处理。
- 新增 `/app/validation` 页面及经营组导航，商品详情通过
  `/app/validation?product_id=...` 深链带入商品名称。
- 新增中文产品方案 `出海机会验证产品方案.md` 和行为规格 `specs/market-validation/spec.md`。

### 验证

- 出海验证后端专项：`12 passed`，逻辑覆盖率 `88%`。
- 投放中心与出海验证组合回归：`25 passed`。
- 前端全量：`75 files / 251 tests passed`。
- 前端验证规则覆盖率：`81.03%`。
- TypeScript、Vite 生产构建、设计源码 lint：通过。
- 真实浏览器：`1440 × 1000`、`390 × 844`；
  `390` 宽度下页面与文档宽度均为 `390`，无横向溢出。
- 已真实验证：商品详情“验证市场”深链带入、硬件 E3 可退款预订计划、三个创意方向、
  停止条件、实验保存和刷新后读取。
- Alembic 唯一 head：`085_market_validation`。
- 后端全量首轮：`1168 passed / 7 failed / 4 skipped`。其中 1 个为本次迁移
  revision 字符串超长，已改为 `085_market_validation` 并通过迁移门禁专项；
  剩余 2 个既有每日计划用例和 4 个 Windows 临时文件路径用例可独立复现，
  与出海验证无关。

### 当前边界

- 尚未生成公开验证落地页。
- 尚未接入留资、预订、试用和付款转化事件。
- 验证实验暂不自动创建真实 Meta / YouTube 广告。
- 自动继续、调整或停止报告仍待效果数据链路完成后接入。

## v1.4.3 - 2026-11-29

### 交付主题

新增 Meta 与 YouTube 广告投放中心、权限申请清单、预算与受众确认，以及可持久化
且幂等的投放草稿链路。

### 业务变化

- AI 创作侧栏新增“投放中心”，同时提供 Meta 广告与 YouTube 广告两个入口。
- 渠道页真实展示应用凭据、OAuth scope、业务验证、Developer Token 和广告账户条件。
- 已完成营销视频旁新增“投放 Meta”和“投放 YouTube”，可直接进入投放中心并预选视频。
- 投放草稿支持目标、市场、语言、视频、日预算、币种、投放天数、年龄和兴趣配置。
- 用户必须分别确认预算与受众；修改预算或核心受众后旧确认自动失效。
- 渠道权限未完成时只保存草稿，不显示“投放成功”，不创建真实广告，也不产生广告费。

### 技术变化

- 新增 `AdLaunchDraft` 模型和 `084_ad_launch_drafts` 迁移。
- 新增 `GET /api/v1/ad-launches/overview`、`GET /api/v1/ad-launches` 和
  `POST /api/v1/ad-launches`。
- 创建草稿要求 `Idempotency-Key`；同键同内容返回原草稿，同键不同内容返回 409。
- 草稿保存用户确认快照和 SHA-256 参数指纹，预算按 `日预算 × 天数` 计算。
- 视频关联只接受当前用户、当前工作区且状态为 `succeeded` 的营销视频。
- 新增 `Meta / YouTube 广告权限申请清单`，记录 OAuth scope、Google Ads Developer
  Token、Business 验证和用户广告账户条件。
- 新增 `AD_LAUNCH_LIVE_PUBLISH_ENABLED`、Meta 与 Google Ads 应用凭据环境变量；
  当前真实发布实现未接入，渠道始终保持不可真实发布状态。

### 验证

- 投放中心专项：`13 passed`。
- 后端专项覆盖率（`COVERAGE_CORE=sysmon`）：
  `ad_launches.py 93%`、`ad_launch_catalog.py 100%`。
- 前端全量：`73 files / 244 tests passed`。
- TypeScript、Vite 生产构建和设计源码 lint：通过。
- 真实浏览器：`1440 × 1000`、`768 × 1024`、`390 × 844`。
- 移动端页面宽度 `390`，文档宽度 `390`，无横向溢出。
- 已完成视频深链自动预选、预算/受众确认、草稿保存、刷新后仍存在。
- 页面控制台错误数：`0`。
- Alembic 唯一 head：`084_ad_launch_drafts`。
- 后端全量：`1152 passed / 4 failed / 4 skipped`。4 个失败均为 Windows
  当前 worktree 的移动端临时文件写入/替换路径问题，与投放中心无关；
  投放中心专项全部通过。

### 当前边界

- 尚未接收 Meta / Google OAuth 回调，也未保存用户广告账户 Token。
- 尚未调用 Meta Marketing API 或 Google Ads API 创建真实广告。
- YouTube 视频上传、Google Ads Campaign、Ad Group、Video Ad 和效果回收仍在后续阶段。
- 应用凭据存在不等于用户广告账户已连接，草稿会持续显示“待完成渠道授权”。

## v1.4.2 - 2026-11-29

### 交付主题

视频工作台生成页直接分析 Facebook 创意趋势，并一键写入当前创意方案。

### 业务变化

- 营销成片生成页新增 Facebook 创意趋势面板，不再跳转营销 Agent。
- 面板直接读取当前商品名称、市场和语言，分析近 14 天 Facebook 公开内容。
- 分析结果在当前页面展示样本量、优势形式、最高互动开头和观察模式。
- 点击“应用到创意方案”会把推荐钩子、镜头结构和创作约束写入当前视频创意输入。
- 商品名称、市场或语言变化后自动清除旧结果，避免复用错误商品趋势。

### 技术变化

- 新增 `POST /api/v1/creative-trends/analyze` 预览接口，不要求营销活动，
  不写活动快照，供视频工作台直接调用。
- 新增视频页内联趋势面板 `CreativeTrendInlinePanel`。
- 新增 `buildVideoIdeaFromCreativeTrend`，把结构化趋势结论确定性地转换为
  视频创意提示，不依赖第二次模型改写。
- 移除视频页跳转营销 Agent 的临时入口方案。

### 验证

- 后端趋势预览、创意趋势和 Agent 路由组合：`34 passed`。
- 前端全量：`71 files / 237 tests passed`。
- TypeScript（CI 配置）与 Vite 生产构建：通过。
- 真实页面检查：`1440 × 1000`、`390 × 844`、`375 × 812`。
- 页面内入口、空商品名禁用态、分析错误态均可见且无重叠或横向溢出。

### 发布

- 提交：`47020da feat(video): add inline Facebook creative trend analysis`。
- GitHub Deploy：`46275320512`，结果 `success`。
- GitHub CI：`46275320532`，结果 `success`。
- 生产前端资源已包含“分析公开趋势”和“应用到创意方案”。
- 生产趋势预览接口未登录返回 `401`。
- 生产服务：`active`，公网健康检查 `healthy`。

## v1.4.1 - 2026-11-29

### 交付主题

修复营销 Agent 已显示“Facebook 爆款创意”入口、但模型工具清单未包含
`analyze_facebook_creative_trends` 的问题。

### 根本原因

- 工具本身已注册并可在执行层运行，但 `MARKETING_ALLOWED_TOOLS`
  营销工作区白名单漏掉了该工具。
- 模型收到的工具列表经过工作区过滤，因此在生产对话中判断“没有 Facebook
  公开内容工具”，最终返回“现有工具无法支持这项分析”。
- 上一轮只验证了趋势卡预置数据、服务层、路由和快照，没有验证真实 ReAct
  工具清单，这是本地验收缺口。

### 修复内容

- 把 `analyze_facebook_creative_trends` 加入营销工作区允许工具。
- 营销系统提示明确要求 Facebook/Meta 公开帖子、视频、评论、爆款创意和趋势分析
  必须调用该工具；没有营销活动时先提示选择。
- 工具结果回传给模型时只保留快照 ID、摘要、推荐视频结构和数据质量，
  避免完整来源样本截断后续推理。

### 验证

- 先新增失败测试复现生产行为：营销工作区工具清单不包含趋势工具。
- 修复后营销 ReAct 回合专项通过：模型可见工具、允许执行、返回趋势卡数据。
- 营销路由与创意趋势组合测试：`33 passed`。
- 本地测试验证营销工作区工具清单包含 `analyze_facebook_creative_trends`，
  且完整 ReAct 回合允许执行并返回趋势卡数据。

### 发布

- 提交：`cb91647 fix(agent): expose Facebook creative trend tool`。
- GitHub Deploy：`46267883541`，结果 `success`。
- GitHub CI：`46267883496`，结果 `success`。
- 生产营销工作区工具清单：`trend_tool_visible=True`。
- 生产 DeepSeek 实际工具选择验证：`model_tool_calls=analyze_facebook_creative_trends`。
- 生产服务：`active`，本地与公网健康检查均为 `200`。

## v1.4.0 - 2026-11-29

### 交付主题

JustOneAPI Facebook 公共帖子和评论创意趋势链路。

### 业务变化

- 营销 Agent 新增“Facebook 爆款创意”入口，可围绕当前活动商品搜索
  Facebook 公开帖子、视频、评论和公开互动。
- 系统提炼视频/图片/纯文本的互动中位数、问题型/演示型/故事型开头、
  高频 hashtag、评论购买意向和使用疑问。
- 分析结果保存为营销活动快照，Agent 后续生成视频或文案时继续复用推荐形式、
  钩子、镜头结构和数据限制。
- 趋势卡展示来源帖、公开互动、推荐视频结构、评论信号和可展开的数据边界。

### 技术变化

- 新增 JustOneAPI Facebook Post Search 和 Post Comments Provider。
- 搜索支持 1 至 30 天窗口、游标分页、最多 30 条帖子和本地严格日期过滤。
- 评论只补证互动最高的少量帖子，最多 3 条帖子、单帖 20 条评论，控制调用成本。
- 公开互动评分统一为
  `reactions_count + comments_count + 2 * reshare_count`，并在结果中公开公式。
- 新增营销活动趋势快照表，保存请求参数、来源样本、趋势结论和数据质量。
- 新增 Agent 工具 `analyze_facebook_creative_trends`，并把最近一次趋势摘要注入
  后续营销视频或文案生成上下文。
- JustOneAPI Token 继续复用管理员现有的 `justone` Provider 配置。

### 接口与迁移

- `POST /api/v1/marketing-campaigns/{campaign_id}/creative-trends/analyze`
- `GET /api/v1/marketing-campaigns/{campaign_id}/creative-trends`
- `GET /api/v1/marketing-campaigns/{campaign_id}/creative-trends/{analysis_id}`
- 数据库迁移：`083_marketing_creative_trends`

### 验证

- 后端创意趋势、Agent 上下文和结构化结果专项：`44 passed`。
- 后端全量：`1143 passed, 4 skipped`；Windows 本地托管 worktree 长路径导致
  3 个文件写入用例失败，短路径复跑后通过；另有 1 个既有移动端替换文件读取用例
  在 Windows 本地返回 404，本次未修改该模块。
- 前端全量：`70 files / 235 tests passed`。
- TypeScript（CI 配置）、Vite 生产构建、初始包体积检查：通过。
- Alembic 唯一 head：`083_marketing_creative_trends`。
- 本地真实页面：`1440 × 1000`、`390 × 844`、`375 × 812`，无页面级横向溢出。

### 发布

- 提交：`55db764 feat(marketing): add Facebook creative trend intelligence`。
- 生产加密备份：
  `/opt/veyaship/backups/veyaship_pg_20261129_205824.dump.gz.enc`。
- GitHub Deploy：`46266029870`，结果 `success`。
- GitHub CI：`46266029856`，结果 `success`；Backend SQLite Tests、
  PostgreSQL Production Gate、Frontend Typecheck And Build 全部通过。
- 生产数据库迁移：`083_marketing_creative_trends (head)`。
- 新表已落库：`marketing_creative_trend_analyses`。
- 公网 `/health`：`healthy`，数据库 `connected`。
- 公网首页：`200`。
- 营销活动鉴权路由和创意趋势分析路由：未登录均返回 `401`。
- 生产部署后 warning 日志：无新增条目。

### 已知边界

- 公开互动不代表广告曝光、触达、转化率、销售额或 ROAS。
- 评论只读取互动最高帖子的有限样本，不能代表全部公开讨论。
- 当前环境未使用正式 Token 执行线上 Facebook 请求，生产权限、费用和字段差异
  仍需发布后验收。

## v1.3.5 - 2026-11-25

### 交付主题

修复营销 Agent 把“营销方案”误路由为选品分析的问题，并补齐真正的跨渠道营销方案能力。

### 业务变化

- 营销 Agent 收到“生成营销方案”时不再先做选品，而是生成包含人群、定位、核心信息、
  渠道、内容、执行步骤和指标的营销方案。
- 营销方案不再强制要求视频首帧或已有营销活动；只提供商品名也可以开始。
- 已选择营销活动时，优先使用活动绑定商品、目标平台、市场、语言和营销目标，
  不允许模型用另一个商品覆盖活动上下文。
- 用户在营销 Agent 中明确要求选品、市场、竞争、利润或商品判断时，仍可使用分析工具。
- 营销方案使用独立结果卡展示，不再落入普通执行步骤或选品报告卡。

### 技术变化

- 营销工作区增加工具白名单，默认不向模型暴露 `select_products`、
  `analyze_category` 和 `analyze_product_decision`。
- 执行层增加二次边界校验：即使模型幻觉返回未开放工具，也会拒绝执行并记录失败步骤。
- 新增 `create_marketing_campaign_plan` 工具和确定性降级方案生成器。
- 方案生成失败或模型返回无效 JSON 时，返回不编造商品参数的可执行基础方案。
- 已绑定营销活动时，将方案写入 `MarketingCampaign.brief_json.agent_campaign_plan`。
- 前端新增 `MarketingCampaignPlanCard`，并通过纯函数拆分营销方案、选品报告、
  政策证据和普通步骤。

### 验证

- 后端全量：`1126 passed, 4 skipped`。
- 营销路由与方案服务专项：`14 passed`。
- 新增营销方案服务覆盖率：`80%`。
- 前端全量：`70 files / 234 tests passed`。
- 前端 TypeScript、Vite 生产构建、包体积检查：通过。
- 回归覆盖：营销方案不暴露选品工具、明确市场分析仍可用选品、通用 Agent 能力不变、
  未开放工具拒绝执行、活动商品上下文覆盖模型猜测、完整 ReAct 回合返回方案卡数据。

### 发布

- 提交：`15a565e fix(agent): route marketing plans away from product selection`。
- GitHub Deploy：`45610687183`，结果 `success`。
- GitHub CI：`45610687055`，结果 `success`。
- 公网 `/health` 返回 `200`，数据库已连接。
- Agent 工作流接口返回 `200`。
- 生产后端服务 `active`，部署后 warning 日志为空。
- 服务器已确认新营销工具代码和前端 Agent 资源已落盘。

### 当前边界

- 本次没有使用生产账号重新发起会消耗真实模型调用的营销方案任务；路由与执行边界使用
  模拟模型工具调用完成回归。
- 本轮无数据库迁移，不需要额外回填。

## v1.3.4 - 2026-11-25

### 交付主题

重新构建 Android 内测包，并把官网下载二维码切换到可长期使用的稳定安装地址。

### 业务变化

- Android 内测包升级为 `1.0.0 (18)`，包含 v1.3.3 的素材 JPEG 兼容、Agent Markdown
  结果和待补充任务继续对话能力。
- App 下载弹窗改为展示 Build 18，二维码与“直接下载 APK”按钮指向同一官网地址。
- 安装包不再直接引用 2026-12-08 过期的 EAS 临时 artifact，二维码可长期使用。

### 技术变化

- Web 下载地址统一为
  `https://veyaship.com/downloads/veyaship-1.0.0-18.apk`。
- APK 同步到生产静态目录，下载前执行文件大小与 ZIP 包结构校验。
- 下载 Build 和版本号改为单一配置派生，并新增稳定 HTTPS 地址测试，避免标签与
  二维码目标漂移。
- `frontend/.env.production` 与源码默认值保持同一产物地址。

### 构建与产物

- EAS Build：`fc1cd071-6054-4902-8dae-4bc440d6dd3b`，状态 `FINISHED`。
- 构建 profile：`preview`，Android APK，versionCode `18`。
- 构建提交：`54533348b71ca8feee29416bc34df1c538ab82d4`。
- EAS 原始产物：
  `https://expo.dev/artifacts/eas/ovPILWtZWjCOl6GJyvX8IQMN373SB8ap5_g2T_p-pXs.apk`。
- 官网稳定产物：`https://veyaship.com/downloads/veyaship-1.0.0-18.apk`。
- 文件大小：`150,763,485` 字节。
- SHA-256：`8c4b6bc038cbb5c838660d70c0554ab4e32646608d023393daab47d96766ec38`。

### 验证

- 移动端：`26 files / 94 tests passed`。
- 移动端 TypeScript、ESLint：通过。
- Web：`69 files / 232 tests passed`。
- Web TypeScript、Vite 生产构建、包体积检查：通过。
- 本地真实页面：`1440 × 1000`、`390 × 844` 下载弹窗完整，无横向溢出，console
  错误为 0。
- 生产真实页面：刷新后显示 `Android 内测版 · 1.0.0 (18)`，二维码与 APK 按钮链接
  均为官网稳定地址，移动视口无横向溢出。
- 公网 APK：`HEAD 200`，Content-Length `150,763,485`。
- 生产 `/health`：`200`，数据库已连接。

### 发布

- Web 下载入口提交：`b012f08 feat(web): publish Android build 18 download`。
- GitHub Deploy：`45536847803`，结果 `success`。
- GitHub CI：`45536847800`，结果 `success`。
- 生产静态资源已确认包含 Build 18 下载地址。
- 生产后端服务 `active`，部署后 20 分钟 warning 日志为空。

### 当前边界

- 本次仅构建 Android APK；iOS 内测包仍未构建。
- 已验证 APK 文件结构与公网下载响应，但当前环境没有直接执行华为真机安装。
- 真机仍需重点确认私有素材 JPEG 解码、Agent Markdown 结果和“待补充”继续对话。

## v1.3.3 - 2026-11-24

### 交付主题

修复 App 素材白屏、Agent 结果排版简陋和待补充任务被误判完成。

### 业务变化

- App 素材文件默认返回内联 JPEG，避免 Android 对私有 WebP 响应解码失败后只显示白色占位。
- Agent 执行结果按标题、编号列表、加粗和段落分层展示，不再把 Markdown 星号和大字号纯文本直接铺满页面。
- “需要补充信息”的 Turn 和 WorkItem 保持 `waiting_user`，不再显示为已完成。
- 待补充页面底部提供固定输入框，可直接粘贴 1688 链接或继续补充信息。
- 后续输入会携带上一轮任务上下文创建新 Turn，并自动关闭旧待确认 WorkItem。

### 技术变化

- 移动图片 URL 带 `format=jpeg`，服务端把 WebP 转为可缓存的 JPEG，并使用
  `Content-Disposition: inline`。
- 新增 Agent 结果 Markdown 轻量解析器和 React Native 渲染组件。
- `needs_input` 从工具步骤向 AgentTurn、AgentTurnInput 和 WorkItem 同步。
- `complete_work_item_from_agent_task` 改为幂等更新，详情读取也会修复历史遗留状态。
- 移动 Agent 工具步骤支持从 action 推导中文标签，并透传真实 `duration_ms`。
- 新 Turn 支持 `work_item_id` 指向上一轮待确认项，创建成功后记录
  `work_item.follow_up.started` 事件。

### 验证

- 后端全量：`1112 passed, 4 skipped`
- 移动端：`26 files / 94 tests passed`
- 移动端 TypeScript、ESLint：通过
- Web 全量：`69 files / 231 tests passed`
- Web TypeScript、Vite 生产构建：通过
- Expo Web 实际页面：`390 × 844`、`375 × 812` 无横向溢出，结果层级和底部输入正常
- 发送按钮实际尺寸：`44 × 44`

### 发布

- 运行时代码提交：`d659251 fix(agent): harden mobile results and task continuation`。
- 2026-11-24 23:56 CST 自动部署成功，无需手动 SCP 兜底。
- GitHub Deploy：`45430880267`，结果 `success`。
- GitHub CI：`45430880772`，结果 `success`。
- 公网 `/health` 返回 `200`，Agent 工作流接口返回 `200`，未登录私有图片接口按预期
  返回 `401`。
- 生产服务 `active`，部署后 10 分钟 warning 日志为空；服务器已确认 JPEG 路由、
  `waiting_user` 后续任务逻辑和 Agent Markdown 组件均已落盘。

### 当前边界

- Expo Web 不能替代 Android 真机解码验证；JPEG 转换链路已有后端测试，但仍需下一次 App
  内测包确认真机素材显示。
- 当前补充信息通过新 Turn 携带上一轮文本上下文，没有新增数据库会话外键。
- 本次 Web/后端已部署；App 原生安装包尚未重新构建。

## v1.3.2 - 2026-11-24

### 交付主题

进一步限制 Agent 泛选品重复查询，并降低长任务对调度器的影响。

### 业务变化

- 单个 Agent 任务只允许一次实时 Amazon 市场分析，避免不同近义词连续串行查询。
- 同类安全读取工具可在同一轮并发执行，结果仍严格保持模型原始调用顺序。
- 每个工具步骤记录 `duration_ms`，便于定位模型和外部供应商耗时。
- 最终回答要求先列本次结果，引用历史时必须明确标注，不得混写成本次执行次数。
- Agent 调度 job 只负责领取任务，长任务转入后台执行，不再长期占用调度器实例槽。

### 技术变化

- Amazon 市场分析增加互斥锁和单次实时查询预算。
- 仅 `select_products`、`analyze_category`、`analyze_product_decision`、
  `find_1688_sources` 等安全读取工具允许并发。
- `SchedulerService` 持有后台任务引用，并提供测试/关闭用等待方法。
- 非当前 worker 的调度锁跳过日志降级为 DEBUG。

### 验证

- Agent 流式、结构化、任务执行和 Amazon 市场组合：`66 passed`
- 后续与移动结果页改动合并后，全量后端：`1112 passed, 4 skipped`

### 当前边界

- 不同用户、不同任务之间不共享市场缓存。
- 显式多关键词比较目前仍按一次实时市场分析上限执行，后续可按明确比较意图单独放开。

## v1.3.1 - 2026-11-24

### 交付主题

修复 Agent 长任务缺少中间进度、部分成功不结束和耗时记录失真。

### 根因

- 上一条“推荐几个商品”任务实际运行约 2 分 05 秒，期间连续调用
  `select_products → analyze_category → select_products`。
- 工具完成前没有 SSE 阶段，页面只能显示“正在分析并执行”。
- 同关键词的选品和品类分析重复请求 Amazon 市场数据。
- `finished_at` 复用了执行开始时的时间，数据库曾把 125 秒任务记录为 0.6 秒。
- SSE 终点判断漏掉 `partial`，部分成功任务会持续占用连接到前端超时。

### 业务变化

- Amazon 市场查询开始时就显示“正在获取某关键词的 Amazon 市场样本”。
- 同一任务内相同关键词的选品和品类分析复用同一份市场事实，不再重复等待外部 API。
- 同一步从 `running` 更新为 `success` 时也会实时刷新，不再停在“进行中”。
- `partial` 任务会正常结束流并返回已有结果。
- Agent 任务完成时间现在记录真实完成时刻，用于准确统计耗时和排查慢任务。

### 技术变化

- Agent ReAct 循环在工具执行前追加 running 占位步骤并立即写入任务 `progress`。
- 工具完成后用真实结果原位替换占位步骤，不产生重复步骤。
- `AmazonMarketDecisionService` 实例在单个 Agent 任务内复用，并按规范化关键词缓存市场分析。
- SSE 变更判断同时比较任务状态、步骤数量和 `progress` 内容，覆盖同数量状态变化。
- SSE 的终态集合统一为 `succeeded / partial / failed`。
- `finished_at` 在所有成功、部分成功、积分不足和异常分支使用完成时现场时间。

### 验证

- Agent 流式、结构化、任务执行和 Amazon 市场数据组合：`66 passed`
- 后端全量：`1105 passed, 4 skipped`
- Web 全量：`69 files / 231 tests passed`
- Web TypeScript 与 Vite 生产构建：通过
- 新增 TDD 覆盖：工具开始事件、同数量进度更新、`partial` 流关闭、同任务市场复用、
  `finished_at` 真实完成时间

### 发布

- 运行时代码提交：`1a909c8 fix(agent): expose live progress and reuse market data`。
- 2026-11-24 22:31 CST 完成生产发布，数据库迁移保持在
  `082_user_avatar (head)`。
- GitHub Actions 自动 SCP 再次卡在 `Upload application code`，已取消；
  使用本次 7 个文件的增量上传并执行同一生产部署脚本。
- 2026-11-24 22:33 CST GitHub CI 通过。
- 公网 `/health` 返回 `200`，Agent 工作流接口返回 `200`，未登录鉴权接口按预期
  返回 `401`；生产服务 `active`，部署后 10 分钟 warning 日志为空。
- 生产文件已确认包含 running 阶段、SSE progress 内容比较和 `v1.3.1` 报告。

### 当前边界

- 缓存只在一个 Agent 任务内生效，不跨用户或跨任务复用，避免陈旧市场数据影响新决策。
- 不同关键词仍会分别访问 Amazon 数据供应商。
- 本次不修改数据库结构，不需要迁移。

## v1.3.0 - 2026-11-24

### 交付主题

Amazon 候选商品接入 1688 货源发现与供应商候选。

### 业务变化

- 选品报告的每个 Amazon 候选商品新增“1688 找货源”入口。
- Agent 会把商品标题和规格转换为中文采购关键词，并搜索 1688 货源。
- 有公开商品主图时优先使用图片相似搜索，图片搜索失败或空结果时自动改用
  关键词搜索。
- 货源候选展示采购价、MOQ、销量、店铺、经营年限、发货地、工厂/验厂标记和链接。
- 货源卡明确展示实际数据供应商与观察时间，卖家能区分实时搜索结果和缓存会话内容。
- 销量兼容接口返回的 `1.2万` 等中文文本；异常图片自动显示占位，不破坏卡片布局。
- 用户选定货源后，可把具体 1688 链接带回现有利润决策流程。
- Web 和 App 都能展示货源候选；App 选定货源后会返回首页并预填利润分析指令。
- 390px 宽移动 Web 的 Agent 消息区不再被货源卡撑出视口，货源利润按钮保持 44px 热区。

### 技术变化

- 新增 `source_discovery` 服务，接入 Just One 1688 搜索 V2 和图片搜索 V1。
- Just One 失败时降级到 Onebound `item_search`。
- 新增 Agent 工具 `find_1688_sources`，纳入 ReAct 工具列表和执行计划提示。
- Amazon 商品样本补充公开主图字段，并传递 ASIN 和主图到选品报告。
- 移动端 AgentTurn 步骤增加受控 `action` 与 `structured` 字段，只对货源搜索返回
  结构化明细，避免暴露其他工具原始数据。
- 第三方商品链接和图片地址只允许 HTTP(S)，脚本协议或畸形地址会回退到标准 1688
  详情链接或图片占位。
- Web 货源图片复用统一 `RemoteImage` 失败占位；移动 App 使用本地失败状态避免
  Expo Image 破图。
- Agent 全页容器增加 `w-full min-w-0`，移动消息行使用受控最大宽度，消除横向裁切。

### 验证

- 1688 货源发现专项：`9 passed`，覆盖率 `82%`
- Agent 结构化、Amazon 市场数据与 1688 搜索组合：`69 passed`
- 移动 AgentTurn 货源接口测试：通过
- Web 全量：`69 files / 231 tests passed`
- Web TypeScript 与 Vite 生产构建：通过
- 移动端全量：`25 files / 90 tests passed`
- 移动端 TypeScript、ESLint：通过
- 内置浏览器实测：
  - Amazon 候选商品“1688 找货源”能回填中文图片优先搜索指令。
  - 货源卡显示 `Just One`、观察时间和两个供应商候选。
  - “用这个货源算利润”能回填具体 1688 URL 和 `analyze_product_decision` 指令。
  - `1440 × 1000` 与 `390 × 844` 均无页面横向溢出；390px 下 Agent 主容器
    `358px`、货源消息行 `268px`。

### 发布

- 运行时代码提交：`a987c7e feat(agent): add 1688 sourcing discovery`。
- 2026-11-24 21:40 CST 完成生产发布，数据库迁移保持在
  `082_user_avatar (head)`。
- GitHub Actions 的 SCP 上传在 `Upload application code` 阶段卡住，已取消；
  改用仓库既有 SCP 增量上传，并执行 `VEYASHIP_SKIP_SYNC=1` 同源部署脚本。
- 生产后端服务 `active`，部署后 10 分钟 warning 日志为空；公网 `/health` 返回
  `200`，Agent 工作流接口返回 `200`，未登录鉴权接口按预期返回 `401`。
- 生产真实关键词搜索烟测通过：数据源 `justone`、关键词模式、返回 3 个候选、
  未触发 Onebound 降级。

### 当前边界

- 图片搜索和商品主图依赖供应商返回，缺失时自动使用关键词。
- 搜索结果只代表公开市场线索，不保证同款、质量、授权或供货稳定性。
- 不自动联系供应商、申请样品、加购、下单或付款。
- 继续复用 Agent 任务 `cost=1` 与 `Idempotency-Key`，避免重复提交扣积分；供应商
  图片搜索失败后自动重试关键词可能产生两次外部请求，尚未增加跨进程搜索缓存。
- 生产真实搜索权限仍需部署后使用现有 Just One / Onebound 凭据验收。
- Web 的 `npm run lint` 当前无法执行，因为 `frontend/package.json` 未安装 ESLint
  依赖；本次以 TypeScript、全量测试和生产构建作为 Web 静态门禁。

## v1.2.9 - 2026-11-24

### 交付主题

释放营销 Agent 被悬浮按钮预留空间占用的对话高度。

### 业务变化

- 完整 AI 决策助手和营销 Agent 页面不再使用全局 `pb-28`。
- 输入区下沉到工作区底部，仅保留约 `32px` 桌面安全间距。
- 消息区可用高度增加约 `80px`，长对话不再显得局促。
- 其他业务页面继续保留 `pb-28`，悬浮“问 AI”按钮不受影响。

### 技术变化

- 根布局按 `isAgentFullPage` 切换 `main` 的 padding 和滚动策略。
- Agent 全页使用 `min-h-0 + overflow-hidden`，消息列表保持唯一滚动区域。

### 验证

- Agent 布局与会话定向测试：`7 passed`
- 前端 TypeScript 与 Vite 生产构建：通过
- `1280 × 720` 实际页面：
  - Agent 容器高度：`518px -> 598px`
  - 消息区高度：`284px -> 364px`
  - 输入区底部：距离视口底部 `32px`
  - `main` 不产生外层滚动

## v1.2.8 - 2026-11-24

### 交付主题

修复移动 App Agent 任务已完成但页面永久显示“处理中”。

### 根因

- 生产近期 `agent_tasks` 已在约 1 秒内进入 `succeeded`。
- 对应 `agent_turns` 没有被执行器更新，仍全部停留在 `pending`。
- App 执行结果页读取 `agent_turns.status`，因此持续展示“小 Veya 正在处理”。

### 业务变化

- Agent 开始执行时，移动端 AgentTurn 切换为 `running`。
- 任务成功、部分完成或失败时，AgentTurn 与输入明细同步为对应终态。
- 查询旧任务详情时会根据 AgentTask 状态自动修复遗留 pending/running 记录。
- 积分不足和执行异常同样会把移动端输入标记为失败，不再永久处理中。

### 技术变化

- 新增 `sync_agent_turn_status`，统一映射 AgentTask 与 AgentTurn/AgentTurnInput
  状态。
- AgentTask 执行器在开始、成功、partial、失败和积分不足路径调用同步。
- AgentTurn 详情接口在读取时执行幂等对账，兼容修复历史数据。

### 验证

- Agent 执行器测试：`15 passed`
- 移动 AgentTurn/语音 API 组合：`6 passed`
- 生产核验证据：近期 AgentTask `succeeded`，对应 AgentTurn 保持 `pending`

### 当前边界

- 不改数据库表结构，不需要迁移。
- 部署后新任务由执行器实时同步；历史 pending 记录在 App 打开详情时自动修复，
  并可额外执行一次幂等状态回填。

## v1.2.7 - 2026-11-24

### 交付主题

Agent 会话暖缓存恢复与长对话滚动布局修复。

### 业务变化

- 从其他页面返回 AI 决策助手或营销 Agent 时，暖缓存中的最近会话可稳定恢复。
- 营销 Agent 的会话会按工作区和活动隔离，不会复用其他活动的对话 ID。
- 侧栏新建对话只影响首轮任务；任务返回会话 ID 后，后续消息继续同一会话。
- 用户主动切换营销活动时才清空当前消息，页面重新挂载不再覆盖已恢复的历史。
- 长对话仅在消息列表内滚动，顶部活动栏、快捷指令和底部输入框保持固定。

### 技术变化

- 移除“恢复最近会话”和“重置会话”两个 Effect 的竞争，改为按
  `workspace + campaign` 作用域派生当前会话 ID。
- Agent 全页由固定 `calc(100vh-6rem)` 改为 `h-full min-h-0 overflow-hidden`。
- 消息区补充 `min-h-0`，输入区和快捷指令明确 `shrink-0`。

### 验证

- 前端全量测试：`68 files / 227 tests passed`
- 前端 TypeScript 与 Vite 生产构建：通过
- Agent 会话与布局定向测试：`6 passed`
- 内置浏览器验证 AI 决策助手与营销 Agent 返回后均恢复历史
- 长对话浏览器尺度：`mainScrollTop=0`，消息区 `2424px -> 284px` 独立滚动
- 消息区从底部滚到顶部时，输入框 Y 坐标保持 `510.33` 不变

### 当前边界

- 本轮仅修复 Web Agent 页面，不改变后端会话存储和移动 App 原生页面。

## v1.2.6 - 2026-11-24

### 交付主题

移动端语音转写切换为豆包优先，并保留 Qwen 自动降级。

### 业务变化

- App 语音上传继续使用原有接口，不要求用户更新手机端调用流程。
- 服务端优先调用豆包录音文件极速版识别，并复用管理端已配置的即梦 Ark Key。
- 豆包权限、限流、网络或服务异常时自动切换到现有 Qwen ASR。
- 静音、损坏音频和参数错误不会触发二次供应商调用，避免无效重试。
- 请求加入 Shopify、Temu、TikTok Shop、Amazon、1688、SKU、ASIN、FBA、FBM
  等跨境电商热词。
- 转写接口新增实际 `provider` 与 `model`，便于排查最终使用的识别通道。

### 技术变化

- 新增 `DoubaoSpeechTranscriber`，使用 `X-Api-Key`、极速版资源 ID 和 base64
  音频直接同步识别。
- M4A、WebM、OGG 等移动端录音通过 FFmpeg 流式转换为 16k 单声道 WAV，
  不落地临时音频文件。
- 新增 `doubao_asr` 服务商配置；独立 API Key 留空时读取 `JIMENG_API_KEY`
  或管理端即梦运行时 Key。
- 新增 `DOUBAO_ASR_BASE_URL`、`DOUBAO_ASR_RESOURCE_ID` 等可轮换配置。
- 管理端服务商页面增加豆包语音识别配置项。
- 供应商错误只返回安全中文提示，密钥、音频正文和原始响应不写入错误或日志。

### 验证

- 语音专项覆盖率：`94%`，`33 passed`
- 豆包语音与服务商配置定向：`44 passed`
- 服务商、移动语音 API、保留策略组合：`68 passed`
- 后端全量：`1080 passed, 4 skipped, 2 failed`
- 移动端：`24 files / 89 tests passed`
- 移动端 TypeScript、ESLint：通过
- Web：`66 files / 221 tests passed`
- Web TypeScript、Vite 生产构建：通过
- 真实 M4A 流式转码：`9667 bytes -> 32078 bytes`，`RIFF/WAVE` 校验通过
- Web ESLint 未执行：当前 `frontend/node_modules` 缺少本地 `eslint` 可执行文件

### 当前边界

- 全量后端两个失败位于既有 `test_daily_plan.py`：测试用 UTC 日期，而接口按
  Asia/Shanghai 业务日过滤；当前本地时间为上海凌晨、UTC 仍在前一日，复跑仍失败，
  与本次语音改动无关。
- 当前工作区没有可读取的即梦或豆包语音 Key，未执行真实供应商权限探测。
- 生产管理端已配置即梦 Key 时，部署后会自动复用；若该 Key 未开通豆包语音资源，
  服务会按设计降级到 Qwen，不会中断语音入口。
- 本轮未部署、未提交远程分支，也未生成新的 App 安装包。

## v1.2.5 - 2026-11-23

### 交付主题

后端生产模块与图片/视频主链路中文注释补齐。

### 覆盖范围

- `backend/app` 全部 `268` 个生产 Python 模块均具备中文模块职责说明。
- 补齐 `38` 个原本缺失或仅使用英文说明的模块职责。
- 图片、单镜视频、营销视频路由补充请求模型、任务状态、权限、积分、幂等、下载和错误边界说明。
- 图片工作台、素材中心、视频工作台、营销成片和专业分镜页面补充主要业务流注释。
- 图片与视频前端规则模块补充计费、校验、参考图、状态、下载和回退逻辑说明。

### 注释原则

- 只解释业务意图、状态转换、安全边界和副作用，不给显而易见的赋值或 JSX 添加噪音注释。
- 保留原有模块说明正文，同时增加中文职责摘要，避免批量整理导致历史上下文丢失。
- 不修改迁移脚本、测试断言和任何运行逻辑。

### 验证

- Python 全量语法解析：`542 files / 0 errors`
- 后端生产模块中文职责：`268 / 268`
- 后端媒体链路专项：`123 passed, 1 warning`
- 前端类型检查：通过
- 前端单元测试：`66 files / 221 tests passed`
- Vite 生产构建：通过

### 当前边界

- 本轮仅补充可读性，不改变接口、计费、任务状态或数据库结构。
- `backend/alembic/versions` 的历史迁移和 `backend/tests` 的测试文件未批量添加模板化注释。

## v1.2.4 - 2026-11-23

### 交付主题

今日 Agent 故障恢复、信息架构与空状态重构。

### 业务变化

- 今日计划或工作流后台轮询失败时，不再用整页错误替换已成功内容。
- 页面保留最近一次成功数据，并显示局部同步中断提示和重试操作。
- 今日 Agent 改为日期问候、重点任务、Agent 输入区和统一空状态的主层级。
- 全零指标不再占据大块页面；只有存在真实工作数量时才展示概览。
- 输入区直接说明支持文字、链接、订单号和图片/语音，移除技术性跨端说明。
- 侧栏调整为“今日 Agent、商品库、Listing 中心、仪表盘”。
- 通知改由顶栏铃铛进入，渠道发布从店铺与渠道进入，减少重复一级入口。

### 技术变化

- 全局查询对网络错误和 `5xx` 最多重试两次，使用指数退避；`4xx` 不重试。
- 今日计划与工作流分别判断是否有可用数据，任一请求失败不会再清空另一部分内容。
- 手动刷新使用 `Promise.allSettled`，单个接口失败不会阻断另一个接口刷新。
- 初次同步期间 Agent 输入区立即可用，列表显示局部同步状态。
- 新增查询重试策略和今日页降级状态契约测试。

### 验证

- TypeScript 类型检查：通过
- 前端单元测试：`66 files / 221 tests passed`
- Vite 生产构建：通过
- 首屏包体积门禁：`247 KB gzip`，通过
- 内置浏览器 `1440 × 1000` 与 `390 × 844` 实际检查通过
- 桌面和手机空状态均无横向溢出、文字截断或操作区遮挡
- 浏览器控制台无运行时错误

### 当前边界

- 本轮修复了客户端错误状态和数据保留逻辑，没有主动制造生产断网来复现后端瞬断。
- 本轮为 Web-only 改动，不要求重新生成移动端安装包。

## v1.2.3 - 2026-11-23

### 交付主题

生产历史工作区数据恢复完成。

### 生产执行

- 应用代码部署到生产：`c4834fb`
- 部署后 CI：通过
- 生产首页、`/health` 和 `/login`：HTTP `200`
- 回填前数据库备份：
  `/var/backups/veyaship/workspace-backfill/crossborder_ai_20261123T135946Z.dump`
- 备份 SHA-256：
  `965828924688fb795e5c7af856146cd2af51695e85ba28f9a9c318aada857a5b`
- dry-run：发现 Shopify 店铺、商品、素材、Agent 任务等历史无工作区记录
- apply：成功回填所有可确定所有者的记录；无所有者孤儿记录保持原样

### 业务恢复结果

- Shopify 店铺：恢复 `1` 个
- 商品：恢复 `6` 个
- 图片素材：恢复 `11` 个
- Agent 任务：恢复 `39` 个
- 对话：恢复 `8` 个
- 视频任务：恢复 `32` 个
- 店铺检查记录：恢复 `73` 个
- Listing 草稿：恢复 `2` 个
- 变体快照：恢复 `14` 个
- 营销活动、视频项目、运营告警和发布记录同步恢复
- 无明确所有者的 `188` 条孤儿记录没有猜测归属，也没有删除

### 账号核验

`admin@veyaship.com` 个人工作区只读核验结果：

- Shopify 店铺：工作区内 `1` 个，旧隐藏归属 `0` 个
- 商品：工作区内 `6` 个，旧隐藏归属 `0` 个
- 图片素材：工作区内 `12` 个，旧隐藏归属 `0` 个
- Agent 任务：工作区内 `36` 个，旧隐藏归属 `0` 个
- 视频任务：工作区内 `32` 个，旧隐藏归属 `0` 个
- Listing 草稿：工作区内 `2` 个，旧隐藏归属 `0` 个

### 技术变化

- 新增可手动触发的工作区数据运维流水线，支持 `dry-run`、`apply` 和账号级 `verify`。
- 备份、dry-run、apply 和后置检查全部通过生产 SSH 执行，不向仓库提交数据库密码。
- 回填只更新 `workspace_id` 与缺失的 `created_by_user_id`，不删除业务数据。

### 回滚

- 如回填导致不符合预期的归属，可先从上述生产备份恢复数据库，再停止后续回填。
- 应用侧可回退到数据修复前版本，但回退应用会重新隐藏无工作区归属的历史数据，
  因此数据库回滚必须与应用回滚同时评估。

## v1.2.2 - 2026-11-23

### 交付主题

历史工作区数据恢复能力与顶栏信息层级收敛。

### 问题定位

- `admin@veyaship.com` 的店铺和业务数据本轮没有被删除。
- Web 开始显式发送 `X-Workspace-Id` 后，历史 `workspace_id = NULL` 的店铺、
  素材、任务与营销记录会被严格工作区过滤隐藏，所以页面表现成空数据。
- 原回填脚本只覆盖商品、SKU、Listing 和草稿，没有覆盖 Shopify 店铺及其他历史数据。
- 顶栏同时展示工作区、通知、语言、主题、下载 App、积分、店铺和账号，主任务上下文被工具项淹没。

### 业务变化

- Web 顶栏收敛为工作区、通知、工具与偏好、账号四个入口。
- 下载 App 作为增长入口继续保留在顶栏；语言、主题、店铺切换和积分移入“工具与偏好”菜单。
- 顶栏从工作区切换后不再残留上一工作区的店铺缓存。
- 新增历史工作区数据只读检查与分批回填范围，覆盖店铺、图片、视频、营销、Agent 和运营记录。

### 技术变化

- `workspace_backfill` 扩展为 24 类历史业务数据，按明确用户所有者映射个人工作区。
- dry-run 只报告 `would_update` 与 `unresolved`，apply 只更新 `workspace_id`
  和缺失的 `created_by_user_id`，不删除业务记录。
- 无法确定所有者或不存在个人工作区的记录保持原状并纳入 `unresolved`。
- `DownloadAppDialog` 支持受控打开，供顶栏工具菜单复用。
- Radix 下拉菜单新增子菜单基础组件，语言、主题和店铺使用同一菜单交互。

### 验证

- TypeScript 类型检查：通过
- 前端单元测试：`64 files / 216 tests passed`
- 后端工作区回填、商品、Listing、店铺与图片隔离专项：`19 passed`
- Vite 生产构建：通过
- 首屏包体积门禁：`247 KB gzip`，通过
- 内置浏览器 `1280 × 720`：顶栏、工具菜单、语言子菜单和下载弹层通过
- 今日 Agent 加载、通知数和工作区上下文正常，控制台无运行时错误

### 当前边界

- 本次只扩展并验证了回填工具，没有执行生产数据库写入。
- 生产恢复必须先备份，再运行 dry-run；确认 `unresolved` 后执行 `--apply`。
- 当前内置浏览器无法模拟 390 宽 Web 视口，手机 Web 顶栏仍需在真实窄屏复核。

## v1.2.1 - 2026-11-23

### 交付主题

Web 会话续期、并发刷新与退出撤销补齐 App 认证基线。

### 业务变化

- Web 访问令牌到期后自动使用 refresh token 续期，不再每 15 分钟把用户送回登录页。
- 多个页面同时遇到 401 时只执行一次令牌轮换，避免旧 refresh token 被重复使用后撤销整组会话。
- 用户退出登录时会明确撤销当前 Web 设备会话；访问令牌恰好过期时先续期再撤销。
- 用户退出或切换账号后，晚到的旧刷新结果不会把上一账号令牌重新写回浏览器。
- 实时事件流遇到令牌过期时也会先续期再重连，不中断正在执行任务的进度接收。

### 技术变化

- `api/client.ts` 新增单飞 refresh 轮换、会话代际校验、重放原请求和统一令牌清理。
- Web API 请求统一附带 `X-Device-Platform`、`X-Device-Name` 与 `X-Client-Version`，
  设备会话可以识别为 Web 浏览器。
- `authStore` 登录和注册保存 refresh token，退出时调用服务端当前会话撤销接口。
- SSE 连接在 401 后复用同一条刷新链路，只重连一次。

### 验证

- TypeScript 类型检查：通过
- 前端单元测试：`64 files / 216 tests passed`
- 认证专项：并发单飞刷新、无 Authorization 刷新、退出竞态、过期退出续签共 `8 passed`
- 后端认证会话专项：`10 passed, 1 warning`
- Vite 生产构建：通过
- 首屏包体积门禁：`247 KB gzip`，通过
- 内置浏览器检查 `390 × 844`：今日 Agent、通知、店铺与渠道可正常加载
- 浏览器控制台：无运行时错误

### 当前边界

- 本次没有等待真实 15 分钟令牌自然过期，使用真实 Axios 拦截器与模拟 401 覆盖刷新链路。
- 未触发真实 Agent 提交、店铺 OAuth 或账号退出，避免影响当前生产内测会话。

## v1.2.0 - 2026-11-23

### 交付主题

Web 补齐 App 的 Agent 工作区、任务确认、通知、多模态输入和安全控制。

### 业务变化

- Web 顶部支持工作区切换；商品、任务、通知、店铺和 Agent 数据跟随当前工作区。
- 新增“今日 Agent”，展示待决定、自动执行、关注、结转任务和最近工作流。
- 新增任务详情与动作确认，支持动作预览、工作项版本、幂等提交和执行记录。
- 顶栏新增通知未读数；新增通知中心、全部已读、单条已读和通知偏好。
- “今日 Agent”支持文字、商品链接、订单号、图片、浏览器录音和语音转写。
- 账号安全支持真实头像、上传头像、Agent 急停/恢复和退出全部设备。
- 新增 Shopify、Amazon、Temu 统一店铺与渠道页。
- 素材中心新增工作区图片分类、替换和删除，失败时保留原素材。

### 技术变化

- 所有 Web API 请求自动注入 `X-Workspace-Id`，工作区选择持久化并支持恢复。
- 登录、注册、退出和 401 会清空工作区状态与 React Query 缓存，避免跨账号数据串入。
- Web 复用 App 的 `bootstrap`、`daily-plan`、`timeline`、`work-items`、
  `notifications`、`agent-control`、`agent-turns` 和素材运行面。
- 新增 `specs/web-app-parity/spec.md`，记录跨端同步能力与非目标。
- 查询客户端、会话清理和移动运行面按需加载，营销首页首屏预算保持通过。

### 验证

- TypeScript 类型检查：通过
- 前端单元测试：`63 files / 211 tests passed`
- 新增纯逻辑模块语句覆盖率：`80.39% - 100%`；页面与 API 胶水层由真实浏览器验收覆盖
- 后端完整回归：`1050 passed, 4 skipped`
- Vite 生产构建：通过
- 首屏包体积门禁：`247 KB gzip`，通过
- 真实页面检查：`1440 × 1000` 和 `390 × 844`
- 工作区、今日 Agent、通知、通知偏好、统一店铺、账号安全和素材分类页面可渲染
- Agent 空状态与输入可提交状态正确，未提交真实计费 Agent 任务

### 当前边界

- 自动化验收未触发真实 Agent 提交、头像上传或店铺 OAuth，避免产生计费或外部授权副作用。
- 浏览器录音权限提示与真实麦克风转写需要在实际设备上由用户授权后验证。
- 本轮为 Web-only 改动，不要求重新生成 Android APK。

## v1.1.4 - 2026-11-23

### 交付主题

Web 首页与教程正式补充 App 随身 Agent 模式。

### 业务变化

- 首页明确区分 Web 工作台与手机 App：复杂配置留在 Web，手机承接今日计划、订单、客服、通知和 Agent 待办。
- 首页新增“App 模式”说明区，提供二维码下载、内测版本和随身 Agent 工作方式说明。
- 教程新增 App 模式说明，并把同一工作区、语音或拍照、任务回传和手机待办加入“问 AI”步骤。
- 登录后的“进入应用”改为“进入 Web 工作台”，避免与手机 App 混淆。

### 技术变化

- 新增 `LANDING_APP_MODE_POINTS` 与 `TUTORIAL_APP_MODE_POINTS`，首页和教程使用同一组 App 能力事实。
- `DownloadAppDialog` 支持自定义触发文案、样式和按钮层级，可复用于首页、教程和工作台顶栏。
- 首页与教程继续复用石墨琥珀设计系统、Lucide 图标和现有响应式结构，没有引入第二套视觉语言。

### 验证

- TypeScript 类型检查：通过
- 前端单元测试：`56 files / 190 tests passed`
- Vite 生产构建：通过
- 首屏包体积门禁：`245 KB gzip`，通过
- `1440 × 1000`、`768 × 1024`、`390 × 844` 首页与教程真实页面检查通过
- 手机端下载弹层完整展示二维码、Build `16` 和直接下载入口，无横向溢出

### 当前边界

- Web 首页与教程展示的是 Android 内测能力，iOS 版本仍在准备中。
- 本轮验证了浏览器下载弹层和响应式页面，未在实体手机上重新安装安装包。

## v1.1.3 - 2026-11-23

### 交付主题

Web 内测二维码与 Android Build 16 同步。

### 业务变化

- Web 顶栏“下载 App”弹层改为下载 Android `1.0.0 (16)`。
- 二维码和“直接下载 APK”入口继续共用同一个安装包地址。
- 新安装包包含生产移动 API、切换账号隔离、用户头像和真实请求错误提示。

### 技术变化

- 下载地址切换为 EAS Build `5cda0584-1b72-4c81-81de-a09a47dc3b46` 的 APK。
- 安装包绑定移动端提交 `ef7774d948589f7ac64da6ade060992a808ab541`。
- `DEFAULT_MOBILE_APP_DOWNLOAD_URL`、`.env.production` 和 `.env.example`
  同步更新，避免默认值与生产覆盖值不一致。

### 验证

- EAS Android Build `16`：`FINISHED`
- APK 地址返回 `200`，大小 `150,749,001` 字节
- TypeScript 类型检查：通过
- 前端单元测试：`56 files / 188 tests passed`
- Vite 生产构建：通过
- 首屏包体积门禁：`225 KB gzip`，通过

### 当前边界

- EAS 构建产物计划于 `2026-12-07` 过期，正式分发前仍需迁移到官网稳定 CDN。
- 本轮验证了安装包下载链路，未在实体 Android 设备上执行安装。

## v1.1.2 - 2026-11-23

### 交付主题

Web App 下载二维码同步最新 Android 内测包。

### 业务变化

- Web 顶栏“下载 App”弹层改为下载 Android `1.0.0 (14)`。
- 二维码和“直接下载 APK”入口使用同一个新安装包地址。

### 技术变化

- 默认下载地址和 `VITE_MOBILE_APP_DOWNLOAD_URL` 更新为 EAS Build `1b4d7cf9-e21b-408c-982e-94077a5031c9` 的 APK。
- 新安装包基于移动端提交 `6a409ba`，包含登录键盘定位、光标颜色和仅返回 Access Token 的会话兼容修复。

### 验证

- EAS Android Build `14`：`FINISHED`
- APK 地址返回 `200`，大小 `150,670,255` 字节
- TypeScript 类型检查：通过
- 前端单元测试：`56 files / 188 tests passed`
- Vite 生产构建：通过
- 首屏包体积门禁：`225 KB gzip`，通过
- `eslint`：未执行；仓库当前未安装该开发依赖，CI 也未配置 lint 步骤

### 当前边界

- EAS 构建产物仍属于内测临时分发地址，到期前需要迁移到官网稳定 CDN。
- 新构建完成后仍需显式更新 Web 下载配置；EAS 不会自动修改 Web 二维码。

## v1.1.1 - 2026-11-23

### 交付主题

Web 品牌标记与 App 统一。

### 业务变化

- 侧栏、登录注册页、公开页面、法务页和管理端统一使用与 App 相同的品牌标记。
- Logo 恢复黑圆、白色 V、白色底线和右上暖金星点。

### 技术变化

- `BrandMark` 改为 `96 x 96` 矢量画布。
- V、底线和星点复用 App `AgentAvatar` 的几何比例与颜色。
- 侧栏、登录、公开页、法务页和下载弹层移除旧方形描边，并让圆标填满各自容器。

### 验证

- Web 桌面与手机视口视觉检查通过
- TypeScript、测试、生产构建和包体积门禁通过

## v1.1.0 - 2026-11-23

### 交付主题

Web 顶栏 App 下载入口与二维码体验。

### 业务变化

- Web 工作台顶栏新增“下载 App”入口。
- 下载弹层提供二维码和直接下载 APK 两种方式。
- 弹层展示 Android 内测版本、安装说明和 iOS 准备状态。

### 技术变化

- 使用 `qrcode.react` 生成与下载地址一致的二维码。
- 下载地址通过 `VITE_MOBILE_APP_DOWNLOAD_URL` 配置，并校验为 HTTPS。
- Vite 本地代理支持切换到生产 HTTPS API，便于真实登录态验收。

### 验证

- APK 地址检查：`200`，约 `150.9 MB`
- 前端全量：`56 files / 190 tests passed`
- TypeScript 类型检查：通过
- Vite 生产构建：通过
- 首屏包体积门禁：`225 KB gzip`，通过
- 桌面与手机视口：二维码、直接下载、关闭和焦点回退正常

### 当前边界

- 当前二维码指向 EAS 内测产物，正式发布前需替换为官网稳定 CDN 地址。
- 当前只提供 Android APK，iOS 版本仍待发布。

# 移动端发布记录

## v3.14.1 - 2026-11-23

### 交付主题

移动后端生产上线与 Android Build 16 真实内测包。

### 业务变化

- 真实登录、工作区、店铺、头像和 Agent 工作流已具备生产移动 API。
- 切换账号会清理旧账号缓存与工作区状态，不再继续展示上一账号内容。
- 用户可以在账号页选择头像，首页问候区同步显示新头像。
- 断网、登录失效、接口版本不一致和服务端异常会显示不同错误原因。

### 技术变化

- 发布提交 `ef7774d948589f7ac64da6ade060992a808ab541` 已包含移动运行面、
  头像迁移 `082_user_avatar`、并发首次工作区修复和部署前迁移。
- EAS Build `5cda0584-1b72-4c81-81de-a09a47dc3b46` 使用提交 `ef7774d`
  构建，版本为 `1.0.0 (16)`。
- APK 下载地址：
  `https://expo.dev/artifacts/eas/bKteV0OXlh1tOtesB0X4C3AEb3qz5P64R0TRCu3FnI8.apk`。

### 验证

- 生产部署 `#127`：成功
- CI `#113`：SQLite、PostgreSQL Production Gate、前端构建门禁全部通过
- 后端全量：`1050 passed, 4 skipped`
- 移动端：`24 files / 89 tests passed`
- 覆盖率：语句 `96.26%`、分支 `91.08%`
- 生产 `/health`：`200`，数据库连接正常
- 生产移动 `bootstrap` 和头像接口：`401`，确认路由存在且鉴权生效
- `npm run check:api`：通过
- EAS Android Build `16`：`FINISHED`
- APK 地址返回 `200`，大小 `150,749,001` 字节

### 当前边界

- 当前仅提供 Android 内测包，iOS 版本仍在准备中。
- EAS 临时安装包计划于 `2026-12-07` 过期，需要及时迁移到稳定 CDN。
- 本轮未在实体设备上执行安装后的完整人工回归，设备侧体验仍需内测用户验证。

## v3.14.0 - 2026-11-23

### 交付主题

切换账号会话隔离、用户头像和移动接口错误文案。

### 业务变化

- 切换账号或退出登录会清空旧账号的查询缓存、工作区、店铺选择和输入草稿。
- 登录成功后先清理旧会话运行时，再保存新账号并进入首页。
- 账号页头像支持点击选择、方形裁切和上传，首页问候头像同步更新。
- 发送文字、图片和语音失败时显示真实原因，不再统一提示“网络恢复后重试”。

### 技术变化

- 新增 `clearUserRuntimeState`，按取消查询、清缓存、清输入草稿、清工作区顺序执行。
- 退出登录改为本地凭据先失效，再异步撤销服务端会话。
- 用户模型新增头像存储键和更新时间，新增迁移 `082_user_avatar`。
- 新增鉴权头像读取、上传和移除接口；上传图片统一裁成 512px WebP。
- 首页和账号页通过带 Bearer Token 的图片请求读取私有头像。
- 头像 URL 包含用户 ID 和版本号，避免切换账号时命中旧头像缓存。

### 验证

- 移动端类型检查：通过
- 移动端 ESLint：通过
- 移动端全量：`24 files / 89 tests passed`
- 覆盖率：语句 `96.26%`、分支 `91.08%`、函数 `96.55%`、行 `97.92%`
- 后端头像与认证回归：`12 passed`
- Alembic head：`082_user_avatar`
- Expo Web 生产导出：通过
- `390px` 账号页实测：头像入口、相机角标和预览模式错误提示正常

### 当前边界

- 生产移动 API 仍未部署，头像上传需要先合并并部署移动后端。
- 当前改动尚未提交，也未重新构建 APK。

## v3.13.9 - 2026-11-23

### 交付主题

移动 API 部署缺口诊断与请求错误分类。

### 问题根因

- 设备网络正常，生产公开 API 也可达。
- 生产 `/api/mobile/v1/bootstrap` 和
  `/api/mobile/v1/workspaces/{id}/commerce-stores` 均返回 `404`。
- 当前生产 `main` 未包含移动端后端路由，店铺页却把所有查询异常显示成
  “请检查网络”，导致服务端版本不一致被误报为断网。

### 业务变化

- 请求错误按断网、登录失效、接口版本不一致、服务端异常和普通请求失败分类展示。
- 店铺、通知、通知偏好、素材库、Agent 结果和任务详情统一使用真实错误原因。
- 不再把移动接口未部署描述成用户网络问题。

### 技术变化

- 新增结构化查询错误说明 `describeQueryError` 和对应单元测试。
- `QueryErrorState` 支持接收真实查询错误并切换图标、标题和说明。
- 新增 `npm run check:api`，在发布前检查生产移动 API 是否真实部署。

### 验证

- `npm run typecheck`：通过
- `npm run lint`：通过
- 移动端全量：`22 files / 84 tests passed`
- 覆盖率：语句 `96.15%`、分支 `90.84%`、函数 `96.49%`、行 `97.86%`
- `npm run check:api`：正确失败，确认生产两个移动 API 均为 `404`
- `GET /api/v1/auth/login`：`405`，证明服务和网络链路正常

### 当前边界

- 本次只修复错误诊断和发布检查，没有部署缺失的移动端后端。
- 生产移动 API 必须随后端分支合并并部署后，店铺同步及其他移动业务才能恢复。

## v3.13.8 - 2026-11-23

### 交付主题

品牌冷启动页和连续加载态。

### 业务变化

- 冷启动改为留白画布上的 V 标记与暖金星点，与 App 工作台背景连续。
- 原生 Splash 会保持到字体、登录态和工作区本地状态准备完成，不再先露出空白页。
- 原生启动页退出后，页面加载统一使用同一品牌标记和细进度线，不再显示通用转圈。
- 系统开启“减少动态效果”时关闭呼吸动画，只保留静态加载指示。

### 技术变化

- `expo-splash-screen` 配置为 `#F2F3F5` 画布、`164pt` 品牌标记和透明 `contain` 缩放。
- 根布局在原生环境阻止 Splash 自动隐藏，核心本地状态完成后显式关闭。
- 新增 `BrandBootScreen`，复用 `splash-icon.png`，并作为 `PageLoader` 的统一加载界面。
- 字体资源加载失败时允许继续进入应用，避免单个资源异常永久卡住启动页。
- 新增启动就绪逻辑和 Expo Splash 配置契约测试。

### 验证

- 移动端类型检查：通过
- 移动端 ESLint：通过
- 移动端全量：`21 files / 78 tests passed`
- 覆盖率：语句 `96.27%`、分支 `89.60%`、函数 `96.29%`、行 `97.63%`
- Expo Doctor：`20/20` 检查通过
- Expo 配置内省：Splash 插件、底色、图片、宽度和缩放模式均正确
- Expo Web 生产导出：通过

### 当前边界

- 本轮尚未重新构建 APK，也未在真机录制完整冷启动序列；原生 Splash 的最终显示需下一版安装包确认。
- 当前只实现默认浅色品牌启动，不增加需要用户点击或停留的营销欢迎页。

## v3.13.7 - 2026-11-23

### 交付主题

登录键盘滚动、输入光标和旧版登录响应兼容。

### 业务变化

- Android 键盘弹起时只上移必要距离，不再把 Logo 和品牌区滚出屏幕。
- 邮箱、密码和用户名字段的输入光标统一使用品牌近黑色，不再出现系统绿色竖线。
- 当前生产登录接口只返回 `access_token` 时也能正常进入工作台。
- “网络失败”和“登录成功但会话保存失败”改为不同错误提示。

### 技术变化

- 删除键盘弹起后的 `scrollToEnd`，改为固定最小滚动距离。
- `TextInput` 显式设置 `selectionColor` 与 Android `cursorColor`。
- 移动端 `AuthTokens` 将 refresh session 字段改为可选，兼容旧版接口。
- `setSession` 在缺少 refresh token 时清理旧凭据，不阻塞本次登录。
- 新增旧版 access-only 登录响应单元测试。

### 验证

- 移动端类型检查：通过
- 移动端全量：`20 files / 75 tests passed`
- 覆盖率：语句 `96.25%`、分支 `89.34%`、函数 `96.22%`、行 `97.61%`
- ESLint：通过
- 生产登录接口实测：`200`
- 生产 Nginx 日志确认手机请求已到达服务端

### 当前边界

- 当前生产后端未返回 refresh token，因此本轮先兼容 access-only 登录；
  完整会话自动续期需要后端新版认证接口部署后才能启用。

## v3.13.6 - 2026-11-23

### 交付主题

安装图标比例修正与登录页字体微调。

### 业务变化

- Android 安装页图标中的 V 缩小并校正到视觉中心，星点继续保留在右上角。
- 同步更新旧版图标、自适应图标、单色图标、启动图和 favicon。
- 登录页保持原布局，只微调字标宽度、标语字号与字重、辅助文字颜色和输入框边界。

### 技术变化

- 新增 `assets/brand/app-mark.png` 作为统一图标主标。
- 新增 `scripts/generate-app-icons.ps1`，从一个主标生成全部平台图标资产。
- 登录页辅助文字对比度提升到可用范围，品牌星点继续保持暖金色。

### 验证

- 移动端类型检查：通过
- 移动端全量：`20 files / 74 tests passed`
- 覆盖率：语句 `96.25%`、分支 `89.34%`、函数 `96.22%`、行 `97.61%`
- ESLint：通过
- Expo Web 预览导出：通过
- `390 x 844` 登录页实拍：布局未改，文字层级和对比度提升
- 图标尺寸与透明通道检查：通过

### 当前边界

- 已安装的旧 APK 不会自动更新系统安装页图标，需要重新打包并安装后确认。
- 本轮只输出登录页效果图，没有按新的复杂页面方向重做登录流程。

## v3.13.5 - 2026-11-23

### 交付主题

Web 顶栏 App 下载入口与二维码体验。

### 业务变化

- Web 工作台顶栏新增“下载 App”入口，桌面显示图标与文字，窄屏保留图标热区。
- 下载弹层同时提供二维码与“直接下载 APK”，手机用户无需扫描自己的屏幕。
- 弹层明确展示 Android 内测版本、安装方式和当前工作宗旨，并说明 iOS 仍在准备。

### 技术变化

- 新增 `qrcode.react`，二维码与直接下载共用 `VITE_MOBILE_APP_DOWNLOAD_URL`。
- 下载配置只接受 HTTPS 地址；无效配置回退到当前已验证构建，避免生成坏二维码。
- Vite 开发代理支持 `VITE_DEV_API_PROXY_TARGET`，可在本地后端未启动时通过同源代理
  连接生产 HTTPS API 完成登录态验收。

### 验证

- APK 地址检查：`200`，约 `150.9 MB`
- 前端全量：`56 files / 190 tests passed`
- TypeScript 类型检查：通过
- Vite 生产构建：通过
- 首屏包体积门禁：`225 KB gzip`，通过
- 内置浏览器桌面 `1280x720`、手机 `390x844`、`375x812` 实测：
  顶栏入口、二维码、直接下载按钮、Esc 关闭和焦点回退正常

### 当前边界

- 当前二维码指向 EAS 内测产物，预计 `2026-12-06` 过期；正式发布前必须通过
  `VITE_MOBILE_APP_DOWNLOAD_URL` 替换为官网稳定 CDN 地址。
- 当前只有 Android APK，iOS 安装包仍待 Apple Developer 凭据。
- 前端 `npm run lint` 仍不可执行：项目未安装 ESLint 依赖且没有对应配置；
  本轮以 TypeScript、全量测试和生产构建作为代码门禁。

## v3.13.4 - 2026-11-23

### 交付主题

品牌头像标记比例与星点修复。

### 业务变化

- 首页问候与账号页的 V 标记缩小到参考图比例，不再顶满黑色圆形。
- 补回标记右上角的品牌星点，账号页 `44pt` 和首页 `38pt` 均可辨认。

### 技术变化

- `AgentAvatar` 从位图改为 `react-native-svg` 矢量绘制，避免小尺寸缩放失真。
- 以 `96 x 96` 画布固定 V、底线和星点的内边距与相对位置。
- 新增 `colors.brandStar` 品牌暖金色，和状态色、时间轴琥珀色分离。

### 验证

- 内置浏览器 `390x844`、`375x812` 实测：首页与账号页头像比例正常
- 移动端全量：`20 files / 74 tests passed`
- 覆盖率：语句 `96.25%`、分支 `89.34%`、函数 `96.22%`、行 `97.61%`
- TypeScript 类型检查：通过
- ESLint：通过
- Expo Web 预览导出：通过

### 当前边界

- 本轮没有重新构建 APK，原生安装包仍需下一版打包后确认实机显示。

## v3.13.3 - 2026-11-23

### 交付主题

移动端店铺添加入口与 Android 顶部安全区修复。

### 业务变化

- 首页店铺选择器新增“添加店铺”，账号页和全部功能新增“店铺与渠道”。
- 新增店铺页展示工作区已连接店铺，并提供 Shopify、Amazon、Temu 授权入口。
- Shopify 支持输入裸子域或完整 `.myshopify.com` 域名后发起真实 OAuth。
- 授权返回 App 后自动刷新店铺列表。
- 修复执行结果页在华为等长状态栏设备上的双倍顶部留白。

### 技术变化

- 新增店铺 provider 定义、域名规范化、状态文案和单元测试。
- 新增移动端 Shopify、Amazon、Temu connect URL 客户端。
- 带 `ModalScreenHeader` 的执行结果和通知异常页统一使用
  `edges={["left","right","bottom"]}`，顶部安全区只由标题栏消费。
- 全部功能的“店铺与渠道”使用独立店铺图标，不再落到默认履约图标。
- 预览模式明确提示不会发起真实授权，不伪造连接成功。

### 验证

- 移动端全量：`20 files / 74 tests passed`
- 覆盖率：语句 `96.25%`，分支 `89.34%`，函数 `96.22%`，行 `97.61%`
- TypeScript 类型检查：通过
- ESLint：通过
- 生产 Shopify connect URL：可生成，目标主机为测试店铺域名
- 内置浏览器 `390x844`、`375x812` 实测：首页添加店铺、店铺页、
  全部功能店铺入口、账号店铺入口和 Shopify 授权弹层正常
- 执行结果页在 `390x844`、`375x812` 下无重复顶部安全区留白

### 当前边界

- Amazon SP-API 和 Temu 开放平台应用凭据尚未配置，生产接口当前返回明确
  “尚未配置”错误。
- 本轮没有重新构建 APK，华为真机安全区修复需下一版安装包确认。
- 首页文件仍有其他会话的并行改动，本版本只保证当前工作区和预览行为。

## v3.13.2 - 2026-11-23

### 交付主题

Composer 可见发送按钮、语音转写恢复和输入框焦点修正。

### 业务变化

- 文字输入非空后，Composer 明确显示黑色发送按钮，不再只依赖键盘发送键。
- 发送中显示加载态，发送失败时保留输入内容以便重试。
- 语音识别失败按登录过期、录音格式、服务未配置、服务不可用和网络问题分别提示。
- 输入聚焦时移除不必要的浏览器焦点框。

### 技术与数据

- 新增 Composer 发送状态纯函数和语音错误映射。
- 修复运行时服务商空值覆盖环境变量的问题。
- 修复语音转写调用层传空默认值导致环境 DashScope Key 被遮蔽的问题。
- 生产真实 WAV 与 M4A 语音均成功返回中文转写。

### 验证

- 移动端全量：`19 files / 71 tests passed`
- 覆盖率：语句 `96.62%`，分支 `89.65%`，函数 `96.07%`，行 `98.13%`
- TypeScript 类型检查：通过
- ESLint：通过
- 后端语音与配置定向：`6 passed`
- 生产 WAV 转写：`201`，返回“帮我看看今天的订单，有超时的先处理。”
- 生产 M4A 转写：`201`，返回同一段中文文本
- 375px 预览：输入“帮我上架一个新产品”后发送按钮可见，输入框无焦点线

### 当前边界

- 本轮没有重新构建 APK，真机麦克风录制仍需在下一版安装包验证。
- 生产语音存储仍使用本地私有目录，短期保留策略为服务端配置。

## v3.13.1 - 2026-11-23

### 交付主题

账号页底部可达性与快速切换账号入口。

### 业务变化

- 账号页改为原生可滚动长页，375px 和 390px 均可滚动到安全设置与退出登录。
- 个人资料卡右上角新增常驻“切换账号”入口，不再必须滚到底部才能退出。
- 切换账号使用 App 内底部确认层，不会直接退出；工作区数据不受影响。

### 技术变化

- 账号页内容容器由固定 `View` 改为 `ScrollView`，内容高度使用 `flexGrow`。
- 新增切换账号确认状态和底部操作层，兼容 Web 与原生，不依赖系统 Alert。

### 验证

- 移动端全量：`17 files / 67 tests passed`
- TypeScript 类型检查：通过
- ESLint：通过
- 375px 实测：可滚动到底部，退出登录可见
- 390px 实测：切换账号入口首屏可见
- 切换账号底部确认层在 375px 正常展示

### 当前边界

- 本轮未重新构建 APK；待用户确认后统一打包。
- “切换账号”当前语义为退出当前账号后重新登录，不维护多账号会话栈。

## v3.13.0 - 2026-11-23

### 交付主题

App 内原生法律正文与离线阅读。

### 业务变化

- 法律中心所有协议改为 App 内原生页面，点击不再打开 Web。
- 七份文档全部可离线阅读，包含标题、版本、生效日期、章节和项目列表。
- 登录页、注册页和账号页的协议入口统一导航到 App 内正文。
- 每份正文底部提供系统邮件操作，用于账号、隐私、数据、安全和举报请求。

### 技术变化

- 新增 `/legal/[slug]` 原生动态路由和原生长文阅读页面。
- 新增法务内容同步脚本，从 `frontend/src/lib/legal.ts` 机械生成
  `mobile/src/features/legal/legal-documents.json`。
- 新增 `npm run legal:sync`，避免 App 与 Web 手工复制正文。
- 移除移动端协议入口对 Web URL 和浏览器跳转的依赖。

### 验证

- 移动端全量：`17 files / 67 tests passed`
- 逻辑覆盖率：语句 `96.98%`，分支 `90.81%`，函数 `95.91%`，行 `98.65%`
- TypeScript 类型检查：通过
- ESLint：通过
- Expo Web 构建：`dist-preview-legal-v42` 成功
- 375px 和 390px 实测：隐私政策、举报列表、正文底部邮件操作无横向溢出
- 离线正文来源与 Web 法务版本一致

### 当前边界

- 本轮未重新构建 APK；待用户确认后统一打包。
- 法律正文仍需正式法律终审，技术实现不替代法律意见。

## v3.12.0 - 2026-11-23

### 交付主题

生产移动 API 上线与 Android 真实登录内测包。

### 业务变化

- `https://veyaship.com` 已提供新版移动 API，登录不再是只打不开的 UI 预览。
- 内测用户可以使用真实邮箱、密码和 Agent 工作区登录。
- 注册成功后自动创建个人工作区，bootstrap 返回合同版本和工作区信息。
- EAS `preview` 使用生产 HTTPS API，`previewMode=false`，不再使用固定预览数据。
- Android internal distribution APK 已生成，可直接安装体验。

### 技术与数据

- 生产后端已升级并执行迁移 `050` 至 `081`，当前数据库版本为
  `081_work_item_channel_scope (head)`。
- 修复 `077_workspace_automation` 中 PostgreSQL 布尔默认值错误：
  `server_default=sa.text("1")` 改为 `sa.true()`。
- 新增 PostgreSQL 布尔默认值回归测试。
- EAS `preview` profile 固定 `EXPO_PUBLIC_API_URL=https://veyaship.com`，
  并明确绑定 `preview` 环境。
- 生产部署前已备份数据库与后端代码：
  `crossborder_ai-pre-mobile-20261122.dump` 和
  `backend-pre-mobile-20261122.tar.gz`。

### 验证

- 生产健康检查：`200`
- 未登录移动 bootstrap：`401`，不再为 `404`
- 真实注册：成功
- 真实登录：成功
- 真实 bootstrap：返回 1 个个人工作区
- 生产数据库迁移：`081_work_item_channel_scope (head)`
- PostgreSQL 迁移与启动门禁：`16 passed`
- 移动 API、认证、工作区和迁移组合门禁：`63 passed`
- EAS Android `preview`：`FINISHED`
- APK 下载检查：`200`，约 `150.9 MB`
- Android versionCode：`5`
- EAS Build：`4386fa83-5e8d-4912-b15b-ab7a42388f18`

### 当前边界

- 当前完成 Android 内测 APK；iOS TestFlight 仍需 Apple Developer 凭据。
- APNs/FCM 真机推送、相机、麦克风、相册和深链仍需真实设备验收。
- 真机尚未安装本轮 APK，设备端到端验收仍待执行。

## v3.11.0 - 2026-11-22

### 交付主题

App 法律与隐私中心及 AI 内容确认闭环。

### 业务变化

- App 新增“法律与隐私”模态页面，覆盖服务条款、隐私政策、数据处理与删除、
  AI 使用说明、安全与事件响应、侵权举报和联系我们。
- 登录告知明确包含《服务条款》《隐私政策》与《AI 使用说明》。
- 注册必须显式勾选三项核心文档；未勾选时阻止创建账号并给出可执行错误。
- 账号页新增常驻“法律与隐私”入口。
- 页面展示服务条款 `1.1`、隐私政策 `1.3` 和 AI 使用说明 `1.0` 的当前版本。

### 技术变化

- 新增统一的移动端法务文档元数据和注册同意校验，避免页面复制文档正文和版本。
- 新增 Expo Router `/legal` 路由，使用公网 HTTPS 法务地址作为唯一正文来源。
- 登录页只在登录模式展示登录同意；注册模式使用独立复选框和两行可读文案。
- 主要业务代码包含中文注释，说明法务入口与同意行为。

### 验证

- 移动端全量：`17 files / 66 tests passed`
- 逻辑覆盖率：语句 `96.91%`，分支 `91.66%`，函数 `95.55%`，行 `98.63%`
- TypeScript 类型检查：通过
- ESLint：通过
- Expo Web 构建：`dist-preview-legal-v42` 成功
- 真实页面检查：390px 法律中心、375px 登录、注册和账号页无横向溢出
- 注册未勾选确认：正确显示错误并阻止提交
- 七份公网法务地址当前均返回 `200`

### 当前边界

- 本轮复用网站已发布法律正文，不在 App 内复制长文档。
- 用户同意的文档版本尚未写入服务端审计表；客户端告知与显式勾选已完成。
- 正式对外发布前仍需法律文本终审，并确认运营主体、联系方式和适用法域。

## v3.10.1 - 2026-11-22

### 交付主题

移动端发布分支规范与 EAS 构建职责边界。

### 业务变化

- 明确 `main` 为唯一发布主线，不允许直接使用功能分支发布正式内测或生产包。
- 明确 UI 验收包从功能分支构建，正式包只从合并后的 `main` 或发布标签构建。
- 合并前要求 App、移动 API、数据库迁移和部署配置处于同一可运行版本。

### 技术变化

- 增加 `codex/<scope>` 功能分支、PR、版本标签和构建证据的发布流程。
- 增加 `mobile-vX.Y.Z` 版本标签命名约定。
- 保留 `ui-preview` 作为纯界面验收档位，不与真实账号和真实店铺验收混淆。

### 验证

- 当前功能分支与 `origin/main` 的差异为 `3` 个提交、`130` 个文件。
- 功能分支、远程跟踪分支和 EAS GitHub 仓库连接均已确认。
- 无新增代码依赖与数据库迁移。

### 当前边界

- 功能分支尚未合并到 `main`，不能作为正式发布来源。
- `main` 当前尚未包含本轮移动端源码和移动 API 的完整发布组合。

## v3.10.0 - 2026-11-22

### 交付主题

Temu LOCAL/SEMI 供货价审核预检、价格变更提交和价格审核单回读。

### 业务变化

- Agent 可以为指定 Temu SKU 准备基础供货价变更计划。
- 预览展示外部 SKU、本地参考价、新供货价、币种和变更原因。
- 价格审核中或等待卖家确认时，预检停止提交。
- 新价格必须由卖家显式输入，不自动复制本地售价。
- 提交成功只显示“已提交审核”，不表示买家售价已经生效。
- 价格未白名单、已有待确认价格、涨跌幅超限、促销冷却或越界时展示可执行错误。

### 技术与安全

- 新增 `TemuPriceService` 和 `TemuPriceUpdateActionAdapter`。
- 新增受控动作 `temu.pricing.submit` 和 Agent 工具
  `submit_temu_price_change`。
- 使用 `bg.local.goods.list.query` 按 `skuSn` 精确映射 Temu `skuId`。
- 使用 `bg.local.goods.priceorder.query` 检查价格审核状态。
- 使用 `bg.local.goods.priceorder.change.sku.price` 提交
  `newSupplierPrice{amount,currency}`。
- 提交后按新价格审核单 ID 回读，不把接口受理当成售价生效。

### 验证

- 后端全量：`1013 passed, 4 skipped`
- Temu 价格变更专项：`10 passed`
- 价格服务与适配器覆盖率：`82%`
- 价格、库存、状态、V3 发布、履约、动作运行时和 Agent 组合：`75 passed`
- 无新增数据库迁移

### 当前边界

- 真实 Temu 价格接口白名单、scope、审核状态、价格审核单和买家售价生效
  仍需 LOCAL/SEMI 测试商品验收。
- 当前只提交单个 SKU 的基础供货价，不处理活动价、促销价或批量改价。
- 没有真实价格审核样本前，不能把审核单创建解释为买家售价已改变。

## v3.9.0 - 2026-11-22

### 交付主题

Expo/EAS UI 预览构建闭环与真实内测环境门禁。

### 业务变化

- Expo 网页版可直接选择 `ui-preview` 档位构建 Android APK 查看完整 App 界面。
- UI 预览包跳过登录和真实网络依赖，使用自洽的固定业务数据进入工作台。
- 真实 `preview` 和 `production` 档位缺少 HTTPS API 时立即停止构建，避免生成
  安装后无法登录的无效内测包。
- Android `development`、`preview` 和 `ui-preview` 明确输出 APK，便于真机安装。

### 技术变化

- EAS 项目固定为 `@felix-ai/veyaship-agent`，projectId 为
  `85dd918e-3671-4472-be2b-dcdb951c3930`。
- EAS 项目已连接 GitHub 仓库 `felixfeng-ai/crossborder-ai`，Base directory 为
  `crossborder-ai/mobile`。
- 已创建 Android 托管 Keystore，应用标识为 `com.veyaship.agent`。
- `app.config.ts` 增加真实构建 API 必填、HTTPS 协议和尾部斜杠规范化校验。
- `eas.json` 增加 `EXPO_PUBLIC_REQUIRE_REMOTE_API`，本地开发仍可使用回环 API。
- `ui-preview` 继续使用 `EXPO_PUBLIC_PREVIEW_MODE=1`，不会与真实构建混淆。

### 验证

- `expo-doctor`：`20/20` 通过。
- EAS `project:info`：成功识别 `@felix-ai/veyaship-agent`。
- Expo GitHub 设置：仓库连接成功，Base directory 保存成功。
- Android 凭据页：已显示应用标识 `com.veyaship.agent`，托管 Keystore 创建成功。
- EAS `ui-preview` 配置解析：成功，`previewMode: true`，Android 输出 APK。
- EAS 真实 `preview` 配置在缺少 API 时：按预期失败。
- 移动端全量：`16 files / 62 tests passed`。
- TypeScript 类型检查：通过。
- ESLint：通过。
- Android 预览 JS Bundle：`dist-preview-native-v41` 导出成功。
- 无新增数据库迁移。

### 当前边界

- `https://veyaship.com/health` 可访问，但当前部署仍是旧后端；
  `/api/mobile/v1/bootstrap` 返回 `404`，不能供真实内测包登录。
- APNs、FCM、iOS 签名和真机端到端验收仍需外部凭据与设备；Android
  `ui-preview` 已具备云端签名和 APK 构建入口。
- Amazon/Temu 等平台的真实店铺写操作仍需测试店铺和开放平台权限验收。

## v3.8.0 - 2026-11-22

### 交付主题

Temu LOCAL/SEMI 普通库存查询、外部 SKU 唯一映射、全量覆写和平台回读。

### 业务变化

- Agent 可以按当前工作区 Temu Listing 和 SKU 准备库存覆写计划。
- 库存预览展示外部 SKU、Temu goodsId、Temu skuId、当前库存和目标库存。
- 卖家确认后使用 `skuStockTargetList` 覆写普通库存，不使用增量库存。
- 外部 SKU 找不到、重复出现或无法精确对应时明确拒绝，不按数组位置猜测。
- 平台编辑返回失败时展示 Temu 错误；回读库存与目标值一致后才更新本地 SKU。

### 技术与安全

- 新增 `TemuInventoryService`、`TemuInventoryUpdateActionAdapter`。
- 新增受控动作 `temu.inventory.update` 和 Agent 工具 `update_temu_inventory`。
- 使用 `temu.goods.stock.query` 精确读取 `outSkuSn`、`skuId` 和普通库存。
- 使用 `bg.local.goods.stock.edit` 全量目标库存，并提交稳定
  `requestUniqueKey`。
- 普通库存范围限制为 0 至 1,000,000。
- 只允许 LOCAL/SEMI，同时要求库存查询和编辑 scope。

### 验证

- 后端全量：`1003 passed, 4 skipped`
- Temu 库存覆写专项：`8 passed`
- 库存服务与适配器覆盖率：`81%`
- 库存、状态追踪、V3 提交、scope、动作运行时和 Agent 组合：`66 passed`
- 无新增数据库迁移

### 当前边界

- 真实 `temu.goods.stock.query`、`bg.local.goods.stock.edit` scope、外部 SKU
  映射和平台回读仍需 LOCAL/SEMI 测试商品验收。
- 不修改预售价库存、增量库存、多商品批量或自动补货策略。
- 本轮不包含价格写回。

## v3.7.0 - 2026-11-22

### 交付主题

Temu 商品提交后的原始状态追踪、工作项更新和确认映射门禁。

### 业务变化

- Temu V3 商品回读确认后会登记“Temu 正在处理”工作项。
- 调度器每 15 分钟批量读取处理中商品的 Temu 原始状态。
- 同一商品重复查询只更新原工作项，不产生重复任务。
- 工作项保留 `status`、`subStatus`、观察时间和次数。
- 默认状态映射为空，任何整数状态都显示为处理中，不猜审核结果。
- 经真实样本确认后，通过映射会完成工作项并更新 Listing 发布时间；
  驳回映射会让工作项进入人工处理。

### 技术与安全

- 新增 `temu_listing_status_sync` 服务和 `temu_listing_status_sync` 调度任务。
- 主接口使用 `bg.local.goods.publish.status.get` 批量 `goodsIdList`。
- 状态 scope 不可用或接口暂时不可用时，按商品列表回读原始状态。
- 复用 `AgentSignal`、`WorkItem` 和 `ListingDraft`，无新增数据库迁移。
- 信号按连接和 `goodsId` 幂等，店铺失败不影响其他店铺。
- 平台能力接口增加 `temu.listings.status` 读能力。

### 验证

- 后端全量：`995 passed, 4 skipped`
- Temu 商品状态追踪专项：`8 passed`，服务覆盖率：`81%`
- 状态追踪、V3 提交、信号、调度、动作运行时和自发货组合：`68 passed`
- 真实验收仍需状态样本和确认映射

### 当前边界

- Temu 商品状态枚举仍为空映射，提交成功或状态变化都不等于可售。
- 真实 `bg.local.goods.publish.status.get` scope 和响应字段仍需测试店铺验收。
- 状态映射必须有真实 `goodsId` 样本、连接和确认时间后才能启用。

## v3.6.0 - 2026-11-22

### 交付主题

移动端核心功能链路修复、真实店铺筛选、通知偏好与素材重生成。

### 业务变化

- 生成图片“保存到素材库”改为真实幂等入库，不再只跳转页面。
- 时间线、今日计划和日结统一使用工作区设备时区，修复 UTC 日界错位。
- 任务、Agent、通知和素材库查询失败时显示真实错误与重试，不再伪装成失效、处理中或空状态。
- 账号页支持真实工作区切换，通知深链会先恢复目标工作区。
- 首页“全部店铺”接入真实店铺清单，时间线、计划、通知和功能计数同步过滤。
- 通知支持单条已读；执行失败通知改用警告图标。
- 新增通知偏好页面，支持提醒类型、免打扰时段和 IANA 时区。
- 素材支持修改描述、重选最多 4 张参考图并创建新的图片动作，保留旧结果。
- 视频“保存视频”改为真实下载并写入系统相册。
- 离线文案改为“网络已断开，Agent 仍会继续处理”。
- 客户回复快捷入口按投诉风险、评价回复、待回复消息互斥分类。
- 素材库筛选状态下排序只调整可见素材，不打乱隐藏素材顺序。

### 技术与数据

- `work_items` 新增可空 `channel_type`、`channel_id` 和店铺范围索引。
- 新增迁移 `081_work_item_channel_scope`；历史未归因任务只在全部店铺显示。
- 新增移动端店铺清单接口和按渠道过滤的时间线、计划、通知参数。
- Shopify、Amazon、Temu、Shopify 库存和邮件客服在创建新任务时写入店铺归属。
- 新增生成图入库、单条通知已读和素材重生成移动接口。
- 新增 `expo-asset`、`react-native-worklets`、`expo-file-system` 和 `expo-media-library`。
- 相册权限、保存说明和原生插件已写入 Expo 配置。

### 验证

- 移动端全量：`16 files / 62 tests passed`
- 逻辑覆盖率：语句 `96.62%`，分支 `91.3%`，函数 `95.23%`，行 `98.49%`
- TypeScript 类型检查：通过
- ESLint：通过
- `expo-doctor`：`20/20 passed`
- 后端全量：`995 passed, 4 skipped`
- 核心链路定向回归：`72 passed`
- Expo Web 预览构建：`dist-preview-v40` 成功
- 实际运行检查店铺选择、工作区切换、通知偏好和素材重生成弹层

### 当前边界

- 历史工作项没有可靠店铺信息，不进行猜测回填，只在全部店铺显示。
- 旧 Amazon/Temu 连接仍按用户存储，没有 workspace_id；当前只在个人所有者工作区展示，避免团队工作区串店。
- 视频保存已实现原生权限与相册写入，仍需 iOS/Android 真机验收。
- 真实平台店铺动作、推送和后台恢复仍需真实账号与设备验收。

## v3.5.0 - 2026-11-22

### 交付主题

Temu LOCAL/SEMI 商品发布 V3 请求构建、图片公网化、受控提交和商品回读。

### 业务变化

- Agent 可以从当前工作区 Temu Listing、商品和有效 SKU 准备 V3 发布计划。
- 卖家选择 1 至 9 张图片，确认后先发布为公网 HTTPS 地址，再提交 Temu。
- 发布请求包含真实标题、描述、类目、价格、库存、SKU 规格和可选包装信息。
- 包装信息缺失时不编造默认重量和尺寸。
- 跨境店铺、缺少 V3 或商品回读 scope、缺少类目/价格/图片时明确拒绝。
- 提交成功后显示“已提交，等待 Temu 处理”，不把未公开状态码解释成可售。

### 技术与安全

- 新增 `TemuListingPublishService`、`TemuListingPublishActionAdapter`。
- 新增受控动作 `temu.listings.submit` 和 Agent 工具 `submit_temu_listing`。
- 首发只支持 LOCAL/SEMI 和 `temu.local.goods.v3.add`。
- 发布前要求 `bg.local.goods.list.query` 用于按 `goodsId` 回读。
- 图片必须来自当前工作区，且只能是可发布的图片格式。
- V3 请求使用稳定 `externalGoodsId` 与 `externalSkuId`，价格为字符串。
- 回读只保存 Temu 原始状态和子状态，状态映射明确标记为未猜测。

### 验证

- 后端全量：`986 passed, 4 skipped`
- Temu V3 商品发布专项：`14 passed`
- V3 请求构建与适配器综合覆盖率：`81%`
- Temu 发布、商品读取、scope、动作运行时、Agent 和自发货组合：`62 passed`
- 无新增数据库迁移

### 当前边界

- 真实 Temu 应用是否授予 `temu.local.goods.v3.add` 仍需店铺验收。
- 尚未确认真实类目推荐、图片下载、商品状态和子状态枚举。
- 当前不接定制、MTO、二手、多包裹拆单、商品更新、退款、库存、价格和售后。
- 提交成功只代表 Temu 已受理创建请求，不代表商品已经通过审核或可售。

## v3.4.0 - 2026-11-22

### 交付主题

Temu 自发货只读验收诊断服务与 CLI 安全门禁。

### 业务变化

- 真实 LOCAL/SEMI 测试店铺可用前，可以先运行只读诊断确认订单是否能安全发货。
- 诊断报告展示订单行数、商品数量、承运商、掩码物流单号、仓库和阻断项。
- 报告明确标记 `submitted=false`，不会误触发真实发货。
- CLI 仅在诊断为 `ready=true` 时返回成功退出码，便于验收和 CI 复用。

### 技术与安全

- 新增 Temu 自发货只读诊断服务模块和诊断入口。
- 新增 `scripts/verify_temu_fulfillment_readiness.py`。
- 诊断只调用自发货适配器 `preflight`，从不调用 `execute` 或
  `bg.logistics.shipment.v2.confirm`。
- 物流单号只显示前四位和后四位，报告不包含 Token、App Secret 或买家信息。
- 数据库不可用或店铺连接不存在时输出阻断 JSON，不抛出未处理堆栈。

### 验证

- 后端全量：`966 passed, 4 skipped`
- Temu 自发货只读诊断专项：`4 passed`，服务覆盖率：`89%`
- 诊断、自发货、订单巡检、scope 和动作运行时组合：`41 passed`
- CLI `--help` 和阻断路径烟测通过
- 无新增数据库迁移

### 当前边界

- 当前执行环境没有可用的 Temu 真实店铺连接，只读诊断尚未对真实订单运行。
- 真实承运商、仓库要求和物流回读仍需 LOCAL/SEMI 测试订单验收。
- 诊断工具不会提交发货；真实写操作仍必须走 App 确认和动作运行时。

## v3.3.0 - 2026-11-22

### 交付主题

Agent 执行结果页升级为生产级工作回执。

### 业务变化

- 页面从“白底组件堆叠”改为一张连续工作回执，形成完整阅读路径。
- 回执顶部展示 Agent 身份、角色和真实执行状态。
- 用户指令、具体结果和执行轨迹进入同一信息结构，结果摘要成为主角。
- 执行步骤展示真实完成数量，并逐项标记完成、进行中或待执行。
- 接入本轮实际生成的待确认工作项，显示任务标题和当前处理状态。
- 主操作改为“查看处理方案”，直接进入真正需要用户决策的任务。

### 设计与工程

- 页面画布改为安静的浅雾灰，回执使用单层纸白表面和轻微染色阴影。
- 删除了独立状态大图标、巨型泛化标题和悬浮卡片式步骤分组。
- `390 x 844` 和 `375 x 812` 均验证首屏完整展示待确认事项。
- 固定底部按钮保留安全间距，不再覆盖回执或任务对象。
- 新增项目级 `Agent Work Receipt` 可复用模式约束。

### 验证

- 移动端全量：`8 files / 30 tests passed`
- TypeScript 类型检查：通过
- ESLint：通过
- Expo Web 预览构建：`dist-preview-v39` 成功
- 完成两轮真实截图审查，并修复 375 宽度下固定按钮贴近内容的问题

### 当前边界

- 执行结果数据没有时间戳字段，因此页面不展示伪造的完成时间或耗时。
- 回执中的待确认任务来自当前 workspace 的真实任务查询，查询失败时保留回执并给出可恢复说明。
- 真机动态字体、辅助功能和语音播报仍需真机验收。

## v3.2.0 - 2026-11-22

### 交付主题

Agent 执行结果页的导航与信息层级统一。

### 业务变化

- 顶部标题由“小 Veya”改为“执行结果”，与“Agent 任务”等详情页保持一致。
- 完成、处理中和失败状态改为横向状态摘要，不再使用孤立的超大圆形图标。
- 执行步骤从独立大卡片改为无框清单，和各页面现有列表节奏保持一致。
- 主操作固定到底部安全区域，避免内容较短时按钮悬在页面中部。
- 标题字号与行高收敛，减少无意义的大面积留白和过度强调。

### 验证

- 移动端全量：`8 files / 30 tests passed`
- TypeScript 类型检查：通过
- ESLint：通过
- Expo Web 预览构建：`dist-preview-v36` 成功
- `390 x 844` 与 `375 x 812` 均完成实际截图检查
- 已确认状态摘要、步骤清单和底部主按钮无重叠或横向溢出

### 当前边界

- 本次为现有页面层级与排版修正，没有改变 Agent 执行接口或业务状态。
- 真机动态字体、系统辅助功能和语音播报仍需真机验收。

## v3.1.0 - 2026-11-21

### 交付主题

移动端完整 UI 评审截图包与业务状态补齐。

### 业务变化

- 补充商品上架、库存调整和退款售后三类业务任务预览。
- 截图覆盖首页、今日计划、全部功能、通知、素材库、账号和执行结果。
- 截图覆盖订单确认、客户订单选择、附件预览、素材成功/失败和 Agent 结果。
- 截图覆盖登录、注册、用户名字符错误、用户名重复与受限视口滚动状态。
- 三张拼版总览图和逐页 README 清单可直接交给外部 UI/设计评审。

### 技术与数据

- `PREVIEW_MODE` 新增上架、库存和退款固定夹具，生产接口不受影响。
- 素材库预览改为三张公开商品图，并兼容绝对图片地址。
- 主截图统一为逻辑视口 `390 x 844 pt`，DPR 2，输出 `780 x 1688`。
- 受限视口键盘模拟单独放入 `supplemental`，避免破坏主截图尺寸一致性。
- 新增预览夹具测试，约束业务入口与高风险确认面板内容。

### 交付物

- `mobile/artifacts/ui-review-2026-11-21/README.md`
- 25 张主截图与 1 张补充键盘视口截图
- `contact-sheet-1.png`、`contact-sheet-2.png`、`contact-sheet-3.png`
- `mobile/artifacts/VeyaShip-mobile-ui-review-2026-11-21.zip`

### 验证

- 移动端全量：`8 files / 30 tests passed`
- TypeScript 类型检查：通过
- ESLint：通过
- Expo Web 预览构建：`dist-preview-v35` 成功
- 已在 `390 x 844` 视口实际访问并检查全部截图页面
- 已检查确认面板、图片加载、附件预览、滚动底部和注册错误态

### 当前边界

- 截图来自 Expo Web 运行时，不替代 iOS/Android 真机包截图。
- 真实系统键盘、权限弹窗、触觉反馈和系统分享面板未进入主截图矩阵。
- 外部平台任务只展示确认前 UI，截图过程中未执行真实发布、退款或库存写入。

## v3.0.0 - 2026-11-21

### 交付主题

Temu LOCAL/SEMI 自发货受控动作、承运商校验、物流单号提交和逐子单回读。

### 业务变化

- Agent 可以读取 Temu 父订单和当前区域承运商，准备待确认的自发货计划。
- 发货预览展示父订单、承运商、物流单号、仓库和商品数量，不展示买家隐私。
- 卖家确认后提交 Temu 自发货信息，成功后关闭原订单异常任务。
- 同一订单重复处理时，只有已回读到相同物流单号才跳过二次提交。
- 承运商不匹配、合作仓履约、买家改地址、买家取消、仓库缺失和店铺受限时
  明确失败，不伪造发货成功。

### 技术与安全

- 新增 `TemuFulfillmentService` 和 `TemuOrderFulfillmentActionAdapter`。
- 新增受控动作 `temu.orders.fulfill` 和 Agent 工具 `fulfill_temu_order`。
- 自发货同时要求订单详情、承运商、发货确认和物流回读 scope。
- 使用 `bg.logistics.companies.get` 校验当前区域承运商。
- 使用 `bg.logistics.shipment.v2.confirm` 提交父订单全部可履约订单行和 Temu
  原始数量，固定 `sendType=0`。
- 使用 `bg.logistics.shipment.v2.get` 按每个子订单回读物流单号。
- Temu 返回 `120012004`“已发货”时仍要求回读相同物流单号。
- 物流单号去除空格、横线和其他符号，响应不包含 Access Token 或 App Secret。

### 验证

- 后端全量：`956 passed, 4 skipped`
- Temu 自发货专项：`9 passed`，综合覆盖率：`82%`
- Temu 自发货、订单巡检、订单读取、scope、动作运行时和 Amazon 履约组合：
  `63 passed`
- 无新增数据库迁移

### 当前边界

- 只支持卖家自发货，不实现 Temu Buy-Shipping 面单购买和异步面单下载。
- 真实承运商 ID、仓库要求、`sendType=0` 和物流回读仍需真实 LOCAL/SEMI
  测试订单验收。
- Temu 商品发布、退款、库存、价格和售后写操作仍未接入。

## v2.12.0 - 2026-11-21

### 交付主题

登录页接入真实 signup 模式、用户名校验和首页称呼截断。

### 业务变化

- 创建账号字段顺序调整为「用户名 → 邮箱 → 密码」，三框同宽、同圆角、高 58。
- 用户名字符规则为 4–12 位中文、字母、数字或下划线，不允许空格。
- 用户名在失焦后等待 400ms 检查唯一性，冲突时在输入框下方显示 12pt 红字。
- 注册提交前再次校验用户名，避免用户绕过失焦检查。
- 首页问候使用注册用户名；超过 8 个字符时显示前 6 个字符加省略号。
- 输入聚焦不再改变边框，也不显示 Web 默认焦点框。
- signup 模式允许键盘弹起时弹性滚动，登录模式保持原有紧凑布局。

### 技术与接口

- 新增 `GET /api/v1/auth/username-availability`，只返回目标用户名是否可用。
- 注册接口在邮箱冲突后继续检查用户名唯一性，返回 `409`。
- 新增移动端 `checkUsernameAvailability` API。
- 新增共享设计常量 `mobile/src/design/auth-layout.ts`。
- 新增 `mobile/src/features/account/display-name.ts`。
- 更新 `mobile/src/app/sign-in.tsx` 和首页问候调用。

### 验证

- 移动端全量：`7 files / 26 tests passed`
- TypeScript 类型检查：通过
- ESLint：通过
- 后端认证专项：`10 passed`
- Expo Web 生产导出：`dist-preview-v33` 构建成功
- 最后常驻预览服务重启被本机应用更新中断，需在环境恢复后补一次最终截图验收。

### 当前边界

- 用户名唯一性目前由注册事务内的应用层查询保障；并发注册的数据库唯一约束仍需单独迁移评估。
- 真实 iOS/Android 键盘行为已实现，但最终真机键盘截图尚未完成。

## v2.11.0 - 2026-11-21

### 交付主题

按用户确认的参考图精确重建 VeyaShip 登录页。

### 业务变化

- 登录页改为参考图中的轻量 iOS 构图：品牌主视觉、单句定位、两个输入框、一个主按钮和一个注册入口。
- 移除深色环境、运行时状态环、工作轨迹和所有额外叙事。
- 文案、按钮、协议说明和注册入口均按参考图复原。
- 主操作统一为“进入工作台”，邮箱、密码、服务协议和隐私政策保持完整语义。

### 设计与技术

- 新增参考图提取的透明品牌素材：`reference-logo.png`、`reference-wordmark.png`。
- 页面严格按参考图 `1044×2259` 比例换算，目标视口 `390×844`。
- 背景使用参考图对应的冷色柔和径向渐变，主按钮使用青绿到浅蓝渐变。
- 输入框、图标、圆角、阴影、间距和字号按参考图比例重建。
- 密码显隐、输入聚焦、按钮按压、错误提示和 reduced motion 已实现。
- 新增文件：`design-previews/2026-11-21-signin-agent-final/index.html`。

### 验证

- `375×812`：无横向或纵向溢出。
- `390×844`：与参考图逐项对照，品牌区、表单区、按钮、协议说明和注册入口位置一致。
- 密码显隐与焦点态通过内置浏览器实际操作验证。
- 样式 lint：`0 FAIL / 0 WARN`。
- 常驻预览：`http://127.0.0.1:4216/`

### 当前边界

- 当前为设计还原稿，未修改生产登录页面 `mobile/src/app/sign-in.tsx`。
- 创建账号流程、真实接口提交、错误回调和真机键盘避让尚未接入。

## v2.10.0 - 2026-11-21

### 交付主题

随身 Agent 登录页设计方向收敛，重建“一个手机、一个 Agent、一天工作”的首屏表达。

### 业务变化

- 对标 Manus、Devin 等 AI Agent 产品的真实登录页，确认登录任务应先于产品叙事。
- 推翻此前把时间轴、订单、客户、日结多段流程塞进登录首屏的方案。
- 新增单一登录候选：哑光石墨环境、真实 Logo、运行状态环、两行主张和底部登录面。
- 首屏文案压缩为“随时随地，工作不停”和一句能力说明，不再堆叠工作项列表。
- 保持登录/创建账号、邮箱、密码显隐、忘记密码和明确主操作完整可用。

### 设计与技术

- 新增 `design-previews/2026-11-21-signin-agent-final/index.html`。
- 使用真实 Logo `star-ark.png`，不重画品牌标识。
- 使用系统字体栈，仅保留标题、正文、按钮和元信息四级字号。
- 所有可见触控区域不小于 `44px`；`375×812` 和 `390×844` 均无横向或纵向滚动。
- 动效仅用于进入、Logo 状态环、分段切换、输入聚焦和按压反馈，并支持 reduced motion。

### 验证

- `375×812`：无横向溢出，首屏高度完整。
- `390×844`：无横向溢出，登录面完整落在安全区内。
- 登录/创建账号切换、密码显隐和焦点状态已通过内置浏览器实际操作验证。
- 预览服务：`http://127.0.0.1:4216/`

### 当前边界

- 当前仍是设计方向样机，未修改 `mobile/src/app/sign-in.tsx`。
- 尚未接入生产登录接口、错误态、加载态和真机键盘避让验收。

## v2.9.0 - 2026-11-21

### 交付主题

Temu LOCAL/SEMI 订单自动巡检、履约风险工作项和失败隔离。

### 业务变化

- 调度器每 15 分钟巡检 Temu LOCAL/SEMI 订单，不再依赖卖家主动查询。
- 履约警告或最迟发货时间进入 24 小时窗口时，订单自动进入 Agent 工作项。
- 工作项显示父订单号、商品数量、履约警告和最迟发货时间。
- 重复巡检更新原工作项，不产生重复任务。
- 所有订单行都返回发货时间后，旧工作项自动关闭。
- 跨境或未知店铺类型跳过自动巡检，不创建无依据任务。

### 技术与安全

- 新增 `temu_order_signal_sync` 服务和 `temu_order_signal_sync` 调度任务。
- 使用 `bg.order.list.v2.get`，要求 LOCAL/SEMI 类型和订单读取 scope。
- 每页读取 100 条，单次最多 20 页；全部页面成功后才保存巡检水位。
- 每个店铺使用独立租约，单店失败不阻塞其他店铺。
- 信号指纹按店铺和父订单号幂等，工作项不保存买家隐私或平台 Token。

### 验证

- 后端全量：`947 passed, 4 skipped`
- Temu 订单巡检定向：`7 passed`，服务覆盖率：`82%`
- Temu 巡检、只读、商品、scope、授权、Agent、信号和计划组合：`60 passed`
- 无新增数据库迁移

### 当前边界

- 自动巡检只生成工作项，尚未接 Temu 发货、物流、取消、退款或售后写回。
- 真实 LOCAL/SEMI 店铺、订单读取 scope 和响应字段仍需外部验收。
- 跨境订单接口边界继续保持明确拒绝，不宣称已支持。

## v2.8.0 - 2026-11-21

### 交付主题

Temu LOCAL/SEMI 订单只读、业务字段白名单和 Agent 订单查询。

### 业务变化

- Agent 可以查询授权 LOCAL/SEMI Temu 店铺的订单列表。
- 订单结果包含父订单号、状态、商品、SKU、数量、时间、履约警告和仓库摘要。
- 卖家可以按父订单状态筛选，并指定店铺与分页查询。
- 多店铺场景必须明确选择 Temu 店铺，不会混合店铺数据。
- 跨境或未知店铺类型会明确拒绝订单读取，不能用空列表伪装成功。
- 结果不返回买家姓名、地址、电话、邮箱或平台访问令牌。

### 技术与安全

- 新增 `TemuOrderReadService`。
- 新增 `GET /api/v1/platforms/temu/{connectionId}/orders`。
- 新增 Agent 工具 `search_temu_orders`。
- 首发只使用 `bg.order.list.v2.get`，要求订单读取 scope 且店铺类型为
  LOCAL/SEMI。
- 使用现有 Temu MD5 签名 POST 和分页参数，响应按业务字段白名单归一化。
- 空订单列表是正常成功结果；无权限、跨境限制和错误响应保持明确失败。

### 验证

- 后端全量：`940 passed, 4 skipped`
- Temu 订单、商品、scope、授权和 Agent 组合专项：`35 passed`
- 无新增数据库迁移

### 当前边界

- 尚未接 Temu 发货、取消、退款、售后、库存或价格写回。
- `bg.order.list.v2.get` 不支持部分跨境卖家，当前不宣称跨境订单已支持。
- 真实 LOCAL/SEMI 店铺、订单读取 scope 和响应字段仍需外部验收。

## v2.7.0 - 2026-11-21

### 交付主题

可撤销设备会话、短期访问令牌与自动续期。

### 业务变化

- 登录会话不再依赖 7 天不可撤销令牌。
- App 自动续期，正常使用无需重复登录。
- 退出当前设备后，旧访问令牌和旧刷新令牌立即失效。
- 新增退出全部设备。
- 改密或注销账号后，其他设备立即失效。
- 被撤销或过期的会话无法继续访问任何工作区。

### 技术与安全

- 访问令牌有效期 15 分钟，并绑定设备会话 `sid`。
- 刷新令牌为一次性不透明令牌，数据库只保存 SHA-256。
- 刷新令牌重放会撤销整个会话。
- 刷新使用条件更新，两个并发请求只有一个能成功。
- App 真机把访问令牌和刷新令牌放入 SecureStore。
- Web Axios 与 App Fetch 客户端均实现单飞自动刷新。
- 新增迁移 `079_user_sessions`。

### 验证

- 后端全量：`935 passed, 4 skipped`
- 认证会话核心服务覆盖率：`95%`
- Web：`55 files / 188 tests passed`，TypeScript 与生产构建通过
- 移动端：`5 files / 16 tests passed`，TypeScript 与 ESLint 通过

### 当前边界

- 真实 iOS Keychain、Android Keystore 重装恢复尚未验收。
- 生产多设备撤销、密钥轮换和事故演练尚未执行。

## v2.6.0 - 2026-11-21

### 交付主题

Temu 商品只读同步、业务字段归一化和 Agent 商品查询。

### 业务变化

- Agent 可以查询授权 Temu 店铺的商品列表。
- 商品结果包含名称、状态、价格、币种、缩略图、SKU、库存和规格。
- 没有商品读取 scope 时明确拒绝。
- 跨境或未知店铺类型使用 LOCAL/SEMI 商品接口时停止执行。
- 多店铺场景要求卖家指定 Temu 店铺，不会混合店铺数据。

### 技术与安全

- 新增 `TemuProductReadService`。
- 新增 `GET /api/v1/platforms/temu/{connectionId}/products`。
- 新增 Agent 工具 `search_temu_products`。
- 使用已有 Temu MD5 签名 POST `/openapi/router`。
- 首发只支持 `bg.local.goods.list.query`。
- 响应不包含 App Secret、Access Token、签名或网关内部参数。

### 验证

- 后端全量：`931 passed, 4 skipped`
- Temu 商品、scope、授权和 Agent 组合专项：`30 passed`
- 无新增数据库迁移

### 当前边界

- 尚未接 Temu 商品发布、编辑、上下架、价格或库存写回。
- 商品详情全量属性、图片转存和跨境兼容接口仍未接入。
- 真实 LOCAL/SEMI 店铺、商品读取 scope 和测试商品仍需外部验收。

## v2.5.0 - 2026-11-21

### 交付主题

Temu 授权 scope 能力矩阵与安全能力查询接口。

### 业务变化

- Temu 店铺不再只显示“已授权”，而是按真实 scope 展示可执行能力。
- 商品读取、发布、更新、库存、价格、订单、物流和售后分别计算。
- 跨境店铺使用 LOCAL/SEMI 接口时标记为需要确认，不直接开放。
- 未知店铺类型的 Temu 订单接口标记为受限。
- 没有对应 scope 的动作不会进入 Agent 可用能力。

### 技术与安全

- 新增 `derive_temu_capabilities` 权限映射服务。
- 新增 `GET /api/v1/platforms/temu/scopes`。
- 接口按当前用户和每个 Temu 连接独立返回能力摘要。
- 响应不包含 Access Token、加密凭据或 API Secret。
- 权限矩阵只表示授权范围，不替代真实接口预检和测试店铺验收。

### 验证

- 后端全量：`921 passed, 4 skipped`
- Temu 授权、scope 和平台能力专项：`17 passed`
- 无新增数据库迁移

### 当前边界

- 尚未执行 Temu 商品、订单、库存、价格或物流写操作。
- 真实 Temu 应用 scope、店铺类型和测试店铺仍需外部验收。

## v2.4.0 - 2026-11-21

### 交付主题

全量工作区隔离收口、私有媒体签名 URL 与工作区级自动化/监控设置。

### 业务变化

- 团队和个人工作区的图片、视频、营销、Agent、批量和运营数据不再互相串读。
- 图片与视频封面改为短时签名访问，复制裸 UUID 地址不能直接读取。
- Agent 在团队工作区创建的商品、媒体任务和营销项目写入团队工作区。
- 团队修改自动化开关或毛利/库存阈值不会影响个人工作区。
- Shopify 渠道列表、解绑和 Webhook 事件只能进入明确工作区。
- 客服自动值班任务和后台执行结果不会写入其他工作区对话。

### 技术与数据

- 新增 `media_tokens` 服务，媒体令牌绑定资源类型、资源 ID、用户和工作区，有效期 15 分钟。
- 图片 API 新增稳定 `file_path`，前端只把它写入商品主图和 SKU 图片字段；`image_url` 仅用于展示。
- 图片、视频和营销视频幂等约束改为 workspace + user + key。
- 自动化偏好和执行状态迁移到工作区级新表，旧用户级表保留回滚周期。
- 运营监控阈值迁移到 `workspace_monitor_settings`。
- 历史对话、AgentTask、Persona、批量、媒体和营销记录通过 `075` 幂等回填个人工作区。
- Alembic head：`078_workspace_monitor_settings`。

### 验证

- 后端全量：`921 passed, 4 skipped`
- 全仓库覆盖率：`72%`
- 共享工作区/媒体令牌/自动化/运营摘要核心逻辑覆盖率：`86%`
- 媒体、图片、视频、营销与签名 URL 组合：`120 passed`
- 自动化偏好、监控设置与迁移组合：`22 passed`
- Web：`55 files / 186 tests passed`，TypeScript 与生产构建通过
- 移动端：`4 files / 13 tests passed`，TypeScript 与 ESLint 通过

### 当前边界

- 全仓库覆盖率未达到 80%，仍需补旧 API、路由和爬虫测试。
- 真实对象存储/CDN、Shopify、Amazon、Temu、邮件和 APNs/FCM 尚未验收。
- 生产 PostgreSQL `074 → 078` 变更窗口与回滚演练仍待执行。
- 前端 ESLint 仍因本地缺少 `eslint` 可执行文件而未运行。

## v2.3.0 - 2026-11-20

### 交付主题

App 工作区素材到 Amazon Listing 图片的 Agent 发布与绑定闭环。

### 业务变化

- Agent 可以直接选择当前工作区图片素材，生成 Amazon 主副图发布计划。
- 第一张素材作为 Amazon 主图，其余按顺序作为副图，最多 9 张。
- 动作确认前不会公开私有图片。
- App 预览明确提示所选素材会变成 Amazon 可访问的公网图片。

### 技术与安全

- 新增 `amazon.listing.media.attach_assets` 待确认动作。
- 新增 `AmazonListingAssetMediaAdapter`，负责素材校验、公网发布和 Amazon 绑定。
- 素材发布后立即执行 Amazon 图片 `VALIDATION_PREVIEW`，再正式 PATCH。
- 只接受当前工作区未删除图片素材。
- 公共对象键按工作区和素材 ID 确定性生成，重复执行保持同一 URL。
- Amazon 图片定位器回读一致后才标记完成。

### 验证

- 后端全量：`915 passed, 4 skipped`
- 素材图片、公共托管、Amazon 图片绑定、动作预览和 Agent 组合专项：`40 passed`
- 无新增数据库迁移

### 当前边界

- 真实公共 CDN/S3 和 Amazon 图片抓取仍需外部环境验收。
- 不支持视频、A+ 内容、客户隐私附件或自动裁剪。

## v2.2.0 - 2026-11-20

### 交付主题

公共图片素材托管、移动端显式发布接口和历史迁移兼容修复。

### 业务变化

- 工作区 owner、admin 或 operator 可以把私有图片素材显式发布为持久 HTTPS URL。
- 公共 URL 可直接用于 Amazon Listing 图片绑定。
- 公共发布不改变原图片的私有读取权限。
- 重复发布同一素材返回相同 URL。

### 技术与安全

- 新增 `S3PublicImageStorage` 和 `publish_public_image_asset`。
- 新增 `PUBLIC_MEDIA_BASE_URL`、`PUBLIC_MEDIA_S3_BUCKET` 和
  `PUBLIC_MEDIA_PREFIX` 配置。
- 新增移动接口
  `POST /api/mobile/v1/workspaces/{workspaceId}/assets/images/{assetId}/public-url`。
- 对象键绑定工作区和素材 ID，不暴露用户私有目录路径。
- 公共对象使用图片 Content-Type 和一年不可变缓存策略。
- `074_agent_workspace_idem` 兼容历史 drift 库中缺少 `agent_tasks` 或
  `workspace_id` 的情况。

### 验证

- 后端全量：`894 passed, 4 skipped`
- 公共图片、移动素材库、对象存储和迁移专项：`7 passed`
- 无新增数据库迁移

### 当前边界

- 尚未配置真实公共 CDN/S3 Bucket，也未验收 Amazon 实际抓图。
- 不支持视频、附件或客户隐私文件公共发布。
- 公共对象生命周期、缓存刷新和删除策略仍需生产配置。

## v2.1.0 - 2026-11-20

### 交付主题

今日计划顶部改为 iOS 紧凑摘要，移除彩色分段进度条。

### 业务与视觉变化

- 保留 `今天` 标题、3 项安排总数和待决定/处理中/观察中三个数量。
- 删除横向彩色 workload bar，避免顶部像 KPI 仪表盘。
- 三项状态收进一个轻量摘要胶囊，使用低饱和状态点和细分隔线。
- 决策卡继续作为页面唯一主角，“查看并确认”为唯一主动作。
- 下方 Agent 进度分组、日结行和跳转行为不变。

### 技术与设计

- `PlanAgenda` 移除 distribution track 和独立 legend 样式。
- 新增 compact summary、metric 和 divider 样式。
- 更新 `DESIGN.md`，明确禁止今日计划重新引入 segmented workload bar 或独立状态图例。

### 验证

- 移动端 TypeScript：通过
- 移动端 ESLint：通过
- 移动端测试：`4 files / 13 tests passed`
- Expo Web 生产导出：通过
- 实拍检查：375×812、390×844
- 截图：`mobile/artifacts/today-plan-compact-summary-2026-11-20/`
- 内部浏览器预览：`http://127.0.0.1:4211/plan?workspaceId=99999999-9999-4999-8999-999999999999`

### 已知边界

- 本轮使用 Expo Web 实拍验证，没有重新生成 iOS/Android 原生安装包。
- 空状态、错误状态和加载状态未单独重新截图，布局代码未改动。

## v2.0.0 - 2026-11-20

### 交付主题

Amazon Listing 持久图片 URL 绑定、图片定位器回读和 Agent 媒体动作。

### 业务变化

- 卖家可以通过 Agent 把主图和副图 URL 绑定到已有 Amazon Listing。
- 支持 1 张主图和最多 8 张副图。
- 临时签名 URL、localhost、内网 IP、本地路径和含账号凭据的地址会被拒绝。
- App 预览展示 SKU、Marketplace、图片数量和持久 URL 风险提示。

### 技术与安全

- 新增 `amazon.listing.media.attach` 待确认动作。
- 新增 `AmazonListingMediaAttachAdapter`，负责 URL 校验、PATCH 和回读。
- 仅 PATCH `main_product_image_locator` 和
  `other_product_image_locator_1` 至 `_8`。
- 图片 URL 只接受持久 HTTPS 或 `s3://` 地址。
- 提交前使用 Listings Items `VALIDATION_PREVIEW`。
- 回读不到一致图片定位器时保持可恢复，不把 ACCEPTED 当成成功。

### 验证

- 后端全量：`849 passed, 4 skipped`
- Amazon 图片、内容、动作预览和 Agent 组合专项：`37 passed`
- 无新增数据库迁移

### 当前边界

- 不从 App 私有素材目录直接上传二进制文件。
- 没有公共 CDN/S3 图片托管链路。
- 不支持视频、A+ 内容和变体图库。
- 真实公共 URL、Amazon 图片抓取和测试 Listing 仍需平台侧验收。

## v1.9.0 - 2026-11-20

### 交付主题

Amazon Listing 标题、描述和卖点的局部更新、回读与 Agent 编辑。

### 业务变化

- 卖家可通过 Agent 修改 Amazon Listing 标题、描述和卖点。
- 更新只提交发生变化的正文属性，不覆盖价格、库存、图片和合规字段。
- App 预览显示 SKU、Marketplace 和发生变化的字段。
- Amazon 回读一致后才更新本地 Listing；本地版本递增，旧合规结果失效。

### 技术与安全

- 新增 `amazon.listings.update` 待确认动作。
- 新增 `AmazonListingContentUpdateAdapter`，负责字段校验、PATCH 和回读。
- 仅允许 PATCH `item_name`、`product_description` 和 `bullet_point`。
- 提交前调用 Listings Items `VALIDATION_PREVIEW`。
- 标题最多 200 字符，描述最多 2000 字符；至少提供一个变更字段。
- 回读成功后使用本地 Listing 更新逻辑递增版本并恢复待合规状态。

### 验证

- 后端全量：`844 passed, 4 skipped`
- Amazon 内容、库存、售价、动作预览和 Agent 组合专项：`38 passed`
- 无新增数据库迁移

### 当前边界

- 不支持图片、视频、A+ 内容和变体关系更新。
- 不支持跨 Marketplace 批量同步。
- 真实 Product Type 属性约束和测试 Listing 仍需平台侧验收。

## v1.8.0 - 2026-11-20

### 交付主题

Amazon Listing 库存与售价受控 PATCH、属性回读和 Agent 运营动作。

### 业务变化

- 卖家可通过 Agent 准备 Amazon Listing 库存更新。
- 卖家可通过 Agent 准备 Amazon Listing 售价更新。
- 库存和售价使用两个独立动作，调价不会顺带覆盖库存，反之亦然。
- App 预览显示 SKU、Marketplace、变更前后值和属性级风险提示。
- 回读值不一致时动作保持可恢复，不把 ACCEPTED 当成最终成功。

### 技术与安全

- 新增 `amazon.inventory.update` 与 `amazon.pricing.update` 动作定义。
- 新增 `AmazonOfferUpdateAdapter`，实现预检、PATCH、执行和属性回读。
- 使用 Listings Items `2021-08-01` 的 `patchListingsItem`。
- 库存仅更新 `/attributes/fulfillment_availability`。
- 售价仅更新 `/attributes/purchasable_offer`。
- 提交前使用 `mode=VALIDATION_PREVIEW`，提交后读取
  `summaries,attributes,issues`。
- 不重新提交标题、描述、图片、合规字段或其他未变更商品属性。
- 库存必须是非负整数；售价必须大于 0 且包含币种。

### 验证

- 后端全量：`835 passed, 4 skipped`
- Amazon 库存、售价、动作预览和 Agent 组合专项：`41 passed`
- 无新增数据库迁移

### 当前边界

- 不支持促销价、企业价、多地点库存或批量改价。
- 真实 Listings Items 角色、不同 Product Type 属性约束和测试 Listing 仍需验收。

## v1.7.0 - 2026-11-20

### 交付主题

Amazon FBM 受控确认发货、物流单号回读与 Agent 发货计划。

### 业务变化

- Agent 可以读取 Amazon 订单剩余可发商品，并准备发货待确认动作。
- 卖家确认后向 Amazon 提交承运商、物流单号、发货时间和订单商品数量。
- 提交成功后读取订单 `FULFILLMENT` 和 `PACKAGES`，只有相同物流单号出现才
  标记动作完成。
- 找不到物流单号时保持可恢复状态，不把 HTTP 204 或订单状态变化当成该包裹
  发货成功。
- FBA、已取消、已全部发货和不可履约订单不能进入确认发货动作。
- 其他承运商缺少承运商名称时停止执行。
- App 预览只展示订单号、Marketplace、承运商、物流单号、发货日期和商品数量。

### 技术与安全

- 新增 `amazon.orders.fulfill` 高风险动作定义，默认需要用户确认。
- 新增 `AmazonOrderFulfillmentActionAdapter`，负责预检、执行和外部回读。
- 发货提交使用 Orders v0
  `POST /orders/v0/orders/{orderId}/shipmentConfirmation`。
- 订单回读使用 Orders `2026-01-01`
  `GET /orders/2026-01-01/orders/{orderId}?includedData=FULFILLMENT,PACKAGES`。
- `packageReferenceId` 强制为正整数字符串，商品数量按 Amazon 剩余未发数量计算。
- 不请求或返回买家姓名、邮箱、电话、地址、付款和税务数据。
- 动作运行时保留幂等键、确认人、前后快照、失败状态和重试入口。

### 验证

- 后端全量：`823 passed, 4 skipped`
- Amazon 发货、订单、发布、动作预览、Agent 和调度组合专项：`59 passed`
- Amazon 发货动作专项：`7 passed`
- 无新增数据库迁移

### 当前边界

- 未接 Easy Ship、Amazon Buy Shipping 或自动购买面单。
- 真实承运商代码、NA/EU/FE 测试订单和 Amazon Orders 角色仍需外部验收。
- Amazon 退款、价格、库存和客服动作仍未进入移动 Agent 动作运行时。

## v1.6.0 - 2026-11-20

### 交付主题

Amazon FBM 订单监控、Agent 订单查询和 Amazon 多区域发布修复。

### 业务变化

- Agent 可以查询 Amazon 商户自履约订单，并回答待发货、部分发货、已发货和取消状态。
- 未发货 Amazon 订单会自动进入移动 Agent 时间线，生成订单异常工作项。
- 订单等待超过 24 小时提升为注意，超过 48 小时提升为紧急。
- 已发货、已取消或不可履约订单会自动关闭对应旧任务。
- FBA 订单不会误生成“卖家待发货”任务。
- Amazon Listing 发布现在按 Marketplace 自动选择 NA、EU 或 FE 域名。

### 技术与数据

- 接入 Amazon Orders API `2026-01-01`，使用 `searchOrders` 增量查询。
- 只请求 `includedData=FULFILLMENT`，不请求买家、收件地址、付款或税务数据。
- 每个 Amazon 连接使用独立 `IntegrationCursor` 和跨进程同步租约。
- 首次同步回看最近 7 天，后续从成功游标回退 10 分钟继续同步。
- 单次同步最多处理 5 页、每页 100 单，防止耗尽 Amazon 低速率额度。
- Amazon 限流时不推进游标；401/403 会将连接标记为 `invalid` 并生成重连任务。
- Agent 工具 `search_amazon_orders` 只返回订单号、Marketplace、履约状态、
  商品数量、SKU 和时间。
- Amazon Listing Items 发布与回读复用统一区域解析，不再固定美国域名。

### 验证

- 后端全量：`809 passed, 4 skipped`
- Amazon 订单、发布、授权、Agent 和调度组合专项：`60 passed`
- Amazon 订单监控专项：`9 passed`
- 无新增数据库迁移

### 当前边界

- Amazon 订单发货确认、承运商选择和物流单写入尚未接入。
- 真实 Orders 角色、NA/EU/FE 测试店铺和限流额度仍需外部验收。
- Amazon 退款、价格、库存和客服动作仍未进入移动 Agent 动作运行时。

## v1.5.0 - 2026-11-20

### 交付主题

Amazon 移动 Agent Listing 发布、Temu 授权基础层与平台连接设置。

### 业务变化

- Agent 可以为 Amazon Listing 生成待确认发布动作，不再直接提交平台。
- Amazon 发布前执行 Listings Items 预检，卖家确认后提交。
- 发布后按卖家 ID、SKU 和 Marketplace 回读；没有达到可售状态时保持验证中。
- Temu 支持 US、EU、GLOBAL 三个区域的店铺授权和连接测试。
- 跨境卖家可以从 Temu 卖家中心复制 Access Token，在设置页验证并绑定店铺。
- 平台连接页同时展示 Amazon 与 Temu 的真实连接状态。
- 平台能力矩阵明确区分“已授权”“可发布”和“完整日常闭环”。

### 技术与安全

- 新增 `amazon.listings.publish` 动作运行时适配器、动作预览和 Agent 工具。
- Amazon 动作复用卖家 Refresh Token，但只使用工作区 owner 或当前确认人的连接。
- 新增 Temu MD5 签名器、区域网关、回调授权、Token 交换和店铺验权。
- Temu App Secret 与卖家 Access Token 不进入 URL、日志、App 响应或明文数据库字段。
- Temu Access Token 使用现有加密能力保存，连接列表只返回脱敏业务字段。
- 新增 Temu 服务商配置与管理员设置入口。
- 修复付费套餐开通后额度周期被清空、导致下一次余额读取重复补发的问题。
- 批量 Listing、视频和营销分镜测试夹具迁移到工作区钱包唯一事实源。

### 验证

- 后端全量：`799 passed, 4 skipped`
- Amazon 与 Temu 平台专项：`31 passed`
- 套餐、批量扣费和账本专项：`21 passed`
- MiniMax、即梦、营销视频与专业分镜专项：`81 passed`
- Web：`186 tests passed`，TypeScript 与生产构建通过
- 移动端：`4 files / 13 tests passed`
- 移动端 TypeScript 与 ESLint：通过
- 前端 ESLint 未运行：当前 `frontend/node_modules` 缺少本地 `eslint` 可执行文件

### 当前平台边界

- Shopify：唯一具备移动 Agent 商品、订单、履约、退款、库存、价格和客服完整闭环的平台。
- Amazon：已具备授权和受控 Listing 发布；订单、履约、退款、价格、库存和客服尚未接入。
- Temu：已完成授权与验权基础层；商品、订单、履约和售后仍受开放平台权限包及店铺类型限制。
- 真实 Amazon/Temu 卖家授权、测试店铺和外网验收尚未执行，不能宣称真实平台闭环完成。

## v1.4.0 - 2026-11-20

### 交付主题

多订单候选选择、订单关联纠错和平台能力澄清。

### 业务变化

- 客户邮箱匹配到多个订单时，Agent 暂停生成物流回复。
- App 展示订单号、支付状态、履约状态和物流摘要供卖家选择。
- 卖家选择订单后，Agent 重新校验订单并自动继续生成回复。
- 已关联订单允许切换到其他候选订单。
- 换单会取消旧草稿、待确认回复和尚未执行的发送动作。
- 订单选择来源和切换前后订单号写入工作项事件。
- 新增平台能力矩阵，明确 Shopify、Amazon、TikTok、Temu 和 SHEIN 的真实边界。

### 技术变化

- 订单候选只保留脱敏业务字段，不包含客户邮箱、地址或电话。
- 候选选择接口重新查询当前工作区 Shopify 店铺，避免使用过期候选。
- 订单候选写入工作项结构化结果，App 不依赖临时内存。
- AgentTask 幂等逻辑支持任务完成后因订单重选而安全复用入队记录。
- 多订单工作项使用 `choose` 动作，不再显示普通确认按钮。

### 验证

- 后端全量：`774 passed, 4 skipped`
- 订单关联与自动值班专项：`18 passed`
- 移动端：`4 files / 13 tests passed`
- TypeScript、ESLint、Expo Web 构建：通过
- 已视觉检查双订单候选、支付/履约状态和物流摘要

### 当前平台边界

- Shopify：唯一具备移动 Agent 完整商品、订单、履约、退款、库存和客服闭环的平台。
- Amazon：已有 Seller Central OAuth 和部分 SP-API Listing 发布，尚未进入移动 Agent 的订单、履约、退款等写操作闭环。
- TikTok Shop：当前主要是内容和营销能力，尚无真实店铺铺货闭环。
- Temu、SHEIN：尚未接入开放平台授权与发布。
- IMAP/SMTP 与 Judge.me：作为独立客户沟通和评价渠道，不是铺货平台。

## v1.3.0 - 2026-11-20

### 交付主题

客户会话与 Shopify 订单事实自动关联。

### 业务变化

- 物流、订单状态和售后问题会先查询当前工作区中的真实 Shopify 订单。
- 只有唯一匹配订单时才自动关联，并把支付、履约和物流事实传给 Agent。
- 多店铺、多订单或查询失败时不会编造物流状态，自动降级为人工确认。
- 没有订单事实的物流问题会询问订单号或等待卖家处理。
- App 任务详情显示订单号、支付状态、履约状态和物流单号。
- 物流单号存在链接时可直接从任务详情打开承运商追踪页。

### 技术与数据

- 新增 `customer_order_links` 订单事实快照表。
- 新增迁移 `071_customer_order_links`。
- Shopify 查询只限当前工作区已启用店铺，并使用完整规范化邮箱精确匹配。
- 客户邮箱只在服务端解密，不进入模型事实、动作预览或 App 响应。
- 订单查询失败只影响自动回复级别，不阻断客户消息和人工确认。
- AgentTask 自动值班会在生成物流草稿前调用订单解析器。
- 修复并行新增的 `072_user_workspace_lifecycle` 在历史漂移 SQLite 库上的兼容性。

### 验证

- 后端全量：`769 passed, 4 skipped`
- 订单关联、Worker、AgentTask、调度和迁移组合专项：`55 passed`
- 移动端：`4 files / 13 tests passed`
- TypeScript 类型检查：通过
- ESLint：通过
- Expo Web 预览构建：通过
- 已视觉检查订单号、支付/履约状态和物流单号展示

### 已知边界

- 多订单场景目前不会自动猜测，后续需要 App 内订单选择。
- 真实 Shopify 订单读取需要生产店铺授权和受保护客户数据权限验收。
- 订单关联纠错、手动换单和历史订单选择尚未实现。

## v1.2.0 - 2026-11-20

### 交付主题

Agent 自动值班 Worker 与客户回复自动入队。

### 业务变化

- 客户邮件同步后，Agent 会自动领取客服工作项，不再要求卖家先发指令。
- Agent 会读取最新客户消息、语言、意图、会话主题和关联订单/商品标识。
- 普通客服问题自动生成可编辑回复草稿，并进入等待确认或自动发送队列。
- 低风险售前问题可直接按工作区策略进入发送队列。
- 物流和订单问题只有在存在关联订单事实时才允许自动发送。
- 退款、质量、延迟、投诉、法律和隐私问题保留人工确认或接管。
- 人工接管后 Worker 不再生成或发送回复。

### 技术与调度

- 复用现有 `agent_tasks` 持久队列，没有新增第二套任务系统。
- 新增 `customer_reply` AgentTask 类型，任务成本为 0。
- 调度器每 5 秒扫描待处理客服工作项，并使用独立跨进程锁入队。
- 同一工作项和同一客户消息使用稳定幂等键，不重复建任务、草稿或动作。
- AgentTask 继续复用现有抢占、僵尸任务恢复和并发限制。
- 新增 `AgentOrchestrator` 之外的专用客服草稿生成器，事实与表达分离。
- 草稿生成失败会把工作项置为可重试，不伪造 Agent 成功。

### 验证

- 后端全量：`750 passed, 4 skipped`
- 自动值班、调度、风险、邮件和动作组合专项：`37 passed`
- 移动端：`4 files / 13 tests passed`
- TypeScript 类型检查：通过
- ESLint：通过

### 已知边界

- 自动发送效果依赖真实工作区自主策略和真实邮件渠道。
- 订单事实关联仍取决于上游订单与客户会话绑定质量。
- 真实模型回复质量、邮件送达和真机通知仍需外部环境验收。

## v1.1.0 - 2026-11-20

### 交付主题

邮件客服附件、退信对账与移动端附件预览。

### 业务变化

- 卖家收到的客户邮件附件会自动进入私有素材存储，不需要回 Web 下载。
- 系统过滤可执行文件和未知高风险附件，单封邮件最多接收 5 个安全附件。
- 卖家可在 App 客服任务中看到附件名称，并预览图片附件。
- Agent 发送客服回复时，可携带当前工作区的图片附件。
- 邮件退信会回写原外发消息为 `bounced`，记录投递错误码和诊断信息。
- 退信会生成一个高优先级卖家处理项，提示检查客户邮箱或改用其他渠道。
- 系统不会把 SMTP“已受理”或普通发送成功误报为真实送达。

### 技术与数据

- 新增 `customer_attachments` 表，附件同时绑定工作区、会话和消息。
- `customer_messages` 增加投递错误码和诊断信息字段。
- 新增迁移 `070_customer_attachments`，接在
  `069_billing_reconciliation_control` 之后。
- IMAP MIME 解析支持安全附件提取、附件总大小限制和危险扩展名过滤。
- SMTP MIME 发送支持多张图片附件，不在动作预览中暴露对象路径。
- 客户附件通过工作区鉴权接口读取，使用私有对象存储键，不包含客户邮箱。
- App 客服上下文新增附件摘要和图片全屏预览。

### 验证

- 后端全量：`742 passed, 4 skipped`
- 邮件附件、退信、动作预览和迁移专项：`24 passed`
- 移动端：`4 files / 13 tests passed`
- TypeScript 类型检查：通过
- ESLint：通过
- Expo Web 预览构建：通过
- 已视觉检查附件标签、图片全屏预览和关闭交互

### 已知边界

- 真实邮件服务送达回执仍需供应商回执或真实邮箱环境验收。
- 当前外发附件支持工作区图片；PDF 和批量多附件管理留待后续版本。
