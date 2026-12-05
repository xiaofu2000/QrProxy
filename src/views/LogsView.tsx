import React, { useEffect, useRef } from 'react';
import { Copy, Search, Trash2 } from 'lucide-react';
import type {
  LogLevelFilter,
  useLogsViewModel,
} from '../viewmodels/useLogsViewModel';

interface LogsViewProps {
  vm: ReturnType<typeof useLogsViewModel>;
}

const LEVELS: Array<{ id: LogLevelFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'info', label: '信息' },
  { id: 'warn', label: '警告' },
  { id: 'error', label: '错误' },
];

/**
 * 实时日志视图：展示应用操作记录与 mihomo 内核输出
 */
export const LogsView: React.FC<LogsViewProps> = ({ vm }) => {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (vm.autoScroll && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'auto' });
    }
  }, [vm.filteredLogs.length, vm.autoScroll]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 顶部标题与工具栏 */}
      <div className="flex shrink-0 items-center justify-between px-6 pt-5 pb-3">
        <div className="flex items-baseline gap-2.5">
          <h2
            className="text-[18px] font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            运行日志
          </h2>
          <span
            className="tabular-nums text-[12.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {vm.filteredLogs.length} / {vm.totalLogs} 条
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px]">
            <input
              type="checkbox"
              checked={vm.autoScroll}
              onChange={(e) => vm.setAutoScroll(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-blue-600"
            />
            <span style={{ color: 'var(--text-secondary)' }}>自动滚动</span>
          </label>

          <button
            type="button"
            disabled={vm.filteredLogs.length === 0}
            onClick={vm.copyFilteredLogs}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:bg-black/[0.03] disabled:opacity-45"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Copy className="h-3.5 w-3.5" />
            <span>复制</span>
          </button>

          <button
            type="button"
            disabled={vm.totalLogs === 0}
            onClick={vm.clearLogs}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:bg-black/[0.03] disabled:opacity-45"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>清空</span>
          </button>
        </div>
      </div>

      {/* 过滤栏 */}
      <div className="flex shrink-0 items-center gap-2 px-6 pb-3">
        <div
          className="flex items-center rounded-lg p-0.5"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          {LEVELS.map((lv) => (
            <button
              key={lv.id}
              type="button"
              onClick={() => vm.setLevelFilter(lv.id)}
              className="cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors"
              style={{
                backgroundColor:
                  vm.levelFilter === lv.id ? 'var(--bg-surface)' : 'transparent',
                color:
                  vm.levelFilter === lv.id
                    ? 'var(--text-primary)'
                    : 'var(--text-muted)',
              }}
            >
              {lv.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={vm.keyword}
            onChange={(e) => vm.setKeyword(e.target.value)}
            placeholder="过滤日志关键词..."
            className="w-full rounded-lg border py-1.5 pr-3 pl-8 text-[12.5px] focus:border-blue-500 focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
      </div>

      {/* 日志控制台 */}
      <div className="flex-1 overflow-hidden px-6 pb-6">
        <div
          className="font-mono-tabular h-full overflow-y-auto rounded-xl border p-3.5 text-[12px] leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {vm.filteredLogs.length === 0 ? (
            <div
              className="flex h-full items-center justify-center text-[13px]"
              style={{ color: 'var(--text-muted)' }}
            >
              暂无匹配的日志记录
            </div>
          ) : (
            <div className="space-y-1">
              {vm.filteredLogs.map((entry) => {
                const levelColor =
                  entry.level === 'error'
                    ? 'var(--danger-text)'
                    : entry.level === 'warn'
                      ? 'var(--warn-text)'
                      : 'var(--accent)';

                return (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2 break-all"
                  >
                    <span
                      className="shrink-0 opacity-70"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {entry.timestamp}
                    </span>
                    <span
                      className="w-[54px] shrink-0 text-center text-[10.5px] font-semibold uppercase"
                      style={{ color: levelColor }}
                    >
                      {entry.source === 'app' ? '应用' : '内核'}
                    </span>
                    <span
                      className="min-w-0 flex-1"
                      style={{
                        color:
                          entry.level === 'error'
                            ? 'var(--danger-text)'
                            : 'var(--text-primary)',
                      }}
                    >
                      {entry.message}
                    </span>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
