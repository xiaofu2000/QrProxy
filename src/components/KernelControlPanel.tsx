import React, { useId } from 'react';
import { Play, Power, RotateCw, ScrollText } from 'lucide-react';
import type { KernelStatus } from '../models/types';

interface KernelControlPanelProps {
  /** 浮层元素 id（供状态按钮的 aria-controls 引用） */
  id: string;
  kernel: KernelStatus;
  /** 启动/停止/重启请求进行中 */
  kernelBusy: boolean;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onViewLogs: () => void;
}

/**
 * 生成内核状态的一行详情：运行中显示版本 · PID · 控制端地址，其余状态显示对应说明
 */
function kernelDetail(kernel: KernelStatus): string {
  switch (kernel.state) {
    case 'running':
      return [
        kernel.version ?? '未知版本',
        `PID ${kernel.pid ?? '-'}`,
        kernel.controllerAddr ?? '-',
      ].join(' · ');
    case 'starting':
      return '正在启动…';
    case 'error':
      return kernel.errorMessage ?? 'mihomo 启动异常';
    default:
      return '已停止，所有端口已释放';
  }
}

const SECONDARY_BTN =
  'inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * 顶栏内核控制浮层（右对齐挂在状态徽章下方）：
 * 运行中可重启 / 停止并释放端口，未运行或异常可启动；底部可跳到内核日志
 */
export const KernelControlPanel: React.FC<KernelControlPanelProps> = ({
  id,
  kernel,
  kernelBusy,
  onStart,
  onStop,
  onRestart,
  onViewLogs,
}) => {
  const titleId = useId();
  const disabled = kernelBusy || kernel.state === 'starting';
  const running = kernel.state === 'running';

  return (
    <div
      id={id}
      role="dialog"
      aria-labelledby={titleId}
      className="absolute top-full right-0 z-30 mt-2 flex w-[280px] max-w-[calc(100vw-2.5rem)] flex-col gap-2.5 rounded-xl border p-3.5 shadow-lg"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="min-w-0">
        <div
          id={titleId}
          className="text-[13.5px] font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          mihomo 内核
        </div>
        <div
          className="font-mono-tabular mt-0.5 text-[12px] break-all"
          style={{
            color:
              kernel.state === 'error' ? 'var(--danger-text)' : 'var(--text-muted)',
          }}
        >
          {kernelDetail(kernel)}
        </div>
      </div>

      {running ? (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={onRestart}
            className={SECONDARY_BTN}
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>重启</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={onStop}
            className={SECONDARY_BTN}
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--danger-text)',
            }}
          >
            <Power className="h-3.5 w-3.5" aria-hidden="true" />
            <span>停止并释放端口</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={onStart}
          className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          <span>启动内核</span>
        </button>
      )}

      <button
        type="button"
        onClick={onViewLogs}
        className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500"
        style={{ color: 'var(--text-secondary)' }}
      >
        <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
        <span>查看内核日志</span>
      </button>
    </div>
  );
};
