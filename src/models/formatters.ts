import type { ChainHop, DelayStatus, PortMapping, Subscription } from './types';

/**
 * 获取端口映射规范化后的链路跳数组（兼容未包含 chainHops 字段的历史单跳配置）
 */
export function getEffectiveHops(mapping: PortMapping): ChainHop[] {
  if (mapping.chainHops && mapping.chainHops.length > 0) {
    return mapping.chainHops;
  }
  return [
    {
      mode: mapping.mode,
      nodeName: mapping.nodeName,
      regionFilter: mapping.regionFilter,
    },
  ];
}

/**
 * 将字节数格式化为易读的存储容量（如 86.4 GB）
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const digits = idx >= 2 ? 1 : 0;
  return `${value.toFixed(digits)} ${units[idx]}`;
}

/**
 * 将每秒字节数格式化为实时速率文本；为 0 时显示“空闲”
 */
export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) {
    return '空闲';
  }
  if (bps < 1024) {
    return `${Math.round(bps)} B/s`;
  }
  if (bps < 1024 * 1024) {
    return `${(bps / 1024).toFixed(0)} KB/s`;
  }
  if (bps < 1024 * 1024 * 1024) {
    return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${(bps / (1024 * 1024 * 1024)).toFixed(2)} GB/s`;
}

/**
 * 将到期 Unix 秒级时间戳格式化为简洁中文文本（如“12 月 31 日到期”）
 */
export function formatExpireDate(unixSec?: number | null, nowMs = Date.now()): string {
  if (!unixSec || unixSec <= 0) {
    return '长期有效';
  }
  const date = new Date(unixSec * 1000);
  const now = new Date(nowMs);
  if (date.getTime() < nowMs) {
    return '已过期';
  }
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (date.getFullYear() === now.getFullYear()) {
    return `${month} 月 ${day} 日到期`;
  }
  return `${date.getFullYear()} 年 ${month} 月 ${day} 日到期`;
}

/**
 * 将更新时间格式化为简洁中文展示
 */
export function formatUpdatedTime(unixSec?: number | null): string {
  if (!unixSec) {
    return '尚未更新';
  }
  const date = new Date(unixSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 按延迟毫秒数划分健康等级，用于语义化颜色与可访问提示
 */
export function getDelayLevel(
  delayMs: number | null | undefined,
  status: DelayStatus,
): 'good' | 'medium' | 'poor' | 'timeout' | 'untested' {
  if (status === 'timeout') {
    return 'timeout';
  }
  if (status !== 'ok' || delayMs == null || delayMs <= 0) {
    return 'untested';
  }
  if (delayMs < 180) {
    return 'good';
  }
  if (delayMs < 400) {
    return 'medium';
  }
  return 'poor';
}

/**
 * 延迟的展示文字：「68 ms」/「超时」/「未测速」。
 * 端口行、节点行、节点选择器与编辑抽屉共用这一处，避免各写各的说法。
 */
export function formatDelayText(
  delayMs: number | null | undefined,
  status: DelayStatus,
): string {
  const level = getDelayLevel(delayMs, status);
  if (level === 'timeout') return '超时';
  if (level === 'untested') return '未测速';
  return `${delayMs} ms`;
}

/**
 * 拼接供用户复制到浏览器或脚本的代理地址
 */
export function buildProxyAddress(
  mapping: PortMapping,
  options?: {
    useLanIp?: boolean;
    lanIp?: string | null;
    scheme?: 'none' | 'http' | 'socks5' | 'socks5h';
  },
): string {
  const host =
    options?.useLanIp && mapping.allowLan && options.lanIp
      ? options.lanIp
      : '127.0.0.1';
  const scheme = options?.scheme ?? 'none';

  const hasAuth =
    mapping.authEnabled &&
    Boolean(mapping.username?.trim()) &&
    Boolean(mapping.password);

  if (scheme === 'none' && !hasAuth) {
    return `${host}:${mapping.port}`;
  }

  const prefix =
    scheme === 'socks5h'
      ? 'socks5h://'
      : scheme === 'socks5'
        ? 'socks5://'
        : 'http://';
  if (hasAuth) {
    const user = encodeURIComponent(mapping.username!.trim());
    const pass = encodeURIComponent(mapping.password!);
    return `${prefix}${user}:${pass}@${host}:${mapping.port}`;
  }
  return `${prefix}${host}:${mapping.port}`;
}

/**
 * 从 8888 起寻找下一个未在配置中使用的端口号
 */
export function suggestNextPort(ports: PortMapping[]): number {
  const used = new Set(ports.map((p) => p.port));
  let candidate = 8888;
  while (used.has(candidate) && candidate < 65535) {
    candidate += 1;
  }
  return candidate;
}

/** 侧边栏底部展示的订阅汇总模型 */
export interface SidebarSubscriptionSummary {
  hasTrafficInfo: boolean;
  remainingText: string;
  expireText: string;
  usedRatio: number;
}

/**
 * 汇总所有订阅的剩余流量与最近到期日（用于侧边栏左下角状态卡）
 */
export function aggregateSubscriptionSummary(
  subscriptions: Subscription[],
  nowMs = Date.now(),
): SidebarSubscriptionSummary {
  if (subscriptions.length === 0) {
    return {
      hasTrafficInfo: false,
      remainingText: '暂未添加订阅',
      expireText: '前往「节点」页导入',
      usedRatio: 0,
    };
  }

  let totalQuota = 0;
  let totalUsed = 0;
  let earliestExpire: number | null = null;
  let hasTrafficInfo = false;

  for (const sub of subscriptions) {
    if (!sub.traffic) continue;
    if (sub.traffic.total > 0) {
      hasTrafficInfo = true;
      totalQuota += sub.traffic.total;
      totalUsed += sub.traffic.upload + sub.traffic.download;
    }
    if (sub.traffic.expire && sub.traffic.expire > 0) {
      if (earliestExpire === null || sub.traffic.expire < earliestExpire) {
        earliestExpire = sub.traffic.expire;
      }
    }
  }

  if (!hasTrafficInfo) {
    const totalNodes = subscriptions.reduce((acc, s) => acc + s.nodeCount, 0);
    return {
      hasTrafficInfo: false,
      remainingText: `共 ${totalNodes} 个节点`,
      expireText: earliestExpire ? formatExpireDate(earliestExpire, nowMs) : '不限流量',
      usedRatio: 0,
    };
  }

  const remaining = Math.max(0, totalQuota - totalUsed);
  const usedRatio = totalQuota > 0 ? Math.min(1, totalUsed / totalQuota) : 0;

  return {
    hasTrafficInfo: true,
    remainingText: `剩余 ${formatBytes(remaining)}`,
    expireText: formatExpireDate(earliestExpire, nowMs),
    usedRatio,
  };
}
