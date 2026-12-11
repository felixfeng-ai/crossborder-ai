# 生产支付、取消与运营告警控制

状态：代码完成，待真实 Creem 与生产告警通道验收

## 一、自动支付开关

- `AUTO_PAYMENT_ENABLED` 默认 `false`。
- 关闭时 Web 不展示在线支付入口，后端拒绝创建 checkout，人工转账流程保持原样。
- 开启且配置 Creem API Key 与对应商品 ID 后，才允许创建在线结账。
- checkout 绑定当前用户、工作区和套餐周期，成功/取消地址由服务端校验或默认生成。
- 开关只控制“发起支付”；已经付款的 Webhook 始终处理，避免用户付款后无法到账。

## 二、Webhook 幂等开通

- Webhook 必须先通过 HMAC-SHA256 原始请求体验签。
- `payment.succeeded` 和 `checkout.completed` 以付款/发票标识幂等处理。
- 付款事件写入 `PlanUpgradeRequest` 和 `PaymentInvoice`，再开通工作区套餐。
- 团队工作区使用工作区订阅与工作区积分钱包；个人工作区同步兼容用户套餐镜像。
- 重复事件不重复加积分；取消事件只更新对应工作区订阅。

## 三、Agent 运行中取消

- pending 任务直接取消。
- running 任务进入 `cancel_requested`，执行器在步骤边界和最终落库前检查。
- 命中取消后状态为 `cancelled`，不扣积分，工作项同步显示“已取消”。
- 执行进程崩溃时，超过 10 分钟的 `cancel_requested` 由调度器收敛为 cancelled。

## 四、运营指标与告警

- 管理员接口：`GET /api/v1/admin/ops-metrics`。
- 指标覆盖 Agent 队列、24 小时成功/失败、待恢复动作、未结案账务差异和支付失败。
- 调度器每 5 分钟生成告警快照，通过日志与 Sentry `emit_alert` 发出。
- 阈值：
  - pending ≥ 20 或最老 pending ≥ 10 分钟
  - 24 小时失败 Agent ≥ 5
  - 存在待恢复动作、开放账务差异或支付失败

## 五、验收

- 支付、Webhook、账务、Agent、取消和指标组合：`52 passed`
- 后端全量：`1099 passed, 4 skipped`
- Web 全量、类型检查和生产构建：通过
- 移动端全量、类型检查和 ESLint：通过
- 真实 Creem checkout、生产 Webhook、Sentry 告警接收仍需生产凭据验收。
