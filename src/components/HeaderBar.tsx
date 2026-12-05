import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import type { KernelStatus } from '../models/types';
import { KernelControlPanel } from './KernelControlPanel';
import { useEscapeKey } from './useEscapeKey';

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
 * 顶部状态栏：左侧显示应用标识与标题，右侧是 mihomo 内核状态徽章；
 * 点开徽章是内核控制浮层（启动 / 重启 / 停止、查看内核日志），内核是整个应用的总开关
 */
export const HeaderBar: React.FC<HeaderBarProps> = ({
  kernel,
  kernelBusy,
  onStartKernel,
  onStopKernel,
  onRestartKernel,
  onViewLogs,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const closeMenu = () => setMenuOpen(false);

  // Esc 收起浮层，并把焦点还给状态按钮
  useEscapeKey(menuOpen, () => {
    setMenuOpen(false);
    triggerRef.current?.focus();
  });

  // 点击浮层与状态按钮以外的区域时收起
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [menuOpen]);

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
          title: kernel.errorMessage ?? 'mihomo 启动异常，点击管理内核',
        };
      default:
        return {
          label: '内核未运行',
          dotClass: 'bg-gray-400',
          bgVar: 'var(--bg-active-nav)',
          textVar: 'var(--text-secondary)',
          title: '内核未运行，点击启动 mihomo 内核',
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

      <div ref={wrapperRef} className="relative">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          title={statusMeta.title}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? panelId : undefined}
          className="inline-flex cursor-pointer items-center gap-2 rounded-full py-1 pr-2 pl-3 text-[12px] font-medium transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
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
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {menuOpen && (
          <KernelControlPanel
            id={panelId}
            kernel={kernel}
            kernelBusy={kernelBusy}
            onStart={() => {
              closeMenu();
              onStartKernel();
            }}
            onStop={() => {
              closeMenu();
              onStopKernel();
            }}
            onRestart={() => {
              closeMenu();
              onRestartKernel();
            }}
            onViewLogs={() => {
              closeMenu();
              onViewLogs();
            }}
          />
        )}
      </div>
    </header>
  );
};
