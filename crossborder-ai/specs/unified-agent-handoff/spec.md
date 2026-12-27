# 统一 Agent 专业模式与任务交接规格（P0-3）

## 目标

一个 Agent 运行底座，多个专业工作模式。AI 决策助手、营销 Agent、合规 Agent
共享工作区和持久任务上下文，但每种模式只开放完成职责所需的工具。

## 能力一：合规专业模式

**Scenario：用户进入合规 Agent**

- Given 用户打开 `/app/compliance-agent`
- When 页面加载
- Then 复用同一 `AgentPage` 与 `AgentOrchestrator`
- And 只开放合规、IP、政策、Listing 读取和整改相关工具
- And 不开放营销方案、视频生成或商品发布工具

## 能力二：持久任务上下文

**Scenario：商品 360 交接**

- Given 商品存在上架任务、最新 Listing、合规报告或素材引用
- When 用户交给 AI 决策助手、营销 Agent 或合规 Agent
- Then 交接链接携带商品 ID、Listing ID、合规报告 ID、工作项 ID 和素材 ID
- And 不携带完整聊天记录、登录令牌或敏感凭据

**Scenario：后端读取上下文**

- Given 任务输入包含上述资源 ID
- When `AgentTaskExecutor` 组装 Agent 指令
- Then 服务端按当前工作区重新读取并格式化真实商品、Listing、合规报告、素材和工作项
- And 外部工作区或无效 ID 不进入模型上下文

## 能力三：同一任务回写

**Scenario：Agent 完成一次商品任务**

- Given Agent 任务上下文包含 `product_id` 与 `work_item_id`
- When 任务成功、失败或取消
- Then 商品上架任务记录最近 Agent 任务摘要
- And 工作项 ID 仍属于同一工作区并可恢复

## 非目标

- 不新增数据库表和 Alembic 迁移。
- 不让合规 Agent 自动修改、发布或给出法律结论。
- 不改变现有 AI 决策助手和营销 Agent 的旧路由。
