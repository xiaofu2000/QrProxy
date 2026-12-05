import { useEffect, useRef, type RefObject } from 'react';

/**
 * 浮层菜单「点外面就收起」的钩子：打开期间监听 document 的 pointerdown，
 * 按下位置不在 ref 指向的元素（触发按钮 + 浮层的共同容器）内时调用 onOutside。
 *
 * @param ref 触发按钮与浮层的共同容器
 * @param active 浮层是否处于打开状态
 * @param onOutside 点到容器以外时的回调（通常是关闭浮层）
 */
export function useClickOutside(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onOutside: () => void,
): void {
  const callbackRef = useRef(onOutside);

  useEffect(() => {
    callbackRef.current = onOutside;
  });

  useEffect(() => {
    if (!active) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) callbackRef.current();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [active, ref]);
}
