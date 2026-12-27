# 商品上架闭环可恢复任务规格

## 目标

商品抓取或手动录入后，系统自动创建一条可恢复的 `product_launch` 工作项。
用户刷新页面、进入任务详情或继续操作后，都能看到真实阶段、缺失项、下一步和
积分预估，不依赖前端临时状态。

## 能力一：自动创建唯一任务

**Scenario：手动录入商品**

- Given 用户在当前工作区录入一个商品
- When 商品创建成功
- Then 系统创建一条 `kind=product_launch` 的工作项
- And `source_type=product`、`source_id` 指向该商品
- And 重复打开商品旅程不会创建第二条任务

**Scenario：并发重复请求**

- Given 同一商品已经存在活动任务
- When 多个请求同时触发任务创建
- Then 只保留一条有效 `product_launch` 工作项

## 能力二：任务包含真实阶段和积分预估

**Scenario：商品有标题和图片，但未生成 Listing**

- Given 商品资料已具备，但没有 Listing
- When 系统刷新持久任务
- Then 下一步为“生成首条平台 Listing”
- And `estimated_credits=1`
- And 任务 `result_json` 包含阶段、完成度、缺失项和下一步

**Scenario：商品状态发生变化**

- Given 商品任务已经存在
- When 新增 Listing 或合规状态变化
- Then 原任务快照被更新，版本递增
- And 写入 `product_launch.updated` 事件

## 能力三：Agent 任务结果回写

**Scenario：Agent 为当前商品完成任务**

- Given Agent 任务的页面上下文包含 `product_id`
- When Agent 任务成功、失败或部分完成
- Then 持久任务记录最近 Agent 任务 ID、状态、摘要和错误
- And 使用最新商品事实重算下一步

## 能力四：跨工作区隔离

**Scenario：其他工作区访问商品旅程**

- Given 商品属于用户 A 的工作区
- When 用户 B 请求该商品旅程
- Then 返回 `404`
- And 不创建任务，不泄露阶段信息

## 非目标

- 不自动执行扣积分或外部发布动作。
- 不新建平行任务系统，复用 `WorkItem`、`AgentTask` 和 `WorkItemEvent`。
- 本轮不扩展 P0-2 的收益/风险模型和空状态全部入口。
