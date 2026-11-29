# Meta 与 YouTube 广告权限申请清单

## Meta

### 需要申请

- Meta Business 账户完成业务验证。
- Meta 开发者应用完成 App Review。
- Marketing API 获得正式访问级别。
- OAuth 权限：`ads_management`、`ads_read`、`business_management`。
- 选择公共主页所需：`pages_show_list`、`pages_read_engagement`。
- 如广告账户绑定 Instagram：补充 `instagram_basic` 权限。
- 隐私政策、服务条款、数据删除说明和可用于审核的完整操作录屏。

### 当前产品需要用户选择

- Business Portfolio
- Ad Account
- Facebook Page
- Instagram Account
- Pixel / Dataset

### 应用环境变量

```dotenv
META_AD_APP_ID=
META_AD_APP_SECRET=
META_AD_REDIRECT_URI=
META_AD_API_VERSION=
```

## YouTube

YouTube 广告需要同时配置 YouTube 与 Google Ads，不是只有 YouTube Data API。

### YouTube 视频上传

- Google Cloud 项目。
- 启用 YouTube Data API v3。
- Web OAuth Client。
- OAuth scopes：
  - `https://www.googleapis.com/auth/youtube.upload`
  - `https://www.googleapis.com/auth/youtube.readonly`
  - `https://www.googleapis.com/auth/yt-analytics.readonly`
- OAuth consent screen 发布并完成必要验证。
- 确认 YouTube API 配额与 API Services 审核状态。

### YouTube 广告

- 启用 Google Ads API。
- 申请 Google Ads API Developer Token。
- 从 Test Access 验证代码，再申请 Basic / Standard Access 用于真实客户账户。
- OAuth scope：`https://www.googleapis.com/auth/adwords`。
- 用户自己的 Google Ads 客户 ID 需要授权给平台 OAuth 用户；通过经理账户接入时需要正确的登录客户 ID。
- Google Ads API 合规审核、隐私政策和平台说明。

### 当前产品需要用户选择

- Google Ads Customer ID
- 经理账户 Login Customer ID，可选
- YouTube Channel
- 广告目标、国家、语言、年龄、预算和排期

### 应用环境变量

```dotenv
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=
GOOGLE_OAUTH_REDIRECT_URI=
GOOGLE_ADS_DEVELOPER_TOKEN=
GOOGLE_ADS_LOGIN_CUSTOMER_ID=
AD_LAUNCH_LIVE_PUBLISH_ENABLED=false
```

## 安全要求

- 平台只使用用户自己的广告账户和付款方式，不代持广告费。
- OAuth Token 必须加密保存，不能进入日志、Agent 上下文或前端响应。
- 广告创建必须二次确认预算、受众、排期和目标。
- 测试账户只能验证接口结构，不能当成真实发布成功的证据。
