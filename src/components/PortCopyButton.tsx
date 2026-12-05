import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy } from 'lucide-react';
import type { CopyFormatOption } from '../models/portRows';
import { useEscapeKey } from './useEscapeKey';

interface PortCopyButtonProps {
  port: number;
  /** 刚刚复制成功，主按钮短暂显示「已复制」 */
  copied: boolean;
  /** 主按钮复制的默认地址 */
  defaultText: string;
  /** 下拉菜单里的全部格式 */
  formats: CopyFormatOption[];
  onCopy: (text: string) => void;
}

/** 菜单高度估算：下方空间不足时向上展开 */
const MENU_ESTIMATED_HEIGHT = 190;

/**
 * 端口行「复制地址」分体按钮：主按钮复制默认格式，旁边小箭头打开格式菜单。
 * 菜单点空白处或按 Esc 收起。
 */
export const PortCopyButton: React.FC<PortCopyButtonProps> = ({
  port,
  copied,
  defaultText,
  formats,
  onCopy,
}) => {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEscapeKey(open, () => setOpen(false));

  // 点击按钮与菜单以外的任何地方时收起
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  const toggleMenu = () => {
    if (!open && wrapperRef.current) {
      const rect = wrapperRef.current.getBoundingClientRect();
      setOpenUp(window.innerHeight - rect.bottom < MENU_ESTIMATED_HEIGHT);
    }
    setOpen((v) => !v);
  };

  return (
    <div ref={wrapperRef} className="relative flex shrink-0 items-stretch">
      <button
        type="button"
        onClick={() => onCopy(defaultText)}
        title={`复制 ${defaultText}`}
        aria-label={`复制端口 ${port} 的代理地址`}
        className="inline-flex cursor-pointer items-center gap-1 rounded-l-md border px-2 py-1 text-[12.5px] font-medium transition-colors hover:bg-black/[0.04] focus-visible:relative focus-visible:outline-2 focus-visible:outline-blue-500"
        style={{
          borderColor: 'var(--border-subtle)',
          color: copied ? 'var(--success-text)' : 'var(--text-secondary)',
        }}
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span className="hidden @2xl:inline">{copied ? '已复制' : '复制地址'}</span>
      </button>
      <button
        type="button"
        onClick={toggleMenu}
        aria-label={`选择端口 ${port} 的复制格式`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex cursor-pointer items-center rounded-r-md border border-l-0 px-1 transition-colors hover:bg-black/[0.04] focus-visible:relative focus-visible:outline-2 focus-visible:outline-blue-500"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={`端口 ${port} 的复制格式`}
          className={`absolute right-0 z-30 w-[300px] max-w-[calc(100vw-48px)] overflow-hidden rounded-lg border py-1 shadow-lg ${
            openUp ? 'bottom-full mb-1' : 'top-full mt-1'
          }`}
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {formats.map((f) => (
            <button
              key={f.key}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onCopy(f.text);
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500"
            >
              <span
                className="w-[58px] shrink-0 text-[11.5px] font-medium"
                style={{
                  color: f.key === 'lan' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {f.note}
              </span>
              <span
                className="font-mono-tabular min-w-0 flex-1 truncate text-[12px]"
                style={{ color: 'var(--text-primary)' }}
                title={f.text}
              >
                {f.text}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
