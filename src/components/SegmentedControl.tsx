import React from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** 不可选时置灰；建议同时给 title 说明原因 */
  disabled?: boolean;
  title?: string;
}

interface SegmentedControlProps<T extends string> {
  /** 整组控件的无障碍名称，如「排序方式」 */
  ariaLabel: string;
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** sm 用于弹窗/卡片内的紧凑场景，md 为默认 */
  size?: 'sm' | 'md';
}

/**
 * 分段选择控件：在少量互斥选项间切换（排序方式、主题、协议、选择方式等）。
 * 新增这类切换时统一用这一个（日志页的级别过滤是重设计前的独立样式，暂未迁移）。
 */
export function SegmentedControl<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  size = 'md',
}: SegmentedControlProps<T>): React.ReactElement {
  const padding = size === 'sm' ? 'px-2 py-0.5 text-[11.5px]' : 'px-3 py-1 text-[12.5px]';

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex shrink-0 rounded-lg p-0.5"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={opt.disabled}
            title={opt.title}
            aria-pressed={selected}
            onClick={() => {
              if (!selected) onChange(opt.value);
            }}
            className={`cursor-pointer rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-45 ${padding}`}
            style={{
              backgroundColor: selected ? 'var(--bg-surface)' : 'transparent',
              color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
              boxShadow: selected ? '0 1px 2px rgba(0, 0, 0, 0.12)' : 'none',
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
