# 营销利润生产闭环第二阶段规格

## 目标

在第一阶段利润事实、YouTube 报表、点击入口和受控广告动作基础上，把
YouTube + Shopify 从“可计算”推进到“真实经营可用”。

## R1 Shopify 点击标识进入订单

Given 买家通过带 `veya_click_id` 的广告链接进入 Shopify 店铺。
When 买家加购并完成结算。
Then Shopify 主题扩展把点击标识写入 Cart Attributes。
And Checkout 同步为订单 Note Attributes。
And 订单利润事实优先按 `veya_click_id` 完成唯一归因。

### 场景：点击标识复用

- Given 浏览器已有未过期的点击标识
- When 同一次购物会话继续浏览商品
- Then 后续加购仍沿用该标识

## R2 Shopify 订单事件即时更新利润

Given Shopify 已验证 `orders/paid`、`orders/updated`、`refunds/create` 事件。
When 后台事件 Worker 处理订单事件。
Then 立即读取或使用事件中的订单事实。
And 幂等更新订单利润事实。
And 退款进入净收入和贡献利润。
And 失败事件保留重试信息，不伪成功。

## R3 利润日事实物化

Given 指定日期范围存在广告事实和订单利润事实。
When 利润物化任务执行。
Then 按工作区、活动、投放、创意、日期和基准币生成利润日事实。
And 重复执行只更新同一事实。
And 数据不完整时保存 `incomplete`，不得写虚假利润。

## R4 数据新鲜度与健康

Given 广告报表、订单或利润事实超过新鲜度阈值。
When 用户读取利润概览。
Then 返回 `stale` 或 `partial`，保留上一份可用数据。
And 返回最近广告同步、最近订单更新、归因覆盖、成本缺失和汇率缺失数量。

## R5 利润决策

Given 活动或创意已有完整贡献利润和足够广告样本。
When 利润决策刷新。
Then 负贡献利润生成暂停建议。
And 高 ROI 且正向贡献利润生成放量建议。
And 退款或成本异常优先提示检查商品与履约。
And 数据不完整时不生成执行建议。
And 建议保存计算证据、去重键和处理状态。

## R6 Agent 与 App 共用利润结论

Given Web、App 或 Agent 请求利润。
When 返回经营结论。
Then 三端使用同一利润事实和公式版本。
And App 摘要只返回贡献利润、主要变化、首要问题和最多两个建议动作。
And Agent 不得自行猜测数据。

## 非目标

- 不在本阶段同时接入 Meta、TikTok、Amazon Ads。
- 不计算无对照组的因果增量 ROI。
- 不开放无限预算自动放量。
- 不在费用、成本或汇率缺失时生成确定利润。

## 验收

- Shopify 点击标识可从主题扩展进入订单 Note Attributes。
- 订单和退款事件在事件 Worker 中即时更新订单利润事实。
- 利润日事实可幂等物化。
- 数据过期与同步失败有明确状态。
- 利润决策只基于完整事实并保存证据。
- App 摘要和 Agent 使用同一利润事实。
- 新增逻辑层覆盖率不低于 80%。
