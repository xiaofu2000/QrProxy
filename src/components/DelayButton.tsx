import React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { getDelayLevel } from '../models/formatters';
import type { DelayStatus } from '../models/types';

interface DelayButtonProps {
  delayMs: number | null;
  status: DelayStatus;
  /** 正在测速 */
  testing: boolean;
  /** 当前无法测速（端口已停用 / 内核未运行）：显示「—」并禁用 */
  unavailable?: boolean;
  /** 悬停说明，如「点击重测整条链路的端到端延迟」 */
  title: string;
  ariaLabel: string;
  onTest: () => void;
}

/**
 * 延迟显示 + 重测按钮：数值旁常驻一个刷新小图标，表明「这是可以点的」。
 * 端口行与节点行共用，避免「延迟数字其实是个按钮」这种隐藏交互。
 */
export const DelayButton: React.FC<DelayButtonProps> = ({
  delayMs,
  status,
  testing,
  unavailable = false,
  title,
  ariaLabel,
  onTest,
}) => {
  const level = getDelayLevel(delayMs, status);
  const color = unavailable
    ? 'var(--text-muted)'
    : level === 'good'
      ? 'var(--success-text)'
      : level === 'medium'
        ? 'var(--warn-text)'
        : level === 'poor' || level === 'timeout'
          ? 'var(--danger-text)'
          : 'var(--text-muted)';

  const text = unavailable
    ? '—'
    : status === 'timeout'
      ? '超时'
      : status === 'ok' && delayMs
        ? `${delayMs} ms`
        : '测速';

  return (
    <button
      type="button"
      disabled={unavailable || testing}
      onClick={onTest}
      title={title}
      aria-label={ariaLabel}
      className="font-mono-tabular inline-flex min-w-[84px] shrink-0 cursor-pointer items-center justify-end gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-default disabled:hover:bg-transparent"
      style={{ color }}
    >
      {testing ? (
        <>
          <span>测速中</span>
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        </>
      ) : (
        <>
          <span>{text}</span>
          {!unavailable && (
            <RefreshCw className="h-3 w-3 opacity-60" aria-hidden="true" />
          )}
        </>
      )}
    </button>
  );
};
