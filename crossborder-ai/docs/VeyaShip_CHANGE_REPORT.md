# VeyaShip 总变更报告

状态：持续维护

维护规则：

1. 每次完成一个可独立验收的改动，在文末追加新版本，不覆盖历史记录。
2. 版本格式为 `vYYYY.MM.DD-rN`，同一天多个完成项依次递增。
3. 每条记录必须包含路线归属、改动、验证、已知问题和下一步。
4. 未运行或未通过的检查必须明确写出，不能写成已完成。

---

## v2026.11.19-r1

日期：2026-11-19

路线归属：`P0-04 个人账务完整性 / workspace-migration 批次 G`

### 改动摘要

- 个人用户账务与个人工作区账务对账新增汇总报告。
- 对账默认只发现差异，不自动修改账务。
- 显式 `repair=True` 时按旧用户钱包和订阅修复个人工作区。
- 新增 30 分钟一次的跨进程定时对账任务。
- 发现差异时写入结构化 warning，并在配置 `SENTRY_DSN` 后发送 Sentry 告警。
- 新增手动对账脚本，默认只报告，`--repair` 才执行修复。

### 主要文件

- `backend/app/services/workspace_billing_reconciliation.py`
- `backend/scripts/reconcile_workspace_billing.py`
- `backend/app/services/scheduler.py`
- `backend/app/core/observability.py`
- `backend/tests/test_workspace_billing_reconciliation.py`
- `backend/tests/test_observability_alerts.py`
- `specs/mobile-app-launch/workspace-billing-reconciliation.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`

### 验证结果

- 对账、告警和调度定向测试：`9 passed`
- 账务扩展回归：`28 passed`
- 对账服务覆盖率：`85%`
- 对账服务与告警桥接合计覆盖率：`81%`
- 后端全量测试：`712 passed, 4 skipped`
- Python 编译检查：通过

### 已知问题

- 全量测试存在 aiosqlite 事件循环关闭 warning，但无测试失败。
- 差异告警已接入 Sentry 桥接，真实 Sentry 项目和值班路由仍需生产环境验收。
- 当前仍保留“旧用户账本作为个人账务兼容事实源”的双账本状态。

### 尚未完成

- 差异止付和人工修复审批流程。
- 旧流水与工作区流水的总量、余额正式核对报告。
- 个人账务最终切换到单一事实源。

### 下一步

进入订单统一数据与工作区归属迁移，或先完成 P0-04 的账本总量核对报告和单一事实源切换。

---

## v2026.11.19-r2

日期：2026-11-19

路线归属：`P0-04 个人账务完整性 / workspace-migration 批次 G`

### 改动摘要

- 个人账务对账新增正式账本汇总，覆盖旧用户流水、已归属流水和未归属流水。
- 同一流水同时带 `user_id` 与 `workspace_id` 时不会重复计数；旧用户视角覆盖该
  用户在个人和团队工作区中的全部归属操作，已归属统计是其子集，未归属统计单独
  使用 `workspace_id IS NULL`。
- 汇总计划积分、购买积分和总积分，余额直接读取用户钱包与个人工作区钱包，
  不使用流水 `balance_after` 倒推。
- 新增钱包数量、计划积分、购买积分、总积分和未归属流水增量。
- 未归属流水、钱包数量或余额差额会设置 `requires_attention`。
- 定时对账在账本需要关注时也发送告警，并输出未归属数量和积分差额上下文。

### 主要文件

- `backend/app/services/workspace_billing_reconciliation.py`
- `backend/app/services/scheduler.py`
- `backend/tests/test_workspace_billing_reconciliation.py`
- `backend/tests/test_scheduler_lock.py`
- `specs/mobile-app-launch/workspace-billing-reconciliation.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`

### 验证结果

- 对账、调度锁和告警定向测试：`13 passed`
- 对账服务覆盖率：`88%`
- 后端全量回归：`716 passed, 4 skipped`
- Python 编译检查：通过

### 已知问题

- 流水总量覆盖用户全部归属操作；钱包余额差异只核对活跃个人工作区钱包，团队
  工作区钱包余额仍由团队账务边界负责。
- 全量测试存在 4 条 aiosqlite 事件循环关闭 warning，但无测试失败。
- 当前仍保留“旧用户账本作为个人账务兼容事实源”的双账本状态。

### 尚未完成

- 差异止付和人工修复审批流程。
- 个人账务最终切换到单一事实源。
- 生产环境真实差异样本、告警路由和处置演练。

### 下一步

实现差异止付与人工修复审批，随后再评估个人账务切换单一事实源。

---

## v2026.11.20-r1

日期：2026-11-20

路线归属：`P0-04 个人账务完整性 / workspace-migration 批次 G`

### 改动摘要

- 新增账务差异止付案件模型与迁移 `069_billing_reconciliation_control`。
- 定时对账发现个人钱包差异时持久化待审批案件；默认手工对账仍只读。
- 未结案个人工作区禁止积分消费，扣费接口返回 `423 Locked`。
- 充值、赠送和套餐到账等入账路径不中止付阻断。
- 新增管理员案件列表与批准接口，批准时按最新旧用户钱包只修复目标工作区。
- 案件记录差异快照、批准人、批准时间、备注、解决时间和版本，重复批准幂等。
- 旧用户钱包缺失时拒绝自动覆盖，案件继续保持未结案和止付状态。
- 对账脚本移除无审批 `--repair`，修复必须指定案件和管理员邮箱。
- 调度任务在告警前提交案件记录，确保止付依据先于告警持久化。

### 主要文件

- `backend/app/models/billing_reconciliation_case.py`
- `backend/migrations/versions/069_billing_reconciliation_control.py`
- `backend/app/services/workspace_billing_reconciliation.py`
- `backend/app/services/scheduler.py`
- `backend/app/routers/billing.py`
- `backend/app/routers/users.py`
- `backend/app/main.py`
- `backend/scripts/reconcile_workspace_billing.py`
- `backend/tests/test_workspace_billing_reconciliation.py`
- `backend/tests/test_reconcile_workspace_billing_script.py`
- `backend/tests/test_scheduler_lock.py`
- `specs/mobile-app-launch/workspace-billing-reconciliation.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`

### 验证结果

- 账务止付、审批、命令行和调度定向测试：`25 passed`
- 对账服务覆盖率：`89%`
- 对账命令行覆盖率：`87%`
- 两项合计覆盖率：`88%`
- 迁移与结构漂移测试：`2 passed`
- 后端全量回归：`735 passed, 4 skipped`
- Python 编译检查：通过

### 已知问题

- 止付当前只由个人钱包余额差异触发；订阅差异、未归属流水和团队账本差异仍只告警，
  不会冻结无关工作区。
- `423 Locked` 已提供明确错误文案，但移动端专门的止付状态页和案件进度展示尚未实现。
- 案件列表当前返回最近 200 条，尚无管理端分页和批量检索。
- 管理员权限仍基于 `ADMIN_EMAILS` 配置，真实值班账号和告警处置流程需生产环境验收。
- 全量测试存在 1 条既有的 aiosqlite 事件循环关闭 warning，但无测试失败。

### 尚未完成

- 个人账务最终切换到单一事实源。
- 生产环境真实差异样本、管理员处置演练和移动端止付体验。

### 下一步

评估个人账务切换单一事实源的数据迁移、灰度读取和回滚方案。

---

## v2026.11.20-r2

日期：2026-11-20

路线归属：`P0-08 移动 App 规格补齐 / 原生导航体验`

### 改动摘要

- 统一移动端标题栏导航图标：返回统一使用 Lucide `ChevronLeft`，关闭统一使用 `X`。
- 移除返回/关闭图标在静止状态下的灰色圆底、描边和缩放动效，仅保留按下时的中性色反馈。
- 功能中心关闭按钮保持右上位置；任务详情、Agent 执行详情和今日计划返回按钮固定在左上。
- 账号、通知等 modal 页面改用明确的关闭语义，素材库继续使用返回语义。
- 标题栏高度收敛为 48px，标题改为 15px semibold 并保持绝对视觉居中。
- 所有返回和关闭按钮保留 44×44 触控区，390px 与 375px 实测均未缩小。
- 新增共享标题栏规范到 `DESIGN.md`，防止后续页面重新引入不同箭头或圆形底板。

### 主要文件

- `mobile/src/components/ModalScreenHeader.tsx`
- `mobile/src/app/functions.tsx`
- `mobile/src/app/task/[workItemId].tsx`
- `mobile/src/app/agent/[turnId].tsx`
- `mobile/src/app/plan.tsx`
- `mobile/src/app/account.tsx`
- `mobile/src/app/activity.tsx`
- `mobile/src/app/assets.tsx`
- `DESIGN.md`

### 验证结果

- 移动端 TypeScript：通过
- 移动端 lint：通过
- 移动端测试：`4 files / 13 tests passed`
- Expo Web 预览构建：通过
- 390×844 和 375×812 实机视口截图检查：通过
- 关闭按钮与返回按钮触控区实测：`44×44`
- 截图证据：`mobile/artifacts/header-icons-2026-11-20/`

### 已知问题

- 本轮在 Expo Web 预览完成视觉与触控尺寸验证，尚未重新生成并检查 iOS/Android 原生安装包。
- 返回手势仍由 Expo Router 导航栈处理，本轮只调整可见导航图标和标题栏，不改变路由行为。

### 尚未完成

- iOS/Android 真机导航栏与安全区回归。
- 其他历史页面如仍存在自定义标题栏，需要继续迁移到共享组件。

### 下一步

在下一轮原生真机验收中检查标题栏安全区、系统返回手势和动态字体，再迁移剩余自定义标题栏。

---

## v2026.11.20-r3

日期：2026-11-20

路线归属：`P0-08 移动 App 规格补齐 / 今日计划视觉重构`

### 改动摘要

- 今日计划从三组同权重的说明文字列表重构为“一个决策焦点 + 今日进度 + Agent 运行项”。
- 首屏标题收敛为“今天先处理 1 件事”，移除重复的长段说明文案。
- 最高优先级决策改用黑色焦点面板，直接承载标题、原因和唯一主操作“查看并确认”。
- 增加“待决定 / 处理中 / 观察中”三列进度条，让数量关系成为可见结构，而不是继续堆文字。
- Agent 自动处理与持续观察压缩为两行紧凑进度，状态用低饱和圆点编码。
- 日期从 ISO 字符串改为“11月19日 · 周四”，降低机器感。
- 新增无数据、错误和初次加载状态，加载占位不改变最终布局。
- 保持原有任务跳转和返回路径不变，黑色焦点面板和每个进度行均可进入任务详情。

### 主要文件

- `mobile/src/components/PlanOverview.tsx`
- `mobile/src/app/plan.tsx`
- `DESIGN.md`

### 验证结果

- 移动端 TypeScript：通过
- 移动端 lint：通过
- 移动端测试：`4 files / 13 tests passed`
- Expo Web 预览构建：通过
- 390×844 与 375×812 截图检查：通过，无文字裁切或横向溢出
- 主流程交互：决策卡进入任务详情，返回后恢复今日计划
- 改版前后截图：`mobile/artifacts/today-plan-redesign-2026-11-20/`

### 已知问题

- 本轮为主 Agent 自行截图审查，未派独立视觉评审。
- 使用 Expo Web 预览完成视觉和交互验证，尚未重新生成 iOS/Android 原生安装包。
- 当前数据只覆盖一项决策和两项 Agent 进度，多决策、长标题和超长英文原因仍需后续样本压测。

### 尚未完成

- iOS/Android 真机动态字体、安全区和返回手势回归。
- 更多真实计划的空状态、密集状态和异常状态验收。

### 下一步

用真实一天的完整计划数据验证多决策与长文案，再按同一层级改造工作项详情页的重复说明区域。

---

## v2026.11.20-r4

日期：2026-11-20

路线归属：`P0-08 移动 App 规格补齐 / 今日计划时间轴`

### 改动摘要

- 移除今日计划中间的黑色任务卡，避免与首页 `PrimaryTaskCard` 使用相同构图。
- 移除独立三列指标卡，把待决定、处理中、观察中压缩为标题下的一行状态摘要。
- 将待决策、Agent 自动处理、持续观察和 20:00 日结组织为一条连续纵向时间轴。
- 待决策节点只在时间轴内使用极轻暖白面区分，主操作改为行内“查看并确认”。
- 状态通过小圆点和低饱和颜色编码，不再依赖大色块或重复卡片强调。
- 保留加载、错误和无事项状态；加载占位继续使用最终时间轴结构。
- 决策节点和 Agent 进度节点均可进入任务详情，返回后恢复今日计划。

### 主要文件

- `mobile/src/components/PlanTimeline.tsx`
- `mobile/src/app/plan.tsx`
- `DESIGN.md`

### 验证结果

- 移动端 TypeScript：通过
- 移动端 lint：通过
- 移动端测试：`4 files / 13 tests passed`
- Expo Web 预览构建：通过
- 390×844 与 375×812 截图检查：通过，无文字裁切或横向溢出
- 主流程交互：决策节点进入任务详情，返回后恢复今日计划
- 截图证据：`mobile/artifacts/today-plan-timeline-2026-11-20/`

### 已知问题

- 本轮为主 Agent 自行截图审查，未派独立视觉评审。
- Expo Web 预览已完成，iOS/Android 原生安装包尚未重新生成。
- 空状态和错误分支已有实现，但本轮未单独制造数据异常截图。

### 尚未完成

- iOS/Android 真机动态字体、安全区和返回手势回归。
- 真实多决策、长标题和超长原因数据下的时间轴压测。

### 下一步

使用真实一天的完整计划数据验证时间轴密度，再将该结构复用到工作项详情，减少重复说明文本。

---

## v2026.11.20-r5

日期：2026-11-20

路线归属：`P0-08 移动 App 规格补齐 / 今日计划 iOS 分组重构`

### 改动摘要

- 否定仅有细线和小圆点的时间轴线框，改为 iOS inset-grouped 日程结构。
- 页面改为浅灰工作区，使用白色分组、发丝边和状态图标建立生产级材质层级。
- 页面标题收敛为“今天”，下方直接显示待决定、处理中和观察中数量。
- 待决策任务使用单张白色卡片，保留一个蓝色文字主操作“查看并确认”，不再使用黑色 Hero 卡。
- Agent 自动处理、持续观察和 20:00 日结合并到同一张进度分组卡。
- 状态图标使用中性底和低饱和状态色，避免彩色图标卡片化和装饰化。
- 移除上一版时间轴细线和漂浮节点，页面不再呈现线框图观感。
- 组件由 `PlanTimeline` 正名为 `PlanAgenda`，避免代码语义与设计结构冲突。

### 主要文件

- `mobile/src/components/PlanAgenda.tsx`
- `mobile/src/app/plan.tsx`
- `DESIGN.md`

### 验证结果

- 移动端 TypeScript：通过
- 移动端 lint：通过
- 移动端测试：`4 files / 13 tests passed`
- Expo Web 预览构建：通过
- 390×844 与 375×812 截图检查：通过，无裁切或横向溢出
- 主流程交互：决策卡进入任务详情，返回后恢复今日计划
- 截图证据：`mobile/artifacts/today-plan-ios-grouped-2026-11-20/`

### 已知问题

- 本轮为主 Agent 自行截图审查，未派独立视觉评审。
- Expo Web 预览已完成，iOS/Android 原生安装包尚未重新生成。
- 空状态、错误和多决策密集状态已有代码实现，但尚未逐项截图验收。

### 尚未完成

- iOS/Android 真机动态字体、安全区和返回手势回归。
- 真实多决策和长文案数据下的分组密度验收。

### 下一步

使用真实一天的完整计划数据检查多决策布局，再沿用同一分组规范处理工作项详情页。

---

## v2026.11.20-r6

日期：2026-11-20

路线归属：`P0-08 移动 App 规格补齐 / 今日计划顶部精修`

### 改动摘要

- 保留已经确认的 iOS 分组式下半页，只精修顶部信息区。
- 日期增加日历图标，形成明确的日期上下文，而不是孤立的小字。
- `今天` 标题与右侧总安排数形成左右对齐的标题行。
- 将纯文字状态统计升级为三段式工作负载条，按待决定、处理中、观察中的真实数量分配比例。
- 状态图例移到负载条下方，仍保持低饱和语义色和紧凑布局。
- 375px 和 390px 下负载条与图例均保持单行，不挤压下方决策卡。
- 下方白色决策卡、Agent 进度分组和日结行保持不变。

### 主要文件

- `mobile/src/components/PlanAgenda.tsx`
- `DESIGN.md`

### 验证结果

- 移动端 TypeScript：通过
- 移动端 lint：通过
- 移动端测试：`4 files / 13 tests passed`
- Expo Web 预览构建：通过
- 390×844 与 375×812 截图检查：通过，无换行溢出或横向滚动
- 主流程交互：决策卡进入任务详情，返回后恢复今日计划
- 截图证据：`mobile/artifacts/today-plan-header-2026-11-20/`

### 已知问题

- 本轮为主 Agent 自行截图审查，未派独立视觉评审。
- Expo Web 预览已完成，iOS/Android 原生安装包尚未重新生成。
- 当前三个状态数量恰好相等；数量悬殊或全部为零时的负载条仍需用真实数据验证比例可读性。

### 尚未完成

- iOS/Android 真机动态字体、安全区和返回手势回归。
- 多决策、零决策和长文案状态下的顶部及分组密度验收。

### 下一步

使用真实一天的数据检查负载条比例和多决策列表，再将该头部规范沉淀到其他计划类页面。

---

## v2026.11.20-r7

日期：2026-11-20

路线归属：`P0-03 用户删除与工作区数据生命周期`

### 改动摘要

- 新增用户逻辑注销服务与 `POST /api/v1/auth/delete-account`，注销必须校验密码和确认文本。
- 注销后邮箱、用户名和密码凭据匿名化，`deleted_at` 阻止旧 JWT 和旧邮箱继续登录。
- 个人工作区进入 30 天默认保留期归档；团队工作区优先转移给其他管理员。
- 团队无人接手时归档并清空所有者，工作区业务数据不删除。
- 商品、Listing、素材、图片/视频任务、营销、Persona、Agent 历史、内容生成、
  批量任务、巡检、告警、发布和 VOC 等表增加工作区归属。
- 工作区业务表的用户/操作者外键改为可空 `SET NULL`，所有权由 `workspace_id`
  和独立工作区外键负责。
- 新增工作区归档恢复、到期校验、独立物理清理和批量清理服务。
- 新增每日归档清理调度、跨进程锁与运维脚本 `purge_archived_workspaces.py`。
- 注销时删除设备令牌、通知偏好和平台授权凭据，避免保留个人访问能力。

### 主要文件

- `backend/app/services/user_lifecycle.py`
- `backend/app/routers/auth.py`
- `backend/app/dependencies.py`
- `backend/migrations/versions/072_user_workspace_lifecycle.py`
- `backend/app/services/scheduler.py`
- `backend/scripts/purge_archived_workspaces.py`
- `backend/tests/test_user_lifecycle.py`
- `backend/tests/test_scheduler_lock.py`
- `backend/tests/test_migrations_schema_drift.py`
- `specs/mobile-app-launch/user-lifecycle.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`

### 验证结果

- 用户生命周期、调度和迁移定向测试：`19 passed`
- 用户生命周期服务覆盖率：`92%`
- Alembic 单一 head：`072_user_workspace_lifecycle`
- 全新 SQLite 全量迁移：通过
- Python 编译检查：通过
- 后端全量回归：`774 passed, 4 skipped`

### 已知问题

- 当前采用逻辑注销，`users` 行不会物理删除；个人财务、反馈、设备和账号级偏好
  仍保留各自既有外键语义，避免破坏审计与历史账务。
- SQLite 对历史匿名外键的反射能力有限：迁移保证列结构兼容，严格
  `SET NULL/CASCADE` 外键替换以 PostgreSQL 迁移路径为准。
- 生产备份上的归档、恢复和物理清理演练尚未执行。
- 全量测试存在 1 条既有 Pydantic 配置弃用 warning，无测试失败。

### 尚未完成

- PostgreSQL 生产库迁移窗口、锁表和回滚演练。
- 保留期、个人数据处理和法务口径确认。
- 更多领域创建流程的新工作区字段写入覆盖，归入 P0-02 继续收口。

### 下一步

进入 `P0-02 全量工作区隔离`，优先完成自动化偏好、监控设置、平台连接和剩余列表/
后台任务的工作区查询与跨工作区拒绝测试。

---

## v2026.11.20-r8

日期：2026-11-20

路线归属：`P0-03 用户删除与工作区数据生命周期 / PostgreSQL 生产同构演练`

### 改动摘要

- 新增事务内完整生命周期演练，覆盖成员注销、团队移交、无人接手归档、个人恢复和到期清理。
- 新增 `run_user_lifecycle_drill.py`，生产正式模式强制要求 PostgreSQL，并显式确认执行。
- 在隔离的 PostgreSQL 16 临时集群从空库完成全量 Alembic 升级。
- 真实 PostgreSQL 暴露并修复 `069_billing_reconciliation_control` revision id 超过
  `alembic_version VARCHAR(32)` 的问题；revision 收敛为 `069_billing_reconciliation`。
- 新增迁移 revision 长度门禁，防止后续再次引入无法写入 PostgreSQL 的版本号。
- 生命周期演练七项检查全部通过，并在调用方事务结束时完整回滚。
- 使用 `pg_dump` 备份，再恢复到第二个独立数据库，核对版本、用户、工作区、钱包周期和商品样本。

### 主要文件

- `backend/app/services/user_lifecycle.py`
- `backend/scripts/run_user_lifecycle_drill.py`
- `backend/tests/test_user_lifecycle.py`
- `backend/tests/test_migrations_schema_drift.py`
- `backend/migrations/versions/069_billing_reconciliation_control.py`
- `backend/migrations/versions/070_customer_attachments.py`
- `specs/mobile-app-launch/user-lifecycle.md`
- `specs/mobile-app-launch/workspace-rollout.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`

### 验证结果

- PostgreSQL 16 空库迁移：初始版本至 `073_personal_billing_source` 通过
- PostgreSQL 16 生命周期演练：`7/7` 检查通过，事务回滚成功
- PostgreSQL 16 备份恢复：`pg_restore --exit-on-error` 通过
- 恢复库核对：Alembic 版本、用户、工作区、钱包余额、周期和商品样本一致
- Alembic 单一 head：`073_personal_billing_source`
- 临时集群、数据库和备份文件：演练后已关闭并清理

### 已知问题

- 本轮验证使用隔离的 PostgreSQL 16 同构集群，不是实际生产数据库。
- 生产迁移窗口、锁表时长、在线备份保留策略和实际恢复值班流程仍需发布前确认。
- 账号个人数据保留期限和法务口径仍待正式确认。

### 下一步

在生产变更窗口执行备份、迁移、生命周期巡检和恢复回滚演练，并保留数据库与审计证据。

---

## v2026.11.20-r9

日期：2026-11-20

路线归属：`P0-04 个人账务完整性 / 单一事实源切换`

### 改动摘要

- 个人工作区钱包成为计划积分、购买积分和额度周期的唯一权威。
- 个人工作区订阅成为套餐、有效期和续期状态的唯一权威。
- `User.credits`、`credit_wallets`、`UserSubscription` 和
  `User.credit_period_start` 改为同事务兼容镜像。
- `WorkspaceCreditWallet` 新增 `credit_period_start`，月度额度检查只读取工作区周期。
- 新增迁移 `073_personal_billing_source`，将存量用户周期回填到个人工作区钱包。
- 对账新增额度周期比较；余额相同但周期不同也会形成差异案件。
- 人工修复方向改为以工作区钱包、周期和订阅修复旧镜像。
- 只有工作区钱包完全缺失时才允许从旧账本一次性引导创建。
- 视频、分镜等高成本入口测试夹具改为写入工作区权威余额，避免继续依赖旧字段伪成功。

### 主要文件

- `backend/app/models/workspace_credit_wallet.py`
- `backend/app/services/personal_billing.py`
- `backend/app/services/plan_service.py`
- `backend/app/services/workspace_billing.py`
- `backend/app/services/workspace_billing_backfill.py`
- `backend/app/services/workspace_billing_reconciliation.py`
- `backend/migrations/versions/073_personal_billing_source.py`
- `backend/tests/test_personal_billing_single_source.py`
- `backend/tests/test_workspace_billing_reconciliation.py`
- `backend/tests/test_professional_storyboard.py`
- `backend/tests/test_migrations_schema_drift.py`
- `specs/mobile-app-launch/personal-billing-single-source.md`
- `specs/mobile-app-launch/workspace-billing-reconciliation.md`
- `specs/mobile-app-launch/workspace-rollout.md`
- `specs/mobile-app-launch/final-technical-spec.md`

### 验证结果

- PostgreSQL 16 `072 → 073` 存量回填：通过
- 回填核对：计划积分 `40`、购买积分 `15` 保持不变，用户额度周期成功复制到工作区钱包
- 单一事实源、对账、订阅、回填和迁移组合定向测试：`67 passed`
- 本次核心服务覆盖率：`90.15%`
- 个人账务、计划服务、工作区账务、回填、对账和生命周期覆盖率：`86% / 87% / 94% / 95% / 89% / 93%`
- 后端全量回归：`799 passed, 4 skipped`
- 移动端 TypeScript：通过
- 移动端 lint：通过
- 移动端测试：`4 files / 13 tests passed`

### 已知问题

- 代码与迁移已完成单一事实源切换，但尚未在真实生产数据上执行切换窗口。
- 生产切换后仍需观察首个完整账期的月度额度、购买积分、扣费和订阅告警。
- 旧镜像会保留一个观察周期用于应用回滚，不能立即物理删除。
- 全量测试保留 1 条既有 Pydantic `Config` 弃用 warning，不影响测试结果。

### 下一步

进入 P0-04 生产切换窗口：备份、执行 `073`、核对全量账务、观察首个账期并按门禁决定是否移除旧镜像。

---

## v2026.11.20-r10

日期：2026-11-20

路线归属：`P0-03/P0-04 生产切换门禁 / P1-06 发布、备份与回滚`

### 改动摘要

- 新增生产切换只读门禁服务，支持 `preflight` 和 `postflight` 两阶段。
- 前置门禁检查 PostgreSQL、Alembic revision、基础表、重复个人工作区和待处理数量。
- 后置门禁检查生命周期字段、工作区额度周期、有效用户工作区、止付案件和账务差异。
- 后置检查复用现有个人账务对账，但不修复、不记录案件、不写业务数据。
- 新增 `check_production_cutover.py`，输出可归档 JSON，并在存在 blocker 时返回非零退出码。
- 新增生产切换运行手册，固定备份、隔离恢复、停 Worker、迁移、后置验收、首个账期观察和回滚顺序。
- SQLite 只允许显式 `--allow-sqlite` 用于本地开发验证，生产默认强制 PostgreSQL。

### 主要文件

- `backend/app/services/production_cutover.py`
- `backend/scripts/check_production_cutover.py`
- `backend/tests/test_production_cutover_gate.py`
- `specs/mobile-app-launch/production-cutover-gate.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`
- `specs/mobile-app-launch/final-technical-spec.md`
- `docs/production-cutover-runbook.md`

### 验证结果

- 生产切换门禁定向测试：`7 passed`
- 生产切换门禁服务覆盖率：`91%`
- SQLite 开发模式完成全量迁移后执行 `postflight` CLI：通过并生成 JSON
- 后端全量回归：`816 passed, 4 skipped`
- 迁移单一 head 仍为：`073_personal_billing_source`
- 本次没有启动 PostgreSQL、GUI 或外部网络服务，临时烟测数据库已删除

### 已知问题

- 自动化检查只验证数据库事实，不能证明变更审批、锁表窗口、法务批准或备份保留策略已完成。
- 真实生产门禁必须由发布负责人执行并归档 preflight、备份恢复和 postflight 证据。
- 首个完整账期的重复发额、漏发、止付和归档巡检仍需要真实生产数据。

### 尚未完成

- 在真实生产变更窗口执行门禁和迁移。
- 完成首个完整账期观察。
- 观察期结束后按账务核对结果决定是否移除旧镜像。

### 下一步

按 `docs/production-cutover-runbook.md` 在生产变更窗口执行 preflight、备份恢复、
迁移、postflight 和首个账期巡检，并保留全部 JSON 与回滚证据。

---

## v2026.11.20-r11

日期：2026-11-20

路线归属：`P0-04 个人账务完整性 / 首个账期观察`

### 改动摘要

- 新增首个账期每日只读观察服务，复用生产后置门禁并补充重复额度检查。
- 同一工作区、同一套餐、同一自然月出现多次月度额度流水时判定为 blocker。
- 支持 PostgreSQL 和 SQLite 的月份分组，生产默认仍要求 PostgreSQL。
- 与上一快照比较个人工作区钱包额度周期空值数量，空值增长直接失败。
- 新增按自然日去重的连续观察汇总，只有连续七天通过才满足首期观察门禁。
- 损坏 JSON、无效时间或无法解析的历史文件不会被静默跳过。
- 新增 `record_billing_observation.py`，每日写入单日快照和汇总文件。

### 主要文件

- `backend/app/services/billing_observation.py`
- `backend/scripts/record_billing_observation.py`
- `backend/tests/test_billing_observation.py`
- `specs/mobile-app-launch/billing-cutover-observation.md`
- `specs/mobile-app-launch/production-cutover-gate.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`
- `docs/production-cutover-runbook.md`

### 验证结果

- 首个账期观察定向测试：`7 passed`
- 观察服务覆盖率：`87%`
- SQLite 全量迁移后执行每日观察 CLI：通过
- CLI 成功生成 `observation-20261120T080000Z.json`
- CLI 成功生成 `billing-observation-summary.json`
- 连续天数首日结果：`consecutive_passed_days=1`、`gate_passed=false`
- 后端全量回归：`830 passed, 4 skipped`
- 烟测数据库和证据目录已删除

### 已知问题

- 真实首个账期尚未开始，因此当前只能验证观察工具，不能宣称七天观察完成。
- SQLite 测试会触发 Python 3.12 默认 datetime adapter 弃用 warning，不影响结果。
- 值班人员仍需对 warning、止付案件和异常业务告警做人工处置。

### 尚未完成

- 在生产切换后连续运行七个自然日。
- 完成首个完整账期的重复发放、漏发和订阅巡检。
- 根据观察结果决定何时移除旧镜像。

### 下一步

生产切换后每天运行 `record_billing_observation.py`，直到汇总文件显示
`gate_passed=true`，再结合完整账期人工复核决定是否进入旧镜像清理。

---

## v2026.11.20-r12

日期：2026-11-20

路线归属：`P0-04 个人账务完整性 / 首个账期自动观察`

### 改动摘要

- 首个账期观察接入 APScheduler，每日 03:40 在月度额度检查后自动执行。
- 自动任务默认关闭，新增 `BILLING_OBSERVATION_ENABLED`、输出目录和批次配置。
- 自动任务使用 `record_billing_observation` 独立 advisory lock，多 Worker 不重复写入。
- 输出目录要求挂载共享持久卷，文件格式与手工 CLI 完全一致。
- 单日观察失败或文件损坏通过现有 `emit_alert` 通道告警，并继续抛出异常。
- 抽取单日快照持久化逻辑，手工 CLI 与调度器复用同一套写入和连续天数计算。
- `.env.example` 补齐自动观察配置。

### 主要文件

- `backend/app/services/scheduler.py`
- `backend/app/services/billing_observation.py`
- `backend/scripts/record_billing_observation.py`
- `backend/app/core/config.py`
- `backend/tests/test_scheduler_lock.py`
- `backend/tests/test_billing_observation.py`
- `.env.example`
- `backend/.env.example`
- `docs/production-cutover-runbook.md`
- `specs/mobile-app-launch/billing-cutover-observation.md`

### 验证结果

- 首个账期观察与调度定向测试：`21 passed`
- 观察服务覆盖率：`83%`
- 自动任务默认关闭测试：通过
- 独立锁 key：`record_billing_observation`
- 调度注册 job id：`record_billing_observation_daily`
- 单日失败和损坏文件都会触发 alert
- 后端全量回归：`845 passed, 4 skipped`
- 本轮未启动 PostgreSQL、GUI 或外部网络服务

### 已知问题

- PostgreSQL 多 Worker 共享持久卷需要在真实生产环境配置并验证。
- 真实首个账期尚未开始，七天连续观察和完整账期复核仍无生产证据。
- SQLite 相关测试保留 2 条 Python datetime adapter 弃用 warning。

### 尚未完成

- 在生产恢复 Worker 前启用自动观察并确认共享卷可写。
- 连续七个自然日达到 `gate_passed=true`。
- 按完整账期结果决定是否进入旧镜像清理。

### 下一步

生产切换后设置 `BILLING_OBSERVATION_ENABLED=true` 和共享目录，确认每日
03:40 自动任务、独立锁、告警与连续天数汇总均正常。

---

## v2026.11.20-r13

日期：2026-11-20

路线归属：`P1-06 发布、备份与回滚 / 生产启动 Schema 门禁`

### 改动摘要

- PostgreSQL 生产启动不再调用 `Base.metadata.create_all`。
- 启动必须存在 `alembic_version` 且 revision 等于代码 migrations 的唯一 head。
- 缺少迁移表、revision 过期或 head 不唯一时抛出明确错误并拒绝启动。
- SQLite 开发模式继续保留自动建表便利。
- `deploy.sh` 改为先启动 PostgreSQL/Qdrant，执行 `alembic upgrade head`，
  成功后才启动后端。
- 删除 `alembic stamp head` 兜底，迁移失败时立即停止部署。
- 后端生产镜像补齐 `alembic.ini`，支持独立迁移容器和运维命令。
- `docs/production-readiness.md` 与 `DEPLOYMENT.md` 的 create_all/stamp 描述已纠正。
- 主线检查表正式加入 P0-09 认证会话与令牌生命周期，当前状态为未完成。

### 主要文件

- `backend/app/core/database.py`
- `backend/app/main.py`
- `backend/Dockerfile`
- `deploy.sh`
- `backend/tests/test_production_startup_schema_gate.py`
- `backend/tests/test_production_deployment_contract.py`
- `specs/mobile-app-launch/production-startup-schema-gate.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`
- `docs/production-readiness.md`
- `DEPLOYMENT.md`

### 验证结果

- 启动与部署契约定向测试：`13 passed`
- 数据库模块覆盖率：`89%`
- PostgreSQL 模式缺失迁移表：拒绝启动且不创建业务表
- revision 过期：错误包含当前值和目标 head
- revision 一致：启动门禁通过
- SQLite 开发模式：自动建表通过
- Docker 部署脚本顺序契约：数据库启动 → Alembic → 后端启动
- 后端全量回归：`862 passed, 4 skipped`

### 已知问题

- 尚未在真实生产 ECS 上执行新部署脚本。
- 生产回滚仍需要前一版本应用包和数据库恢复点。
- 灰度发布、应用回滚演练和原生 App OTA 仍未完成。

### 尚未完成

- P0-09 短期访问令牌、刷新令牌轮换和可撤销设备会话。
- 真实生产变更窗口、灰度、回滚和备份恢复。
- P0-01、P0-02、P0-05 至 P0-08 的真实平台或设备证据。

### 下一步

优先实现 P0-09 认证会话与令牌生命周期，或在发布窗口验证新的启动门禁和迁移顺序。

---

## v2026.11.20-r14

日期：2026-11-20

路线归属：`P0-01 真实一天端到端验收 / 证据门禁`

### 改动摘要

- 新增真实一天十个业务步骤的 manifest 契约。
- 强制校验测试工作区、Shopify 测试店、真实邮箱、iOS/Android 设备和设备型号。
- 商品、Listing、订单、履约、退款、邮件和日结必须填写真实资源编号。
- 每步必须有非空截图、录屏、API 响应或其他证据文件。
- 禁止绝对路径、目录穿越、空文件、跨自然日和超过 18 小时的验收跨度。
- `mobile_only` 必须有录屏证据。
- 新增不会默认通过的 manifest 模板和证据校验 CLI。
- 空模板烟测按预期返回失败，不产生假验收。

### 主要文件

- `backend/app/services/real_day_acceptance.py`
- `backend/scripts/verify_real_day_acceptance.py`
- `backend/tests/test_real_day_acceptance.py`
- `specs/mobile-app-launch/real-day-acceptance.md`
- `specs/mobile-app-launch/production-mainline-checklist.md`

### 验证结果

- 真实一天证据门禁测试：`10 passed`
- 证据门禁覆盖率：`89%`
- 模板生成 CLI：通过
- 空模板验证：按预期失败并列出全部缺失项
- 后端全量回归：`872 passed, 4 skipped`
- 临时模板目录已删除

### 已知问题

- 尚未取得真实 Shopify 测试店、真实邮箱和真实手机证据。
- P0-01 仍不能标记完成，只能标记为部分完成。
- 证据文件真实性仍需发布负责人和平台回读共同复核。

### 尚未完成

- 在真实测试环境执行十个业务步骤并归档 manifest 与证据。
- P0-02 剩余工作区隔离与跨工作区拒绝测试。

### 下一步

按顺序进入 P0-02，优先补图片、视频、营销、Persona、Agent 的列表、详情、
后台任务与 Webhook 工作区隔离。

---

## v2026.11.20-r15

日期：2026-11-20

路线归属：`P0-08 移动 App 规格补齐 / 今日计划顶部精修`

### 改动摘要

- 按用户选择实施 B 方案：iOS 紧凑摘要。
- 删除今日计划顶部彩色三段式 workload bar。
- 待决定、处理中、观察中三个数量收进单个轻量摘要胶囊。
- 保留标题总数、决策卡主角和 Agent 进度分组。
- 更新 `DESIGN.md`，禁止该页面重新引入分段进度条或独立状态图例。
- 生成 375 和 390 宽度的正式 Expo Web 实拍截图。

### 主要文件

- `mobile/src/components/PlanAgenda.tsx`
- `DESIGN.md`
- `mobile/artifacts/today-plan-compact-summary-2026-11-20/plan-b-390.png`
- `mobile/artifacts/today-plan-compact-summary-2026-11-20/plan-b-widths.png`

### 验证结果

- 移动端 TypeScript：通过
- 移动端 ESLint：通过
- 移动端测试：`4 files / 13 tests passed`
- Expo Web 生产导出：通过
- 375×812 和 390×844 实拍：通过，无文字裁切或横向溢出
- 内部浏览器预览保持运行

### 已知问题

- 尚未重新生成 iOS/Android 原生安装包。
- 空状态、错误状态和加载状态未单独截图。

### 下一步

继续 P0-08 的工作区切换、通知偏好、弱网离线和持久发送队列。

---

## v2026.11.20-r16

日期：2026-11-20

路线归属：`P0-02 全量工作区隔离 / 图片与视频`

### 改动摘要

- 新增统一工作区作用域规则：显式 `X-Workspace-Id` 严格匹配；只有默认个人工作区兼容空归属旧数据。
- 图片任务状态、历史、重新入库、删除、素材列表、上传、处理、重命名和编辑按工作区隔离。
- 图片生成任务和自动入库素材写入当前工作区。
- 营销套图及其生成任务写入当前工作区。
- 视频任务详情、历史、删除、取消和 MP4 文件读取按工作区隔离。
- 视频新任务和源首帧校验绑定当前工作区。
- 跨工作区访问统一返回 404。

### 主要文件

- `backend/app/dependencies.py`
- `backend/app/services/workspace_scope.py`
- `backend/app/routers/images.py`
- `backend/app/routers/videos.py`
- `backend/app/services/image_editing_service.py`
- `backend/app/services/generated_image_assets.py`
- `backend/app/services/image_task_executor.py`
- `backend/app/services/marketing_image_suite_service.py`
- `backend/tests/test_images_workspace_scope.py`
- `backend/tests/test_videos_workspace_scope.py`

### 验证结果

- 图片工作区隔离测试：`7 passed`
- 视频工作区隔离测试：`2 passed`
- 作用域规则覆盖率：`86%`
- 图片相关组合回归：`43 passed`
- 视频相关组合回归：`57 passed`
- 营销活动和批量图片组合回归：`10 passed`
- 后端全量回归：`881 passed, 4 skipped`

### 已知问题

- 图片文件仍通过不可预测 UUID 匿名读取，尚未改为签名 URL。
- 视频缩略图仍通过不可预测任务 UUID 匿名读取。
- 图片和视频任务幂等唯一约束仍以用户为范围，尚未加入 workspace_id。

### 尚未完成

- 图片文件与视频缩略图签名化。
- 图片/视频任务幂等约束按工作区收紧。
- P0-02 的营销文案、Persona、Agent 历史、后台任务和 Webhook 隔离。

### 下一步

继续 P0-02，处理营销活动、文案和投放记录的工作区隔离与跨工作区拒绝测试。

---

## v2026.11.20-r17

日期：2026-11-20

路线归属：`P0-02 全量工作区隔离 / 营销与 Persona`

### 改动摘要

- 营销活动创建、列表和详情绑定当前工作区。
- 活动关联商品必须属于当前工作区。
- 文案生成、编辑、恢复和删除先校验活动工作区。
- 文案资产写入活动工作区并增加跨工作区过滤。
- 投放记录、效果快照、CSV 导入和优化建议按活动工作区读取。
- Persona 设置改为按工作区读取和保存。
- 图片生成和营销文案使用当前工作区 Persona。
- 旧 Web 默认个人工作区兼容空归属历史数据，显式工作区严格匹配。

### 主要文件

- `backend/app/routers/marketing_campaigns.py`
- `backend/app/routers/marketing_copy.py`
- `backend/app/routers/marketing_distribution.py`
- `backend/app/routers/settings.py`
- `backend/app/services/marketing_copy_service.py`
- `backend/app/services/ai/persona_kit.py`
- `backend/tests/test_marketing_workspace_scope.py`
- `backend/tests/test_persona_workspace_scope.py`
- `specs/mobile-app-launch/marketing-workspace-isolation.md`
- `specs/mobile-app-launch/persona-workspace-isolation.md`

### 验证结果

- 营销活动、文案、投放、优化、Persona 和内容合规组合：`27 passed`
- 营销跨工作区测试：`4 passed`
- Persona 跨工作区测试：`2 passed`
- 后端全量回归：`887 passed, 4 skipped`

### 已知问题

- Listing、内容生成、视频、批量和部分 Agent 服务仍使用旧用户级 Persona 读取。
- Agent 对话仍以字符串 `workspace` 分类，尚未统一为 `workspace_id`。
- 营销发布的外部平台权限和沙箱验收仍未执行。

### 尚未完成

- P0-02 Agent 历史、后台任务、Webhook 和剩余 Persona 调用入口。
- Agent 对话字符串工作区向 UUID 工作区迁移。

### 下一步

继续 P0-02，处理 Agent 对话、AgentTask 和后台调度的 workspace_id 隔离。

---

## v2026.11.20-r18

日期：2026-11-20

路线归属：`P0-02 全量工作区隔离 / Agent`

### 改动摘要

- Agent 对话列表、创建和详情增加 UUID 工作区过滤。
- 旧 `workspace=general/marketing` 字符串保留为聊天分类，不再承担权限。
- Agent 营销活动必须属于当前工作区。
- AgentTask 创建写入当前工作区，详情、SSE 和工作流按工作区隔离。
- Agent 幂等键检索限定当前工作区。
- 后台执行器优先使用 AgentTask.workspace_id，缺失时才回退旧逻辑。
- 新增 `074_agent_workspace_idem`，把幂等唯一约束改为
  workspace + user + idempotency key。
- 迁移兼容缺少 `agent_tasks` 的历史漂移库。

### 主要文件

- `backend/app/routers/agent.py`
- `backend/app/services/agent_task_executor.py`
- `backend/app/models/agent_task.py`
- `backend/migrations/versions/074_agent_workspace_idempotency.py`
- `backend/tests/test_agent_workspace_uuid_scope.py`
- `specs/mobile-app-launch/agent-workspace-isolation.md`

### 验证结果

- Agent 对话、任务、SSE、工作流与幂等组合：`33 passed`
- Agent UUID 隔离测试：`3 passed`
- SQLite 全量迁移：通过
- Alembic 单一 head：`074_agent_workspace_idem`
- 后端全量回归：`894 passed, 4 skipped`

### 已知问题

- 历史对话的字符串 workspace 尚未回填为 UUID，只能通过空 workspace_id 兼容读取。
- Persona 在 Listing、内容生成、视频和批量入口仍使用旧用户级读取。
- Agent Webhook 和后台渠道入口仍需继续审计。

### 尚未完成

- P0-02 后台任务、Webhook 和剩余 Persona 读取入口。
- Agent 历史字符串分类向 UUID 数据回填。

### 下一步

继续 P0-02，审计后台调度、Webhook 和剩余列表/详情查询的 workspace_id 条件。

---

## v2026.11.20-r19

日期：2026-11-21

路线归属：`P0-02 全量工作区隔离 / 收口`

### 改动摘要

- Listing 生成、持久化、读取和合规检查贯穿 workspace_id，Agent 与批量任务不再回退到用户级 Listing。
- Agent 能力服务中的素材、图片任务、商品视频和营销方案全部按工作区校验并写入 workspace_id。
- Agent 工具创建商品、读取/编辑 Listing、运营摘要、整店巡检、监控扫描和 Shopify 发布按会话工作区隔离。
- 营销视频项目列表、详情、渲染、取消、删除、成片、字幕、配音和封面按工作区判定。
- 批量 CSV 上传、列表、单条处理、cron 和 AI 批处理写入并严格匹配工作区。
- 运营预警、摘要、扫描、成本刷新、销售速率和监控阈值改为工作区级。
- 自动化偏好和执行状态改为工作区级表，团队开关不再影响个人工作区。
- Shopify 渠道列表与解绑按工作区处理，跨账号或跨工作区统一返回 404。
- 客服自动值班 AgentTask 写入工作区；后台执行器拒绝将结果追加到其他工作区对话。
- 图片、视频缩略图和营销封面使用绑定资源、用户、工作区的 15 分钟签名 URL。
- 图片 API 同时返回稳定 `file_path`；前端商品主图和 SKU 图片只持久化该路径，避免保存过期令牌。
- 新增迁移：
  - `075_workspace_history_backfill`
  - `076_media_workspace_idem`
  - `077_workspace_automation`
  - `078_workspace_monitor_settings`

### 主要文件

- `backend/app/routers/content.py`
- `backend/app/routers/listings.py`
- `backend/app/routers/batch.py`
- `backend/app/routers/marketing_videos.py`
- `backend/app/routers/marketing_campaigns.py`
- `backend/app/routers/operations.py`
- `backend/app/routers/shopify.py`
- `backend/app/routers/settings.py`
- `backend/app/routers/images.py`
- `backend/app/routers/videos.py`
- `backend/app/services/listing_service.py`
- `backend/app/services/agent_capability_service.py`
- `backend/app/services/agent_task_executor.py`
- `backend/app/services/media_tokens.py`
- `backend/app/services/automation_settings.py`
- `backend/app/services/automation_tasks.py`
- `backend/app/services/operations_monitor.py`
- `backend/app/services/store_check_service.py`
- `backend/app/services/customer_reply_worker.py`
- `backend/app/models/automation_preference.py`
- `backend/app/models/monitor_setting.py`
- `backend/migrations/versions/075_workspace_history_backfill.py`
- `backend/migrations/versions/076_media_workspace_idem.py`
- `backend/migrations/versions/077_workspace_automation.py`
- `backend/migrations/versions/078_workspace_monitor_settings.py`
- `backend/tests/test_*_workspace_scope.py`
- `backend/tests/test_media_signed_urls.py`
- `backend/tests/test_media_workspace_idempotency_migration.py`
- `frontend/src/pages/products/ProductsPage.tsx`
- `frontend/src/pages/catalog/CatalogPage.tsx`

### 验证结果

- 后端全量与覆盖率同一轮：`921 passed, 4 skipped`
- 全仓库覆盖率：`72%`（仍低于 80%，不得宣称全仓覆盖率达标）
- 共享工作区/媒体令牌/自动化/运营摘要核心逻辑覆盖率：`86%`
- 媒体、图片、视频、营销与签名 URL 组合：`120 passed`
- 自动化偏好、监控设置与迁移组合：`22 passed`
- Web：`55 files / 186 tests passed`
- Web TypeScript、生产构建：通过
- 移动端：`4 files / 13 tests passed`
- 移动端 TypeScript、ESLint：通过
- Alembic 当前 head：`078_workspace_monitor_settings`
- `git diff --check -- .`：通过

### 已知问题

- 全仓库覆盖率 72% 仍受旧 API、爬虫和大型路由拖累。
- 前端 ESLint 仍未执行：`frontend/node_modules` 缺少本地 `eslint` 可执行文件。
- 媒体签名已通过本地测试，但生产对象存储、CDN 缓存和 JWT 密钥轮换仍需环境验收。
- 生产 PostgreSQL 尚未执行 `074 → 078` 真实变更窗口。

### 尚未完成

- 真实 Shopify、IMAP/SMTP、Amazon、Temu 平台验收。
- 真实 iOS/Android APNs/FCM 与 EAS 构建验收。
- 生产 Bucket、备份恢复、灰度和回滚演练。
- 将全仓库覆盖率提升到 80% 以上。

---

## v2026.11.21-r20

日期：2026-11-21

路线归属：`P0-09 认证会话与令牌生命周期`

### 改动摘要

- 访问令牌从 7 天改为 15 分钟，并携带设备会话 `sid`。
- 新增 `user_sessions`，数据库只保存刷新令牌 SHA-256。
- 刷新令牌改为一次性不透明令牌，成功刷新后立即轮换。
- 刷新令牌重放会撤销整个设备会话。
- 每次访问都校验设备会话，撤销、过期、账号停用立即返回 401。
- 新增退出当前设备、退出全部设备、会话列表和指定设备撤销接口。
- 新增改密接口，旧密码校验成功后撤销全部旧会话并签发新会话。
- 注销账号时同步撤销全部设备会话。
- Web 与移动端均支持自动刷新。
- 移动端访问令牌与刷新令牌进入 SecureStore，并新增退出全部设备入口。
- 新增迁移 `079_user_sessions`。

### 主要文件

- `backend/app/models/user_session.py`
- `backend/app/services/auth_sessions.py`
- `backend/app/routers/auth.py`
- `backend/app/dependencies.py`
- `backend/app/core/security.py`
- `backend/app/core/config.py`
- `backend/app/schemas/user.py`
- `backend/app/services/user_lifecycle.py`
- `backend/migrations/versions/079_user_sessions.py`
- `backend/tests/test_auth_sessions.py`
- `mobile/src/stores/auth.ts`
- `mobile/src/api/client.ts`
- `mobile/src/security/storage.ts`
- `mobile/src/app/account.tsx`
- `mobile/src/app/sign-in.tsx`
- `mobile/src/stores/auth.test.ts`
- `frontend/src/api/client.ts`
- `frontend/src/api/auth.ts`
- `frontend/src/stores/authStore.ts`
- `specs/mobile-app-launch/auth-session-lifecycle.md`

### 验证结果

- 后端全量：`940 passed, 4 skipped`
- 认证会话核心服务覆盖率：`95%`
- 认证、迁移与账号生命周期组合：`27 passed`
- Web：`55 files / 188 tests passed`
- Web TypeScript、生产构建：通过
- 移动端：`5 files / 16 tests passed`
- 移动端 TypeScript、ESLint：通过
- Alembic 当前 head：`079_user_sessions`

### 已知问题

- 全仓库覆盖率仍低于 80%，本轮只完成认证核心逻辑覆盖率门禁。
- 真实 iOS Keychain、Android Keystore、多设备生产撤销和密钥轮换尚未验收。
- 前端 ESLint 仍因本地缺少 `eslint` 可执行文件而未运行。

### 尚未完成

- iOS/Android 真机安全存储恢复与重装验证。
- 生产环境多设备同时撤销、密钥轮换和事故演练。

---

## v2026.11.23-r21

日期：2026-11-23

路线归属：`Amazon US 真实市场数据与选品利润闭环`

### 改动摘要

- 新增 Jungle Scout Amazon US Provider，接入 Product Database 和 Historical
  Search Volume，保存第三方估算类型、观察时间和样本范围。
- 中文宽泛品类先拆成可独立取证的英文细分方向；“宠物饮水机”默认支持无线、
  不锈钢大容量、UV 多宠、静音易清洗和猫用方向。
- 选品和品类分析不再让模型生成搜索量、销量、价格、竞争度或利润数字。
- 没有市场数据源、鉴权失败、限流、响应异常时返回明确中文错误，不回退模型猜测。
- 1688 商品采购价缺失或无效时返回 `needs_input`，不会按 0 继续计算。
- 新增确定性利润服务，统一计算采购、头程包装、平台佣金、尾程配送、其他成本、
  净利、净利率和盈亏平衡价。
- 商品链接决策使用 Amazon 样本的 P25、中位数和 P75 价格生成保守、基准、
  进取情景；平台费用不完整时只返回“数据不足”。
- Agent 和 Web `/analytics/category` 统一复用市场决策服务。
- 管理端新增 Jungle Scout Key Name、API Key 和市场配置，密钥加密保存且只回显掩码。
- Web 选品卡新增样本量、数据完整度、第三方估算说明和细分方向列表。

### 主要文件

- `backend/app/services/amazon_market_data.py`
- `backend/app/services/profit_calculation.py`
- `backend/app/services/ai/agent_orchestrator.py`
- `backend/app/services/provider_config.py`
- `backend/app/routers/analytics.py`
- `backend/app/routers/agent.py`
- `backend/app/core/config.py`
- `backend/tests/test_amazon_market_data.py`
- `backend/tests/test_profit_calculation.py`
- `backend/tests/test_agent_market_decision.py`
- `backend/tests/test_analytics_market_data.py`
- `backend/tests/test_provider_config.py`
- `frontend/src/components/agent/ProductReportCard.tsx`
- `frontend/src/pages/dashboard/DashboardPage.tsx`
- `frontend/src/pages/admin/AdminProvidersPage.tsx`
- `frontend/src/types/agent.ts`
- `specs/mobile-app-launch/amazon-market-decision.md`
- `specs/mobile-app-launch/final-technical-spec.md`

### 验证结果

- 后端全量回归：`1039 passed, 4 skipped`
- 最终市场、利润、Agent 和 Provider 配置定向回归：`44 passed`
- 市场数据与利润服务定向覆盖率：`88%`
- Python 编译检查：通过
- Web：`56 files / 190 tests passed`
- Web TypeScript、生产构建：通过
- 移动端：`20 files / 74 tests passed`
- 移动端 TypeScript、ESLint：通过

### 已知问题

- 当前环境没有真实 Jungle Scout 凭据，因此未执行真实 Amazon US 在线查询；
  Provider 字段映射和套餐权限仍需用生产 Key 验收。
- 商品链接利润需要卖家或物流服务提供单件头程、包装和入库成本。
- 未填写汇率时仍使用 `7.2` 作为显式标注的用户假设，不应当作实时汇率。
- 当前只支持 Amazon US；Keepa 历史价格、BSR 趋势和多站点尚未接入。

### 尚未完成

- 配置 Jungle Scout 后用“宠物饮水机”和真实 1688 商品完成在线验收。
- 接入 Keepa 价格历史和 BSR 趋势。
- 接入真实汇率和物流报价 Provider，移除用户假设汇率和手工运费输入。
- 用多品类样本校准竞争度、价格战和新品占比阈值。

### 下一步

配置 Jungle Scout 生产 Key，跑通“宠物饮水机”品类分析和真实 1688 商品链接，
记录实际接口字段差异和限流表现后再进入 Keepa 与物流成本 Provider。

---

## v2026.11.23-r22

日期：2026-11-23

路线归属：`Amazon US JustOneAPI 主数据源切换`

### 改动摘要

- 将 JustOneAPI 调整为 Amazon US 首发主数据源，复用现有 1688 Token。
- 新增 Amazon Product Search、Product Details 和 Product Top Reviews Provider。
- 支持 Amazon 前台 `sales_volume` 展示文本解析，保存原始文本和可解析下限，
  不转换成精确月销。
- 品类分析按 5 个细分方向搜索，全局 Top 6 ASIN 补详情，Top 3 ASIN 补低评分评论。
- 搜索结果支持价格、评论、评分、Offer 数、库存、Best Seller、Amazon Choice、
  购买量展示和 ASIN。
- 详情结果补充 BSR、卖家数量、Offer 数、库存和评论标题。
- 低评分评论使用固定关键词规则提取噪音、泵体故障、清洗困难、漏水和滤材痛点，
  不让模型补造问题。
- 1688 商品链接缺少平台佣金率或尾程配送费时返回 `needs_input`，不输出伪利润。
- Jungle Scout 保留为可选增强 Provider，用于关键词搜索量和统一口径销量估算。
- Web 选品卡显示 JustOneAPI 样本、购买量展示、BSR、Offer 和来源说明。

### 主要文件

- `backend/app/services/amazon_market_data.py`
- `backend/app/services/ai/agent_orchestrator.py`
- `backend/app/services/profit_calculation.py`
- `backend/app/routers/analytics.py`
- `backend/tests/test_amazon_market_data.py`
- `backend/tests/test_agent_market_decision.py`
- `backend/tests/test_agent_structured.py`
- `backend/tests/test_analytics_market_data.py`
- `backend/tests/test_profit_calculation.py`
- `frontend/src/components/agent/ProductReportCard.tsx`
- `frontend/src/lib/agent/selectionReport.ts`
- `frontend/src/lib/agent/selectionReport.test.ts`
- `frontend/src/pages/admin/AdminProvidersPage.tsx`
- `frontend/src/types/agent.ts`
- `specs/mobile-app-launch/amazon-market-decision.md`
- `specs/mobile-app-launch/final-technical-spec.md`

### 验证结果

- 后端全量回归：`1048 passed, 4 skipped`
- 市场、Agent、分析、利润和 Provider 定向回归：`53 passed`
- 市场数据与利润服务定向覆盖率：`85%`
- Python 编译检查：通过
- Web：`56 files / 191 tests passed`
- Web TypeScript、生产构建：通过
- 移动端：`20 files / 75 tests passed`
- 移动端 TypeScript、ESLint：通过

### 已知问题

- 当前环境未执行真实 JustOneAPI Amazon 在线请求，Amazon 接口权限、余额、
  Token 预算和实际响应字段仍需用生产 Token 验收。
- JustOneAPI 不提供关键词月搜索量，系统会明确标记该字段缺失。
- Amazon 前台购买量展示可能为空或只给出下限，不能当作精确销量。
- 平台佣金率和尾程配送费仍需卖家确认，不能由模型自动补值。

### 尚未完成

- 用已配置的 JustOneAPI Token 跑通“宠物饮水机”真实在线分析。
- 用真实 1688 商品链接验证搜索、详情、评论和利润闭环。
- 接入 Keepa 历史价格和 BSR 趋势。
- 接入真实汇率、物流报价和 Amazon 类目费用规则。

### 下一步

在管理员服务商设置中确认 JustOneAPI Amazon 权限和余额，执行一次真实
“宠物饮水机”分析，记录实际字段差异、接口耗时和单次调用成本。

---

## v1.4.0

日期：2026-11-29

路线归属：`营销 Agent · Facebook 公共内容创意趋势`

### 改动摘要

- 新增 JustOneAPI Facebook Post Search、Post Comments Provider，读取公开帖子、
  视频附件、作者、评论、反应、评论数和转发数。
- 搜索支持 1 至 30 天窗口、最多 30 条帖子、游标分页和本地严格日期过滤，
  避免 JustOneAPI 返回时间范围外内容。
- 只对互动最高的少量帖子补充评论，最多分析 3 条帖子、单帖最多 20 条评论，
  控制调用成本；评论请求失败时不会生成假评论。
- 新增确定性创意趋势提炼：内容形式互动中位数、问题型/演示型/故事型开头、
  高频 hashtag 与英文词、购买意图、使用疑问和顾虑信号。
- 新增可解释公开互动评分：
  `reactions_count + comments_count + 2 * reshare_count`。
- 趋势分析结果保存为营销活动快照，包含时间窗口、请求参数、公开样本、
  推荐视频结构、来源帖和数据局限，支持活动内列表与详情回查。
- 营销 Agent 新增 `analyze_facebook_creative_trends` 工具和
  “Facebook 爆款创意”快捷入口。
- Agent 后续生成营销视频或文案时，会携带最近一次趋势快照中的推荐形式、
  开头、结构、评论关注点和限制，不把公开互动误报为投放转化。
- Web 营销 Agent 新增移动端可读的 Facebook 创意趋势卡，包含形式表现、
  观察模式、视频结构、评论信号、来源帖和可展开的数据边界。
- JustOneAPI Token 复用管理员现有的 `justone` Provider 配置，不新增第二套密钥。

### 接口与启用

- `POST /api/v1/marketing-campaigns/{campaign_id}/creative-trends/analyze`
- `GET /api/v1/marketing-campaigns/{campaign_id}/creative-trends`
- `GET /api/v1/marketing-campaigns/{campaign_id}/creative-trends/{analysis_id}`
- 数据库迁移：`083_marketing_creative_trends`
- 启用前提：管理员已配置有效的 JustOneAPI Token，且 Token 具备 Facebook
  Post Search 与 Post Comments 权限、余额和调用额度。

### 主要文件

- `backend/app/services/marketing_creative_trends.py`
- `backend/app/routers/marketing_creative_trends.py`
- `backend/app/models/marketing_creative_trend.py`
- `backend/migrations/versions/083_marketing_creative_trends.py`
- `backend/app/services/ai/agent_orchestrator.py`
- `backend/app/services/agent_context.py`
- `backend/app/services/agent_task_executor.py`
- `backend/tests/test_marketing_creative_trends.py`
- `frontend/src/components/agent/MarketingCreativeTrendCard.tsx`
- `frontend/src/pages/agent/AgentPage.tsx`
- `frontend/src/types/agent.ts`
- `specs/marketing-creative-trends/spec.md`

### 验证结果

- 后端全量回归：`1071 passed, 4 skipped`
- 创意趋势定向测试：`21 passed`
- 创意趋势服务与路由合并覆盖率：`83%`
- Python 编译检查：通过
- Alembic 当前唯一 head：`083_marketing_creative_trends`
- Web 回归：`56 files / 191 tests passed`
- Web TypeScript：通过
- Web 生产构建：通过
- 内置浏览器真实页面验收：
  - `1440 × 1000` 桌面布局通过
  - `390 × 844` 移动布局通过
  - `375 × 812` 最小验收宽度通过
  - 长英文来源帖、中文信号、展开数据边界、横向快捷工具条均无页面级横向溢出
- 预览使用独立 SQLite 库，不触碰生产数据。

### 已知问题

- 当前环境没有执行真实 JustOneAPI Facebook 在线请求；接口权限、套餐价格、
  单次耗时、余额消耗和生产字段差异仍需用正式 Token 验收。
- Facebook 公共互动不等于广告曝光、触达、转化率、销售额或 ROAS；
  趋势只用于创意假设，真实投放效果必须从用户授权广告账户回收。
- 当前评论只读取互动最高 3 条帖子的首个游标页，属于成本受控样本，
  不代表全部公开讨论。
- 高频词提取对英文 hashtag 和英文正文效果直接；中文语义聚类仍以固定规则为主。

### 尚未完成

- 使用生产 JustOneAPI Facebook 权限跑真实关键词，记录字段、耗时和单次成本。
- 增加跨时间窗口快照对比，识别真正升温或衰减的创意模式。
- 增加多语言语义聚类和人工反馈校准，减少固定关键词规则偏差。
- 对接 Meta Marketing API 的真实广告账户、投放状态与转化数据；
  该能力与 JustOneAPI 公开内容检索是两条独立链路。

### 下一步

配置具备 Facebook 权限的 JustOneAPI Token，先用一个真实商品标题执行 14 天分析，
核对来源帖、评论、互动字段与费用；随后再接 Meta 广告账户授权和投放效果回流。

---

## v2026.11.30-r1

日期：2026-11-30

路线归属：`AI 营销视频方案生成失败修复`

### 改动摘要

- 营销方案模型调用增加 12 秒服务端超时，超时后立即返回确定性营销方案和分镜。
- 模型失败与超时记录 warning 和异常栈，便于定位供应商、模型或网络问题。
- 前端识别 Axios `ECONNABORTED` / `ETIMEDOUT`，明确提示“输入已保留，请重试”。
- 营销方案扣费改用工作区权威钱包结果，钱包真实不足时返回 HTTP 402 和中文提示。
- 修复前端 30 秒先超时、后端仍在等待模型重试，最终只显示通用失败的问题。

### 主要文件

- `backend/app/services/marketing_video_agent.py`
- `backend/app/routers/marketing_videos.py`
- `backend/tests/test_marketing_video_agent.py`
- `frontend/src/pages/videos/MarketingVideosPage.tsx`
- `frontend/src/utils/errorMessage.ts`
- `frontend/src/utils/errorMessage.test.ts`

### 验证结果

- 营销视频 Agent 与工作区隔离组合：`29 passed`
- 新增慢模型超时降级测试：通过
- 新增权威钱包积分不足 402 测试：通过
- Web：`56 files / 192 tests passed`
- Web TypeScript、生产构建：通过
- Python 编译检查：通过

### 已知问题

- 当前本地数据库不可连接，未对生产账号执行真实“营销方案生成”端到端复测。
- 模型 12 秒无响应时会使用确定性基础方案，文案创意质量低于正常模型输出。

### 尚未完成

- 部署后使用截图中的同一工作区和素材重新生成一次方案。
- 检查生产日志中是否出现“营销方案模型生成失败，使用确定性降级”及其供应商原因。

### 下一步

部署本轮前后端改动，重新点击生成；若仍失败，后端日志现在会给出具体超时或异常原因。

---

## v2026.12.11-r1

日期：2026-12-11

路线归属：`生产账号找回密码与登录后修改密码`

### 改动摘要

- 新增一次性邮件密码重置：申请接口统一返回 `202`，避免泄露邮箱是否注册。
- 重置令牌使用高熵随机值，数据库仅保存 SHA-256；30 分钟过期、只能消费一次，
  新申请会作废旧令牌。
- 成功重置密码后撤销该账号全部设备会话；登录后修改密码也执行相同的会话撤销和
  新会话签发。
- 认证邮件复用现有 Resend 账号和已验证的 `chenju.work` 发信域，不依赖卖家客服
  IMAP/SMTP 配置。
- Web 新增 `/forgot-password`、`/reset-password`，登录页增加“忘记密码”，设置页
  账号安全区域增加修改密码。
- App 账号页增加修改密码，登录页提供 Web 找回密码入口。

### 主要文件

- `backend/app/routers/auth.py`
- `backend/app/services/password_reset.py`
- `backend/app/services/system_email.py`
- `backend/app/models/password_reset_token.py`
- `backend/app/templates/email/password_reset.html`
- `backend/app/templates/email/password_reset.txt`
- `backend/migrations/versions/087_password_reset_tokens.py`
- `frontend/src/pages/auth/ForgotPasswordPage.tsx`
- `frontend/src/pages/auth/ResetPasswordPage.tsx`
- `frontend/src/components/settings/SecuritySettingsCard.tsx`
- `frontend/src/stores/authStore.ts`
- `mobile/src/app/change-password.tsx`
- `mobile/src/app/account.tsx`
- `mobile/src/stores/auth.ts`

### 验证结果

- 后端认证、设备会话和密码恢复组合：`25 passed`
- Web 全量测试：`79 files / 264 tests passed`
- Web TypeScript、生产构建：通过
- Alembic 生产迁移：`086_marketing_decision -> 087_password_reset_tokens`
- 生产健康检查和新页面：返回 `200`
- 真实 Resend 邮件：状态 `Delivered`
- 指定生产账号完成密码更新；新密码登录返回 `200`
- 验证后残留活动会话：`0`
- 未消费的重置令牌：`0`

### 已知问题

- 当前本地前端依赖缺少 ESLint 可执行文件，因此未执行 Web lint。
- 生产使用 `chenju.work` 的已验证 Resend 域名；后续若要使用独立认证子域，
  仍需单独完成域名、SPF、DKIM 和 DMARC 验证。

### 回滚

- 数据库备份、旧后端源码和旧前端产物位于生产
  `/opt/veyaship/backups/password-reset-20261211002807/`。

---

## v2026.12.11-r2-agent-closure

日期：2026-12-11

路线归属：`Agent 生产闭环 · Web/App 共享上下文与恢复`

### 改动摘要

- App 发起的 Agent Turn 现在会写入与 Web 共用的 Conversation，并保存用户消息。
- `AgentTurnRequest` 支持 `conversation_id`、`campaign_id` 和 `work_item_id`；
  `AgentTurnResponse` 与详情返回 `conversation_id`。
- 同一幂等键仍返回原任务；若对话或活动上下文不同则返回冲突，避免串写历史。
- 营销活动 Turn 会校验当前工作区归属，并使用 `marketing` 工作区，将活动 ID
  写入 Conversation、AgentTask 和 `page_context`。
- 团队工作区不再要求活动或商品的创建人等于当前操作者；权限边界统一为工作区，
  Web Agent、App Turn 与后台执行器保持一致。
- 新增移动端工作区营销活动只读接口，App 增加轻量活动选择页。
- 首页可显示单行营销活动上下文，文字、图片和语音 Turn 都会携带 `campaign_id`；
  可单独移除活动上下文而不清空输入草稿。
- Agent 重试接口现在创建新的用户可见工作项，状态为 `running`，
  当前步骤为“Agent 正在重新处理”。
- Web Agent 的失败“重新执行”改用 `/retry`，保留原任务记录，不再伪装成新用户指令。
- 首次 `autosend/new` 任务完成后会解锁对话历史查询，无需刷新页面。
- 修复 Web 预览中 AgentAvatar 把 RN 无障碍属性传给 SVG 导致的 LogBox 遮挡。
- 修正每日计划测试用 UTC 日期跨上海凌晨的测试夹具，改为使用业务时区日期。

### 主要文件

- `backend/app/services/agent_turns.py`
- `backend/app/routers/mobile.py`
- `backend/app/routers/agent.py`
- `backend/app/schemas/mobile.py`
- `backend/app/services/agent_task_executor.py`
- `backend/tests/test_mobile_work_item_api.py`
- `backend/tests/test_agent_task.py`
- `backend/tests/test_daily_plan.py`
- `mobile/src/app/campaigns.tsx`
- `mobile/src/app/index.tsx`
- `mobile/src/api/client.ts`
- `mobile/src/api/queries.ts`
- `mobile/src/api/types.ts`
- `mobile/src/stores/agentComposer.ts`
- `mobile/src/features/function-hub/catalog.ts`
- `mobile/src/components/AgentAvatar.tsx`
- `frontend/src/pages/agent/AgentPage.tsx`

### 验证结果

- 后端全量：`1088 passed, 4 skipped`
- 后端 Agent、移动 API、SSE 与能力闭环组合：`65 passed`
- 每日计划时区测试：`3 passed`
- 移动端 Vitest：`26 files / 96 tests passed`
- 移动端 TypeScript、ESLint：通过
- Web 全量测试：`57 files / 195 tests passed`
- Web TypeScript、生产构建：通过
- 内置浏览器真实交互：
  - `390×844` 活动列表和首页活动上下文通过
  - `375×812` 活动列表和首页活动上下文通过
  - 选中活动后输入草稿与活动上下文均保留
  - 无横向溢出、控件重叠或 LogBox 遮挡

### 已知问题

- 本轮浏览器验收使用显式预览数据和预览构建，不代表生产账号、真实营销活动或 Provider 已验收。
- 活动页当前只支持选择已有活动；创建、编辑与跨设备同步仍由 Web 营销工作台负责。
- 活动选择上下文保存在 App 进程内，冷启动后需要重新选择。
- 尚未在真实 iOS/Android 安装包上复验键盘、安全区和系统返回手势。

### 下一步

使用真实内测账号和生产同等环境完成一次“选择活动 → 发送营销指令 →
Agent 生成结果 → 失败重试 → Web 对话历史可见”的端到端验收，并记录 Provider、
数据库和移动推送证据。

---

## v2026.12.11-r2

日期：2026-12-11

路线归属：`注册邮箱所有权验证与认证邮件升级`

### 改动摘要

- 新注册账号不再直接获得业务会话，必须完成邮箱所有权验证后才能登录。
- 未验证登录返回 `403` 和 `email_not_verified`，Web/App 均引导到验证页。
- 验证令牌使用高熵随机值，数据库只保存 SHA-256；默认 24 小时过期且只能使用一次。
- 注册验证邮件发送失败时回滚账号，避免留下无法完成验证的孤立用户。
- 验证成功后创建工作区并发放初始额度；验证前不消耗这些资源。
- 历史账号在迁移时回填 `email_verified_at`，保持原有登录兼容。
- 密码重置邮件同步升级为生产事务邮件样式：品牌头、单一主按钮、备用链接、
  有效期说明、安全提示、支持邮箱和防钓鱼说明。
- 注册验证邮件使用同一生产模板体系；Web 和 App 都增加验证说明与重发入口。

### 主要文件

- `backend/app/models/email_verification_token.py`
- `backend/app/services/email_verification.py`
- `backend/app/services/system_email.py`
- `backend/app/routers/auth.py`
- `backend/app/models/user.py`
- `backend/app/schemas/user.py`
- `backend/migrations/versions/088_email_verification.py`
- `backend/app/templates/email/email_verification.html`
- `backend/app/templates/email/email_verification.txt`
- `frontend/src/pages/auth/VerifyEmailPage.tsx`
- `frontend/src/pages/auth/RegisterPage.tsx`
- `frontend/src/stores/authStore.ts`
- `mobile/src/app/verify-email.tsx`
- `mobile/src/app/sign-in.tsx`

### 验证结果

- 后端邮箱验证、认证、会话和密码恢复组合：`28 passed`
- Web 全量测试：`79 files / 264 tests passed`
- 移动端全量测试：`26 files / 94 tests passed`
- Web 类型检查、生产构建：通过
- 移动端类型检查、ESLint：通过
- Alembic 生产迁移：`087_password_reset_tokens -> 088_email_verification`
- 生产历史账号回填：`67` 个账号全部已验证，`0` 个遗漏
- 生产注册契约：返回 `201`、`verification_required=true`、不返回访问令牌
- 未验证登录：返回 `403`、`email_not_verified`
- 真实 163 邮箱：验证邮件状态 `Delivered`
- 点击真实邮件链接：生产页面显示“邮箱验证成功”
- 验证后登录：返回 `200`
- 验证完成后测试会话已撤销，当前残留活动会话：`0`

### 已知问题

- Resend 当前仍使用已验证的 `chenju.work` 发信域，品牌一致性仍弱于
  `auth.veyaship.com` 独立认证子域。
- 163 不支持本次使用的 `+alias` 测试地址，Resend 正确返回 `Bounced`；
  正式邮箱投递和验证链路已通过验收。

### 回滚

- 数据库备份、旧后端源码和旧前端产物位于生产
  `/opt/veyaship/backups/email-verification-20261211004939/`。

---

## v2026.12.11-r3

日期：2026-12-11

路线归属：`历史邮箱重新验证与账号安全换绑`

### 改动摘要

- Web 与 App 账号安全页增加“邮箱与找回密码”模块。
- 历史导入账号会显示“历史账号”状态，可主动重新验证当前邮箱。
- 登录用户可输入当前密码后申请更换登录邮箱。
- 新邮箱验证完成前，旧邮箱保持登录和找回密码能力。
- 新邮箱确认成功后原子替换登录邮箱，并撤销全部旧设备会话。
- 目标邮箱已被其他账号占用时返回 `409`，不会覆盖现有账号。
- 验证邮件按用途区分注册/当前邮箱验证与邮箱换绑，并增加独立换绑模板。

### 主要文件

- `backend/app/models/user.py`
- `backend/app/models/email_verification_token.py`
- `backend/app/services/email_verification.py`
- `backend/app/services/system_email.py`
- `backend/app/routers/auth.py`
- `backend/migrations/versions/089_email_management.py`
- `backend/app/templates/email/email_change.html`
- `backend/app/templates/email/email_change.txt`
- `frontend/src/components/settings/EmailSettingsCard.tsx`
- `frontend/src/components/settings/AccountSecurityPanel.tsx`
- `mobile/src/features/account/EmailSecurityCard.tsx`
- `mobile/src/app/account.tsx`

### 验证结果

- 后端邮箱管理、邮箱验证、认证、会话和密码恢复组合：`30 passed`
- 后端邮箱管理专项：`5 passed`
- 空 SQLite 全量迁移到 `089_email_management`：通过
- Web 全量测试：`79 files / 264 tests passed`
- Web 类型检查、生产构建：通过
- 移动端全量测试：`26 files / 94 tests passed`
- 移动端类型检查、ESLint：通过
- 生产迁移：`088_email_verification -> 089_email_management`
- 真实生产账号状态：历史来源可读取
- 当前邮箱重新验证邮件：状态 `Delivered`
- 真实链接确认后来源：`legacy_backfill -> email_link`
- 验证后重新登录：返回 `200`
- 验证后测试残留会话：`0`

### 已知问题

- 生产换绑邮件的真实投递仅使用非生产目标验证，避免改写现有账号邮箱；
  换绑数据库事务、旧邮箱失效、新邮箱可登录和会话撤销由自动化测试覆盖。
- Resend 仍使用 `chenju.work` 已验证发信域，独立认证子域迁移尚未执行。

### 回滚

- 数据库备份、旧后端源码和旧前端产物位于生产
  `/opt/veyaship/backups/email-management-20261211013124/`。

---

## v2026.12.11-r3-media-upload-recovery

日期：2026-12-11

路线归属：`App 图片上传与首页语音发送恢复`

### 改动摘要

- 请求层不再用 `instanceof FormData` 判断文件体；只有 JSON 字符串才自动添加
  `Content-Type: application/json`，避免 React Native/Hermes 跨运行上下文误判后
  把图片或语音 multipart 请求标成 JSON。
- iOS 相册和相机请求 `UIImagePickerPreferredAssetRepresentationMode.Compatible`，
  优先把 HEIC 等原图转换为服务端可处理的兼容格式。
- 语音上传对网络错误、`429`、`502`、`503` 和 `504` 使用同一幂等键安全重试一次；
  每次重试重新创建 FormData，业务拒绝不自动重试。
- 语音失败文案区分录音过大、请求过频、Provider 未配置和一般服务异常。
- 图片和语音发送在工作区或登录尚未准备好时明确提示，不再静默丢失用户输入。
- 图片上传失败时明确说明图片没有提交给 Agent，不再显示容易误解的“已上传”提示。

### 主要文件

- `mobile/src/api/client.ts`
- `mobile/src/api/request-body.ts`
- `mobile/src/api/request-body.test.ts`
- `mobile/src/api/client-media.test.ts`
- `mobile/src/features/media/upload-retry.ts`
- `mobile/src/features/media/upload-retry.test.ts`
- `mobile/src/features/media/voice-errors.ts`
- `mobile/src/features/media/voice-errors.test.ts`
- `mobile/src/components/Composer.tsx`
- `mobile/src/app/index.tsx`
- `specs/mobile-app-launch/media-upload-recovery.md`

### 验证结果

- 移动端全量：`29 files / 101 tests passed`
- 移动端 TypeScript：通过
- 移动端 ESLint：通过
- 请求体与上传组合：`6 passed`
- 后端图片、语音上传与语音 Turn 定向测试：`5 passed`

### 已知问题

- 本轮没有真实 iPhone/Android 安装包，因此相册 HEIC、相机文件 URI、麦克风、
  系统权限和生产 ASR Provider 仍需设备验收。
- 图片上传接口尚无幂等键，因此网络超时后不做自动重试，避免服务端已保存但客户端
  收不到响应时重复创建素材。
- 图片和录音选择失败后仍需用户重新选择；本轮未实现跨页面媒体草稿保留。

### 下一步

使用 TestFlight/Android 内测包分别上传一张 HEIC 相册图片、一张相机原图和一分钟
以内的语音，记录请求 Content-Type、服务端响应、Provider 返回和最终 Agent Turn。

---

## v2026.12.11-r4-production-controls

日期：2026-12-11

路线归属：`自动支付开关、运行中取消与运营告警`

### 改动摘要

- 新增 `AUTO_PAYMENT_ENABLED`，默认关闭；关闭时 Web 不显示在线支付，后端拒绝
  checkout，原有申请、人工转账和管理员开通流程保持兼容。
- 开启后使用 Creem 商品 ID 创建真实 checkout，并绑定用户、工作区、套餐和周期。
- Creem Webhook 的 `payment.succeeded` / `checkout.completed` 现在会幂等写入升级
  记录、支付发票、工作区订阅和积分钱包；重复事件不会重复加积分。
- 订阅取消事件只更新对应工作区订阅；自动支付关闭不影响已付款事件到账。
- Agent running 任务支持 `cancel_requested`，执行器在步骤边界和最终落库前检查；
  取消后不扣积分，工作项显示已取消。
- 调度器会把执行进程崩溃后滞留超过 10 分钟的取消请求收敛为 cancelled。
- 新增管理员指标接口 `GET /api/v1/admin/ops-metrics`，覆盖 Agent 队列、
  24 小时失败、待恢复动作、账务差异和支付失败。
- 调度器每 5 分钟检查运营阈值，并通过现有日志与 Sentry `emit_alert` 发出告警。
- `/payments/subscription` 改为读取工作区级订阅，避免旧用户订阅表与新账本分叉。

### 主要文件

- `backend/app/core/config.py`
- `backend/app/main.py`
- `backend/app/api/v1/endpoints/payments.py`
- `backend/app/services/payment.py`
- `backend/app/schemas/payment.py`
- `backend/app/routers/billing.py`
- `backend/app/routers/agent.py`
- `backend/app/services/agent_task_executor.py`
- `backend/app/services/work_items.py`
- `backend/app/services/scheduler.py`
- `backend/app/services/ops_metrics.py`
- `backend/app/routers/ops_metrics.py`
- `backend/tests/test_payment_automation.py`
- `backend/tests/test_agent_task.py`
- `backend/tests/test_ops_metrics.py`
- `frontend/src/pages/billing/BillingPage.tsx`
- `specs/mobile-app-launch/production-controls.md`

### 验证结果

- 后端全量：`1099 passed, 4 skipped`
- 支付、账务、Agent、取消和指标组合：`52 passed`
- 自动支付开关专项：`6 passed`
- 指标接口与阈值专项：`3 passed`
- Web 全量测试：`57 files / 195 tests passed`
- Web TypeScript、生产构建：通过
- 移动端全量：`29 files / 101 tests passed`
- 移动端 TypeScript、ESLint：通过

### 已知问题

- 未配置真实 Creem API Key 和四个商品 ID，因此没有执行真实结账与生产 Webhook。
- 未验证生产 Sentry 项目的告警接收、值班路由和抑制规则。
- 运行中取消是协作式的：正在执行的单次模型/Provider 请求不会被强制中断，
  会在该请求返回后的下一个检查点停止。
- 自动支付默认关闭，这是刻意的生产安全默认值。

### 下一步

配置 Creem 测试商品和 Webhook 密钥，依次验证 checkout、重复 Webhook、取消订阅、
退款/失败事件和 Sentry 告警；确认后再在生产 `.env` 打开
`AUTO_PAYMENT_ENABLED=true`。
