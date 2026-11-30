# YouTube 投放与 Google Ads 内部测试申请清单

> 适用对象：VeyaShip 个人开发者、单账号内部测试、准备验证 YouTube 视频上传与
> Google Ads 广告结构创建。
>
> 最后核对：2026-11-30。
>
> 本文只覆盖 YouTube OAuth、视频上传、频道读取、Analytics 读取和 Google Ads API
> 内部测试。Meta 广告申请请参见
> [`meta-youtube-ads-permissions.md`](./meta-youtube-ads-permissions.md)。

## 1. 先看结论

当前内部测试需要分成四条独立链路，不能把“创建了 OAuth Client”当成投放链路已经打通：

| 能力 | 必需条件 | 内部测试结果 |
| --- | --- | --- |
| 上传视频到自己的 YouTube 频道 | Google Cloud Project、YouTube Data API v3、OAuth Web Client、`youtube.upload` | 可以上传 `private` 或 `unlisted` 测试视频 |
| 读取自己的频道和视频信息 | YouTube Data API v3、`youtube.readonly` | 可以读取授权频道的数据 |
| 读取频道 Analytics | YouTube Analytics API、`yt-analytics.readonly` | 可以读取授权频道可用的 Analytics 数据 |
| 创建 YouTube 广告测试结构 | Google Ads API、Test access、测试经理账户、测试客户账户、`adwords` | 可以验证预算、Campaign、Ad Group、素材和广告结构；测试账户不产生曝光和花费 |
| 在真实广告账户创建广告 | Google Ads 真实账户、OAuth、Explorer / Basic / Standard access、付款和广告主验证 | 不属于当前第一步，必须另做真实发布确认 |
| 回收真实广告效果 | Google Ads API Reporting、真实账户和有效授权 | 测试账户没有曝光、点击、花费和转化数据，不能代替真实效果回收 |

### 2026 年必须注意的变化

- Google Ads API Developer Token 已于 **2026-09-09** 停用。
- 新接入不再需要先去 Google Ads API Center 申请 Developer Token，也不再把经理账户
  作为申请 API 的前置条件。
- API access level 现在绑定 Google Cloud Project。启用 Google Ads API 后，项目自动获得
  **Test access**，每天可用于测试账户 15,000 次操作。
- 如要让 Google Cloud Project 操作真实广告账户，需要在 Google Cloud 的
  **Google Ads API Overview** 页面申请 **Explorer access**。通常自动审核，每天最多
  2,880 次真实账户操作。
- Basic / Standard access 仍适用于更高额度或受限功能，并需要完成项目 Brand
  verification。
- 旧代码里的 `GOOGLE_ADS_DEVELOPER_TOKEN` 现在是遗留配置。继续传旧值可能被忽略，
  但不能把它当成新申请项。后续实现应删除该前置检查。

官方说明：

- [Developer Token 停用与 Cloud Project 管理](https://developers.google.com/google-ads/api/docs/api-policy/developer-token)
- [Google Ads API Access Levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels)

## 2. 需要注册或准备的账号

| 项目 | 是否必需 | 用途 | 入口 |
| --- | --- | --- | --- |
| Google 账号 | 必需 | 登录 Cloud、YouTube 和 Google Ads | <https://accounts.google.com/signup> |
| YouTube 频道 | 必需 | 接收上传视频并作为广告视频来源 | <https://studio.youtube.com> |
| Google Cloud Project | 必需 | 管理 OAuth、API 和 Google Ads API access | <https://console.cloud.google.com/projectcreate> |
| Google Ads 测试经理账户 | 必需 | 创建隔离的测试客户账户 | <https://ads.google.com/nav/selectaccount?sf=mt:> |
| Google Ads 测试客户账户 | 必需 | 接收测试 Campaign、Ad Group 和 Ad | 从测试经理账户内创建 |
| Google Ads 真实账户 | 暂不需要 | 验证真实投放、付款、曝光和效果回收 | <https://ads.google.com/home/> |
| Google Ads 正式经理账户 | 暂不需要 | 代运营或管理多个真实广告账户 | <https://ads.google.com/home/tools/manager-accounts/> |

建议测试经理账户使用一个**没有绑定现有生产经理账户的 Google 账号**。Google Ads
测试账户和生产账户不能处于同一个账户层级，也不能相互操作。

## 3. Google Cloud 申请步骤

以下步骤按顺序完成。

### 3.1 创建或选择项目

- [ ] 创建项目 `VeyaShip Ads`，或使用现有项目。
- [ ] 记录 Project ID。
- [ ] 同一项目只能关联一套 Google Ads API access，不要在不同项目之间混用 OAuth。

入口：

- [创建 Google Cloud Project](https://console.cloud.google.com/projectcreate)
- [Google Cloud 项目选择页](https://console.cloud.google.com/projectcreate)

### 3.2 启用 API

- [ ] 启用 YouTube Data API v3。
- [ ] 启用 YouTube Analytics API。
- [ ] 启用 Google Ads API。

入口：

- [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
- [YouTube Analytics API](https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com)
- [Google Ads API](https://console.cloud.google.com/apis/library/googleads.googleapis.com)

Google Ads API 启用后，进入下面的 Overview 页面确认当前 access level：

- [Google Ads API Overview](https://console.cloud.google.com/apis/api/googleads.googleapis.com)

内部测试阶段应显示 **Test**。Test access 只能操作 Google Ads 测试账户。

### 3.3 配置 OAuth 品牌和受众

- [ ] 应用名称使用 `VeyaShip Ads`，不要使用 `YouTube`、`Google` 开头或组合名称。
- [ ] 用户支持邮箱填写可长期接收邮件的地址。
- [ ] 用户类型按实际测试范围选择：
  - 只允许创建者自己的 Google 账号使用：Personal。
  - 允许最多 100 个测试账号使用：External + Testing。
- [ ] External + Testing 添加自己的 Google 账号为 Test user。
- [ ] 如后续需要给多个外部用户长期使用，再准备发布到 In production 并完成验证。

入口：

- [Google Auth Platform Overview](https://console.cloud.google.com/auth/overview)
- [Audience / 测试用户](https://console.cloud.google.com/auth/audience)
- [Data Access / OAuth Scope](https://console.cloud.google.com/auth/scopes)
- [Google Cloud OAuth Client 列表](https://console.cloud.google.com/auth/clients)
- [旧版 Credentials 页面](https://console.cloud.google.com/apis/credentials)

### 3.4 选择测试用户模式

现有项目如果已经是 **External + Testing**，可以继续用于单人或少量账号测试，但要接受
以下限制：

- 最多 100 个 Test users。
- 测试用户的授权和 refresh token 会在授权后 **7 天过期**。
- 到期后需要重新授权，这不是 VeyaShip Token 加密或刷新逻辑本身报错。
- 不适合依赖“一次授权后长期无人值守运行”的生产环境。

如果只使用创建者自己的一个 Google 账号，可以新建 Personal mode 项目：

- 不需要公开 OAuth 验证。
- 不受 7 天测试 Token 过期影响。
- 只能创建者本人授权。
- Personal 是一次性选择，创建后不能切换成 External，也不能把现有 External 项目改为
  Personal。

官方说明：

- [Manage App Audience](https://support.google.com/cloud/answer/15549945)
- [Get started with the Google Auth Platform](https://support.google.com/cloud/answer/15544987)

### 3.5 创建 Web OAuth Client

- [ ] Client type 选择 **Web application**。
- [ ] JavaScript authorized origins 留空，当前由服务端完成 OAuth 回调。
- [ ] 不要勾选“将客户端用于 AI 赋能的智能体”，VeyaShip 使用标准 Web OAuth。
- [ ] 添加准确的 Authorized redirect URI。
- [ ] 保存 Client ID 和 Client Secret。
- [ ] Client Secret 只能进入服务端密钥管理或本地 `.env`，不能进入前端、日志、Git 或
      Agent 上下文。

建议回调地址：

```text
https://veyaship.com/api/v1/ad-launches/youtube/callback
http://127.0.0.1:8001/api/v1/ad-launches/youtube/callback
http://localhost:8001/api/v1/ad-launches/youtube/callback
```

注意：

- 回调地址必须与后端实际路由完全一致，包括协议、域名、端口和路径。
- 当前仓库尚未实现 `/api/v1/ad-launches/youtube/callback`，所以现在点击授权会返回 404；
  这不代表 OAuth Client 配错。
- 如果 Client Secret 已经出现在公开截图、聊天记录或其他可能外泄的位置，正式环境使用前应
  在 Google Cloud 重置密钥或重新创建 Client。

### 3.6 添加 OAuth Scope

在 Data Access 中添加以下最小 Scope：

| Scope | 用途 | 是否第一阶段必需 |
| --- | --- | --- |
| `https://www.googleapis.com/auth/youtube.upload` | 上传视频到授权用户频道 | 必需 |
| `https://www.googleapis.com/auth/youtube.readonly` | 读取授权频道和视频信息 | 必需 |
| `https://www.googleapis.com/auth/yt-analytics.readonly` | 读取授权频道 Analytics | 需要效果分析时必需 |
| `https://www.googleapis.com/auth/adwords` | 调用 Google Ads API | 广告测试必需 |

不要为了省事申请 `https://www.googleapis.com/auth/youtube` 或
`https://www.googleapis.com/auth/youtube.force-ssl`。当前需求不需要删除视频、管理评论或
执行其他完整账号写操作。

官方 Scope 说明：

- [YouTube Data API Authorization](https://developers.google.com/youtube/data/guides/authentication)
- [Google OAuth 2.0 Scopes](https://developers.google.com/identity/protocols/oauth2/scopes)

## 4. YouTube 频道准备

- [ ] 创建或选择自己的测试 YouTube 频道。
- [ ] 确认当前登录账号拥有该频道的上传权限。
- [ ] 完成频道必要的基础验证；未验证频道可能受到视频时长或上传能力限制。
- [ ] 准备一个短测试视频。
- [ ] 第一阶段上传权限使用 `private` 或 `unlisted`，不要默认公开。
- [ ] 记录 Channel ID。
- [ ] 上传成功后记录 Video ID。

入口：

- [YouTube Studio](https://studio.youtube.com)
- [YouTube Channel Advanced Settings](https://studio.youtube.com/channel/UC/settings)

官方说明：

- [YouTube Upload Video Guide](https://developers.google.com/youtube/data/guides/uploading_a_video)
- [Videos.insert API](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert)
- [YouTube Analytics API](https://developers.google.com/youtube/analytics)

## 5. Google Ads 内部测试账户

内部测试不需要先申请 Developer Token，也不需要先创建生产经理账户。按照当前流程创建
隔离的免费测试层级：

### 5.1 创建测试经理账户

- [ ] 使用不绑定生产 Google Ads 经理账户的 Google 账号。
- [ ] 打开测试经理账户创建入口。
- [ ] 新建 Google Ads 账户。
- [ ] 填写账户名称、主要用途、国家、时区和币种。
- [ ] 确认页面右上角出现 `Test account` 标记。
- [ ] 点击提交并进入测试经理账户。

入口：

- [创建测试经理账户](https://ads.google.com/nav/selectaccount?sf=mt:)
- [Google Ads 官方测试账户说明](https://developers.google.com/google-ads/api/docs/best-practices/test-accounts)

### 5.2 创建测试客户账户

- [ ] 在测试经理账户中进入 Accounts。
- [ ] 点击创建新账户。
- [ ] 创建测试客户账户。
- [ ] 在测试客户账户内创建至少一个简单 Campaign，方便后续查询返回样例结构。
- [ ] 记录测试客户账户的 10 位 Customer ID，不带连字符。
- [ ] 记录测试经理账户的 10 位 Customer ID。
- [ ] 确认当前 Google 账号对测试经理账户和测试客户账户都有访问权限。

### 5.3 关联 YouTube 频道

投放 YouTube 视频前，还需要把频道与 Google Ads 账户建立关联：

- [ ] 当前 Google Ads 账户具备 Administrative access。
- [ ] 在 YouTube Studio 或 Google Ads Data Manager 中发起频道关联。
- [ ] 频道所有者和广告账户双方确认关联。
- [ ] 记录关联结果。

入口：

- [Google Ads 与 YouTube 频道关联说明](https://support.google.com/google-ads/answer/3063482)
- [YouTube Studio Channel Advanced Settings](https://studio.youtube.com/channel/UC/settings)

### 5.4 测试账户的限制

- 测试账户没有真实付款，不产生曝光、点击、花费或转化。
- 测试账户不能和生产账户相互操作。
- 测试账户不能用于证明真实投放成功。
- 测试账户连续一年无 API 活动或登录，可能被 Google 自动删除。
- 一个测试经理层级最多创建 50 个测试账户。

因此，内部测试只能证明：

- OAuth 和 API 鉴权可用。
- 请求结构合法。
- Campaign、Budget、Ad Group 和素材创建流程可执行。
- 平台的测试/真实模式隔离正确。

不能证明：

- 广告可以真实出量。
- 预算可以真实消耗。
- 转化率、ROAS 或归因数据正确。

## 6. 第一阶段建议填写的配置

不要记录任何具体密钥值到仓库，只记录以下字段是否已经具备：

| 配置项 | 来源 | 当前要求 |
| --- | --- | --- |
| `GOOGLE_OAUTH_CLIENT_ID` | Google OAuth Web Client | 必填，可公开但只放服务端配置 |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Google OAuth Web Client | 必填，只放服务端密钥管理 |
| `GOOGLE_OAUTH_REDIRECT_URI` | VeyaShip 后端回调 | 与 Google Console 完全一致 |
| `GOOGLE_CLOUD_PROJECT_ID` | Google Cloud | 记录用于排查 access level |
| `GOOGLE_ADS_CUSTOMER_ID` | 测试客户账户 | 10 位数字 |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | 测试经理账户 | 10 位数字，可选但测试层级需要 |
| `YOUTUBE_CHANNEL_ID` | YouTube 频道 | 用于上传和广告关联校验 |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | 旧 API Center | 不再申请；当前代码应逐步移除 |
| `AD_LAUNCH_LIVE_PUBLISH_ENABLED` | VeyaShip | 内部测试保持 `false` |

当前仓库仍保留 `GOOGLE_ADS_DEVELOPER_TOKEN` 配置字段和历史检查逻辑。该字段可以暂时存在，
但不能继续阻止新的 Google Ads API 接入。后续技术实现应改为检查：

- Google OAuth 凭据是否存在。
- Google Ads API 是否已启用。
- Cloud Project 是否具备 Test 或 Explorer access。
- 用户是否完成 OAuth 授权。
- 目标 Customer ID 是否可访问。

## 7. 当前代码链路缺口

即使 Google Cloud 和 Google Ads 申请全部完成，VeyaShip 仍需补齐以下代码：

- [ ] 实现 `/api/v1/ad-launches/youtube/callback` OAuth 回调。
- [ ] 实现 authorization code 换 access token 和 refresh token。
- [ ] 加密保存 refresh token，并实现自动刷新。
- [ ] 实现 OAuth Token 撤销和重新授权。
- [ ] 实现 YouTube `videos.insert` 上传 Adapter。
- [ ] 保存 YouTube Channel ID 和 Video ID。
- [ ] 实现 Google Ads REST / gRPC Adapter。
- [ ] 实现测试 Google Ads 账户连接检查。
- [ ] 实现 Campaign Budget、Demand Gen Campaign、Ad Group 和视频广告创建。
- [ ] 实现 `validate_only` 预览，避免用户确认前创建资源。
- [ ] 实现测试账户与真实账户硬隔离。
- [ ] 实现 Google Ads Reporting 和 YouTube Analytics 效果回收。
- [ ] 在 UI 中明确区分“测试结构已创建”和“真实广告已发布”。

需求上推荐使用 **Demand Gen Campaign** 承载 YouTube 视频投放，因为 Google 官方当前将
Demand Gen 作为可通过 Google Ads API 创建和管理视频广告的主路径之一。

官方实现资料：

- [Google Ads API 创建 Demand Gen Campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)
- [Google Ads API Video Campaigns](https://developers.google.com/google-ads/api/docs/video/overview)
- [Google Ads API 上传视频素材](https://developers.google.com/google-ads/api/docs/assets/upload-videos)

## 8. 生产化前再申请的权限和条件

以下不是当前内部测试的阻塞项，但不能遗漏：

- [ ] 将 OAuth 应用从 Testing 发布到 In production。
- [ ] 完成 OAuth Branding 和敏感/受限 Scope 验证。
- [ ] 准备公开可访问的隐私政策、服务条款和用户数据删除说明。
- [ ] 实现用户撤销授权、删除本地 Token 和删除同步数据。
- [ ] 遵守 Google API Services User Data Policy。
- [ ] 遵守 YouTube API Services Terms 和 Developer Policies。
- [ ] 遵守 Google Ads API Policies。
- [ ] 如申请 Basic / Standard access，完成 Cloud Project Brand verification。
- [ ] 使用真实用户的 Google Ads Customer ID，并确保用户拥有对应账户权限。
- [ ] 广告付款、广告主身份验证和账单由真实广告账户主体完成，平台不代持广告费。
- [ ] 在发布前确认 YouTube 频道、Google Ads 账户和广告素材的权限矩阵。
- [ ] 评估 YouTube Data API、Analytics API 和 Google Ads API 配额。

生产化官方资料：

- [Google OAuth App Verification](https://support.google.com/cloud/answer/13461325)
- [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)
- [YouTube API Services Terms](https://developers.google.com/youtube/terms/api-services-terms-of-service)
- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies/)
- [Google Ads API Policies](https://developers.google.com/google-ads/api/docs/policies)
## 9. 推荐执行顺序

### 第一阶段：个人内部测试

1. 保留已创建的 Web OAuth Client；如 Client Secret 已外泄，先重置。
2. 确认 YouTube Data API v3、YouTube Analytics API 和 Google Ads API 已启用。
3. 在 Data Access 添加四个最小 Scope。
4. 在 Audience 添加自己的 Google 账号为测试用户。
5. 在 Google Ads API Overview 确认项目是 Test access。
6. 创建测试经理账户和测试客户账户。
7. 创建测试 Campaign，记录 Customer ID 和 Login Customer ID。
8. 关联测试 YouTube 频道。
9. 把 OAuth Client ID、Secret、回调地址和测试账户信息配置到服务端。
10. 实现 OAuth 回调、Token 保存、YouTube 上传和测试广告 Adapter。
11. 上传一个 `unlisted` 视频并创建测试广告结构。
12. 验证测试账户没有真实花费，UI 不显示“已真实投放”。

### 第二阶段：真实账户灰度

1. 在 Google Cloud 的 Google Ads API Overview 申请 Explorer access。
2. 绑定一个由测试用户自己拥有的真实 Google Ads 账户。
3. 先使用 `validate_only` 和暂停状态验证完整结构。
4. 二次确认预算、受众、排期和付款账户。
5. 小预算测试真实投放。
6. 回收 impressions、clicks、cost、conversions 和渠道归因数据。

### 第三阶段：对外生产发布

1. 完成 OAuth 应用发布和 Google 验证。
2. 完成法律协议、数据删除和用户撤销授权流程。
3. 完成配额、告警、重试和审计。
4. 根据真实客户量决定是否申请 Basic / Standard access。
5. 再允许平台为外部用户创建真实广告。

## 10. 当前完成状态表

根据当前对话中已看到的配置，可先按下面记录：

| 项目 | 状态 |
| --- | --- |
| Google Cloud Project | 已创建 `VeyaShip Ads` |
| Web OAuth Client | 已创建 |
| Client Secret | 已生成；如截图已外泄，生产前需要重置 |
| YouTube Data API v3 | 待确认 |
| YouTube Analytics API | 待确认 |
| Google Ads API | 待确认 |
| OAuth Scopes | 待确认 |
| Test users | 待确认 |
| Google Ads Test access | 待确认 |
| Google Ads 测试经理账户 | 待创建 |
| Google Ads 测试客户账户 | 待创建 |
| YouTube 频道关联 | 待创建/待确认 |
| OAuth callback | 代码待实现 |
| YouTube 视频上传 | 代码待实现 |
| Google Ads 测试广告结构 | 代码待实现 |
| 真实广告发布 | 未开放 |

## 11. 官方链接汇总

### Google Cloud 与 OAuth

- [Google Cloud Console](https://console.cloud.google.com/)
- [创建 Google Cloud Project](https://console.cloud.google.com/projectcreate)
- [Google Auth Platform Overview](https://console.cloud.google.com/auth/overview)
- [OAuth Audience](https://console.cloud.google.com/auth/audience)
- [OAuth Data Access](https://console.cloud.google.com/auth/scopes)
- [OAuth Clients](https://console.cloud.google.com/auth/clients)
- [OAuth Credentials](https://console.cloud.google.com/apis/credentials)
- [Manage App Audience](https://support.google.com/cloud/answer/15549945)
- [Google Auth Platform 入门](https://support.google.com/cloud/answer/15544987)
- [OAuth App Verification](https://support.google.com/cloud/answer/13461325)

### YouTube

- [YouTube Studio](https://studio.youtube.com)
- [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
- [YouTube Analytics API](https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com)
- [YouTube Data API Authorization](https://developers.google.com/youtube/data/guides/authentication)
- [YouTube Upload Video Guide](https://developers.google.com/youtube/data/guides/uploading_a_video)
- [YouTube Analytics API](https://developers.google.com/youtube/analytics)
- [Google Ads 与 YouTube 频道关联](https://support.google.com/google-ads/answer/3063482)

### Google Ads API

- [Google Ads API](https://console.cloud.google.com/apis/library/googleads.googleapis.com)
- [Google Ads API Overview](https://console.cloud.google.com/apis/api/googleads.googleapis.com)
- [创建测试经理账户](https://ads.google.com/nav/selectaccount?sf=mt:)
- [Google Ads Test Accounts](https://developers.google.com/google-ads/api/docs/best-practices/test-accounts)
- [Google Ads API Access Levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels)
- [Developer Token 停用说明](https://developers.google.com/google-ads/api/docs/api-policy/developer-token)
- [Demand Gen Campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)
- [Video Campaigns](https://developers.google.com/google-ads/api/docs/video/overview)
- [Upload Video Assets](https://developers.google.com/google-ads/api/docs/assets/upload-videos)

### 协议与政策

- [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)
- [YouTube API Services Terms](https://developers.google.com/youtube/terms/api-services-terms-of-service)
- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies/)
- [Google Ads API Policies](https://developers.google.com/google-ads/api/docs/policies)
