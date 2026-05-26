# Windows 系统通知静音配置

桌宠在番茄钟专注模式下会自动静音 Windows 系统通知（通过注册表切换全局 Toast 通知开关）。

## 工作原理

桌宠通过修改以下注册表项来控制通知：

```
HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Notifications\Settings
  NOC_GLOBAL_SETTING_TOASTS_ENABLED = 0  → 通知静音（勿扰开启）
  NOC_GLOBAL_SETTING_TOASTS_ENABLED = 1  → 通知恢复（勿扰关闭）
```

## 使用方式

无需任何手动配置。番茄钟进入专注阶段时会自动静音通知，停止或进入休息阶段时会自动恢复。

## 权限说明

- 注册表路径 `HKCU`（当前用户）一般无需管理员权限即可写入。
- 如果遇到权限错误，请以管理员身份运行桌宠。

## 注意事项

- 此功能仅在 Windows 系统上生效。
- 静音的是全局 Toast 弹窗通知，不会影响应用内的声音或横幅。
- 部分 Windows 版本可能需要重启 Explorer 或重新登录后注册表修改才能完全生效。
