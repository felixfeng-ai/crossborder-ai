# 商品全链路与 Agent 交接 P0 规格

## 背景

VeyaShip 已具备商品、市场验证、Listing、合规/IP、图片、视频、店铺发布和营销活动能力，
但用户仍需要在多个菜单间自行判断“现在做到哪一步、下一步该做什么”。本次 P0 将既有数据
聚合为可解释的商品旅程，并把 AI 决策助手、营销 Agent 与合规工作台串成明确交接。

## 能力一：商品全链路进度

**Requirement**：对当前工作区内的单个商品返回真实链路阶段、完成度、缺失项和下一步动作。

**Scenario 1：已有商品资料和图片，但尚未生成 Listing**

- Given 商品有标题与静态商品图，且工作区没有该商品的 Listing
- When 用户请求 `GET /api/v1/products/{product_id}/journey`
- Then 商品资料与商品素材阶段为 `completed`
- And 返回的下一步动作指向 Listing 生成入口
- And 不将 Listing、合规或发布标记为已完成

**Scenario 2：Listing 存在硬合规阻断**

- Given 商品最新 Listing 的合规状态为 `block`
- When 用户查询商品旅程
- Then 合规阶段为 `blocked`
- And 最高优先级下一步指向整改并复审

**Scenario 3：跨工作区访问**

- Given 商品属于其他工作区或不存在
- When 当前用户请求该商品旅程
- Then 接口返回 `404`，不泄露商品或阶段信息

## 能力二：今日工作下一步最佳动作

**Requirement**：每日计划响应提供跨商品、按优先级排序的最多 3 条下一步动作。

**Scenario 1：工作区存在阻塞商品**

- Given 工作区存在 Listing 合规阻断或资料缺失商品
- When 用户读取 `GET /api/mobile/v1/workspaces/{workspace_id}/daily-plan`
- Then `next_actions` 包含该商品的真实最佳动作
- And 动作包含优先级、原因、目标链接、能力类型和商品引用

**Scenario 2：工作区没有商品**

- Given 当前工作区没有商品
- When 用户读取每日计划
- Then `next_actions` 提供“录入第一个商品”的起步动作，而不是伪造经营结果

## 能力三：Agent 与合规模式交接

**Requirement**：从商品 360 或 Agent 页面切换能力时，显式带入当前商品与目标，不复制完整对话。

**Scenario 1：AI 决策助手交接营销 Agent**

- Given 用户在商品 360 查看某商品
- When 用户点击“交给营销 Agent”
- Then 跳转到营销 Agent，并携带 `product_id`、脱敏商品标题、目标提示词和自动发送标记
- And 不携带令牌、完整聊天记录或原始供应商敏感信息

**Scenario 2：交接合规工作台**

- Given 商品已有 Listing
- When 用户点击“去合规工作台”
- Then 合规工作台自动选中该 Listing 对应的候选对象，用户可以直接发起检查

## 非目标

- 不新增数据库表，不改变既有积分与执行报价规则。
- 不伪造市场验证、合规通过、发布成功或营销效果。
- 本阶段不新增独立的合规 Agent 后端；合规交接先落到统一合规工作台。
