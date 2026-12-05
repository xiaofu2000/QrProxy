import type { getDelayLevel } from '../models/formatters';

/**
 * 延迟等级对应的文字颜色：好绿 / 中黄 / 差与超时红 / 未测灰（端口行、节点行与节点选择器共用）
 */
export function delayLevelColor(level: ReturnType<typeof getDelayLevel>): string {
  switch (level) {
    case 'good':
      return 'var(--success-text)';
    case 'medium':
      return 'var(--warn-text)';
    case 'poor':
    case 'timeout':
      return 'var(--danger-text)';
    default:
      return 'var(--text-muted)';
  }
}

/**
 * 链路中一跳的角色配色：缺节点红、出口绿、其余（前置 / 中转）主题色。
 * 端口行的链路胶囊与编辑抽屉的跳卡片共用。
 */
export function hopRoleColors(
  missing: boolean,
  isExit: boolean,
): { bg: string; fg: string } {
  if (missing) return { bg: 'var(--danger-bg)', fg: 'var(--danger-text)' };
  if (isExit) return { bg: 'var(--success-bg)', fg: 'var(--success-text)' };
  return { bg: 'var(--accent-soft)', fg: 'var(--accent)' };
}
