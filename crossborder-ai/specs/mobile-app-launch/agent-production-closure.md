# Agent 生产闭环补齐

状态：代码完成，待真实环境端到端验收

## 一、目标

消除 Web、App、首页快捷入口和独立营销工作台之间的任务、上下文和结果契约分叉。
用户从任一入口发起后，应能获得同一套结构化结果、失败恢复和后续动作。

## 二、能力点

### R1 App 保留完整 Agent 结果

- Given Agent 已完成结构化选品或品类分析
- When App 读取 Agent Turn 详情
- Then 返回步骤的 `action`、`summary`、`error`、`data` 和 `links`
- And App 渲染决策结论、关键指标、数据完整度和缺失项

### R2 首页品类分析进入统一任务链

- Given 用户在 Web 首页输入品类
- When 发起分析
- Then 创建持久 Agent Task 和工作项
- And 完成后进入统一结果卡，不使用只存在内存中的同步报告
- And 刷新页面后仍可从对话或工作项恢复

### R3 营销方案与视频渲染解耦

- Given 视频 Provider 未配置
- When 用户生成营销方案
- Then 系统仍生成并保存 Brief 与分镜
- And 只禁用正式渲染和渲染积分动作

### R4 营销视频绑定营销活动

- Given 用户已选择营销活动
- When 创建营销视频方案
- Then 项目保存 `campaign_id`
- And 项目列表按当前活动过滤

### R5 生成方式可见

- Given 模型超时、返回异常或未配置
- When 系统使用确定性基础方案
- Then Brief 包含 `generation_mode=fallback`
- And UI 明确提示用户检查并编辑方案

### R6 App 与 Web 共享对话

- Given 卖家从 App 发起文字、语音、图片或链接指令
- When 系统创建 Agent Task
- Then 同一工作区和用户使用持久 Conversation
- And 用户消息写入共享历史
- And 后续 Turn 可以携带 `conversation_id` 继续同一上下文
- And App 详情返回 `conversation_id`

### R7 重试回到用户时间线

- Given Agent 任务失败、取消或部分完成
- When 用户点击重新执行
- Then 系统创建新的持久任务
- And 创建关联工作项
- And 不伪造新的用户消息，也不覆盖原任务

### R8 App 可绑定真实营销活动

- Given 当前工作区已有营销活动
- When 卖家在 App 选择活动并发送指令
- Then App 只展示当前工作区活动
- And 团队运营可以使用同工作区其他成员创建的活动与商品
- And `campaign_id` 写入 Conversation、AgentTask 和页面上下文
- And 营销工作区使用真实活动与商品事实执行

## 三、非目标

- 本轮不实现真实视频供应商在线验收。
- 本轮不重做营销工作台视觉系统。
- 本轮不改变高风险动作确认策略。

## 四、验收

- 后端专项测试覆盖 R1-R5。
- Web 与 App TypeScript 通过。
- Web 生产构建通过。
- 相关 Agent、移动 API、营销与工作区隔离测试通过。
- App `390×844` 与 `375×812` 活动列表、首页上下文和输入区无重叠或横向溢出。
- 真实生产账号、真实 Agent Provider、真实营销活动和推送仍需单独端到端验收。
