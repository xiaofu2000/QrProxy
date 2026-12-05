import { useCallback, useMemo, useState } from 'react';
import { getEffectiveHops } from '../models/formatters';
import type {
  AppConfig,
  AppSnapshot,
  KernelStatus,
  ProxyNode,
  PushToast,
} from '../models/types';
import { extractErrorMessage, tauriBridge } from '../services/tauriBridge';

export type NodeSortMode = 'default' | 'latency';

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

/**
 * 节点列表视图 ViewModel：负责搜索筛选、协议过滤、延迟排序与并发测速
 */
export function useNodesViewModel({
  config,
  kernel,
  updateNodesInConfig,
  updateSingleNodeInConfig,
  requestBindPortForNode,
  openImport,
  pushToast,
}: UseNodesViewModelParams) {
  const [searchQuery, setSearchQuery] = useState('');
  const [protocolFilter, setProtocolFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<NodeSortMode>('default');
  const [testingAll, setTestingAll] = useState(false);
  const [testingNames, setTestingNames] = useState<Record<string, boolean>>({});

  /** 每个节点当前已被哪些本地端口绑定（包含单跳及链式代理任一跳） */
  const boundPortsByNode = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const p of config.ports) {
      const hops = getEffectiveHops(p);
      for (const hop of hops) {
        if (hop.mode === 'fixed' && hop.nodeName) {
          const list = map.get(hop.nodeName) ?? [];
          if (!list.includes(p.port)) {
            list.push(p.port);
            map.set(hop.nodeName, list);
          }
        }
      }
    }
    return map;
  }, [config.ports]);

  /** 所属订阅名称映射 */
  const subscriptionNameMap = useMemo(() => {
    return new Map(config.subscriptions.map((s) => [s.id, s.name]));
  }, [config.subscriptions]);

  /** 当前存在的全部协议类型列表 */
  const availableProtocols = useMemo(() => {
    const set = new Set<string>();
    for (const n of config.nodes) {
      if (n.protocol) set.add(n.protocol.toUpperCase());
    }
    return Array.from(set).sort();
  }, [config.nodes]);

  /** 经过搜索、协议筛选和排序后的节点列表 */
  const filteredNodes = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    const list = config.nodes.filter((n) => {
      if (
        protocolFilter !== 'all' &&
        n.protocol.toUpperCase() !== protocolFilter
      ) {
        return false;
      }
      if (!keyword) return true;
      return (
        n.name.toLowerCase().includes(keyword) ||
        n.server.toLowerCase().includes(keyword) ||
        n.protocol.toLowerCase().includes(keyword)
      );
    });

    if (sortMode === 'latency') {
      return [...list].sort((a, b) => {
        const aVal = a.delayStatus === 'ok' && a.delayMs ? a.delayMs : 999_999;
        const bVal = b.delayStatus === 'ok' && b.delayMs ? b.delayMs : 999_999;
        return aVal - bVal;
      });
    }
    return list;
  }, [config.nodes, searchQuery, protocolFilter, sortMode]);

  const testSingleNode = useCallback(
    async (nodeName: string) => {
      if (kernel.state !== 'running') {
        pushToast('warn', '请先启动 mihomo 内核后再进行测速');
        return;
      }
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
    [kernel.state, pushToast, updateSingleNodeInConfig],
  );

  const testAllNodes = useCallback(async () => {
    if (config.nodes.length === 0) {
      pushToast('info', '当前暂无可测速节点');
      return;
    }
    if (kernel.state !== 'running') {
      pushToast('warn', '请先启动 mihomo 内核后再进行批量测速');
      return;
    }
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
  }, [config.nodes.length, kernel.state, pushToast, updateNodesInConfig]);

  return {
    openImport,
    totalCount: config.nodes.length,
    filteredNodes,
    availableProtocols,
    boundPortsByNode,
    subscriptionNameMap,
    searchQuery,
    setSearchQuery,
    protocolFilter,
    setProtocolFilter,
    sortMode,
    setSortMode,
    testingAll,
    testingNames,
    testSingleNode,
    testAllNodes,
    bindPortForNode: requestBindPortForNode,
  };
}
