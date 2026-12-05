use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;

/// 端口出口模式
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PortMode {
    /// 固定节点：绑定单个节点，节点故障时断开连接，不自动切换出口 IP
    Fixed,
    /// 自动选最快：按地区筛选节点池，通过 mihomo url-test 自动选择延迟最低节点
    AutoFastest,
}

/// 链式代理中的单跳配置（按流量顺序排列：第 0 跳为前置出站，最后一跳为最终落地出口）
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChainHop {
    /// 选择模式（第 0 跳支持固定节点或自动选最快；后续跳使用固定节点）
    pub mode: PortMode,
    /// 固定节点模式下的节点名称
    #[serde(default)]
    pub node_name: Option<String>,
    /// 自动选最快模式下的地区筛选关键词（为空表示全部节点）
    #[serde(default)]
    pub region_filter: Option<String>,
}

/// 单个本地代理端口的映射配置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortMapping {
    /// 唯一标识（UUID）
    pub id: String,
    /// 本地监听端口号（1024 - 65535）
    pub port: u16,
    /// 用户可选备注（例如“日常浏览”“测试环境”）
    #[serde(default)]
    pub name: String,
    /// 是否启用该端口监听
    pub enabled: bool,
    /// 出口选择模式（兼容单跳旧配置，与 chain_hops 保持同步）
    pub mode: PortMode,
    /// 固定节点模式下绑定的节点名称（兼容单跳旧配置）
    #[serde(default)]
    pub node_name: Option<String>,
    /// 自动选最快模式下的地区关键词（兼容单跳旧配置）
    #[serde(default)]
    pub region_filter: Option<String>,
    /// 多跳链式代理配置（长度 1 为单跳，长度 2-3 为链式代理；为空时自动回退读取旧字段）
    #[serde(default)]
    pub chain_hops: Vec<ChainHop>,
    /// 是否允许局域网其他设备访问（关闭时仅监听 127.0.0.1，开启时监听 0.0.0.0）
    #[serde(default)]
    pub allow_lan: bool,
    /// 是否启用代理用户名密码鉴权
    #[serde(default)]
    pub auth_enabled: bool,
    /// 鉴权用户名
    #[serde(default)]
    pub username: Option<String>,
    /// 鉴权密码
    #[serde(default)]
    pub password: Option<String>,
}

impl PortMapping {
    /// 返回规范化后的链路跳数组（兼容早期未包含 chain_hops 字段的单跳配置文件）
    pub fn effective_hops(&self) -> Vec<ChainHop> {
        if !self.chain_hops.is_empty() {
            return self.chain_hops.clone();
        }
        vec![ChainHop {
            mode: self.mode.clone(),
            node_name: self.node_name.clone(),
            region_filter: self.region_filter.clone(),
        }]
    }
}

/// 延迟检测状态
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum DelayStatus {
    /// 尚未测速
    #[default]
    Untested,
    /// 测速成功
    Ok,
    /// 测速超时或不可达
    Timeout,
}

/// 代理节点模型（保存展示字段与完整 mihomo 节点配置）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyNode {
    /// 节点唯一名称（在 mihomo 配置中作为主键）
    pub name: String,
    /// 协议类型（如 ss、vmess、vless、trojan、hysteria2、wireguard 等）
    pub protocol: String,
    /// 服务器地址
    pub server: String,
    /// 服务器端口
    pub port: u16,
    /// 所属订阅 / 导入来源 ID（手动导入组为随机 UUID，快捷导入落地为 "quick-landing"）
    pub subscription_id: String,
    /// 原始 mihomo 代理配置 JSON 对象，用于原样还原为 YAML
    pub raw_config: JsonValue,
    /// 最近一次测速延迟（毫秒）
    #[serde(default)]
    pub delay_ms: Option<u32>,
    /// 最近一次测速状态
    #[serde(default)]
    pub delay_status: DelayStatus,
}

/// 订阅流量与到期信息（解析自 Subscription-Userinfo 响应头）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionTraffic {
    /// 已上传字节数
    pub upload: u64,
    /// 已下载字节数
    pub download: u64,
    /// 总流量配额（字节）
    pub total: u64,
    /// 到期时间戳（秒，部分订阅不返回则为 None）
    pub expire: Option<i64>,
}

/// 订阅源信息
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Subscription {
    /// 唯一标识（UUID）
    pub id: String,
    /// 订阅显示名称
    pub name: String,
    /// 订阅链接（手动导入时为空字符串）
    pub url: String,
    /// 最近成功更新时间戳（秒）
    #[serde(default)]
    pub updated_at: Option<i64>,
    /// 当前包含的节点数量
    #[serde(default)]
    pub node_count: usize,
    /// 流量与到期信息
    #[serde(default)]
    pub traffic: Option<SubscriptionTraffic>,
    /// 最近一次更新失败的错误信息
    #[serde(default)]
    pub last_error: Option<String>,
}

/// 外观主题模式
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum ThemeMode {
    #[default]
    Light,
    Dark,
    System,
}

/// 关闭主窗口时的行为
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum CloseBehavior {
    /// 最小化到系统托盘保持端口运行
    #[default]
    MinimizeToTray,
    /// 直接退出程序并停止内核
    Quit,
}

/// 本机网络接口信息（用于“出站物理网卡”下拉选择）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkInterfaceInfo {
    /// 网卡名称（如 macOS 的 en0，Windows 的 WLAN / 以太网）
    pub name: String,
    /// 该网卡绑定的 IPv4 地址
    pub ip: String,
    /// 是否疑似虚拟网卡（如 utun / tap / wg 等），便于界面提示
    pub is_virtual: bool,
}

/// 出站物理网卡“自动选择当前活跃物理网卡”模式的占位标识
pub const OUTBOUND_INTERFACE_AUTO: &str = "auto";

/// 应用全局设置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    /// 自定义 mihomo 可执行文件路径（为空时自动探测）
    #[serde(default)]
    pub mihomo_path: Option<String>,
    /// 指定出站物理网卡（`"auto"` 表示自动绑定活跃物理网卡，如 macOS 的 en0；为空则跟随系统路由）
    #[serde(default = "default_outbound_interface")]
    pub outbound_interface: Option<String>,
    /// 是否允许本地监听端口与代理转发 UDP 流量（默认关闭，更适合配合 antify 等纯 TCP 场景）
    #[serde(default)]
    pub enable_udp: bool,
    /// 延迟测速目标 URL
    #[serde(default = "default_speed_test_url")]
    pub speed_test_url: String,
    /// 延迟测速超时时间（毫秒）
    #[serde(default = "default_speed_test_timeout_ms")]
    pub speed_test_timeout_ms: u32,
    /// 自动选最快模式检测间隔（秒）
    #[serde(default = "default_auto_test_interval_sec")]
    pub auto_test_interval_sec: u32,
    /// 启动应用时自动拉起内核
    #[serde(default = "default_true")]
    pub auto_start_kernel: bool,
    /// 点击关闭窗口时的行为
    #[serde(default)]
    pub close_behavior: CloseBehavior,
    /// 界面主题
    #[serde(default)]
    pub theme: ThemeMode,
}

fn default_outbound_interface() -> Option<String> {
    Some(OUTBOUND_INTERFACE_AUTO.to_string())
}

fn default_speed_test_url() -> String {
    "https://www.gstatic.com/generate_204".to_string()
}

fn default_speed_test_timeout_ms() -> u32 {
    5000
}

fn default_auto_test_interval_sec() -> u32 {
    300
}

fn default_true() -> bool {
    true
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            mihomo_path: None,
            outbound_interface: default_outbound_interface(),
            enable_udp: false,
            speed_test_url: default_speed_test_url(),
            speed_test_timeout_ms: default_speed_test_timeout_ms(),
            auto_test_interval_sec: default_auto_test_interval_sec(),
            auto_start_kernel: true,
            close_behavior: CloseBehavior::MinimizeToTray,
            theme: ThemeMode::Light,
        }
    }
}

/// 持久化到磁盘的应用完整配置
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default)]
    pub ports: Vec<PortMapping>,
    #[serde(default)]
    pub subscriptions: Vec<Subscription>,
    #[serde(default)]
    pub nodes: Vec<ProxyNode>,
    #[serde(default)]
    pub settings: AppSettings,
}

/// 内核运行状态枚举
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum KernelState {
    #[default]
    Stopped,
    Starting,
    Running,
    Error,
}

/// 内核状态快照（前端展示用）
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct KernelStatus {
    pub state: KernelState,
    pub version: Option<String>,
    pub binary_path: Option<String>,
    pub controller_addr: Option<String>,
    pub pid: Option<u32>,
    pub error_message: Option<String>,
    pub lan_ip: Option<String>,
}

/// 单个端口的实时运行遥测数据
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortRuntimeStats {
    pub port_id: String,
    pub port: u16,
    /// 当前实际生效的最终出口节点名称（自动模式下由 mihomo 动态返回）
    pub active_node: Option<String>,
    /// 链式代理每一跳当前实际生效的节点名称列表（按前置 -> 落地顺序）
    #[serde(default)]
    pub active_chain: Vec<String>,
    /// 当前出口或整条链路的端到端延迟（毫秒）
    pub delay_ms: Option<u32>,
    /// 当前延迟状态
    pub delay_status: DelayStatus,
    /// 实时上行速率（字节/秒）
    pub upload_bps: u64,
    /// 实时下行速率（字节/秒）
    pub download_bps: u64,
    /// 实时总速率（字节/秒）
    pub total_bps: u64,
    /// 当前活跃连接数
    pub active_connections: usize,
}

/// 单条应用或内核日志
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub id: u64,
    pub timestamp: String,
    pub level: String,
    pub source: String,
    pub message: String,
}

/// 端口占用检查结果
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortCheckResult {
    pub port: u16,
    pub available: bool,
    pub reason: Option<String>,
}

/// 前端初始化拉取的聚合快照
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub config: AppConfig,
    pub kernel: KernelStatus,
    pub port_stats: Vec<PortRuntimeStats>,
    pub data_dir: String,
}

/// 新建或更新端口时的输入载荷
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortUpsertInput {
    pub id: Option<String>,
    pub port: u16,
    #[serde(default)]
    pub name: String,
    pub enabled: bool,
    pub mode: PortMode,
    pub node_name: Option<String>,
    pub region_filter: Option<String>,
    #[serde(default)]
    pub chain_hops: Vec<ChainHop>,
    pub allow_lan: bool,
    pub auth_enabled: bool,
    pub username: Option<String>,
    pub password: Option<String>,
}

/// 「导入节点」弹窗快捷导入住宅 IP / 落地代理后的返回结构
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickImportResult {
    /// 导入完成后的最新应用快照
    pub snapshot: AppSnapshot,
    /// 新导入并已去重后的节点名称，供弹窗直接选中为落地出口
    pub node_name: String,
}
