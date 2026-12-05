import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppSettings,
  AppSnapshot,
  KernelStatus,
  LogEntry,
  NetworkInterfaceInfo,
  PortCheckResult,
  PortRuntimeStats,
  PortUpsertInput,
  ProxyNode,
  QuickImportResult,
} from '../models/types';

/**
 * 从 Tauri 异常或普通 Error 中提取可读中文提示
 */
export function extractErrorMessage(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return '发生未知错误，请查看日志了解详情';
}

/**
 * 复制文本到系统剪贴板（兼容 macOS WKWebView 与 Windows WebView2）
 */
export async function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // 某些 WebView 权限场景回退至 textarea 复制方案
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

/**
 * Tauri 后端 IPC 通信适配层（供 ViewModel 层调用，视图层禁止直接调用 invoke）
 */
export const tauriBridge = {
  getAppSnapshot: () => invoke<AppSnapshot>('get_app_snapshot'),

  checkPort: (port: number, allowLan: boolean, ignorePortId?: string) =>
    invoke<PortCheckResult>('check_port', {
      port,
      allowLan,
      ignorePortId: ignorePortId ?? null,
    }),

  upsertPort: (input: PortUpsertInput) =>
    invoke<AppSnapshot>('upsert_port', { input }),

  togglePort: (portId: string, enabled: boolean) =>
    invoke<AppSnapshot>('toggle_port', { portId, enabled }),

  switchPortNode: (portId: string, nodeName: string) =>
    invoke<AppSnapshot>('switch_port_node', { portId, nodeName }),

  switchPortHop: (portId: string, hopIndex: number, nodeName: string) =>
    invoke<AppSnapshot>('switch_port_hop', { portId, hopIndex, nodeName }),

  quickImportLandingNode: (
    rawInput: string,
    protocolHint: 'socks5' | 'http' | null,
    customName: string | null,
  ) =>
    invoke<QuickImportResult>('quick_import_landing_node', {
      rawInput,
      protocolHint,
      customName,
    }),

  testPortDelay: (portId: string) =>
    invoke<AppSnapshot>('test_port_delay', { portId }),

  deletePort: (portId: string) =>
    invoke<AppSnapshot>('delete_port', { portId }),

  addSubscription: (name: string | null, url: string) =>
    invoke<AppSnapshot>('add_subscription', { name, url }),

  refreshSubscription: (subscriptionId: string) =>
    invoke<AppSnapshot>('refresh_subscription', { subscriptionId }),

  importManualNodes: (name: string | null, content: string) =>
    invoke<AppSnapshot>('import_manual_nodes', { name, content }),

  deleteSubscription: (subscriptionId: string) =>
    invoke<AppSnapshot>('delete_subscription', { subscriptionId }),

  /** 删除单个节点；依赖它的已启用端口会被后端自动停用 */
  deleteNode: (nodeName: string) =>
    invoke<AppSnapshot>('delete_node', { nodeName }),

  testNodeDelay: (nodeName: string) =>
    invoke<ProxyNode>('test_node_delay', { nodeName }),

  testAllNodesDelay: () => invoke<ProxyNode[]>('test_all_nodes_delay'),

  getPortStats: () => invoke<PortRuntimeStats[]>('get_port_stats'),

  startKernel: () => invoke<KernelStatus>('start_kernel'),

  stopKernel: () => invoke<KernelStatus>('stop_kernel'),

  restartKernel: () => invoke<KernelStatus>('restart_kernel'),

  probeMihomoBinary: (customPath?: string | null) =>
    invoke<[string, string]>('probe_mihomo_binary', {
      customPath: customPath ?? null,
    }),

  getLogs: () => invoke<LogEntry[]>('get_logs'),

  clearLogs: () => invoke<void>('clear_logs'),

  listNetworkInterfaces: () =>
    invoke<NetworkInterfaceInfo[]>('list_network_interfaces'),

  updateSettings: (settings: AppSettings) =>
    invoke<AppSnapshot>('update_settings', { settings }),

  openDataDir: () => invoke<void>('open_data_dir'),

  onKernelStatus: (handler: (status: KernelStatus) => void): Promise<UnlistenFn> =>
    listen<KernelStatus>('kernel-status', (e) => handler(e.payload)),

  onAppLog: (handler: (entry: LogEntry) => void): Promise<UnlistenFn> =>
    listen<LogEntry>('app-log', (e) => handler(e.payload)),

  onStartupWarning: (handler: (message: string) => void): Promise<UnlistenFn> =>
    listen<string>('startup-warning', (e) => handler(e.payload)),
};
