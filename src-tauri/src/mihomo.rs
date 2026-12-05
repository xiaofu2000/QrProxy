use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Local;
use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use rand::distributions::Alphanumeric;
use rand::Rng;
use serde_json::{json, Value as JsonValue};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{Mutex, Semaphore};

use crate::config_gen::{
    chain_exit_proxy_name, generate_runtime_yaml, group_name_for_port, hop1_group_name_for_port,
    listener_name_for_port,
};
use crate::models::{
    AppConfig, DelayStatus, KernelState, KernelStatus, LogEntry, PortMode, PortRuntimeStats,
};
use crate::port_check::{detect_lan_ip, find_free_local_port};
use crate::storage::StorageManager;

/// 路径段编码字符集（对所有非字母数字及 `._-~` 字符做百分号编码，安全支持中文/空格/斜杠节点名）
const PATH_SEGMENT_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

/// 内存中保留的最大日志条数
const MAX_LOG_ENTRIES: usize = 800;

/// 连接流量采样快照（用于计算单端口实时速率）
#[derive(Debug, Default)]
struct TrafficSampler {
    last_tick: Option<Instant>,
    /// connection_id -> (累计上传字节, 累计下载字节)
    prev_bytes: HashMap<String, (u64, u64)>,
}

/// mihomo 内核内部运行态
struct RuntimeHandle {
    child: Option<Child>,
    pid: Option<u32>,
    controller_addr: Option<String>,
    secret: Option<String>,
    active_ports: Vec<u16>,
    status: KernelStatus,
    sampler: TrafficSampler,
    /// 链式端口的端到端测速缓存（port -> (delay_ms, DelayStatus)）
    chain_delays: HashMap<u16, (Option<u32>, DelayStatus)>,
}

impl Default for RuntimeHandle {
    fn default() -> Self {
        Self {
            child: None,
            pid: None,
            controller_addr: None,
            secret: None,
            active_ports: Vec::new(),
            status: KernelStatus {
                state: KernelState::Stopped,
                lan_ip: detect_lan_ip(),
                ..Default::default()
            },
            sampler: TrafficSampler::default(),
            chain_delays: HashMap::new(),
        }
    }
}

/// 管理 mihomo 内核生命周期、配置重载、节点切换、测速与实时流量统计
pub struct MihomoManager {
    storage: StorageManager,
    runtime: Arc<Mutex<RuntimeHandle>>,
    logs: Arc<Mutex<VecDeque<LogEntry>>>,
    log_seq: Arc<AtomicU64>,
    http_client: reqwest::Client,
    app_handle: AppHandle,
}

impl MihomoManager {
    /// 创建内核管理器实例
    pub fn new(storage: StorageManager, app_handle: AppHandle) -> Result<Self, String> {
        // 关键：必须使用 no_proxy()，避免系统代理或环境变量拦截本机 127.0.0.1 控制请求
        let http_client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(10))
            .build()
            .map_err(|e| format!("初始化内核 REST 客户端失败：{}", e))?;

        Ok(Self {
            storage,
            runtime: Arc::new(Mutex::new(RuntimeHandle::default())),
            logs: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_LOG_ENTRIES))),
            log_seq: Arc::new(AtomicU64::new(1)),
            http_client,
            app_handle,
        })
    }

    /// 写入一条日志并向前端推送事件
    pub async fn push_log(&self, level: &str, source: &str, message: impl Into<String>) {
        let entry = LogEntry {
            id: self.log_seq.fetch_add(1, Ordering::Relaxed),
            timestamp: Local::now().format("%H:%M:%S").to_string(),
            level: level.to_string(),
            source: source.to_string(),
            message: message.into(),
        };

        {
            let mut logs = self.logs.lock().await;
            if logs.len() >= MAX_LOG_ENTRIES {
                logs.pop_front();
            }
            logs.push_back(entry.clone());
        }

        let _ = self.app_handle.emit("app-log", &entry);
    }

    /// 读取当前内存中的所有日志
    pub async fn get_logs(&self) -> Vec<LogEntry> {
        self.logs.lock().await.iter().cloned().collect()
    }

    /// 清空日志缓冲区
    pub async fn clear_logs(&self) {
        self.logs.lock().await.clear();
    }

    /// 获取内核当前状态快照
    pub async fn get_status(&self) -> KernelStatus {
        let mut guard = self.runtime.lock().await;
        // 顺带检测子进程是否意外退出
        if let Some(child) = guard.child.as_mut() {
            if let Ok(Some(exit_status)) = child.try_wait() {
                guard.child = None;
                guard.pid = None;
                guard.active_ports.clear();
                guard.status.state = KernelState::Error;
                guard.status.pid = None;
                guard.status.error_message = Some(format!("内核进程意外退出（{}）", exit_status));
            }
        }
        guard.status.lan_ip = detect_lan_ip();
        guard.status.clone()
    }

    /// 获取当前由本程序内核占用的端口列表
    pub async fn owned_ports(&self) -> Vec<u16> {
        let guard = self.runtime.lock().await;
        if guard.status.state == KernelState::Running {
            guard.active_ports.clone()
        } else {
            Vec::new()
        }
    }

    /// 自动探测 mihomo 可执行文件路径
    pub fn resolve_binary(&self, custom_path: Option<&str>) -> Option<PathBuf> {
        // 1. 用户在设置中指定的自定义路径
        if let Some(raw) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
            let p = PathBuf::from(raw);
            if p.is_file() {
                return Some(p);
            }
        }

        let bin_names: &[&str] = if cfg!(target_os = "windows") {
            &["mihomo.exe", "mihomo-x86_64-pc-windows-msvc.exe"]
        } else if cfg!(target_arch = "aarch64") {
            &["mihomo", "mihomo-aarch64-apple-darwin"]
        } else {
            &["mihomo", "mihomo-x86_64-apple-darwin"]
        };

        // 2. 应用打包资源目录及可执行文件同级目录
        let mut candidate_dirs: Vec<PathBuf> = Vec::new();
        if let Ok(res_dir) = self.app_handle.path().resource_dir() {
            candidate_dirs.push(res_dir.join("binaries"));
            candidate_dirs.push(res_dir);
        }
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(exe_dir) = exe_path.parent() {
                candidate_dirs.push(exe_dir.to_path_buf());
                candidate_dirs.push(exe_dir.join("binaries"));
            }
        }

        for dir in &candidate_dirs {
            for name in bin_names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }

        // 3. 常见系统安装位置
        #[cfg(target_os = "macos")]
        {
            for path in ["/opt/homebrew/bin/mihomo", "/usr/local/bin/mihomo"] {
                let p = PathBuf::from(path);
                if p.is_file() {
                    return Some(p);
                }
            }
        }

        #[cfg(target_os = "windows")]
        {
            if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
                let p = PathBuf::from(local_app_data).join("mihomo").join("mihomo.exe");
                if p.is_file() {
                    return Some(p);
                }
            }
        }

        // 4. 在系统 PATH 环境变量中查找
        if let Ok(path_var) = std::env::var("PATH") {
            let exe_name = if cfg!(target_os = "windows") {
                "mihomo.exe"
            } else {
                "mihomo"
            };
            for dir in std::env::split_paths(&path_var) {
                let candidate = dir.join(exe_name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }

        None
    }

    /// 检测并查询 mihomo 二进制版本信息（不启动常驻进程）
    pub async fn probe_binary(&self, custom_path: Option<&str>) -> Result<(String, String), String> {
        let bin = self.resolve_binary(custom_path).ok_or_else(|| {
            "未找到 mihomo 内核程序。请通过 Homebrew 安装（brew install mihomo），或在「设置」中指定内核路径。".to_string()
        })?;

        let mut cmd = Command::new(&bin);
        cmd.arg("-v");
        #[cfg(target_os = "windows")]
        cmd.creation_flags(0x08000000);

        let output = cmd
            .output()
            .await
            .map_err(|e| format!("执行内核版本检查失败（{}）：{}", bin.display(), e))?;

        let stdout = String::from_utf8_lossy(&output.stdout);
        let first_line = stdout.lines().next().unwrap_or("mihomo").trim().to_string();
        Ok((bin.display().to_string(), first_line))
    }

    /// 启动（或重启）mihomo 内核
    pub async fn start(&self, config: &AppConfig) -> Result<KernelStatus, String> {
        // 先平滑停止旧进程
        self.stop().await;

        let binary_path = match self.resolve_binary(config.settings.mihomo_path.as_deref()) {
            Some(p) => p,
            None => {
                let msg = "未检测到 mihomo 内核程序：请在 macOS 运行 brew install mihomo，或在「设置」中指定 mihomo 可执行文件路径。".to_string();
                self.set_error_status(msg.clone()).await;
                self.push_log("error", "app", msg.clone()).await;
                return Err(msg);
            }
        };

        let ctrl_port = find_free_local_port()?;
        let ctrl_addr = format!("127.0.0.1:{}", ctrl_port);
        let secret: String = rand::thread_rng()
            .sample_iter(&Alphanumeric)
            .take(24)
            .map(char::from)
            .collect();

        let generated = generate_runtime_yaml(config, &ctrl_addr, &secret)?;
        for warning in &generated.warnings {
            self.push_log("warn", "app", warning.clone()).await;
        }
        let yaml_path = self.storage.save_runtime_yaml(&generated.yaml)?;

        // 更新状态为“启动中”
        {
            let mut guard = self.runtime.lock().await;
            guard.status = KernelStatus {
                state: KernelState::Starting,
                version: None,
                binary_path: Some(binary_path.display().to_string()),
                controller_addr: Some(ctrl_addr.clone()),
                pid: None,
                error_message: None,
                lan_ip: detect_lan_ip(),
            };
            let _ = self.app_handle.emit("kernel-status", &guard.status);
        }

        self.push_log(
            "info",
            "app",
            format!(
                "正在启动 mihomo 内核（路径：{}，控制端口：{}，活跃映射端口：{} 个）",
                binary_path.display(),
                ctrl_port,
                generated.active_ports.len()
            ),
        )
        .await;

        let mut cmd = Command::new(&binary_path);
        cmd.arg("-d")
            .arg(self.storage.mihomo_dir())
            .arg("-f")
            .arg(&yaml_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        #[cfg(target_os = "windows")]
        cmd.creation_flags(0x08000000);

        let mut child = cmd.spawn().map_err(|e| {
            let msg = format!("启动 mihomo 进程失败：{}", e);
            msg
        })?;

        let pid = child.id();

        // 挂载 stdout 与 stderr 日志转发任务
        if let Some(stdout) = child.stdout.take() {
            self.spawn_log_reader(stdout, "info");
        }
        if let Some(stderr) = child.stderr.take() {
            self.spawn_log_reader(stderr, "warn");
        }

        {
            let mut guard = self.runtime.lock().await;
            guard.child = Some(child);
            guard.pid = pid;
            guard.controller_addr = Some(ctrl_addr.clone());
            guard.secret = Some(secret.clone());
            guard.active_ports = generated.active_ports;
            guard.sampler = TrafficSampler::default();
        }

        // 等待 REST API 就绪（最多等待 5 秒）
        match self.wait_for_api_ready(&ctrl_addr, &secret).await {
            Ok(version) => {
                let status = {
                    let mut guard = self.runtime.lock().await;
                    guard.status = KernelStatus {
                        state: KernelState::Running,
                        version: Some(version.clone()),
                        binary_path: Some(binary_path.display().to_string()),
                        controller_addr: Some(ctrl_addr),
                        pid,
                        error_message: None,
                        lan_ip: detect_lan_ip(),
                    };
                    guard.status.clone()
                };
                let _ = self.app_handle.emit("kernel-status", &status);
                self.push_log(
                    "info",
                    "app",
                    format!("mihomo 内核启动成功（版本：{}，PID：{}）", version, pid.unwrap_or(0)),
                )
                .await;
                Ok(status)
            }
            Err(err) => {
                self.stop().await;
                self.set_error_status(err.clone()).await;
                self.push_log("error", "app", format!("mihomo 内核启动失败：{}", err))
                    .await;
                Err(err)
            }
        }
    }

    /// 停止 mihomo 内核并释放全部监听端口
    pub async fn stop(&self) {
        let mut child_to_kill = {
            let mut guard = self.runtime.lock().await;
            let child = guard.child.take();
            guard.pid = None;
            guard.controller_addr = None;
            guard.secret = None;
            guard.active_ports.clear();
            guard.sampler = TrafficSampler::default();
            guard.status.state = KernelState::Stopped;
            guard.status.pid = None;
            guard.status.controller_addr = None;
            guard.status.error_message = None;
            let _ = self.app_handle.emit("kernel-status", &guard.status);
            child
        };

        if let Some(ref mut child) = child_to_kill {
            let _ = child.kill().await;
            let _ = child.wait().await;
            self.push_log("info", "app", "已停止 mihomo 内核，本地映射端口已全部释放")
                .await;
        }
    }

    /// 同步强制终止子进程（用于应用退出钩子，确保退出后零残留）
    pub fn kill_on_exit_sync(&self) {
        if let Ok(mut guard) = self.runtime.try_lock() {
            if let Some(mut child) = guard.child.take() {
                let _ = child.start_kill();
            }
            guard.pid = None;
            guard.active_ports.clear();
            guard.status.state = KernelState::Stopped;
        }
    }

    /// 热重载 mihomo 配置（端口增删、开关、订阅更新时调用，无需重启整个进程）
    pub async fn reload_config(&self, config: &AppConfig) -> Result<KernelStatus, String> {
        let (is_running, ctrl_addr, secret) = {
            let guard = self.runtime.lock().await;
            (
                guard.status.state == KernelState::Running,
                guard.controller_addr.clone(),
                guard.secret.clone(),
            )
        };

        if !is_running {
            return self.start(config).await;
        }

        let (Some(ctrl_addr), Some(secret)) = (ctrl_addr, secret) else {
            return self.start(config).await;
        };

        let generated = generate_runtime_yaml(config, &ctrl_addr, &secret)?;
        for warning in &generated.warnings {
            self.push_log("warn", "app", warning.clone()).await;
        }
        let yaml_path = self.storage.save_runtime_yaml(&generated.yaml)?;

        let url = format!("http://{}/configs?force=true", ctrl_addr);
        let resp = self
            .http_client
            .put(&url)
            .bearer_auth(&secret)
            .json(&json!({ "path": yaml_path.to_string_lossy() }))
            .send()
            .await
            .map_err(|e| format!("向内核发送热重载请求失败：{}", e))?;

        if !resp.status().is_success() {
            let status_code = resp.status().as_u16();
            let err_text = resp.text().await.unwrap_or_default();
            let msg = format!("内核热重载配置失败（HTTP {}）：{}", status_code, err_text);
            self.push_log("error", "app", msg.clone()).await;
            return Err(msg);
        }

        {
            let mut guard = self.runtime.lock().await;
            guard.active_ports = generated.active_ports.clone();
            guard.chain_delays.clear();
        }

        self.push_log(
            "info",
            "app",
            format!(
                "已热重载内核配置，当前启用端口：{}",
                if generated.active_ports.is_empty() {
                    "无".to_string()
                } else {
                    generated
                        .active_ports
                        .iter()
                        .map(|p| p.to_string())
                        .collect::<Vec<_>>()
                        .join(", ")
                }
            ),
        )
        .await;

        Ok(self.get_status().await)
    }

    /// 零中断热切换指定策略组（单跳端口组或链式第 1 跳前置组）的出口节点，不影响其他端口连接
    pub async fn switch_port_group_node(
        &self,
        config: &AppConfig,
        port: u16,
        group_name: &str,
        target_node: &str,
    ) -> Result<(), String> {
        let (is_running, ctrl_addr, secret, port_is_active) = {
            let guard = self.runtime.lock().await;
            (
                guard.status.state == KernelState::Running,
                guard.controller_addr.clone(),
                guard.secret.clone(),
                guard.active_ports.contains(&port),
            )
        };

        // 如果内核尚未运行或该端口此前未进入活跃列表，则走热重载
        if !is_running || !port_is_active {
            let _ = self.reload_config(config).await?;
            return Ok(());
        }

        let (Some(ctrl_addr), Some(secret)) = (ctrl_addr, secret) else {
            let _ = self.start(config).await?;
            return Ok(());
        };

        let encoded_group = utf8_percent_encode(group_name, PATH_SEGMENT_SET).to_string();
        let url = format!("http://{}/proxies/{}", ctrl_addr, encoded_group);

        let resp = self
            .http_client
            .put(&url)
            .bearer_auth(&secret)
            .json(&json!({ "name": target_node }))
            .send()
            .await
            .map_err(|e| format!("热切换端口 {} 节点失败：{}", port, e))?;

        if !resp.status().is_success() {
            // 若策略组中尚未包含该新节点，回退至配置热重载
            self.push_log(
                "warn",
                "app",
                format!(
                    "端口 {} 快捷切换返回状态 {}，尝试热重载配置同步",
                    port,
                    resp.status()
                ),
            )
            .await;
            let _ = self.reload_config(config).await?;
            return Ok(());
        }

        // 清空该链式端口旧延迟缓存，等待下一次端到端测速
        {
            let mut guard = self.runtime.lock().await;
            guard.chain_delays.remove(&port);
        }

        // 同步持久化磁盘上的 runtime.yaml（不触发内核重载），保证下次重启一致
        if let Ok(generated) = generate_runtime_yaml(config, &ctrl_addr, &secret) {
            let _ = self.storage.save_runtime_yaml(&generated.yaml);
        }

        self.push_log(
            "info",
            "app",
            format!("端口 {} 已即时热切换至节点「{}」", port, target_node),
        )
        .await;

        Ok(())
    }

    /// 缓存某个链式端口的端到端延迟测速结果
    pub async fn record_chain_delay(&self, port: u16, delay: Option<u32>) {
        let mut guard = self.runtime.lock().await;
        let entry = match delay {
            Some(ms) => (Some(ms), DelayStatus::Ok),
            None => (None, DelayStatus::Timeout),
        };
        guard.chain_delays.insert(port, entry);
    }

    /// 测试单个节点的延迟（毫秒）；超时或失败返回 None
    pub async fn test_node_delay(
        &self,
        node_name: &str,
        test_url: &str,
        timeout_ms: u32,
    ) -> Result<Option<u32>, String> {
        let (ctrl_addr, secret) = self.require_running_api().await?;
        self.query_single_delay(&ctrl_addr, &secret, node_name, test_url, timeout_ms)
            .await
    }

    /// 并发测试多个节点延迟（限制并发数避免瞬时打开过多连接）
    pub async fn test_nodes_delay_batch(
        &self,
        node_names: Vec<String>,
        test_url: String,
        timeout_ms: u32,
    ) -> Result<HashMap<String, Option<u32>>, String> {
        let (ctrl_addr, secret) = self.require_running_api().await?;
        let sem = Arc::new(Semaphore::new(8));
        let mut handles = Vec::with_capacity(node_names.len());

        for name in node_names {
            let permit = sem
                .clone()
                .acquire_owned()
                .await
                .map_err(|e| format!("测速并发控制失败：{}", e))?;
            let client = self.http_client.clone();
            let ctrl = ctrl_addr.clone();
            let sec = secret.clone();
            let url = test_url.clone();

            handles.push(tokio::spawn(async move {
                let _permit = permit;
                let delay = query_delay_raw(&client, &ctrl, &sec, &name, &url, timeout_ms).await;
                (name, delay)
            }));
        }

        let mut results = HashMap::new();
        for handle in handles {
            if let Ok((name, delay)) = handle.await {
                results.insert(name, delay);
            }
        }
        Ok(results)
    }

    /// 采集所有端口的实时运行状态（活跃出口节点、链式各跳实时节点、延迟、实时上传/下载速率）
    pub async fn collect_port_stats(&self, config: &AppConfig) -> Vec<PortRuntimeStats> {
        let (is_running, ctrl_addr, secret, chain_delays_snapshot) = {
            let guard = self.runtime.lock().await;
            (
                guard.status.state == KernelState::Running,
                guard.controller_addr.clone(),
                guard.secret.clone(),
                guard.chain_delays.clone(),
            )
        };

        // 构建节点缓存延迟索引
        let cached_delays: HashMap<&str, (Option<u32>, DelayStatus)> = config
            .nodes
            .iter()
            .map(|n| (n.name.as_str(), (n.delay_ms, n.delay_status.clone())))
            .collect();

        if !is_running {
            return config
                .ports
                .iter()
                .map(|p| {
                    let hops = p.effective_hops();
                    let active_chain: Vec<String> = hops
                        .iter()
                        .map(|h| h.node_name.clone().unwrap_or_default())
                        .collect();
                    let active_node = hops.last().and_then(|h| h.node_name.clone());
                    PortRuntimeStats {
                        port_id: p.id.clone(),
                        port: p.port,
                        active_node,
                        active_chain,
                        delay_ms: None,
                        delay_status: DelayStatus::Untested,
                        upload_bps: 0,
                        download_bps: 0,
                        total_bps: 0,
                        active_connections: 0,
                    }
                })
                .collect();
        }

        let (Some(ctrl_addr), Some(secret)) = (ctrl_addr, secret) else {
            return Vec::new();
        };

        // 并行请求 /proxies（获取各端口组当前选中节点与历史延迟）和 /connections（聚合单端口实时网速）
        let proxies_fut = self
            .http_client
            .get(format!("http://{}/proxies", ctrl_addr))
            .bearer_auth(&secret)
            .send();
        let conns_fut = self
            .http_client
            .get(format!("http://{}/connections", ctrl_addr))
            .bearer_auth(&secret)
            .send();

        let (proxies_res, conns_res) = tokio::join!(proxies_fut, conns_fut);

        let proxies_map: JsonValue = match proxies_res {
            Ok(resp) => resp.json().await.unwrap_or(JsonValue::Null),
            Err(_) => JsonValue::Null,
        };
        let conns_json: JsonValue = match conns_res {
            Ok(resp) => resp.json().await.unwrap_or(JsonValue::Null),
            Err(_) => JsonValue::Null,
        };

        // 计算按 inboundName 聚合的实时速率（字节/秒）与活跃连接数
        let inbound_rates = self.compute_inbound_rates(&conns_json).await;

        let proxies_obj = proxies_map.get("proxies").and_then(|v| v.as_object());

        config
            .ports
            .iter()
            .map(|p| {
                let hops = p.effective_hops();
                if !p.enabled {
                    let active_chain: Vec<String> = hops
                        .iter()
                        .map(|h| h.node_name.clone().unwrap_or_default())
                        .collect();
                    let active_node = hops.last().and_then(|h| h.node_name.clone());
                    return PortRuntimeStats {
                        port_id: p.id.clone(),
                        port: p.port,
                        active_node,
                        active_chain,
                        delay_ms: None,
                        delay_status: DelayStatus::Untested,
                        upload_bps: 0,
                        download_bps: 0,
                        total_bps: 0,
                        active_connections: 0,
                    };
                }

                let is_chain = hops.len() > 1;
                let (active_node, active_chain, delay_ms, delay_status) = if is_chain {
                    // 链式端口：第 0 跳读取 hop1 策略组的实时 now，后续跳为配置的固定节点
                    let hop1_group = hop1_group_name_for_port(p.port);
                    let hop0_live = proxies_obj
                        .and_then(|m| m.get(&hop1_group))
                        .and_then(|g| g.get("now"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .or_else(|| hops[0].node_name.clone())
                        .unwrap_or_default();

                    let mut chain_names = Vec::with_capacity(hops.len());
                    chain_names.push(hop0_live);
                    for h in hops.iter().skip(1) {
                        chain_names.push(h.node_name.clone().unwrap_or_default());
                    }
                    let exit_display = hops.last().and_then(|h| h.node_name.clone());

                    // 端到端链式延迟：优先读取派生落地副本 __chain-{port}-hop{n} 的真实测速历史
                    let chain_proxy = chain_exit_proxy_name(p.port, hops.len());
                    let (d_ms, d_status) = chain_proxy
                        .as_deref()
                        .and_then(|name| extract_proxy_history_delay(proxies_obj, name))
                        .map(|ms| {
                            if ms > 0 {
                                (Some(ms), DelayStatus::Ok)
                            } else {
                                (None, DelayStatus::Timeout)
                            }
                        })
                        .or_else(|| chain_delays_snapshot.get(&p.port).cloned())
                        .unwrap_or((None, DelayStatus::Untested));

                    (exit_display, chain_names, d_ms, d_status)
                } else {
                    let group_name = group_name_for_port(p.port);
                    let live_now = proxies_obj
                        .and_then(|m| m.get(&group_name))
                        .and_then(|g| g.get("now"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());

                    let hop0 = &hops[0];
                    let active = match hop0.mode {
                        PortMode::Fixed => live_now.or_else(|| hop0.node_name.clone()),
                        PortMode::AutoFastest => live_now,
                    };

                    let (d_ms, d_status) = active
                        .as_deref()
                        .map(|node_name| {
                            if let Some(live_delay) =
                                extract_proxy_history_delay(proxies_obj, node_name)
                            {
                                if live_delay > 0 {
                                    return (Some(live_delay), DelayStatus::Ok);
                                } else {
                                    return (None, DelayStatus::Timeout);
                                }
                            }
                            cached_delays
                                .get(node_name)
                                .cloned()
                                .unwrap_or((None, DelayStatus::Untested))
                        })
                        .unwrap_or((None, DelayStatus::Untested));

                    let chain_names = vec![active.clone().unwrap_or_default()];
                    (active, chain_names, d_ms, d_status)
                };

                let inbound_key = listener_name_for_port(p.port);
                let (upload_bps, download_bps, active_connections) = inbound_rates
                    .get(&inbound_key)
                    .copied()
                    .unwrap_or((0, 0, 0));

                PortRuntimeStats {
                    port_id: p.id.clone(),
                    port: p.port,
                    active_node,
                    active_chain,
                    delay_ms,
                    delay_status,
                    upload_bps,
                    download_bps,
                    total_bps: upload_bps.saturating_add(download_bps),
                    active_connections,
                }
            })
            .collect()
    }

    /// 根据 `/connections` 快照计算每个监听端口的实时上/下行速率
    async fn compute_inbound_rates(
        &self,
        conns_json: &JsonValue,
    ) -> HashMap<String, (u64, u64, usize)> {
        let mut guard = self.runtime.lock().await;
        let now = Instant::now();
        let elapsed_secs = guard
            .sampler
            .last_tick
            .map(|prev| now.duration_since(prev).as_secs_f64().max(0.2))
            .unwrap_or(1.0);

        let mut per_inbound: HashMap<String, (u64, u64, usize)> = HashMap::new();
        let mut active_ids: HashSet<String> = HashSet::new();

        if let Some(conns) = conns_json.get("connections").and_then(|v| v.as_array()) {
            for conn in conns {
                let id = match conn.get("id").and_then(|v| v.as_str()) {
                    Some(s) => s.to_string(),
                    None => continue,
                };
                let upload = conn.get("upload").and_then(|v| v.as_u64()).unwrap_or(0);
                let download = conn.get("download").and_then(|v| v.as_u64()).unwrap_or(0);
                let inbound = conn
                    .get("metadata")
                    .and_then(|m| m.get("inboundName"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();

                active_ids.insert(id.clone());

                let (prev_up, prev_down) = guard
                    .sampler
                    .prev_bytes
                    .insert(id, (upload, download))
                    .unwrap_or((upload, download));

                let delta_up = upload.saturating_sub(prev_up);
                let delta_down = download.saturating_sub(prev_down);

                if !inbound.is_empty() {
                    let entry = per_inbound.entry(inbound).or_insert((0, 0, 0));
                    entry.0 = entry.0.saturating_add(delta_up);
                    entry.1 = entry.1.saturating_add(delta_down);
                    entry.2 += 1;
                }
            }
        }

        // 清理已关闭连接的缓存，避免内存持续增长
        guard
            .sampler
            .prev_bytes
            .retain(|id, _| active_ids.contains(id));
        guard.sampler.last_tick = Some(now);

        per_inbound
            .into_iter()
            .map(|(k, (up, down, cnt))| {
                let up_bps = ((up as f64) / elapsed_secs).round() as u64;
                let down_bps = ((down as f64) / elapsed_secs).round() as u64;
                (k, (up_bps, down_bps, cnt))
            })
            .collect()
    }

    /// 校验内核处于运行状态并返回控制端地址和密钥
    async fn require_running_api(&self) -> Result<(String, String), String> {
        let guard = self.runtime.lock().await;
        if guard.status.state != KernelState::Running {
            return Err("mihomo 内核当前未运行，请先启动内核".to_string());
        }
        match (&guard.controller_addr, &guard.secret) {
            (Some(addr), Some(sec)) => Ok((addr.clone(), sec.clone())),
            _ => Err("内核控制端尚未就绪".to_string()),
        }
    }

    async fn query_single_delay(
        &self,
        ctrl_addr: &str,
        secret: &str,
        node_name: &str,
        test_url: &str,
        timeout_ms: u32,
    ) -> Result<Option<u32>, String> {
        Ok(query_delay_raw(
            &self.http_client,
            ctrl_addr,
            secret,
            node_name,
            test_url,
            timeout_ms,
        )
        .await)
    }

    /// 轮询等待 mihomo REST API 就绪
    async fn wait_for_api_ready(&self, ctrl_addr: &str, secret: &str) -> Result<String, String> {
        let url = format!("http://{}/version", ctrl_addr);
        for _ in 0..50 {
            // 先检查子进程是否已提前崩溃退出
            {
                let mut guard = self.runtime.lock().await;
                if let Some(child) = guard.child.as_mut() {
                    if let Ok(Some(exit)) = child.try_wait() {
                        return Err(format!(
                            "内核进程在初始化阶段提前退出（{}），请检查日志或端口占用情况",
                            exit
                        ));
                    }
                }
            }

            if let Ok(resp) = self
                .http_client
                .get(&url)
                .bearer_auth(secret)
                .timeout(Duration::from_millis(500))
                .send()
                .await
            {
                if resp.status().is_success() {
                    if let Ok(json) = resp.json::<JsonValue>().await {
                        let ver = json
                            .get("version")
                            .and_then(|v| v.as_str())
                            .unwrap_or("unknown")
                            .to_string();
                        return Ok(ver);
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        Err("等待 mihomo 控制接口响应超时（5 秒）".to_string())
    }

    /// 设置错误状态并广播到前端
    async fn set_error_status(&self, error_message: String) {
        let mut guard = self.runtime.lock().await;
        guard.status.state = KernelState::Error;
        guard.status.pid = None;
        guard.status.error_message = Some(error_message);
        let _ = self.app_handle.emit("kernel-status", &guard.status);
    }

    /// 启动异步任务读取 mihomo 子进程输出并写入中文标注日志
    fn spawn_log_reader<R>(&self, reader: R, default_level: &'static str)
    where
        R: tokio::io::AsyncRead + Unpin + Send + 'static,
    {
        let logs = self.logs.clone();
        let log_seq = self.log_seq.clone();
        let app_handle = self.app_handle.clone();

        tokio::spawn(async move {
            let mut lines = BufReader::new(reader).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let level = parse_mihomo_log_level(trimmed, default_level);
                let entry = LogEntry {
                    id: log_seq.fetch_add(1, Ordering::Relaxed),
                    timestamp: Local::now().format("%H:%M:%S").to_string(),
                    level: level.to_string(),
                    source: "mihomo".to_string(),
                    message: trimmed.to_string(),
                };
                {
                    let mut guard = logs.lock().await;
                    if guard.len() >= MAX_LOG_ENTRIES {
                        guard.pop_front();
                    }
                    guard.push_back(entry.clone());
                }
                let _ = app_handle.emit("app-log", &entry);
            }
        });
    }
}

/// 调用 mihomo 单节点测速 REST 接口
async fn query_delay_raw(
    client: &reqwest::Client,
    ctrl_addr: &str,
    secret: &str,
    node_name: &str,
    test_url: &str,
    timeout_ms: u32,
) -> Option<u32> {
    let encoded_name = utf8_percent_encode(node_name, PATH_SEGMENT_SET).to_string();
    let encoded_url = utf8_percent_encode(test_url, PATH_SEGMENT_SET).to_string();
    let endpoint = format!(
        "http://{}/proxies/{}/delay?timeout={}&url={}",
        ctrl_addr, encoded_name, timeout_ms, encoded_url
    );

    let resp = client
        .get(&endpoint)
        .bearer_auth(secret)
        .timeout(Duration::from_millis(u64::from(timeout_ms) + 2000))
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let body: JsonValue = resp.json().await.ok()?;
    let delay = body.get("delay").and_then(|v| v.as_u64())?;
    u32::try_from(delay).ok().filter(|&d| d > 0)
}

/// 从 mihomo `/proxies` 返回体中读取节点最新历史延迟
fn extract_proxy_history_delay(
    proxies_obj: Option<&serde_json::Map<String, JsonValue>>,
    node_name: &str,
) -> Option<u32> {
    let history = proxies_obj?
        .get(node_name)?
        .get("history")?
        .as_array()?;
    let last = history.last()?;
    let delay = last.get("delay")?.as_u64()?;
    u32::try_from(delay).ok()
}

/// 识别 mihomo 输出行的日志级别
fn parse_mihomo_log_level(line: &str, fallback: &'static str) -> &'static str {
    let upper = line.to_ascii_uppercase();
    if upper.contains("LEVEL=ERROR") || upper.starts_with("ERRO") || upper.contains("[ERROR]") {
        "error"
    } else if upper.contains("LEVEL=WARNING") || upper.starts_with("WARN") || upper.contains("[WARN]") {
        "warn"
    } else if upper.contains("LEVEL=DEBUG") || upper.starts_with("DEBU") {
        "debug"
    } else if upper.contains("LEVEL=INFO") || upper.starts_with("INFO") {
        "info"
    } else {
        fallback
    }
}

/// 辅助函数：将路径转换为便于展示的字符串
#[allow(dead_code)]
pub fn display_path(path: &Path) -> String {
    path.display().to_string()
}
