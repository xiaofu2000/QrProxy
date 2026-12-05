import { useCallback, useMemo, useState } from 'react';
import { aggregateSubscriptionSummary } from '../models/formatters';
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

/**
 * 订阅管理视图 ViewModel：负责机场订阅拉取、刷新、手动节点导入及剩余流量汇总
 */
export function useSubscriptionsViewModel({
  config,
  applySnapshot,
  pushToast,
}: UseSubscriptionsViewModelParams) {
  const [urlInput, setUrlInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [adding, setAdding] = useState(false);

  const [refreshingIds, setRefreshingIds] = useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualContent, setManualContent] = useState('');
  const [importingManual, setImportingManual] = useState(false);

  /** 侧边栏左下角展示的汇总流量与到期时间 */
  const sidebarSummary = useMemo(
    () => aggregateSubscriptionSummary(config.subscriptions),
    [config.subscriptions],
  );

  const submitSubscription = useCallback(async () => {
    const trimmedUrl = urlInput.trim();
    if (!trimmedUrl) {
      pushToast('warn', '请先粘贴机场订阅链接');
      return;
    }
    setAdding(true);
    try {
      const snapshot = await tauriBridge.addSubscription(
        nameInput.trim() || null,
        trimmedUrl,
      );
      applySnapshot(snapshot);
      setUrlInput('');
      setNameInput('');
      pushToast('success', '订阅导入成功，已拉取节点列表');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setAdding(false);
    }
  }, [urlInput, nameInput, applySnapshot, pushToast]);

  const refreshOne = useCallback(
    async (sub: Subscription) => {
      if (!sub.url) return;
      setRefreshingIds((prev) => ({ ...prev, [sub.id]: true }));
      try {
        const snapshot = await tauriBridge.refreshSubscription(sub.id);
        applySnapshot(snapshot);
        pushToast('success', `订阅「${sub.name}」已更新`);
      } catch (err) {
        pushToast('error', `刷新失败：${extractErrorMessage(err)}`);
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
    for (const sub of remoteSubs) {
      await refreshOne(sub);
    }
  }, [config.subscriptions, pushToast, refreshOne]);

  const removeSubscription = useCallback(
    async (sub: Subscription) => {
      setDeletingIds((prev) => ({ ...prev, [sub.id]: true }));
      try {
        const snapshot = await tauriBridge.deleteSubscription(sub.id);
        applySnapshot(snapshot);
        pushToast('info', `已删除订阅「${sub.name}」`);
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
      } finally {
        setDeletingIds((prev) => ({ ...prev, [sub.id]: false }));
      }
    },
    [applySnapshot, pushToast],
  );

  const submitManualImport = useCallback(async () => {
    const content = manualContent.trim();
    if (!content) {
      pushToast('warn', '请粘贴 Clash YAML 或节点分享链接');
      return;
    }
    setImportingManual(true);
    try {
      const snapshot = await tauriBridge.importManualNodes(
        manualName.trim() || null,
        content,
      );
      applySnapshot(snapshot);
      setManualModalOpen(false);
      setManualName('');
      setManualContent('');
      pushToast('success', '手动节点导入成功');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setImportingManual(false);
    }
  }, [manualContent, manualName, applySnapshot, pushToast]);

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
    urlInput,
    setUrlInput,
    nameInput,
    setNameInput,
    adding,
    refreshingIds,
    deletingIds,
    manualModalOpen,
    setManualModalOpen,
    manualName,
    setManualName,
    manualContent,
    setManualContent,
    importingManual,
    submitSubscription,
    refreshOne,
    refreshAll,
    removeSubscription,
    submitManualImport,
    copySubscriptionUrl,
  };
}
