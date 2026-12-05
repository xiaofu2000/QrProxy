import React, { useEffect, useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { ProxyNode } from '../models/types';

interface NodePickerModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  currentNodeName: string | null;
  disabledNodeNames?: string[];
  nodes: ProxyNode[];
  onSelect: (nodeName: string) => void;
  onClose: () => void;
}

/**
 * 端口行内点击节点胶囊后弹出的“即时换节点”选择器（支持单跳与链式任意跳，自动禁止同链重复节点）
 */
export const NodePickerModal: React.FC<NodePickerModalProps> = ({
  open,
  title,
  subtitle,
  currentNodeName,
  disabledNodeNames = [],
  nodes,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const disabledSet = useMemo(
    () => new Set(disabledNodeNames),
    [disabledNodeNames],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.protocol.toLowerCase().includes(q),
    );
  }, [nodes, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[75vh] w-full max-w-[430px] flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0 pr-2">
            <h3
              className="truncate text-[15px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {title}
            </h3>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="cursor-pointer rounded-lg p-1.5 hover:bg-black/5"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索节点名称或协议..."
              className="w-full rounded-lg border py-1.5 pr-3 pl-8 text-[13px] focus:border-blue-500 focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        </div>

        <div
          className="flex-1 divide-y overflow-y-auto border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {filtered.length === 0 ? (
            <div
              className="py-10 text-center text-[13px]"
              style={{ color: 'var(--text-muted)' }}
            >
              未找到匹配的节点
            </div>
          ) : (
            filtered.map((node) => {
              const isCurrent = node.name === currentNodeName;
              const isConflict = !isCurrent && disabledSet.has(node.name);
              return (
                <button
                  key={node.name}
                  type="button"
                  disabled={isConflict}
                  onClick={() => onSelect(node.name)}
                  className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-45"
                  style={{
                    backgroundColor: isCurrent
                      ? 'var(--accent-soft)'
                      : 'transparent',
                  }}
                >
                  <div className="min-w-0 flex-1 pr-3">
                    <div
                      className="truncate text-[13.5px] font-medium"
                      style={{
                        color: isCurrent
                          ? 'var(--accent)'
                          : 'var(--text-primary)',
                      }}
                    >
                      {node.name}
                    </div>
                    <div
                      className="text-[11px] uppercase"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {node.protocol}
                      {isConflict ? ' · 已在同链其他跳中使用' : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    {node.delayStatus === 'ok' && node.delayMs ? (
                      <span className="font-mono-tabular text-[12px] text-emerald-600">
                        {node.delayMs} ms
                      </span>
                    ) : node.delayStatus === 'timeout' ? (
                      <span className="text-[12px] text-red-500">超时</span>
                    ) : null}
                    {isCurrent && (
                      <Check
                        className="h-4 w-4"
                        style={{ color: 'var(--accent)' }}
                      />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
