# YouTube 广告真实链路规格

## 目标

把现有投放草稿从“只保存参数”升级为可验证的 YouTube 广告链路，同时保持
真实投放默认关闭。第一阶段只允许 `validate_only` 或创建暂停状态的 Demand Gen
广告草稿，不允许把广告状态改为 `ENABLED`。

## 能力点

### 1. Google OAuth 授权与 callback

- Given 已登录用户点击连接 YouTube
- When 请求 `GET /api/v1/ad-launches/youtube/authorize`
- Then 返回 Google OAuth URL，包含
  `youtube.upload`、`youtube.readonly`、`yt-analytics.readonly`、`adwords`
  Scope，并携带 10 分钟有效的签名 state

- Given Google 回调 `GET /api/v1/ad-launches/youtube/callback`
- When state、code 有效
- Then 服务端换取 Token、读取授权 YouTube 频道、加密保存连接，并重定向前端

### 2. Token 加密、刷新与撤销

- Token 只以 `enc:` 密文保存在 `platform_connections.credentials`
- 连接查询和 API 响应永不返回 access token 或 refresh token
- access token 临近过期时自动使用 refresh token 刷新
- refresh token 失效时连接状态标记为 `needs_reconnect`
- 用户断开连接时调用 Google revoke，并把连接标记为 `revoked`

### 3. YouTube `videos.insert` 上传

- Given 用户已连接 YouTube 且拥有 `brief_ready` 以外的已完成营销视频
- When 请求上传接口
- Then 使用 resumable upload 调用 YouTube Data API `videos.insert`
- 默认隐私为 `unlisted`
- 上传结果写回投放草稿的 YouTube video ID 和视频 URL
- 只允许当前用户、当前工作区的视频项目和投放草稿

### 4. Google Ads `validate_only` 与暂停草稿

- 请求模式只允许 `validate` 或 `paused`
- `validate` 设置 `validateOnly=true`，不创建资源
- `paused` 原子创建 Campaign Budget、Demand Gen Campaign、Ad Group、
  YouTube/Logo Asset 和 Demand Gen Video Ad
- 用户确认的目标市场会转换为 Google Ads 正向地域定向，广告语言会转换为
  正向语言定向；不支持的国家或语言在调用 Google Ads 前返回可读错误
- Campaign 状态固定为 `PAUSED`
- 响应回写 Campaign、Ad Group、Ad 和 YouTube Video ID

### 5. 测试/真实硬隔离

- 不存在 `live` 或 `enabled` 模式
- 任何用户输入都不能覆盖 Campaign 的 `PAUSED` 状态
- 同一草稿已完成 `paused_ready` 后再次请求 `paused` 时返回原 Campaign ID，
  不重复创建第二套广告结构
- `AD_LAUNCH_LIVE_PUBLISH_ENABLED` 不参与此阶段创建启用广告
- 所有外部请求失败返回可读错误，包括 Google Ads 字段路径和错误码，
  不把远端原始 Token 写入响应或日志

## 数据

- 复用 `platform_connections`，平台标识为 `youtube_ads`
- `external_account_id` 保存 YouTube Channel ID
- `credentials` 保存加密 Token JSON
- `metadata_json` 保存频道名称、Scope、Token 过期时间和可访问 Customer ID
- 复用 `ad_launch_drafts` 回写外部资源 ID、状态和错误

## 验收

- OAuth URL、callback、连接状态和断开接口可用
- Token 密文存储且可自动刷新
- 已完成视频可上传为 `unlisted` YouTube 视频
- `validate` 模式和 `paused` 模式均可用
- 不存在启用广告的代码路径
