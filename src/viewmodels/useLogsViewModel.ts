import { useCallback, useMemo, useState } from 'react';
import type { LogEntry, ToastItem } from '../models/types';
import {
  copyToClipboard,
  extractErrorMessage,
  tauriBridge,
} from '../services/tauriBridge';

export type LogLevelFilter = 'all' | 'info' | 'warn' | 'error';

interface UseLogsViewModelParams {
  logs: LogEntry[];
  clearLogsLocally: () => void;
  pushToast: (kind: ToastItem['kind'], message: string) => void;
}

/**
 * 日志视图 ViewModel：负责实时日志筛选、搜索、清空与一键复制
 */
export function useLogsViewModel({
  logs,
  clearLogsLocally,
  pushToast,
}: UseLogsViewModelParams) {
  const [levelFilter, setLevelFilter] = useState<LogLevelFilter>('all');
  const [keyword, setKeyword] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);

  const filteredLogs = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return logs.filter((item) => {
      if (levelFilter !== 'all' && item.level !== levelFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.message.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q)
      );
    });
  }, [logs, levelFilter, keyword]);

  const clearLogs = useCallback(async () => {
    try {
      await tauriBridge.clearLogs();
      clearLogsLocally();
      pushToast('info', '日志已清空');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    }
  }, [clearLogsLocally, pushToast]);

  const copyFilteredLogs = useCallback(async () => {
    const text = filteredLogs
      .map(
        (l) =>
          `[${l.timestamp}] [${l.source.toUpperCase()}] [${l.level.toUpperCase()}] ${l.message}`,
      )
      .join('\n');
    try {
      await copyToClipboard(text);
      pushToast('success', `已复制 ${filteredLogs.length} 条日志`);
    } catch {
      pushToast('error', '复制日志失败');
    }
  }, [filteredLogs, pushToast]);

  return {
    totalLogs: logs.length,
    filteredLogs,
    levelFilter,
    setLevelFilter,
    keyword,
    setKeyword,
    autoScroll,
    setAutoScroll,
    clearLogs,
    copyFilteredLogs,
  };
}
