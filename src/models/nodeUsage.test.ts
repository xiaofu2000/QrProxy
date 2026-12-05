import { describe, expect, it } from 'vitest';
import {
  collectNodeUsages,
  findAffectedPorts,
  formatAffectedPort,
  hopRoleLabel,
} from './nodeUsage';
import type { ChainHop, PortMapping } from './types';

function port(partial: Partial<PortMapping> & { id: string; port: number }): PortMapping {
  return {
    name: '',
    enabled: true,
    mode: 'fixed',
    nodeName: null,
    regionFilter: null,
    allowLan: false,
    authEnabled: false,
    username: null,
    password: null,
    ...partial,
  };
}

const fixed = (nodeName: string): ChainHop => ({ mode: 'fixed', nodeName, regionFilter: null });
const auto = (regionFilter: string | null = null): ChainHop => ({ mode: 'autoFastest', nodeName: null, regionFilter });

const PORTS: PortMapping[] = [
  // 历史单跳配置（没有 chainHops）
  port({ id: 'p1', port: 8888, name: '美国住宅', nodeName: 'A' }),
  // 链式：前置 B → 落地 A
  port({ id: 'p2', port: 8889, chainHops: [fixed('B'), fixed('A')] }),
  // 自动选最快不绑定具体节点；即使残留 nodeName 也不算
  port({ id: 'p3', port: 8890, mode: 'autoFastest', nodeName: 'A' }),
  // 三跳：前置 自动 → 中转 C → 落地 D，且端口已停用
  port({ id: 'p4', port: 8891, enabled: false, name: '  ', chainHops: [auto('香港'), fixed('C'), fixed('D')] }),
];

describe('hopRoleLabel', () => {
  it('单跳为出口，多跳为前置 / 中转 / 落地', () => {
    expect(hopRoleLabel(0, 1)).toBe('出口');
    expect(hopRoleLabel(0, 2)).toBe('前置');
    expect(hopRoleLabel(1, 2)).toBe('落地');
    expect(hopRoleLabel(0, 3)).toBe('前置');
    expect(hopRoleLabel(1, 3)).toBe('中转');
    expect(hopRoleLabel(2, 3)).toBe('落地');
  });
});

describe('collectNodeUsages', () => {
  it('按节点汇总被哪些端口的哪一跳使用', () => {
    const map = collectNodeUsages(PORTS);
    expect(map.get('A')).toEqual([
      { portId: 'p1', port: 8888, role: '出口' },
      { portId: 'p2', port: 8889, role: '落地' },
    ]);
    expect(map.get('B')).toEqual([{ portId: 'p2', port: 8889, role: '前置' }]);
    expect(map.get('C')).toEqual([{ portId: 'p4', port: 8891, role: '中转' }]);
    expect(map.has('香港')).toBe(false);
  });
});

describe('findAffectedPorts', () => {
  it('任一固定模式的跳命中即算，自动模式不算', () => {
    expect(findAffectedPorts(PORTS, ['A']).map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(findAffectedPorts(PORTS, ['B']).map((p) => p.id)).toEqual(['p2']);
  });

  it('停用的端口也会列出（删除后同样需要重选节点）', () => {
    expect(findAffectedPorts(PORTS, ['D']).map((p) => p.id)).toEqual(['p4']);
  });

  it('多个节点去重、空集合与未使用的节点返回空', () => {
    expect(findAffectedPorts(PORTS, ['A', 'B', 'C']).map((p) => p.id)).toEqual(['p1', 'p2', 'p4']);
    expect(findAffectedPorts(PORTS, [])).toEqual([]);
    expect(findAffectedPorts(PORTS, ['Z'])).toEqual([]);
  });
});

describe('formatAffectedPort', () => {
  it('有备注显示「端口 · 备注」，无备注只显示端口', () => {
    expect(formatAffectedPort(PORTS[0])).toBe('8888 · 美国住宅');
    expect(formatAffectedPort(PORTS[1])).toBe('8889');
    expect(formatAffectedPort(PORTS[3])).toBe('8891');
  });
});
