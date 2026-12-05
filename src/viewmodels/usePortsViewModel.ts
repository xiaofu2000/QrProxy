import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildProxyAddress,
  formatSpeed,
  getEffectiveHops,
  suggestNextPort,
} from '../models/formatters';
import type {
  AppConfig,
  AppSnapshot,
  DelayStatus,
  KernelStatus,
  PortCheckResult,
  PortMapping,
  PortRuntimeStats,
  PortUpsertInput,
  ProxyNode,
  PushToast,
} from '../models/types';
import {
  copyToClipboard,
  extractErrorMessage,
  tauriBridge,
} from '../services/tauriBridge';

/** 主界面端口行中单跳胶囊的展示模型 */
export interface PortRowHopChip {
  hopIndex: number;
  roleLabel: '前置' | '中转' | '落地' | null;
  isExit: boolean;
  isAuto: boolean;
  /** 胶囊内展示的节点名或地区标签 */
  displayLabel: string;
  /** 该跳当前实际对应的节点名（用于打开选择器高亮当前项） */
  currentNodeName: string | null;
}

/** 单行端口映射的视图展示模型 */
export interface PortRowViewModel {
  mapping: PortMapping;
  isChain: boolean;
  hops: PortRowHopChip[];
  displayNodeName: string;
  subtitle: string;
  delayMs: number | null;
  delayStatus: DelayStatus;
  speedText: string;
  isIdle: boolean;
  uploadBps: number;
  downloadBps: number;
  activeConnections: number;
  isToggling: boolean;
  isTestingDelay: boolean;
  isCopied: boolean;
}

/** 原地换节点弹窗的定位目标 */
export interface HopPickerTarget {
  portId: string;
  hopIndex: number;
}

interface UsePortsViewModelParams {
  config: AppConfig;
  kernel: KernelStatus;
  /** 内核启动/停止请求进行中（端口页「内核未运行」横幅用） */
  kernelBusy: boolean;
  /** 启动内核（端口页横幅上的按钮） */
  startKernel: () => void;
  /** 打开全局「导入节点」弹窗（节点选择器底部入口用） */
  openImport: () => void;
  portStats: PortRuntimeStats[];
  pendingBindNode: string | null;
  clearPendingBindNode: () => void;
  applySnapshot: (snapshot: AppSnapshot) => void;
  updateSingleNodeInConfig: (node: ProxyNode) => void;
  /** 第三个参数可带操作按钮，如删除端口后的「撤销」 */
  pushToast: PushToast;
}

/**
 * 端口映射主视图 ViewModel：负责单跳与多跳链式端口的 CRUD、端口占用预检、启停、原地热切与快捷导入落地
 */
export function usePortsViewModel({
  config,
  kernel,
  kernelBusy,
  startKernel,
  openImport,
  portStats,
  pendingBindNode,
  clearPendingBindNode,
  applySnapshot,
  pushToast,
}: UsePortsViewModelParams) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPort, setEditingPort] = useState<PortMapping | null>(null);
  const [preselectedNode, setPreselectedNode] = useState<string | null>(null);
  const [savingPort, setSavingPort] = useState(false);
  const [quickImporting, setQuickImporting] = useState(false);

  const [togglingIds, setTogglingIds] = useState<Record<string, boolean>>({});
  const [testingPortIds, setTestingPortIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<HopPickerTarget | null>(null);
  const [deletingPortId, setDeletingPortId] = useState<string | null>(null);

  const [portCheck, setPortCheck] = useState<PortCheckResult | null>(null);
  const [checkingPort, setCheckingPort] = useState(false);

  // 响应从“节点”页发起的快捷绑定请求
  useEffect(() => {
    if (pendingBindNode) {
      setEditingPort(null);
      setPreselectedNode(pendingBindNode);
      setPortCheck(null);
      setModalOpen(true);
      clearPendingBindNode();
    }
  }, [pendingBindNode, clearPendingBindNode]);

  // 合并静态配置与实时运行态为视图行模型
  const rows: PortRowViewModel[] = useMemo(() => {
    const statsMap = new Map(portStats.map((s) => [s.portId, s]));
    const nodeMap = new Map(config.nodes.map((n) => [n.name, n]));

    return config.ports.map((mapping) => {
      const stats = statsMap.get(mapping.id);
      const effectiveHops = getEffectiveHops(mapping);
      const isChain = effectiveHops.length > 1;
      const liveChain = stats?.activeChain ?? [];

      const hops: PortRowHopChip[] = effectiveHops.map((hop, idx) => {
        const isExit = idx === effectiveHops.length - 1;
        const roleLabel: PortRowHopChip['roleLabel'] = !isChain
          ? null
          : isExit
            ? '落地'
            : idx === 0
              ? '前置'
              : '中转';
        const isAuto = hop.mode === 'autoFastest';
        const liveName = liveChain[idx] || null;
        const currentNodeName = isAuto
          ? liveName
          : (liveName || hop.nodeName || null);

        let displayLabel: string;
        if (isAuto) {
          const region = hop.regionFilter?.trim() || '全部';
          displayLabel =
            mapping.enabled && liveName
              ? liveName
              : `自动选最快 · ${region}`;
        } else {
          displayLabel = currentNodeName ?? '未选择节点';
        }

        return {
          hopIndex: idx,
          roleLabel,
          isExit,
          isAuto,
          displayLabel,
          currentNodeName,
        };
      });

      const exitChip = hops[hops.length - 1];
      const displayNodeName = exitChip?.displayLabel ?? '未绑定节点';

      let subtitle: string;
      if (!mapping.enabled) {
        subtitle = isChain ? `已停用 · ${effectiveHops.length} 跳链式` : '已停用';
      } else if (isChain) {
        const preHint =
          effectiveHops[0].mode === 'autoFastest'
            ? `前置自动(${effectiveHops[0].regionFilter?.trim() || '全部'})`
            : `${effectiveHops.length} 跳链式`;
        subtitle = mapping.name
          ? `${preHint} · 最终出口 ${displayNodeName} · ${mapping.name}`
          : `${preHint} · 最终出口 ${displayNodeName}`;
      } else if (effectiveHops[0].mode === 'fixed') {
        subtitle = mapping.name ? `固定节点 · ${mapping.name}` : '固定节点';
      } else {
        const region = effectiveHops[0].regionFilter?.trim() || '全部';
        subtitle = mapping.name
          ? `自动选最快 · ${region} · ${mapping.name}`
          : `自动选最快 · ${region}`;
      }

      const cachedSingleNode =
        !isChain && exitChip?.currentNodeName
          ? nodeMap.get(exitChip.currentNodeName)
          : undefined;

      const delayMs = mapping.enabled
        ? (stats?.delayMs ?? cachedSingleNode?.delayMs ?? null)
        : null;
      const delayStatus: DelayStatus = mapping.enabled
        ? stats?.delayStatus && stats.delayStatus !== 'untested'
          ? stats.delayStatus
          : (cachedSingleNode?.delayStatus ?? 'untested')
        : 'untested';

      const totalBps = mapping.enabled ? (stats?.totalBps ?? 0) : 0;
      const speedText = mapping.enabled ? formatSpeed(totalBps) : '—';

      return {
        mapping,
        isChain,
        hops,
        displayNodeName,
        subtitle,
        delayMs,
        delayStatus,
        speedText,
        isIdle: mapping.enabled && totalBps <= 0,
        uploadBps: mapping.enabled ? (stats?.uploadBps ?? 0) : 0,
        downloadBps: mapping.enabled ? (stats?.downloadBps ?? 0) : 0,
        activeConnections: mapping.enabled ? (stats?.activeConnections ?? 0) : 0,
        isToggling: Boolean(togglingIds[mapping.id]),
        isTestingDelay: Boolean(testingPortIds[mapping.id]),
        isCopied: copiedId === mapping.id,
      };
    });
  }, [config.ports, config.nodes, portStats, togglingIds, testingPortIds, copiedId]);

  const suggestedPort = useMemo(
    () => suggestNextPort(config.ports),
    [config.ports],
  );

  const openCreateModal = useCallback(() => {
    setEditingPort(null);
    setPreselectedNode(config.nodes[0]?.name ?? null);
    setPortCheck(null);
    setModalOpen(true);
  }, [config.nodes]);

  const openEditModal = useCallback((mapping: PortMapping) => {
    setEditingPort(mapping);
    setPreselectedNode(null);
    setPortCheck(null);
    setModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    if (savingPort || quickImporting) return;
    setModalOpen(false);
    setEditingPort(null);
    setPreselectedNode(null);
    setPortCheck(null);
  }, [savingPort, quickImporting]);

  const checkPortAvailability = useCallback(
    async (port: number, allowLan: boolean, ignorePortId?: string) => {
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        setPortCheck({
          port,
          available: false,
          reason: '请输入有效的端口号（1024 - 65535）',
        });
        return;
      }
      setCheckingPort(true);
      try {
        const res = await tauriBridge.checkPort(port, allowLan, ignorePortId);
        setPortCheck(res);
      } catch (err) {
        setPortCheck({
          port,
          available: false,
          reason: extractErrorMessage(err),
        });
      } finally {
        setCheckingPort(false);
      }
    },
    [],
  );

  const savePort = useCallback(
    async (input: PortUpsertInput) => {
      setSavingPort(true);
      try {
        const snapshot = await tauriBridge.upsertPort(input);
        applySnapshot(snapshot);
        setModalOpen(false);
        setEditingPort(null);
        setPreselectedNode(null);
        const hopDesc =
          input.chainHops.length > 1 ? `（${input.chainHops.length} 跳链式）` : '';
        pushToast(
          'success',
          input.id
            ? `端口 ${input.port}${hopDesc} 配置已更新并生效`
            : `端口 ${input.port}${hopDesc} 已创建并生效`,
        );
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
      } finally {
        setSavingPort(false);
      }
    },
    [applySnapshot, pushToast],
  );

  /** 在落地卡片里一键粘贴住宅 IP / 分享链接并立即返回节点名 */
  const quickImportLanding = useCallback(
    async (
      rawInput: string,
      protocolHint: 'socks5' | 'http',
      customName: string | null,
    ): Promise<string | null> => {
      setQuickImporting(true);
      try {
        const result = await tauriBridge.quickImportLandingNode(
          rawInput,
          protocolHint,
          customName,
        );
        applySnapshot(result.snapshot);
        pushToast('success', `已识别并导入落地节点「${result.nodeName}」`);
        return result.nodeName;
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
        return null;
      } finally {
        setQuickImporting(false);
      }
    },
    [applySnapshot, pushToast],
  );

  const togglePort = useCallback(
    async (portId: string, enabled: boolean) => {
      setTogglingIds((prev) => ({ ...prev, [portId]: true }));
      try {
        const snapshot = await tauriBridge.togglePort(portId, enabled);
        applySnapshot(snapshot);
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
      } finally {
        setTogglingIds((prev) => ({ ...prev, [portId]: false }));
      }
    },
    [applySnapshot, pushToast],
  );

  const switchHop = useCallback(
    async (portId: string, hopIndex: number, nodeName: string) => {
      setPickerTarget(null);
      setTogglingIds((prev) => ({ ...prev, [portId]: true }));
      try {
        const snapshot = await tauriBridge.switchPortHop(portId, hopIndex, nodeName);
        applySnapshot(snapshot);
        pushToast('success', `已即时切换至「${nodeName}」`);
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
      } finally {
        setTogglingIds((prev) => ({ ...prev, [portId]: false }));
      }
    },
    [applySnapshot, pushToast],
  );

  const deletePort = useCallback(
    async (mapping: PortMapping) => {
      setDeletingPortId(mapping.id);
      try {
        const snapshot = await tauriBridge.deletePort(mapping.id);
        applySnapshot(snapshot);
        pushToast('info', `已删除端口 ${mapping.port}`);
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
      } finally {
        setDeletingPortId(null);
      }
    },
    [applySnapshot, pushToast],
  );

  const copyAddress = useCallback(
    async (
      mapping: PortMapping,
      options?: { useLanIp?: boolean; scheme?: 'none' | 'http' | 'socks5' },
    ) => {
      const addr = buildProxyAddress(mapping, {
        useLanIp: options?.useLanIp,
        lanIp: kernel.lanIp,
        scheme: options?.scheme ?? 'none',
      });
      try {
        await copyToClipboard(addr);
        setCopiedId(mapping.id);
        pushToast('success', `已复制代理地址：${addr}`);
        window.setTimeout(() => {
          setCopiedId((cur) => (cur === mapping.id ? null : cur));
        }, 1800);
      } catch {
        pushToast('error', '复制失败，请手动复制端口地址');
      }
    },
    [kernel.lanIp, pushToast],
  );

  /** 测试端口延迟（链式端口直测整条链端到端延迟，单跳端口测活跃出口节点） */
  const testRowDelay = useCallback(
    async (row: PortRowViewModel) => {
      if (!row.mapping.enabled) return;
      if (kernel.state !== 'running') {
        pushToast('warn', '内核未运行，请先启动内核后再测速');
        return;
      }

      setTestingPortIds((prev) => ({ ...prev, [row.mapping.id]: true }));
      try {
        const snapshot = await tauriBridge.testPortDelay(row.mapping.id);
        applySnapshot(snapshot);
      } catch (err) {
        pushToast('error', `测速失败：${extractErrorMessage(err)}`);
      } finally {
        setTestingPortIds((prev) => ({ ...prev, [row.mapping.id]: false }));
      }
    },
    [kernel.state, applySnapshot, pushToast],
  );

  return {
    rows,
    nodes: config.nodes,
    kernelState: kernel.state,
    kernelBusy,
    startKernel,
    openImport,
    lanIp: kernel.lanIp,
    suggestedPort,
    modalOpen,
    editingPort,
    preselectedNode,
    savingPort,
    quickImporting,
    portCheck,
    checkingPort,
    pickerTarget,
    deletingPortId,
    setPickerTarget,
    openCreateModal,
    openEditModal,
    closeModal,
    checkPortAvailability,
    savePort,
    quickImportLanding,
    togglePort,
    switchHop,
    deletePort,
    copyAddress,
    testRowDelay,
  };
}
