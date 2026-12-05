import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { KernelStatus } from '../models/types';

interface HeaderBarProps {
  kernel: KernelStatus;
  /** 启动/停止/重启请求进行中 */
  kernelBusy: boolean;
  onStartKernel: () => void;
  onStopKernel: () => void;
  onRestartKernel: () => void;
  onViewLogs: () => void;
}

/**
 * 顶部状态栏：左侧显示应用标识与标题，右侧展示 mihomo 内核实时运行状态徽章
 * （公共约定：props 已固定；徽章点开的内核控制浮层待实现，暂时点击跳到日志）
 */
export const HeaderBar: React.FC<HeaderBarProps> = ({
  kernel,
  onViewLogs: onStatusClick,
}) => {
  const statusMeta = (() => {
    switch (kernel.state) {
      case 'running':
        return {
          label: '内核运行中',
          dotClass: 'bg-emerald-500',
          bgVar: 'var(--success-bg)',
          textVar: 'var(--success-text)',
          title: `mihomo ${kernel.version ?? ''} (PID ${kernel.pid ?? '-'})，点击管理内核`,
        };
      case 'starting':
        return {
          label: '内核启动中',
          dotClass: 'bg-amber-500 animate-pulse',
          bgVar: 'var(--warn-bg)',
          textVar: 'var(--warn-text)',
          title: '正在启动 mihomo 内核...',
        };
      case 'error':
        return {
          label: '内核异常',
          dotClass: 'bg-red-500',
          bgVar: 'var(--danger-bg)',
          textVar: 'var(--danger-text)',
          title: kernel.errorMessage ?? 'mihomo 启动异常，点击查看设置或日志',
        };
      default:
        return {
          label: '内核未运行',
          dotClass: 'bg-gray-400',
          bgVar: 'var(--bg-active-nav)',
          textVar: 'var(--text-secondary)',
          title: '点击前往设置启动 mihomo 内核',
        };
    }
  })();

  return (
    <header
      className="flex h-[52px] shrink-0 items-center justify-between border-b px-5 select-none"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center gap-2.5">
        {/* 简洁端口分流 SVG 标识 */}
        <div
          className="flex h-7 w-7 items-center justify-center rounded-lg text-white shadow-xs"
          style={{
            background: 'linear-gradient(135deg, #2563eb 0%, #0ea5e9 100%)',
          }}
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="5" cy="7" r="2" fill="currentColor" stroke="none" />
            <circle cx="5" cy="12" r="2" fill="currentColor" stroke="none" />
            <circle cx="5" cy="17" r="2" fill="currentColor" stroke="none" />
            <path d="M7 7h8" />
            <path d="M7 12h10" />
            <path d="M7 17h8" />
            <circle cx="17.5" cy="7" r="2.2" />
            <circle cx="19.5" cy="12" r="2.2" />
            <circle cx="17.5" cy="17" r="2.2" />
          </svg>
        </div>
        <div className="flex items-baseline gap-2">
          <h1
            className="text-[15px] font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            VPN 端口管理
          </h1>
          <span
            className="text-[11px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            qrProxy
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={onStatusClick}
        title={statusMeta.title}
        className="inline-flex cursor-pointer items-center gap-2 rounded-full px-3 py-1 text-[12px] font-medium transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
        style={{
          backgroundColor: statusMeta.bgVar,
          color: statusMeta.textVar,
        }}
      >
        {kernel.state === 'starting' ? (
          <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
        ) : (
          <span
            className={`h-2 w-2 rounded-full ${statusMeta.dotClass}`}
            aria-hidden="true"
          />
        )}
        <span>{statusMeta.label}</span>
      </button>
    </header>
  );
};
