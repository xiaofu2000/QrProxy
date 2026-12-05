import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppConfig,
  AppSnapshot,
  KernelStatus,
  LogEntry,
  NavTab,
  PortRuntimeStats,
  ProxyNode,
  PushToast,
  ThemeMode,
  ToastItem,
} from '../models/types';
import { extractErrorMessage, tauriBridge } from '../services/tauriBridge';

const DEFAULT_CONFIG: AppConfig = {
  ports: [],
  subscriptions: [],
  nodes: [],
  settings: {
    mihomoPath: null,
    outboundInterface: null,
    enableUdp: false,
    speedTestUrl: 'https://www.gstatic.com/generate_204',
    speedTestTimeoutMs: 5000,
    autoTestIntervalSec: 300,
    autoStartKernel: true,
    closeBehavior: 'minimizeToTray',
    theme: 'light',
  },
};

const DEFAULT_KERNEL: KernelStatus = {
  state: 'stopped',
  version: null,
  binaryPath: null,
  controllerAddr: null,
  pid: null,
  errorMessage: null,
  lanIp: null,
};

/**
 * 解析当前应生效的浅色/深色主题并写入根节点属性
 */
function applyDocumentTheme(theme: ThemeMode): void {
  const root = document.documentElement;
  if (theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = prefersDark ? 'dark' : 'light';
  } else {
    root.dataset.theme = theme;
  }
}

/**
 * 全局应用协调 ViewModel：统一管理快照状态、事件监听、实时速率轮询、主题、轻提示、
 * 内核启停（顶栏与端口页共用）以及全局「导入节点」弹窗的开关
 */
export function useAppViewModel() {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [kernel, setKernel] = useState<KernelStatus>(DEFAULT_KERNEL);
  const [portStats, setPortStats] = useState<PortRuntimeStats[]>([]);
  const [dataDir, setDataDir] = useState<string>('');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [activeTab, setActiveTab] = useState<NavTab>('ports');
  const [initialLoading, setInitialLoading] = useState<boolean>(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingBindNode, setPendingBindNode] = useState<string | null>(null);
  const [kernelBusy, setKernelBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const toastSeqRef = useRef(1);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast: PushToast = useCallback((kind, message, action) => {
    const id = toastSeqRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message, action }]);
    // 带操作按钮（如「撤销」）的提示多停留一会儿，给用户反应时间
    const ttl = action ? 6000 : kind === 'error' ? 4500 : 2800;
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, ttl);
  }, []);

  const applySnapshot = useCallback((snapshot: AppSnapshot) => {
    setConfig(snapshot.config);
    setKernel(snapshot.kernel);
    setPortStats(snapshot.portStats);
    setDataDir(snapshot.dataDir);
  }, []);

  const updateNodesInConfig = useCallback((nodes: ProxyNode[]) => {
    setConfig((prev) => ({ ...prev, nodes }));
  }, []);

  const updateSingleNodeInConfig = useCallback((updated: ProxyNode) => {
    setConfig((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.name === updated.name ? updated : n)),
    }));
  }, []);

  const reloadSnapshot = useCallback(async () => {
    try {
      const snap = await tauriBridge.getAppSnapshot();
      applySnapshot(snap);
    } catch (err) {
      pushToast('error', `刷新状态失败：${extractErrorMessage(err)}`);
    }
  }, [applySnapshot, pushToast]);

  // 同步应用主题（支持跟随系统变化）
  useEffect(() => {
    applyDocumentTheme(config.settings.theme);
    if (config.settings.theme !== 'system') return;

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyDocumentTheme('system');
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [config.settings.theme]);

  // 初始化拉取快照、日志，并注册后端实时事件监听
  useEffect(() => {
    let active = true;
    const unlisteners: Array<() => void> = [];

    async function bootstrap() {
      try {
        const [snap, initialLogs] = await Promise.all([
          tauriBridge.getAppSnapshot(),
          tauriBridge.getLogs(),
        ]);
        if (!active) return;
        applySnapshot(snap);
        setLogs(initialLogs);
      } catch (err) {
        if (active) {
          pushToast('error', `初始化应用失败：${extractErrorMessage(err)}`);
        }
      } finally {
        if (active) {
          setInitialLoading(false);
        }
      }

      try {
        const unKernel = await tauriBridge.onKernelStatus((nextStatus) => {
          if (active) setKernel(nextStatus);
        });
        const unLog = await tauriBridge.onAppLog((entry) => {
          if (!active) return;
          setLogs((prev) => {
            if (prev.length >= 800) {
              return [...prev.slice(prev.length - 799), entry];
            }
            return [...prev, entry];
          });
        });
        const unWarn = await tauriBridge.onStartupWarning((msg) => {
          if (active) {
            pushToast('warn', msg);
            void reloadSnapshot();
          }
        });
        unlisteners.push(unKernel, unLog, unWarn);
      } catch {
        // 浏览器非 Tauri 预览环境下跳过事件注册
      }
    }

    void bootstrap();

    return () => {
      active = false;
      unlisteners.forEach((fn) => fn());
    };
  }, [applySnapshot, pushToast, reloadSnapshot]);

  // 内核运行期间定时采集单端口实时速率与活跃出口节点
  useEffect(() => {
    if (kernel.state !== 'running') return;

    let cancelled = false;
    const poll = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const stats = await tauriBridge.getPortStats();
        if (!cancelled) {
          setPortStats(stats);
        }
      } catch {
        // 忽略单次轮询抖动
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [kernel.state]);

  /** 从节点页快速跳转到端口页并打开新建弹窗预填节点 */
  const requestBindPortForNode = useCallback((nodeName: string) => {
    setPendingBindNode(nodeName);
    setActiveTab('ports');
  }, []);

  const clearPendingBindNode = useCallback(() => {
    setPendingBindNode(null);
  }, []);

  /** 启动内核（顶栏状态按钮与端口页横幅共用） */
  const startKernel = useCallback(async () => {
    setKernelBusy(true);
    try {
      const st = await tauriBridge.startKernel();
      setKernel(st);
      pushToast('success', 'mihomo 内核已启动');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setKernelBusy(false);
    }
  }, [pushToast]);

  const stopKernel = useCallback(async () => {
    setKernelBusy(true);
    try {
      const st = await tauriBridge.stopKernel();
      setKernel(st);
      pushToast('info', 'mihomo 内核已停止，全部端口已释放');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setKernelBusy(false);
    }
  }, [pushToast]);

  const restartKernel = useCallback(async () => {
    setKernelBusy(true);
    try {
      const st = await tauriBridge.restartKernel();
      setKernel(st);
      pushToast('success', 'mihomo 内核已重启');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setKernelBusy(false);
    }
  }, [pushToast]);

  /** 打开/关闭全局唯一的「导入节点」弹窗（节点页与节点选择器共用） */
  const openImport = useCallback(() => setImportOpen(true), []);
  const closeImport = useCallback(() => setImportOpen(false), []);

  const clearLogsLocally = useCallback(() => {
    setLogs([]);
  }, []);

  return {
    config,
    kernel,
    setKernel,
    portStats,
    dataDir,
    logs,
    activeTab,
    setActiveTab,
    initialLoading,
    toasts,
    pushToast,
    dismissToast,
    applySnapshot,
    reloadSnapshot,
    updateNodesInConfig,
    updateSingleNodeInConfig,
    pendingBindNode,
    requestBindPortForNode,
    clearPendingBindNode,
    kernelBusy,
    startKernel,
    stopKernel,
    restartKernel,
    importOpen,
    openImport,
    closeImport,
    clearLogsLocally,
  };
}
