# App 主对话语音输入第二阶段规格：流式转写

## 目标

在不破坏第一阶段“转写草稿确认后发送”和批处理兜底的前提下，把 App 原生首页
语音输入升级为边说边出字的流式体验：

- 原生端使用 `expo-audio` 的 `AudioStream` 采集 PCM16 单声道 16kHz 音频；
- 服务端通过移动 BFF WebSocket 连接流式 ASR Provider，推送临时文本；
- 松手后尽快返回最终文本和 `AudioAsset` 标识；
- 票据、连接、Provider 或定稿失败时自动回退第一阶段
  `/audio/transcriptions` 批处理流程；
- 最终仍展示可编辑草稿，用户确认后才创建 Agent Turn。

## 非目标

- 不实现 TTS、语音播报、连续语音对话或随时打断；
- 不引入端侧语音识别模型；
- 不改变 Agent Turn 的审计字段和现有批处理协议；
- 不把长期 access token 放入 WebSocket URL。

## R1 临时票据与鉴权

### Scenario: 已登录卖家申请流式票据

- Given 用户是当前工作区的 owner/admin/operator
- When 调用 `POST /api/mobile/v1/workspaces/{workspace_id}/audio/stream-tickets`
- Then 返回 60 秒有效的 `voice_stream` 临时票据、BFF WebSocket 路径、协议版本
  和 PCM 参数
- And 数据库不新增迁移

### Scenario: 未登录、无工作区权限或票据过期

- Given 请求没有有效 access token，或票据 scope/workspace 不匹配/已过期
- When 建立 WebSocket
- Then 服务端拒绝会话，不连接外部 ASR Provider
- And 客户端不重试刷屏，直接走第一阶段批处理兜底

## R2 流式协议

### Scenario: 正常边说边出字

- Given 客户端已建立 WebSocket 并收到 `session.ready`
- When 客户端发送 PCM16 音频帧
- Then 服务端按 revision 推送 `transcript.partial`
- And 相同 revision 或倒退 revision 被客户端丢弃
- And 服务端最多每 250ms 推送一次有变化的临时文本

### Scenario: 松手定稿

- Given 客户端已发送若干音频帧
- When 客户端发送 `{"type":"audio.end"}`
- Then 服务端发送最后一帧音频并等待 Provider 最终结果
- And 将累计 PCM 封装为 WAV 写入私有对象存储，创建 `AudioAsset`
- And 返回 `transcript.final`，包含 `asset_id/transcript/language/duration_ms/
  expires_at/provider/model`

### Scenario: 取消录音

- Given 用户正在流式录音
- When 客户端发送 `audio.cancel` 或断开 WebSocket
- Then 服务端关闭 Provider 连接
- And 不创建 `AudioAsset`，不创建 `AgentTurn`

### Scenario: 音频超过限制或非法帧

- Given 客户端累计发送超过 60 秒 PCM，或发送非法控制帧
- When 服务端检测到超限/非法消息
- Then 返回 `stream.error`，停止 Provider 调用并关闭连接
- And 不把原始 Provider 响应或密钥返回客户端

## R3 批处理兜底

### Scenario: 流式能力未配置或 Provider 不可用

- Given 流式 Provider 未配置、连接失败或流式错误允许回退
- When 客户端本地已生成 WAV 录音
- Then 客户端自动调用第一阶段 `audio/transcriptions`
- And 最终草稿、编辑发送和审计行为与第一阶段完全一致

### Scenario: 无声/格式错误/超长

- Given 服务端返回 `NO_SPEECH`、`AUDIO_INVALID` 或 `AUDIO_TOO_LARGE`
- When 客户端处理终态错误
- Then 不重复上传同一段音频，不触发批处理兜底
- And 向用户展示与第一阶段一致的错误提示

## R4 原生与 Web 适配

### Scenario: 原生 App

- Given 运行在 iOS/Android 且 `expo-audio` AudioStream 可用
- When 开始流式录音
- Then 实时发送 PCM16 帧，同时写入本地 WAV 作为兜底
- And App 进入后台、切工作区、取消或达到 60 秒时停止音频流并清理资源

### Scenario: Web 预览

- Given 浏览器支持 `AudioContext` 和麦克风采集
- When 开始录音
- Then 浏览器输出同样格式 PCM16 帧，便于真实页面验收
- And 浏览器不支持时自动回退第一阶段批处理

## R5 兼容与回归

- 旧客户端不调用流式票据/WebSocket，继续使用第一阶段上传协议。
- 现有 `AudioAsset`、`AgentTurnInput.text_content`、`AgentTurnInput.transcript`
  和 `/audio/transcriptions` 行为不变。
- 逻辑层新增模块覆盖率不低于 80%。
