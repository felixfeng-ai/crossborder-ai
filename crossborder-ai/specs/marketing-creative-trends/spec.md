# Facebook 公共内容创意趋势

## 目标

在营销活动内使用 JustOneAPI 读取 Facebook 公开帖子、视频和评论，
基于真实公开互动提炼可执行的创意模式，并把分析结果保存为活动快照。
该快照只能作为创意方向证据，不能把公开互动等同于广告曝光、转化率或收入。

## 能力一：公开内容采集

### Requirement

系统通过 JustOneAPI Facebook Post Search 和 Post Comments 接口读取指定关键词的
公开内容，并严格归一化帖子、视频、作者、互动和评论字段。

### Scenario: 按时间窗口搜索

- Given 当前营销活动绑定了商品和目标市场
- When 用户要求分析 Facebook 近期热门创意
- Then 系统使用商品标题或用户输入关键词搜索公开帖子
- Then 系统把默认 14 天时间窗口写入搜索参数
- And 接口返回范围外帖子时在本地按发布时间再次过滤

### Scenario: 公开互动归一化

- Given JustOneAPI 返回反应、评论、转发和视频附件
- When 系统生成分析样本
- Then 每个帖子保存原始公开互动字段
- And 计算可解释的 `engagement_score`
- And 缺失指标保持为空，不用 0 或模型猜测替代

### Scenario: 评论补证

- Given 搜索结果中存在互动较高的帖子
- When 系统读取评论
- Then 只对互动最高的少量帖子读取评论
- And 单帖评论数量受上限约束
- And 评论接口失败不会把其他评论伪造为成功

## 能力二：创意趋势提炼

### Requirement

系统只根据采集到的公开内容生成确定性创意趋势，说明证据、样本量和局限。

### Scenario: 内容格式表现

- Given 样本包含视频、图片和纯文本帖子
- When 系统分析创意格式
- Then 计算各格式样本数和互动中位数
- And 样本不足的格式标记为数据不足

### Scenario: 钩子与互动信号

- Given 帖子标题、正文和评论已归一化
- When 系统提炼趋势
- Then 返回高频表达、问题型钩子和评论关注点
- And 每个结论列出支持它的帖子数量或来源

### Scenario: 无数据

- Given 时间窗口内没有公开帖子
- When 系统执行分析
- Then 返回 `insufficient_data`
- And 不生成热门格式、胜出钩子或推荐视频结构

## 能力三：活动快照与 Agent

### Requirement

每次分析保存为当前营销活动的只读快照，营销 Agent 和活动页面可以回查。

### Scenario: 保存快照

- Given 当前用户拥有营销活动
- When 创意趋势分析成功
- Then 保存关键词、时间窗口、查询参数、原始样本、趋势结论和数据质量
- And 其他用户不能读取该快照

### Scenario: Agent 调用

- Given 营销 Agent 已选择活动
- When 用户要求分析 Facebook 爆款创意或热门视频
- Then Agent 调用 `analyze_facebook_creative_trends`
- And 返回快照 ID、趋势摘要、证据帖和活动链接

### Scenario: 下接营销生产

- Given 已生成创意趋势快照
- When 用户继续生成营销视频方案或广告文案
- Then Agent 可以使用快照中的推荐钩子、形式、结构、评论关注点和限制
- And 不得把公开互动描述成用户账户的真实投放转化

## 验收标准

- JustOneAPI Token 缺失时返回明确未配置错误，不发起请求。
- 鉴权、限流、额度、余额和采集失败有可区分的中文错误。
- 日期窗口、帖子数量、评论帖子数和单帖评论数均有上限。
- 趋势结论可由持久化样本复算。
- API 对营销活动、工作区和用户做严格隔离。
- Web/移动端 390px 下趋势卡不溢出，来源帖可点击查看。
- 新逻辑层测试覆盖率不低于 80%。
