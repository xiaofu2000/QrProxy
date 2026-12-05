/** 端口出口模式 */
export type PortMode = 'fixed' | 'autoFastest';

/** 延迟检测状态 */
export type DelayStatus = 'untested' | 'ok' | 'timeout';

/** 内核运行状态 */
export type KernelState = 'stopped' | 'starting' | 'running' | 'error';

/** 界面主题模式 */
export type ThemeMode = 'light' | 'dark' | 'system';

/** 关闭窗口行为 */
export type CloseBehavior = 'minimizeToTray' | 'quit';

/** 左侧主导航标签 */
export type NavTab = 'ports' | 'nodes' | 'logs' | 'settings';

/** 链式代理允许的最大跳数（前置 -> 中转 -> 落地） */
export const MAX_CHAIN_HOPS = 3;

/** 链式代理中的单跳配置（按流量顺序排列） */
export interface ChainHop {
  mode: PortMode;
  nodeName: string | null;
  regionFilter: string | null;
}

/** 单个本地端口映射配置 */
export interface PortMapping {
  id: string;
  port: number;
  name: string;
  enabled: boolean;
  mode: PortMode;
  nodeName: string | null;
  regionFilter: string | null;
  chainHops?: ChainHop[];
  allowLan: boolean;
  authEnabled: boolean;
  username: string | null;
  password: string | null;
}

/** 新建/编辑端口表单提交结构 */
export interface PortUpsertInput {
  id?: string;
  port: number;
  name: string;
  enabled: boolean;
  mode: PortMode;
  nodeName: string | null;
  regionFilter: string | null;
  chainHops: ChainHop[];
  allowLan: boolean;
  authEnabled: boolean;
  username: string | null;
  password: string | null;
}

/** 「导入节点」弹窗快捷导入住宅 IP / 落地代理后的返回结构 */
export interface QuickImportResult {
  snapshot: AppSnapshot;
  nodeName: string;
}

/** 代理节点定义 */
export interface ProxyNode {
  name: string;
  protocol: string;
  server: string;
  port: number;
  subscriptionId: string;
  rawConfig: Record<string, unknown>;
  delayMs: number | null;
  delayStatus: DelayStatus;
}

/** 订阅流量与到期信息 */
export interface SubscriptionTraffic {
  upload: number;
  download: number;
  total: number;
  expire: number | null;
}

/** 订阅源 */
export interface Subscription {
  id: string;
  name: string;
  url: string;
  updatedAt: number | null;
  nodeCount: number;
  traffic: SubscriptionTraffic | null;
  lastError: string | null;
}

/** 本机可用网络接口信息 */
export interface NetworkInterfaceInfo {
  name: string;
  ip: string;
  isVirtual: boolean;
}

/** 应用全局设置 */
export interface AppSettings {
  mihomoPath: string | null;
  outboundInterface: string | null;
  enableUdp: boolean;
  speedTestUrl: string;
  speedTestTimeoutMs: number;
  autoTestIntervalSec: number;
  autoStartKernel: boolean;
  closeBehavior: CloseBehavior;
  theme: ThemeMode;
}

/** 完整持久化配置 */
export interface AppConfig {
  ports: PortMapping[];
  subscriptions: Subscription[];
  nodes: ProxyNode[];
  settings: AppSettings;
}

/** 内核实时状态快照 */
export interface KernelStatus {
  state: KernelState;
  version: string | null;
  binaryPath: string | null;
  controllerAddr: string | null;
  pid: number | null;
  errorMessage: string | null;
  lanIp: string | null;
}

/** 单个端口的实时遥测数据 */
export interface PortRuntimeStats {
  portId: string;
  port: number;
  activeNode: string | null;
  activeChain?: string[];
  delayMs: number | null;
  delayStatus: DelayStatus;
  uploadBps: number;
  downloadBps: number;
  totalBps: number;
  activeConnections: number;
}

/** 单条应用/内核日志 */
export interface LogEntry {
  id: number;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug' | string;
  source: 'app' | 'mihomo' | string;
  message: string;
}

/** 端口占用检测结果 */
export interface PortCheckResult {
  port: number;
  available: boolean;
  reason: string | null;
}

/** 后端返回的聚合状态快照 */
export interface AppSnapshot {
  config: AppConfig;
  kernel: KernelStatus;
  portStats: PortRuntimeStats[];
  dataDir: string;
}

/** 轻提示上的可选操作按钮（如删除后的「撤销」） */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** 轻提示消息 */
export interface ToastItem {
  id: number;
  kind: 'success' | 'info' | 'warn' | 'error';
  message: string;
  action?: ToastAction;
}

/** 全局轻提示触发函数签名（带 action 的提示会停留更久） */
export type PushToast = (
  kind: ToastItem['kind'],
  message: string,
  action?: ToastAction,
) => void;

/** 自动选最快模式的常用地区预设 */
export const REGION_PRESETS = [
  '全部',
  '香港',
  '日本',
  '美国',
  '新加坡',
  '台湾',
  '英国',
  '韩国',
  '德国',
] as const;
