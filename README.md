# QrProxy

基于 **mihomo（Clash Meta）** 内核与 **Tauri v2 + React + TypeScript** 构建的轻量桌面应用（支持 macOS 与 Windows），专注**按端口分流**：为不同浏览器、脚本或工具开启独立的本地 HTTP/SOCKS5 代理端口，每个端口绑死一个指定出口节点或地区测速组，**绝不修改系统代理，也不安装虚拟网卡**。

## 下载与安装

前往 [Releases 页面](https://github.com/xiaofu2000/QrProxy/releases) 下载对应平台的预构建安装包（已内置 `mihomo` 内核，开箱即用）：

- **macOS (Apple Silicon / M 系列)**：`QrProxy_*_aarch64.dmg`
- **macOS (Intel)**：`QrProxy_*_x64.dmg`
- **Windows (x64)**：`QrProxy_*_x64-setup.exe` 或 `QrProxy_*_x64_*.msi`

> **macOS 首次启动说明**：开源版暂未进行 Apple 开发者公证，若首次打开提示“已损坏”或“无法验证开发者”，拖入「应用程序」后在终端执行一次：
> ```bash
> xattr -cr /Applications/QrProxy.app
> ```

## 核心特性

- **一端口一出口，端口内不分流**：每个本地端口使用 mihomo `mixed` listener（同时兼容 HTTP 与 SOCKS5），进入该端口的全部流量强制走选定节点。
- **链式代理（最多 3 跳，像小火箭一样直观）**：
  - 支持在端口内一键添加前置中转，组建「高速机场前置（固定节点或自动选最快）→ 干净家宽/住宅落地」链路，底层通过 mihomo `dialer-proxy` 实现，且 `interface-name` 仅绑定在第 1 跳避免冲突。
  - 主界面以「前置 → 落地」胶囊展示，点击任意胶囊即可原地热切（前置切换零重载、落地 IP 保持不变），支持整条链端到端延迟测速。
  - 选节点时可直接「粘贴住宅 IP 或新节点」：统一的导入弹窗自动识别订阅链接、分享链接、Clash YAML、`ip:port:user:pass` 与 `user:pass@ip:port`。
- **双节点模式**：
  - **固定节点（默认）**：底层使用不含 `DIRECT` 的独立 `select` 策略组，节点故障即断开，出口 IP 不会偷偷改变；点击节点名可通过 REST API 即时热切换，不中断其他端口。
  - **自动选最快**：按地区筛选节点池，通过 `url-test` 定期测速并自动切换到最低延迟节点。
- **安全、零系统侵入与防泄漏**：
  - 显式写入 `tun: { enable: false }`、`ipv6: false` 与 `rules: ["MATCH,REJECT"]`，默认关闭 UDP 转发（`udp: false`）；
  - **默认自动绑定活跃物理网卡**（如 macOS 的 `en0`）并自动启用走该网卡的加密 DoH 解析节点域名，与本机其他全局 VPN（如小火箭 TUN）彻底双线隔离不套娃、不踩 FakeIP；
  - 端口内强制由远端出口节点解析目标域名，复制地址提供 `HTTP` 与 `SOCKS5h`（远程 DNS），并为 WireGuard 节点自动开启 `remote-dns-resolve`，全链路防止本地 DNS 泄漏；
  - 默认仅监听 `127.0.0.1`，可按端口独立开启「允许局域网访问（`0.0.0.0`）」及用户名密码认证。
  - 启动与开启端口前自动检测本机端口占用，避免端口冲突。
  - 退出应用时自动终止内核进程并释放所有端口，电脑立即恢复原样。
- **完整订阅解析**：支持 Clash/mihomo YAML、Base64 通用订阅与手动粘贴节点链接（SS / VMess / VLESS / Trojan / Hysteria2 / TUIC / WireGuard / SOCKS5 / HTTP），自动展示剩余流量与到期时间。
- **实时可观测性**：按端口聚合计算实时网速/空闲状态，支持单节点与并发批量延迟测速，实时展示应用与内核日志。

## 架构概览

前端采用 **MVVM** 分层设计，严格分离 UI 与业务逻辑：

- `src/models/`：纯类型定义与格式化工具（带 Vitest 单元测试）
- `src/services/`：Tauri IPC 与剪贴板适配层
- `src/viewmodels/`：按模块拆分的业务状态与交互逻辑（端口、节点、订阅、日志、设置）
- `src/views/` 与 `src/components/`：纯展示界面组件

Rust 后端（`src-tauri/src/`）负责内核调度与系统能力：

- `config_gen.rs`：将端口映射转换为 mihomo `listeners` + `proxy-groups` YAML
- `mihomo.rs`：mihomo 进程生命周期管理、热重载、API 热切节点、并发测速与单端口实时速率采集
- `subscription.rs`：远程订阅拉取、流量响应头解析与多协议分享链接解析
- `port_check.rs`：真实 TCP 端口占用检测与局域网 IP 探测
- `tray.rs`：系统托盘与最小化后台常驻控制

## 本地开发与构建

### 前置依赖

- Node.js >= 20
- Rust 稳定版工具链（`rustc` / `cargo`）
- `mihomo` 内核：macOS 可直接运行 `brew install mihomo`，或将可执行文件放入 `src-tauri/binaries/` 目录打包内置

### 常用命令

```bash
# 安装前端依赖
npm install

# 运行前端单元测试
npm run test

# 运行 Rust 后端单元测试
cd src-tauri && cargo test

# 启动本地桌面开发模式
npm run tauri:dev

# 构建当前平台安装包（macOS 为 .app / .dmg，Windows 为 .exe / .msi）
npm run tauri:build
```

## Windows 与 macOS 双端打包

仓库已内置 [.github/workflows/release.yml](.github/workflows/release.yml)：推送 `v*` 标签或手动触发 workflow，即可在云端自动下载对应平台的 `mihomo` 内核并产出 macOS（Apple Silicon / Intel）与 Windows（x64）安装包。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
