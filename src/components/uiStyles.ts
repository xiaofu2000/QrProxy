import type React from 'react';

/** 卡片、弹窗、浮层面板的底色与描边 */
export const SURFACE_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface)',
  borderColor: 'var(--border-subtle)',
};

/** 画布底色的输入框 / 下拉框 */
export const FIELD_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--bg-canvas)',
  borderColor: 'var(--border-subtle)',
  color: 'var(--text-primary)',
};

/** 描边次要按钮（取消、检测内核、打开目录等）的描边与文字色 */
export const OUTLINE_BUTTON_STYLE: React.CSSProperties = {
  borderColor: 'var(--border-strong)',
  color: 'var(--text-secondary)',
};

/** 页面空状态（还没有端口 / 还没有节点）的虚线卡片 */
export const EMPTY_STATE_CLASS =
  'flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center';
export const EMPTY_STATE_STYLE: React.CSSProperties = {
  borderColor: 'var(--border-strong)',
  backgroundColor: 'var(--bg-surface)',
};

/** 弹窗底栏的「取消」按钮（配合 OUTLINE_BUTTON_STYLE） */
export const DIALOG_CANCEL_BUTTON_CLASS =
  'cursor-pointer rounded-lg border px-4 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50';
