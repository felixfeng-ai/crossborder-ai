# 营销效果回流素材生成 P1-5 规格

## 目标

复用营销利润事实和决策建议表，按周评估活动创意表现，输出“继续、重做、下一轮测试”
建议；接受建议只创建素材工作项，不自动生成图片、视频或扣积分。

## 能力一：按周聚合与建议

**Scenario：有完整利润事实**

- Given 创意 A 贡献利润为正且 ROI 达到门槛
- And 创意 B 贡献利润为负
- When 生成周素材复盘
- Then A 生成 `creative_continue` 建议
- And B 生成 `creative_rework` 建议
- And 数据不完整的创意生成 `creative_next_test` 建议

**Scenario：同一周期重复执行**

- Given 同一工作区、同一周期已经生成过建议
- When 再次执行复盘
- Then 使用稳定 `dedupe_key` 更新待处理建议，不产生重复记录
- And 已接受建议不被覆盖

## 能力二：接受建议进入下一轮素材

**Scenario：用户接受素材复盘建议**

- Given 当前工作区存在待处理建议
- When 用户接受建议
- Then 建议状态变为 accepted
- And 创建一条下一轮素材工作项
- And 不自动调用媒体 Provider、不扣积分

## 能力三：每周自动复盘

**Scenario：周调度**

- Given 周期到达周一复盘时间
- When 调度器运行
- Then 对 Standard/Professional 工作区生成上一周素材复盘
- And 单个工作区失败不影响其他工作区

## 非目标

- 不修改订单利润公式，不伪造缺失成本或归因数据。
- 不自动发布广告或生成付费素材。
