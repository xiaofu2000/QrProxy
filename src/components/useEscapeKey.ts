import { useEffect, useRef } from 'react';

/** 当前处于打开状态的浮层回调栈：后打开的在栈顶 */
const escapeStack: Array<{ current: () => void }> = [];

function handleKeyDown(e: KeyboardEvent): void {
  // 输入法组合输入中的 Esc 只是取消候选词，不应该顺带把浮层关掉
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key !== 'Escape') return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.stopPropagation();
  top.current();
}

/**
 * 浮层统一的 Esc 关闭钩子。多个浮层叠在一起时（编辑抽屉 → 节点选择器 → 导入弹窗），
 * 一次 Esc 只关闭最上面（最后打开）的那一层，而不是全部一起关掉。
 * 所有弹窗 / 抽屉 / 浮层菜单都应使用它，不要各自监听 window 的 keydown。
 *
 * @param active 浮层是否处于打开状态
 * @param onEscape 按下 Esc 时的回调（通常是关闭自己）
 */
export function useEscapeKey(active: boolean, onEscape: () => void): void {
  const callbackRef = useRef(onEscape);

  useEffect(() => {
    callbackRef.current = onEscape;
  });

  useEffect(() => {
    if (!active) return;
    escapeStack.push(callbackRef);
    if (escapeStack.length === 1) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      const idx = escapeStack.lastIndexOf(callbackRef);
      if (idx >= 0) escapeStack.splice(idx, 1);
      if (escapeStack.length === 0) {
        window.removeEventListener('keydown', handleKeyDown);
      }
    };
  }, [active]);
}
