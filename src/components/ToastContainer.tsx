import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastItem } from '../models/types';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

/**
 * 右下角非侵入式轻提示容器（层级高于所有弹窗；可带一个操作按钮，如「撤销」）
 */
export const ToastContainer: React.FC<ToastContainerProps> = ({
  toasts,
  onDismiss,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-5 bottom-5 z-[70] flex max-w-[380px] flex-col gap-2"
    >
      {toasts.map((toast) => {
        const iconMap = {
          success: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />,
          info: <Info className="h-4 w-4 shrink-0 text-blue-500" />,
          warn: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />,
          error: <XCircle className="h-4 w-4 shrink-0 text-red-500" />,
        };

        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] shadow-lg"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="mt-0.5">{iconMap[toast.kind]}</div>
            <p className="min-w-0 flex-1 break-words leading-snug">
              {toast.message}
            </p>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  onDismiss(toast.id);
                }}
                className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[13px] font-semibold transition-colors hover:bg-black/[0.05] focus-visible:outline-2 focus-visible:outline-blue-500"
                style={{ color: 'var(--accent)' }}
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="关闭提示"
              className="mt-0.5 cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
