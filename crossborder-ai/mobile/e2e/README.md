# 移动端 P0 端到端测试

固定数据和流程都在本目录，不调用付费模型、广告接口或生产账号。

## 运行

```powershell
cd D:\Project\crossborder-ai
powershell -ExecutionPolicy Bypass -File .\mobile\e2e\run-mobile-e2e.ps1
```

没有 Maestro、真机或模拟器时，脚本仍会执行：

- 隔离 SQLite 数据初始化；
- 后端 P0 契约测试；
- App 深链、报价、时区、离线缓存和版本策略纯逻辑测试；
- 原生 Maestro 流程会被明确标记为跳过，不会伪装成已通过。

## 原生模拟器

1. 在 Android Studio Device Manager 创建 Pixel 7 API 35 AVD；Windows 上不需要连接实体手机。
2. 构建并安装对应开发包或 Expo preview APK。
3. 安装 Maestro，确认 `maestro --version` 可执行。
4. 让测试 App 指向已写入 `seed_mobile_e2e.py` 数据的本机测试后端，再执行：

```powershell
$env:APP_ID = "com.veyaship.agent"
powershell -ExecutionPolicy Bypass -File .\mobile\e2e\run-mobile-e2e.ps1
```

macOS 可使用 Xcode iOS Simulator；Windows 仅能运行 Android 模拟器。iOS 真机、APNs、TestFlight 和商店提交仍需要 Apple Developer 凭据。
