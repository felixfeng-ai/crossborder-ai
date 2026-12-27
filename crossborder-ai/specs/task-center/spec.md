# 统一任务中心 P1-4 规格

## 目标

用只读聚合服务把 Agent、图片、视频、营销成片、批量任务、Listing、合规、发布和
商品上架任务集中到一个工作区任务中心，展示真实状态、失败原因、结果入口和
可安全执行的重试动作。不新建平行任务表。

## 能力一：统一聚合

**Scenario：工作区存在多种任务**

- Given 当前工作区存在 Agent、图片、视频、营销成片、批量、Listing、合规、发布和商品上架任务
- When 用户请求 `GET /api/v1/task-center`
- Then 返回统一 DTO，包含来源、状态、标题、商品、失败原因、链接和更新时间
- And 所有来源都按当前工作区隔离
- And 结果按最近更新时间倒序排列

**Scenario：筛选**

- Given 用户筛选 `status=failed` 或 `source_type=image`
- When 请求任务中心
- Then 只返回匹配项
- And 支持 `product_id` 过滤

## 能力二：安全重试

**Scenario：Agent 或批量任务失败**

- Given 任务属于当前工作区的 AgentTask 或 BatchJob
- When 用户请求重试
- Then Agent 复用现有重试服务，批量任务复用既有批量处理入口
- And 计费类图片、视频或发布任务不在任务中心直接绕过报价确认

## 能力三：前端任务中心

**Scenario：用户打开任务中心**

- Given 用户进入 `/app/task-center`
- When 页面加载
- Then 展示状态概览、来源筛选、任务行、失败原因和结果入口
- And 失败任务展示安全重试或“去处理”入口
- And 来源请求失败时不伪装成空数据

## 非目标

- 不新增数据库迁移，不复制任务表。
- 不自动执行计费生成、外部发布或退款。
