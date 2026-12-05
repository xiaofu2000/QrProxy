import React from 'react';

interface SwitchProps {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
}

/**
 * 原生桌面风格的切换开关组件
 */
export const Switch: React.FC<SwitchProps> = ({
  checked,
  disabled = false,
  onChange,
  ariaLabel,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
        disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
      }`}
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'var(--border-strong)',
      }}
    >
      <span
        className={`pointer-events-none inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </button>
  );
};
