import { useEffect } from 'react';
import type { ThemeMode } from '../models/types';

/**
 * 解析当前应生效的浅色/深色主题并写入根节点属性
 */
function applyDocumentTheme(theme: ThemeMode): void {
  const root = document.documentElement;
  if (theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = prefersDark ? 'dark' : 'light';
  } else {
    root.dataset.theme = theme;
  }
}

/**
 * 把主题设置同步到页面根节点；选「跟随系统」时监听系统深浅色变化
 *
 * @param theme 当前主题设置（传设置页的本地值，切换即可立即生效）
 */
export function useDocumentTheme(theme: ThemeMode): void {
  useEffect(() => {
    applyDocumentTheme(theme);
    if (theme !== 'system') return;

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyDocumentTheme('system');
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [theme]);
}
