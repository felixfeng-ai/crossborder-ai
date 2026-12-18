# 统一合规报告与工作台

## 目标

把现有 Listing 合规、IP 风险、营销文案合规和政策来源汇总为工作区级
`ComplianceReport`，提供可追溯的系统结论、人工复核、整改复检和合规工作台。
现有 `ListingComplianceReport` 与 `IpRiskReport` 继续作为源证据，不复制或替换其规则。

## 能力与场景

### 1. 创建和复用报告

- Given 当前工作区存在 Listing，When 用户发起统一合规检查，Then 系统运行当前
  Listing 版本合规检查和 IP 文本初筛，生成一条包含发现项、规则版本、政策来源和覆盖率的报告。
- Given 当前工作区存在营销文案，When 用户发起统一合规检查，Then 系统复用营销文案合规规则，
  记录不可复查的规则版本与文案版本。
- Given 输入内容和规则版本均未变化，When 再次创建或复检，Then 返回当前报告，不制造重复快照。
- Given 内容或规则版本变化，When 复检，Then 旧报告标记为非当前，保留历史并生成新快照。

### 2. 结论与人工复核

- 系统结论只允许 `pass`、`needs_review`、`blocked`。
- 命中确定性违规词或高风险 IP 发现项时必须为 `blocked`，人工复核不能绕过硬阻断。
- 只有中风险或证据不完整时为 `needs_review`；负责人或运营可以填写原因后确认通过，
  报告记录复核人、复核时间和证据快照。
- 要求整改时保留风险结论并记录 `request_changes`，不得伪装为通过。

### 3. 自动复检

- 报告保存 `recheck_due_at` 和当前版本标识。
- 调度任务定期扫描到期报告并调用同一复检服务；相同输入不重复生成快照。
- 源 Listing、文案或规则版本变化后，旧报告不得继续作为当前报告。

### 4. 权限与隔离

- 所有读取严格按当前工作区过滤，跨工作区统一返回 404。
- 创建、复检和人工复核仅允许 owner、admin、operator；普通成员可读。
- 接口响应不得包含内部模型密钥、联系方式或未归属资源内容。

### 5. 前端与 Agent 入口

- Web 新增 `/app/compliance` 工作台，展示当前结论、风险发现项、政策依据、覆盖率和复检历史。
- 页面沿用现有石墨语义 token、Lucide 图标和组件；空、加载、失败、已通过、待复核、阻断状态完整。
- 1440 与 390 宽度无横向溢出，交互控件触控区域不小于 44px。
- Agent 新增 `build_compliance_report` 工具，复用同一服务生成 Listing 统一报告。

## 接口

- `GET /api/v1/compliance/overview`
- `GET /api/v1/compliance/reports`
- `GET /api/v1/compliance/reports/{report_id}`
- `POST /api/v1/compliance/reports`
- `POST /api/v1/compliance/reports/{report_id}/recheck`
- `POST /api/v1/compliance/reports/{report_id}/review`

## 非目标

- 本批次不替代律师意见，不承诺平台审核必然通过。
- 不自动修改营销文案或 Listing，自动修复继续复用现有 Listing 修复入口。
- 图片视觉复检只在具备现有视觉能力时启用，未检查必须诚实显示覆盖率。

## 验收

- 后端覆盖创建、幂等复用、版本变化、硬阻断不可覆盖、人工确认、权限隔离和跨工作区隔离。
- 前端覆盖纯函数结论文案与页面入口契约，真实浏览器检查 1440 和 390 状态。
- 既有 Listing、IP、文案和政策测试保持通过。
