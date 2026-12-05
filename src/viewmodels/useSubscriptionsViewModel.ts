import { useCallback, useMemo, useState } from 'react';
import { aggregateSubscriptionSummary } from '../models/formatters';
import { findAffectedPorts, formatAffectedPort } from '../models/nodeUsage';
import type { AppConfig, AppSnapshot, Subscription, ToastItem } from '../models/types';
import {
  copyToClipboard,
  extractErrorMessage,
  tauriBridge,
} from '../services/tauriBridge';

interface UseSubscriptionsViewModelParams {
  config: AppConfig;
  applySnapshot: (snapshot: AppSnapshot) => void;
  pushToast: (kind: ToastItem['kind'], message: string) => void;
}

/** 待确认删除的来源 */
export interface PendingSourceRemoval {
  subscription: Subscription;
  /** 该来源当前实际拥有的节点数 */
  nodeCount: number;
  /** 受影响端口的展示文本（「8888 · 备注」） */
  affectedPorts: string[];
}

/**
 * 节点来源（远程订阅 / 粘贴导入的节点组）ViewModel：负责订阅刷新、复制链接、
 * 带影响说明的来源删除，以及侧边栏的剩余流量汇总。新增来源统一走「导入节点」弹窗。
 */
export function useSubscriptionsViewModel({
  config,
  applySnapshot,
  pushToast,
}: UseSubscriptionsViewModelParams) {
  const [refreshingIds, setRefreshingIds] = useState<Record<string, boolean>>({});
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<PendingSourceRemoval | null>(null);
  const [removing, setRemoving] = useState(false);

  /** 侧边栏左下角展示的汇总流量与到期时间 */
  const sidebarSummary = useMemo(
    () => aggregateSubscriptionSummary(config.subscriptions),
    [config.subscriptions],
  );

  /** 是否存在可刷新的远程订阅 */
  const hasRemote = useMemo(
    () => config.subscriptions.some((s) => Boolean(s.url)),
    [config.subscriptions],
  );

  const refreshOne = useCallback(
    async (sub: Subscription) => {
      if (!sub.url) return;
      setRefreshingIds((prev) => ({ ...prev, [sub.id]: true }));
      try {
        const snapshot = await tauriBridge.refreshSubscription(sub.id);
        applySnapshot(snapshot);
        pushToast('success', `订阅「${sub.name}」已更新`);
      } catch (err) {
        pushToast('error', `「${sub.name}」更新失败：${extractErrorMessage(err)}`);
      } finally {
        setRefreshingIds((prev) => ({ ...prev, [sub.id]: false }));
      }
    },
    [applySnapshot, pushToast],
  );

  const refreshAll = useCallback(async () => {
    const remoteSubs = config.subscriptions.filter((s) => Boolean(s.url));
    if (remoteSubs.length === 0) {
      pushToast('info', '暂无可刷新的远程订阅');
      return;
    }
    setRefreshingAll(true);
    try {
      for (const sub of remoteSubs) {
        await refreshOne(sub);
      }
    } finally {
      setRefreshingAll(false);
    }
  }, [config.subscriptions, pushToast, refreshOne]);

  /** 点击来源的删除按钮：先计算影响并弹确认框 */
  const requestRemoveSubscription = useCallback(
    (sub: Subscription) => {
      const names = config.nodes
        .filter((n) => n.subscriptionId === sub.id)
        .map((n) => n.name);
      const affected = findAffectedPorts(config.ports, names);
      setPendingRemoval({
        subscription: sub,
        nodeCount: names.length,
        affectedPorts: affected.map(formatAffectedPort),
      });
    },
    [config.nodes, config.ports],
  );

  const cancelRemoveSubscription = useCallback(() => {
    if (removing) return;
    setPendingRemoval(null);
  }, [removing]);

  /** 确认删除来源（连同其节点；依赖这些节点的已启用端口由后端停用） */
  const confirmRemoveSubscription = useCallback(async () => {
    if (!pendingRemoval) return;
    const { subscription: sub, affectedPorts } = pendingRemoval;
    setRemoving(true);
    try {
      const snapshot = await tauriBridge.deleteSubscription(sub.id);
      applySnapshot(snapshot);
      setPendingRemoval(null);
      pushToast(
        'info',
        affectedPorts.length > 0
          ? `已删除来源「${sub.name}」，${affectedPorts.length} 个端口待重选节点`
          : `已删除来源「${sub.name}」`,
      );
    } catch (err) {
      pushToast('error', `删除来源失败：${extractErrorMessage(err)}`);
    } finally {
      setRemoving(false);
    }
  }, [pendingRemoval, applySnapshot, pushToast]);

  const copySubscriptionUrl = useCallback(
    async (url: string) => {
      try {
        await copyToClipboard(url);
        pushToast('success', '已复制订阅链接');
      } catch {
        pushToast('error', '复制订阅链接失败');
      }
    },
    [pushToast],
  );

  return {
    subscriptions: config.subscriptions,
    sidebarSummary,
    hasRemote,
    refreshingIds,
    refreshingAll,
    refreshOne,
    refreshAll,
    copySubscriptionUrl,
    pendingRemoval,
    removing,
    requestRemoveSubscription,
    cancelRemoveSubscription,
    confirmRemoveSubscription,
  };
}
