import { formatBytes, formatUpdatedTime } from './formatters';
import type { ProxyNode, Subscription } from './types';

/** 节点列表排序方式 */
export type NodeSortMode = 'default' | 'latency';

/** 节点页上的一个来源分组 */
export interface NodeGroup {
  /** 分组键：来源 id；找不到来源的节点归到 ORPHAN_GROUP_ID */
  id: string;
  /** 对应的来源；孤儿节点分组为 null */
  subscription: Subscription | null;
  name: string;
  /** 是否远程订阅（url 非空） */
  remote: boolean;
  /** 该来源下全部节点（不受搜索影响） */
  allNodes: ProxyNode[];
  /** 经搜索与排序后的节点 */
  nodes: ProxyNode[];
}

/** 找不到来源的节点所在分组的 id */
export const ORPHAN_GROUP_ID = '__orphan__';

/**
 * 节点是否匹配搜索关键词（名称 / 地址 / 协议，忽略大小写）
 */
export function nodeMatchesQuery(node: ProxyNode, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    node.name.toLowerCase().includes(q) ||
    node.server.toLowerCase().includes(q) ||
    `${node.server}:${node.port}`.toLowerCase().includes(q) ||
    node.protocol.toLowerCase().includes(q)
  );
}

/**
 * 延迟优先排序用的键：可用节点按毫秒数，未测与超时排在最后（保持原有相对顺序）
 */
function latencyKey(node: ProxyNode): number {
  return node.delayStatus === 'ok' && node.delayMs ? node.delayMs : Number.MAX_SAFE_INTEGER;
}

/**
 * 按关键词过滤并按排序方式排序（默认顺序即导入顺序）
 */
export function filterAndSortNodes(
  nodes: ProxyNode[],
  query: string,
  sortMode: NodeSortMode,
): ProxyNode[] {
  const list = nodes.filter((n) => nodeMatchesQuery(n, query));
  if (sortMode === 'latency') {
    return list
      .map((n, i) => ({ n, i }))
      .sort((a, b) => latencyKey(a.n) - latencyKey(b.n) || a.i - b.i)
      .map((x) => x.n);
  }
  return list;
}

/**
 * 把节点按来源分组：每个来源一组（即使没有节点也保留），找不到来源的节点放进末尾的「其他节点」组
 */
export function buildNodeGroups(
  subscriptions: Subscription[],
  nodes: ProxyNode[],
  query: string,
  sortMode: NodeSortMode,
): NodeGroup[] {
  const bySource = new Map<string, ProxyNode[]>();
  for (const n of nodes) {
    const list = bySource.get(n.subscriptionId) ?? [];
    list.push(n);
    bySource.set(n.subscriptionId, list);
  }

  const groups: NodeGroup[] = subscriptions.map((sub) => {
    const all = bySource.get(sub.id) ?? [];
    bySource.delete(sub.id);
    return {
      id: sub.id,
      subscription: sub,
      name: sub.name,
      remote: Boolean(sub.url),
      allNodes: all,
      nodes: filterAndSortNodes(all, query, sortMode),
    };
  });

  const orphans = Array.from(bySource.values()).flat();
  if (orphans.length > 0) {
    groups.push({
      id: ORPHAN_GROUP_ID,
      subscription: null,
      name: '其他节点',
      remote: false,
      allNodes: orphans,
      nodes: filterAndSortNodes(orphans, query, sortMode),
    });
  }
  return groups;
}

/** 远程订阅的流量概况 */
export interface SourceTraffic {
  used: number;
  total: number;
  remaining: number;
  /** 已用百分比 0–100（取整） */
  usedPct: number;
}

/**
 * 计算订阅的流量用量；没有总量信息时返回 null
 */
export function getSourceTraffic(sub: Subscription): SourceTraffic | null {
  const t = sub.traffic;
  if (!t || !(t.total > 0)) return null;
  const used = t.upload + t.download;
  return {
    used,
    total: t.total,
    remaining: Math.max(0, t.total - used),
    usedPct: Math.min(100, Math.round((used / t.total) * 100)),
  };
}

/**
 * 流量进度条颜色（沿用原订阅页阈值：>90% 红，>75% 橙，其余主题色）
 */
export function trafficBarColor(usedPct: number): string {
  if (usedPct > 90) return '#dc2626';
  if (usedPct > 75) return '#d97706';
  return 'var(--accent)';
}

/**
 * 到期时间格式化为「YYYY-MM-DD 到期」；已过期为「YYYY-MM-DD 已过期」；无到期信息返回 null
 */
export function formatExpireYmd(unixSec: number | null | undefined, nowMs = Date.now()): string | null {
  if (!unixSec || unixSec <= 0) return null;
  const d = new Date(unixSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return d.getTime() < nowMs ? `${ymd} 已过期` : `${ymd} 到期`;
}

/**
 * 来源分组头部的说明文字：
 * 远程订阅为「剩余 X · YYYY-MM-DD 到期 · 更新于 …」（缺的项省略），其他来源为「粘贴导入的节点」
 */
export function buildSourceMeta(sub: Subscription | null, nowMs = Date.now()): string {
  if (!sub || !sub.url) return '粘贴导入的节点';
  const parts: string[] = [];
  const traffic = getSourceTraffic(sub);
  if (traffic) parts.push(`剩余 ${formatBytes(traffic.remaining)}`);
  const expire = formatExpireYmd(sub.traffic?.expire, nowMs);
  if (expire) parts.push(expire);
  parts.push(sub.updatedAt ? `更新于 ${formatUpdatedTime(sub.updatedAt)}` : '尚未更新');
  return parts.join(' · ');
}
