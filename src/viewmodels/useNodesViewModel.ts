import { useCallback, useMemo, useState } from 'react';
import {
  buildNodeGroups,
  type NodeSortMode,
} from '../models/nodeGroups';
import {
  collectNodeUsages,
  findAffectedPorts,
  formatAffectedPort,
} from '../models/nodeUsage';
import type {
  AppConfig,
  AppSnapshot,
  KernelStatus,
  ProxyNode,
  PushToast,
} from '../models/types';
import { extractErrorMessage, tauriBridge } from '../services/tauriBridge';

interface UseNodesViewModelParams {
  config: AppConfig;
  kernel: KernelStatus;
  updateNodesInConfig: (nodes: ProxyNode[]) => void;
  updateSingleNodeInConfig: (node: ProxyNode) => void;
  requestBindPortForNode: (nodeName: string) => void;
  /** 删除单个节点（tauriBridge.deleteNode）后用返回的快照刷新全局状态 */
  applySnapshot: (snapshot: AppSnapshot) => void;
  /** 打开全局「导入节点」弹窗 */
  openImport: () => void;
  pushToast: PushToast;
}

/** 待确认删除的单个节点 */
interface PendingNodeDelete {
  node: ProxyNode;
  /** 受影响端口的展示文本（「8888 · 备注」） */
  affectedPorts: string[];
  /** 是所属来源的最后一个节点时为来源名（删除后来源会被后端一并移除），否则为 null */
  emptiesSource: string | null;
}

/**
 * 节点页 ViewModel：负责按来源分组、搜索、延迟排序、分组折叠、并发测速与删除单个节点
 */
export function useNodesViewModel({
  config,
  kernel,
  updateNodesInConfig,
  updateSingleNodeInConfig,
  requestBindPortForNode,
  applySnapshot,
  openImport,
  pushToast,
}: UseNodesViewModelParams) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<NodeSortMode>('default');
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [testingAll, setTestingAll] = useState(false);
  const [testingNames, setTestingNames] = useState<Record<string, boolean>>({});
  const [pendingDelete, setPendingDelete] = useState<PendingNodeDelete | null>(null);
  const [deletingNode, setDeletingNode] = useState(false);

  /** 每个节点被哪些端口的哪一跳使用（如 :8888 前置） */
  const usagesByNode = useMemo(() => collectNodeUsages(config.ports), [config.ports]);

  /** 按来源分组、经搜索与排序后的节点 */
  const groups = useMemo(
    () => buildNodeGroups(config.subscriptions, config.nodes, searchQuery, sortMode),
    [config.subscriptions, config.nodes, searchQuery, sortMode],
  );

  /** 搜索命中的节点总数 */
  const matchedCount = useMemo(
    () => groups.reduce((acc, g) => acc + g.nodes.length, 0),
    [groups],
  );

  const toggleGroup = useCallback((groupId: string) => {
    setCollapsedIds((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  }, []);

  /** 测速前确认内核在运行；未运行时提示并返回 false */
  const ensureKernelRunning = useCallback(() => {
    if (kernel.state === 'running') return true;
    pushToast('warn', '内核未运行，先在右上角启动内核再测速');
    return false;
  }, [kernel.state, pushToast]);

  const testSingleNode = useCallback(
    async (nodeName: string) => {
      if (!ensureKernelRunning()) return;
      setTestingNames((prev) => ({ ...prev, [nodeName]: true }));
      try {
        const updated = await tauriBridge.testNodeDelay(nodeName);
        updateSingleNodeInConfig(updated);
      } catch (err) {
        pushToast('error', `测速失败：${extractErrorMessage(err)}`);
      } finally {
        setTestingNames((prev) => ({ ...prev, [nodeName]: false }));
      }
    },
    [ensureKernelRunning, pushToast, updateSingleNodeInConfig],
  );

  const testAllNodes = useCallback(async () => {
    if (config.nodes.length === 0) {
      pushToast('info', '当前暂无可测速节点');
      return;
    }
    if (!ensureKernelRunning()) return;
    setTestingAll(true);
    try {
      const updated = await tauriBridge.testAllNodesDelay();
      updateNodesInConfig(updated);
      const reachable = updated.filter((n) => n.delayStatus === 'ok').length;
      pushToast('success', `测速完成：${reachable} / ${updated.length} 个节点可用`);
    } catch (err) {
      pushToast('error', `批量测速失败：${extractErrorMessage(err)}`);
    } finally {
      setTestingAll(false);
    }
  }, [config.nodes.length, ensureKernelRunning, pushToast, updateNodesInConfig]);

  /** 点击节点行的删除按钮：先弹确认框说明影响 */
  const requestDeleteNode = useCallback(
    (node: ProxyNode) => {
      const affected = findAffectedPorts(config.ports, [node.name]);
      const siblings = config.nodes.filter(
        (n) => n.subscriptionId === node.subscriptionId,
      ).length;
      const source = config.subscriptions.find((s) => s.id === node.subscriptionId);
      setPendingDelete({
        node,
        affectedPorts: affected.map(formatAffectedPort),
        emptiesSource: siblings <= 1 && source ? source.name : null,
      });
    },
    [config.ports, config.nodes, config.subscriptions],
  );

  const cancelDeleteNode = useCallback(() => {
    if (deletingNode) return;
    setPendingDelete(null);
  }, [deletingNode]);

  const confirmDeleteNode = useCallback(async () => {
    if (!pendingDelete) return;
    const { node, affectedPorts } = pendingDelete;
    setDeletingNode(true);
    try {
      const snapshot = await tauriBridge.deleteNode(node.name);
      applySnapshot(snapshot);
      setPendingDelete(null);
      pushToast(
        'info',
        affectedPorts.length > 0
          ? `已删除节点「${node.name}」，${affectedPorts.length} 个端口待重选节点`
          : `已删除节点「${node.name}」`,
      );
    } catch (err) {
      pushToast('error', `删除节点失败：${extractErrorMessage(err)}`);
    } finally {
      setDeletingNode(false);
    }
  }, [pendingDelete, applySnapshot, pushToast]);

  return {
    openImport,
    totalCount: config.nodes.length,
    sourceCount: config.subscriptions.length,
    groups,
    matchedCount,
    usagesByNode,
    searchQuery,
    setSearchQuery,
    sortMode,
    setSortMode,
    collapsedIds,
    toggleGroup,
    testingAll,
    testingNames,
    testSingleNode,
    testAllNodes,
    bindPortForNode: requestBindPortForNode,
    pendingDelete,
    deletingNode,
    requestDeleteNode,
    cancelDeleteNode,
    confirmDeleteNode,
  };
}
