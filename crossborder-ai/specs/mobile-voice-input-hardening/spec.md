# App 主对话语音输入生产加固规格

## 目标

在保留“豆包录音文件极速版优先、阿里云 Qwen3-ASR-Flash 备用”的批处理
架构下，把 App 主对话语音输入从“录完直接提交”升级为可靠、可取消、
可确认、可恢复的生产级交互。

## R1 录音状态与安全清理

### Scenario: 正常按住录音

- Given 用户在首页语音模式且已授予麦克风权限
- When 用户按住说话超过启动阈值
- Then 录音状态进入 `recording`
- And 界面展示计时和取消提示
- And 松手后进入停止与转写状态

### Scenario: 启动过程尚未完成就松手

- Given 用户按下了语音按钮
- And 权限、音频模式或录音器仍在异步准备
- When 用户在准备完成前松手
- Then 取消本次录音启动
- And 准备完成后不得偷偷开始录音
- And 不产生上传请求

### Scenario: 达到最大录音时长

- Given 用户持续按住达到 60 秒
- When 录音器到达上限
- Then 自动停止录音并进入转写
- And 界面不继续显示“正在录音”

### Scenario: 上滑或主动取消

- Given 用户正在录音
- When 用户上滑取消或点击取消
- Then 停止并丢弃录音
- And 不上传音频、不创建 Agent Turn
- And 音频模式恢复为非录音状态

### Scenario: 页面退出或 App 进入后台

- Given 用户正在录音或转写
- When App 进入后台或页面卸载
- Then 取消录音和未完成请求
- And 不遗留后台录音或持续 loading

## R2 转写确认与审计

### Scenario: 转写成功先确认

- Given 用户完成一段有效录音
- When 后端返回转写文本和 `asset_id`
- Then App 展示可编辑的转写稿
- And 不自动创建 Agent Turn
- And 用户可取消、重录或编辑后点击“发送给 Veya”

### Scenario: 用户编辑转写后发送

- Given 转写稿已展示
- When 用户修改文本并确认发送
- Then Agent Turn 的 `text` 使用修改后的文本
- And `audio_asset_id` 仍指向原音频
- And 审计记录同时保存 ASR 原始转写和用户确认文本

### Scenario: Agent 提交失败

- Given 转写成功且用户点击发送
- When 创建 Agent Turn 失败
- Then 保留转写稿和 `audio_asset_id`
- And 展示 Agent 提交错误，不误报为语音识别失败
- And 用户可直接重试发送，无需重新录音或重复转写

## R3 错误分类、超时与重试

### Scenario: 没有检测到人声

- Given ASR 返回静音或无人声
- When 后端响应错误
- Then 返回 `422`、`code=NO_SPEECH`、`retryable=false`
- And 移动端不自动重试
- And 提示用户重新录制

### Scenario: 音频格式无效

- Given 上传内容不是受支持的有效音频
- When 后端校验失败
- Then 返回 `400`、`code=AUDIO_INVALID`、`retryable=false`
- And 移动端不自动重试

### Scenario: Provider 暂时不可用

- Given 豆包和备用 Provider 都出现可恢复故障
- When 后端返回错误
- Then 返回 `503`、`code=ASR_UNAVAILABLE`、`retryable=true`
- And 移动端展示可重试提示
- And 不把原始供应商响应或密钥暴露给客户端

### Scenario: 客户端请求超时或取消

- Given 转写请求仍在进行
- When 达到客户端超时或用户点击取消
- Then 中止请求并清除 loading
- And 不继续等待外部 Provider 响应

### Scenario: 幂等重试

- Given 音频上传遇到网络错误或明确的可重试服务错误
- When 客户端自动重试
- Then 使用同一个幂等键
- And 后端相同幂等键和相同音频哈希只生成一条 `AudioAsset`
- And 不可恢复的业务错误不得重试

## R4 动态业务热词

### Scenario: 注入当前业务上下文

- Given 用户在工作区或营销活动上下文中发起语音
- When 后端调用 ASR
- Then 热词包含静态跨境词、当前工作区店铺名、近期商品名、SKU 和
  当前活动标题
- And 热词数量有上限且去重
- And 不注入客户邮箱、电话、地址等个人敏感信息

## R5 服务端限流与防护

### Scenario: 防止高频调用外部 ASR

- Given 已认证用户连续提交语音
- When 超过每分钟或每日限额
- Then 返回 `429`、`code=RATE_LIMITED`
- And 不继续调用外部 Provider

### Scenario: 限制录音大小和时长

- Given 移动端上传音频
- When 音频超过 60 秒或超过移动语音大小限制
- Then 拒绝请求并返回明确错误
- And 不调用外部 Provider

## R6 平滑兼容

### Scenario: 旧客户端继续使用

- Given 旧版 App 仍发送 `file + duration_ms + Idempotency-Key`
- When 新后端接收请求
- Then 原有响应字段保持兼容
- And 可选活动上下文缺失时仍能完成转写

## 非目标

- 本轮不接入实时流式 ASR、WebSocket 或音频分片协议。
- 本轮不实现语音播报、TTS、连续语音对话或随时打断。
- 本轮不引入端侧语音识别模型。
- 本轮不新增数据库迁移；复用 `AudioAsset` 和 `AgentTurnInput` 的
  `transcript` 与 `text_content` 字段。
