import React, { useEffect, useId, useRef } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import type { useImportViewModel } from '../viewmodels/useImportViewModel';
import { SegmentedControl } from './SegmentedControl';
import { useEscapeKey } from './useEscapeKey';

interface ImportDialogProps {
  vm: ReturnType<typeof useImportViewModel>;
}

/**
 * 全局「导入节点」弹窗：一个输入框粘贴任意内容，实时识别类型，只在需要时显示附加选项。
 * 层级约定：编辑抽屉 z-40 < 节点选择器 z-50 < 本弹窗与确认框 z-[60] < 轻提示 z-[70]。
 */
export const ImportDialog: React.FC<ImportDialogProps> = ({ vm }) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const statusId = useId();

  useEscapeKey(vm.open, vm.close);

  useEffect(() => {
    if (vm.open) textareaRef.current?.focus();
  }, [vm.open]);

  if (!vm.open) return null;

  const { kind } = vm.detection;
  const statusTone =
    kind === 'unknown'
      ? { bg: 'var(--danger-bg)', fg: 'var(--danger-text)' }
      : kind === 'empty'
        ? { bg: 'var(--bg-canvas)', fg: 'var(--text-muted)' }
        : vm.detection.ignoredLines > 0
          ? { bg: 'var(--warn-bg)', fg: 'var(--warn-text)' }
          : { bg: 'var(--success-bg)', fg: 'var(--success-text)' };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void vm.submit();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/35 px-4 pt-[8vh] pb-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) vm.close();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={handleSubmit}
        className="flex w-full max-w-[540px] flex-col gap-3 rounded-2xl border p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between">
          <h3
            id={titleId}
            className="text-[15.5px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            导入节点
          </h3>
          <button
            type="button"
            onClick={vm.close}
            disabled={vm.busy}
            aria-label="关闭导入"
            className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <textarea
          ref={textareaRef}
          rows={5}
          value={vm.text}
          disabled={vm.busy}
          onChange={(e) => vm.setText(e.target.value)}
          aria-label="粘贴内容"
          aria-describedby={statusId}
          spellCheck={false}
          placeholder="粘贴任意一种：订阅链接 / 分享链接（多行）/ Clash YAML / ip:port:user:pass"
          className="font-mono-tabular max-h-[40vh] min-h-[96px] w-full resize-y rounded-lg border p-3 text-[12.5px] focus:border-blue-500 focus:outline-none disabled:opacity-70"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        />

        <div
          id={statusId}
          role="status"
          className="rounded-lg px-3 py-2 text-[13px] break-words"
          style={{ backgroundColor: statusTone.bg, color: statusTone.fg }}
        >
          {vm.detection.summary}
        </div>

        {(vm.nameLabel || vm.showProtocol) && (
          <div className="flex flex-wrap items-center gap-2">
            {vm.nameLabel && (
              <input
                type="text"
                value={vm.name}
                disabled={vm.busy}
                onChange={(e) => vm.setName(e.target.value)}
                aria-label={vm.nameLabel}
                placeholder={vm.nameLabel}
                className="min-w-[180px] flex-1 rounded-lg border px-3 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            )}
            {vm.showProtocol && (
              <SegmentedControl
                ariaLabel="代理协议"
                value={vm.protocol}
                onChange={vm.setProtocol}
                options={[
                  { value: 'socks5', label: 'SOCKS5' },
                  { value: 'http', label: 'HTTP' },
                ]}
              />
            )}
          </div>
        )}

        {vm.error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg px-3 py-2 text-[12.5px]"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger-text)',
            }}
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">导入失败：{vm.error}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={vm.busy}
            onClick={vm.close}
            className="cursor-pointer rounded-lg border px-4 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!vm.canSubmit}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {vm.busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>{vm.submitLabel}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
