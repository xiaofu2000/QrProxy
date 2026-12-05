import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useEscapeKey } from './useEscapeKey';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** 正文：说明这个操作会做什么 */
  body: React.ReactNode;
  /** 影响清单的标题，如「这些端口正在用其中的节点，会被停用并标记待重选：」 */
  impactTitle?: string;
  /** 影响清单（为空时不显示影响区块） */
  impactItems?: string[];
  confirmLabel: string;
  /** 危险操作：确认按钮为红色 */
  danger?: boolean;
  /** 执行中：按钮禁用，遮罩与 Esc 不可关闭 */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * 通用确认框：先说清楚影响再执行不可撤销的操作（删除来源、删除节点等）。
 * 层级 z-[60]；Esc 走 useEscapeKey（叠层时只关最上层）；打开时默认聚焦「取消」，避免误按回车直接执行。
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  body,
  impactTitle,
  impactItems = [],
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEscapeKey(open, () => {
    if (!busy) onCancel();
  });

  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/35 px-4 pt-[14vh] pb-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="flex w-full max-w-[420px] flex-col gap-3 rounded-2xl border p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <h3
          id={titleId}
          className="text-[15.5px] font-semibold break-words"
          style={{ color: 'var(--text-primary)' }}
        >
          {title}
        </h3>
        <div
          id={bodyId}
          className="text-[13px] leading-relaxed break-words"
          style={{ color: 'var(--text-secondary)' }}
        >
          {body}
        </div>

        {impactItems.length > 0 && (
          <div
            className="rounded-lg px-3 py-2.5 text-[13px]"
            style={{
              backgroundColor: 'var(--warn-bg)',
              color: 'var(--warn-text)',
            }}
          >
            {impactTitle && (
              <div className="mb-1 flex items-start gap-1.5 font-medium">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{impactTitle}</span>
              </div>
            )}
            <ul className="max-h-[140px] space-y-0.5 overflow-y-auto pl-5">
              {impactItems.map((item) => (
                <li key={item} className="font-mono-tabular truncate text-[12.5px]">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="cursor-pointer rounded-lg border px-4 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
            style={{ backgroundColor: danger ? '#dc2626' : 'var(--accent)' }}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
