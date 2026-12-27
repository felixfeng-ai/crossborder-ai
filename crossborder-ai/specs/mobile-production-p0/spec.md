# 移动端生产 P0：随身 Agent 闭环

> 状态：已确认，按测试先行实施
> 日期：2026-12-19
> 关联方案：`APP_PLAN.md`

## 背景

App 的定位是“云端 Agent 持续处理，手机随时随地查看、判断、确认、暂停和恢复”。
当前已有今日 Agent、多模态输入、工作项、出海验证、投放、合规和账号设备能力，但生产上线前仍有以下阻断：

- 提交任务前没有统一报价和余额预留，可能在模型与工具执行后才失败。
- 时间线按设备时区计算“今天”，与工作区计划、晨报和日结使用的时区不一致。
- 登录后自动弹推送权限，缺少主动开启说明；版本公告和今日计划通知深链无法正确打开。
- 离线冷启动只缓存验证、合规和投放，首页仍可能显示空态或演示称呼。
- 账号页缺少找回密码、修改密码、注销账号入口，退出全部设备没有二次确认。
- 结果页缺少停止、重试和多模态追问，普通成员仍看到必然失败的输入框。
- 缺少最低版本、OTA 检查、客户端错误与核心链路埋点。

## 非目标

- 不在 App 复制 Web 编辑器、批量导入、实验编辑、广告账户配置和合规整改。
- 不为付款、投放启用、发布、退款、取消订阅做离线队列。
- 不创建第二套 Agent 任务、对话或计费系统。
- 不在真实用户设备上调用付费模型或外部广告接口。

## Requirement 1：提交前报价、确认与积分预留

### Scenario 1.1 余额充足

- Given 当前工作区可用积分为 2，Agent 单次预计消耗 1 积分
- When App 获取 Agent 报价
- Then 返回 `estimated_credits=1`、`available_credits=2`、`can_execute=true`
- And App 在创建任务前展示积分确认
- When 用户确认且提交携带新幂等键
- Then 只创建一条 `AgentTask`，工作区预留 1 积分

### Scenario 1.2 余额不足或套餐不支持

- Given 工作区可用积分为 0 或账号没有 Agent 套餐权限
- When 用户提交文字、语音、图片或链接
- Then 服务端在创建 `AgentTurn`、`AgentTask` 和调用模型前拒绝
- And App 展示阻断原因并保留用户输入

### Scenario 1.3 并发提交

- Given 工作区只有 1 积分
- When 两个不同幂等键的请求同时提交
- Then 最多一个任务获得预留
- And 另一个请求返回余额不足，不创建任务

### Scenario 1.4 完成、失败与取消

- Given 新任务已经预留积分
- When 任务成功
- Then 预留转为真实扣费，每个任务只扣一次
- When 任务失败或取消
- Then 释放全部预留，不产生积分流水

## Requirement 2：工作区业务时区唯一事实源

### Scenario 2.1 旅行跨时区

- Given 工作区业务时区为 `Asia/Shanghai`
- And 设备时区改为 `America/New_York`
- When App 读取时间线和今日计划
- Then 业务日期仍按上海时区计算
- And 客户端不再把设备时区作为业务日期参数

### Scenario 2.2 调度一致

- Given 工作区业务时区为 `America/New_York`
- When 每日计划、时间线、晨报、日结和提醒执行
- Then 全部使用同一工作区时区
- And 北京时间或设备时区变化不会产生重复或遗漏计划

## Requirement 3：推送权限说明与深链

### Scenario 3.1 主动开启

- Given 用户刚登录且尚未决定推送权限
- When App 启动
- Then 不自动弹系统权限
- And 通知设置页说明“等待确认、任务完成、异常、授权失效”的用途
- When 用户点击开启
- Then 才申请系统权限并注册设备

### Scenario 3.2 权限被拒绝

- Given 系统权限已拒绝
- When 用户进入通知设置
- Then 显示真实拒绝状态和“前往系统设置”入口

### Scenario 3.3 通知深链白名单

- Given 通知携带 `/app/today`、`/app/tasks/:id`、`/app/releases/:version`、
  `/app/validations`、`/app/advertising` 或 `/app/compliance`
- When 用户点击通知（前台、后台、杀进程、未登录或已登录）
- Then 登录后进入对应 App 页面
- And 非法路径或非法 UUID 被拒绝

## Requirement 4：离线冷启动

### Scenario 4.1 缓存恢复

- Given 账号最近成功同步过 bootstrap、时间线、今日计划、通知和工作区
- When 进程被杀后以飞行模式冷启动
- Then 首页展示最近数据、最后同步时间和离线说明
- And 不显示空首页或固定演示名

### Scenario 4.2 缓存隔离和安全

- Given 新账号登录
- When 读取缓存
- Then 不显示旧账号的工作区、任务、通知或提示
- And 写操作仍要求在线

## Requirement 5：账号自服务

### Scenario 5.1 找回与修改密码

- Given 用户忘记密码
- When 在登录页请求重置并完成令牌确认
- Then 旧密码失效、新密码可以登录、重置令牌不能重复使用
- Given 已登录用户修改密码
- Then 其他设备会话被撤销，当前设备获得新会话

### Scenario 5.2 注销与退出全部设备

- Given 用户在注销页输入当前密码并确认“注销账号”
- When 提交注销
- Then 账号被逻辑注销、会话和设备推送失效、本地缓存清理
- Given 用户点击退出全部设备
- Then 必须二次确认后才执行

## Requirement 6：Agent 停止、重试与多模态追问

- 运行中的结果页提供停止动作；停止确认后展示真实取消状态且不扣费。
- 失败或取消后可重试；重试生成新任务，沿用原会话与工作项上下文，使用新幂等键。
- 追问支持文字、语音和图片；上传/转写失败保留原内容并明确提示。
- viewer 只读，不展示输入框、停止和重试按钮。

## Requirement 7：更新与可观测性

- Expo 配置声明 OTA 地址、运行时版本和最低支持版本策略。
- App 启动检查更新与服务端最低版本，区分建议更新和强制更新。
- 客户端上报脱敏后的接口失败、SSE 重连、推送失败、白屏和启动耗时事件。
- 崩溃平台、APNs、Apple 签名、TestFlight 和商店提交仍属于外部发布验收项。

## 验收与测试数据

- 固定测试数据：`mobile/e2e/test-data.json`
- Maestro 脚本：`mobile/e2e/maestro/*.yaml`
- 本地/CI 编排：`mobile/e2e/run-mobile-e2e.ps1`
- 隔离数据初始化：`backend/scripts/seed_mobile_e2e.py`
- 后端契约：`backend/tests/test_mobile_production_p0.py`
- App 逻辑：`mobile/src/**/*.test.ts`
