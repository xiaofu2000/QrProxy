将对应平台的 mihomo 可执行文件放置在此目录下，执行 `npm run tauri:build` 时会自动打包进安装包：

- macOS: `mihomo`（需保留可执行权限 `chmod +x`）
- Windows: `mihomo.exe`

若未内置，应用启动时会自动探测系统已安装的 mihomo（例如 macOS 的 `/opt/homebrew/bin/mihomo`）或用户在「设置」中指定的路径。
