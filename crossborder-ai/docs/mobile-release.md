# VeyaShip App 构建、OTA 与真机验收

## 构建档位

- `development`：本地开发调试，不用于内测分发。
- `ui-preview`：预览数据构建，用于检查界面和离线态，不能用于真实登录。
- `preview`：连接生产 HTTPS API 的 Android 内测安装包。
- `production`：正式发布档位，使用独立 `production` channel。

`app.config.ts` 使用 `runtimeVersion.policy = "appVersion"`。升级原生依赖、权限或配置插件时，必须同时提升 `version`，否则不得直接下发 OTA。

## 发布流程

1. 在 GitHub Actions 手动运行 `Mobile Release`。
2. 普通界面和逻辑修复选择 `update + preview`。
3. 原生依赖、权限、启动图、推送配置变化选择 `build + preview`。
4. 核对 `EXPO_TOKEN`、`EXPO_PUBLIC_API_URL` 和渠道对应关系。
5. 构建完成后在 Expo 控制台确认构建渠道和运行版本。
6. OTA 发布后至少检查一台 Android 和一台 iPhone 的冷启动、登录、通知和恢复。
7. 若新版本异常，在 EAS 控制台回滚到上一份兼容的 Update；原生构建问题必须回退到上一版安装包。

每次 Web 推送不会自动触发 App OTA，移动端发布必须由人工确认。

## Expo Web 手机版发布

用于官网二维码和手机浏览器访问，与原生安装包发布相互独立：

```bash
cd crossborder-ai/mobile
EXPO_PUBLIC_API_URL=https://veyaship.com \
EXPO_PUBLIC_PREVIEW_MODE=0 \
EXPO_PUBLIC_REQUIRE_REMOTE_API=1 \
npx expo export --platform web --output-dir dist-web-production
npx eas-cli@latest deploy --prod --non-interactive --export-dir dist-web-production
```

- 稳定生产地址：`https://veyaship-agent.expo.app`
- 官网 App 下载二维码和“直接下载 APK”主按钮读取 `VITE_MOBILE_APP_DOWNLOAD_URL`，指向 Android 安装包。
- Expo Web 手机版读取 `VITE_MOBILE_APP_WEB_URL`，作为弹层内的次级“打开手机网页版”入口。
- 后端 CORS 必须信任 `https://veyaship-agent.expo.app`，否则手机版网页登录会被预检拦截。
- Android 内测安装包独立保存在官网静态下载地址，不与 Expo Web 地址混用。

## 真机必测清单

- 登录、刷新 Token、退出和切换账号后不残留旧工作区数据。
- 推送授权、Token 注册、退出后设备停用、通知深链登录前暂存和登录后恢复。
- 出海验证列表、详情、证据摘要、预算和“生成最新结论”。
- 投放草稿、待确认 WorkItem、确认启用和紧急暂停。
- 相机、相册、麦克风权限，语音上传失败重试和重复提交。
- iOS Home Indicator / Android 手势区底部安全距离。
- 375 与 390 宽度无横向溢出，主要按钮和底部弹层操作不小于 44px。
- 弱网下先显示离线缓存和同步时间，恢复网络后刷新真实数据。
- 后台切回、进程被杀重启和未完成任务恢复。

## 当前外部验收边界

- EAS 构建需要仓库 Secret `EXPO_TOKEN` 和账号 `felix-ai` 权限。
- Android APK 可在 Windows 环境通过 EAS 云端构建完成。
- iOS 真机或模拟器签名需要 Apple Developer 配置，未完成前不能宣称 iOS 发布验收通过。
