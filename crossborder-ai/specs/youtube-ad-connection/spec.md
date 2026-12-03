# YouTube 广告简化连接规格

## 目标

把 Google 授权后的技术配置收口为一次性连接体验。系统负责发现 YouTube 频道和
Google Ads 账户，只有存在歧义时才要求用户选择。

## 状态

| 状态 | 判定 | 用户看到 | 可执行动作 |
|---|---|---|---|
| `not_connected` | 没有保存 Google 连接 | 连接 Google 广告账号 | 开始 OAuth |
| `pending_selection` | 有多个频道或多个广告账户 | 一次性选择频道和广告账户 | 保存选择 |
| `needs_ads_account` | 有频道，但没有可访问广告账户 | 未发现 Google Ads 账户 | 打开 Google Ads 或重新检查 |
| `connected` | 已确定频道和广告账户 | 频道与广告账户摘要 | 继续投放或切换账号 |
| `needs_reconnect` | Token 或 refresh token 失效 | 授权已过期 | 重新连接 |

## 能力点

### R1 候选发现

- Given 用户完成 Google OAuth
- When 回调读取授权资源
- Then 保存全部可访问 YouTube 频道和 Google Ads Customer ID
- And Token 只以密文保存，连接接口不返回 Token

### R2 单组合自动完成

- Given 只有一个 YouTube 频道和一个 Google Ads Customer ID
- When OAuth 回调成功
- Then 自动保存所选频道和账户并进入 `connected`
- And 不展示额外选择页

### R3 多组合一次选择

- Given 存在多个频道或广告账户
- When OAuth 回调成功
- Then 连接进入 `pending_selection`
- And 页面只展示候选频道和候选广告账户
- And 用户提交的候选必须来自本次授权结果
- And 保存成功后进入 `connected`

### R4 缺失广告账户

- Given 用户有 YouTube 频道但没有可访问 Google Ads 账户
- When OAuth 回调成功
- Then 连接进入 `needs_ads_account`
- And 页面提供打开 Google Ads 和重新检查两个恢复动作
- And 重新检查使用已保存 Token 只读刷新，不再次弹出 Google 授权
- And 不要求用户手动填写 Customer ID

### R5 授权上下文恢复

- Given 用户从某个 YouTube 投放草稿开始连接
- When OAuth 完成或失败
- Then 返回同一投放页和原查询参数
- And 失败不得覆盖上一次可用连接

### R6 选中账户用于构建

- Given 连接已进入 `connected`
- When 上传视频或创建暂停广告
- Then 使用用户选中的 Customer ID
- And 不自动退回第一个可访问账户

## 安全与边界

- OAuth `state` 绑定用户、工作区、返回路径和 10 分钟有效期。
- 只读连接检查不会触发 Google 授权。
- 断开或重新授权不影响已有投放草稿。
- 当前不要求用户填写 Channel ID 或 Customer ID。
- Google OAuth 应用处于测试模式时，仅 Test users 能完成授权。
