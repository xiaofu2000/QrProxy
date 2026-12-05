import { getEffectiveHops } from './formatters';
import type { PortMapping } from './types';

/** 某个节点被某个端口的某一跳使用 */
export interface NodeUsage {
  portId: string;
  port: number;
  /** 该跳在链路中的角色简称：出口 / 前置 / 中转 / 落地 */
  role: string;
}

/**
 * 链路中第 index 跳（共 count 跳）的角色简称
 */
export function hopRoleLabel(index: number, count: number): string {
  if (count <= 1) return '出口';
  if (index === count - 1) return '落地';
  if (index === 0) return '前置';
  return '中转';
}

/**
 * 统计每个节点被哪些端口的哪一跳使用（仅固定模式的跳；自动选最快不绑定具体节点）
 */
export function collectNodeUsages(ports: PortMapping[]): Map<string, NodeUsage[]> {
  const map = new Map<string, NodeUsage[]>();
  for (const p of ports) {
    const hops = getEffectiveHops(p);
    hops.forEach((hop, i) => {
      if (hop.mode !== 'fixed' || !hop.nodeName) return;
      const list = map.get(hop.nodeName) ?? [];
      list.push({ portId: p.id, port: p.port, role: hopRoleLabel(i, hops.length) });
      map.set(hop.nodeName, list);
    });
  }
  return map;
}

/**
 * 找出删除这些节点后会受影响的端口：任一固定模式的跳命中被删节点即算（不论端口当前是否启用）
 */
export function findAffectedPorts(
  ports: PortMapping[],
  nodeNames: Iterable<string>,
): PortMapping[] {
  const names = new Set(nodeNames);
  if (names.size === 0) return [];
  return ports.filter((p) =>
    getEffectiveHops(p).some(
      (h) => h.mode === 'fixed' && Boolean(h.nodeName) && names.has(h.nodeName!),
    ),
  );
}

/**
 * 受影响端口在确认框里的展示文本，如「8888 · 美国住宅」
 */
export function formatAffectedPort(p: PortMapping): string {
  const name = p.name.trim();
  return name ? `${p.port} · ${name}` : String(p.port);
}
