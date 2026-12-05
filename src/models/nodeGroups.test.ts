import { describe, expect, it } from 'vitest';
import {
  ORPHAN_GROUP_ID,
  buildNodeGroups,
  buildSourceMeta,
  filterAndSortNodes,
  formatExpireYmd,
  getSourceTraffic,
  trafficBarColor,
} from './nodeGroups';
import type { ProxyNode, Subscription } from './types';

const GB = 1024 * 1024 * 1024;

function node(name: string, subscriptionId: string, extra: Partial<ProxyNode> = {}): ProxyNode {
  return {
    name,
    protocol: 'vless',
    server: `${name.toLowerCase()}.example.com`,
    port: 443,
    subscriptionId,
    rawConfig: {},
    delayMs: null,
    delayStatus: 'untested',
    ...extra,
  };
}

function sub(id: string, extra: Partial<Subscription> = {}): Subscription {
  return {
    id,
    name: `来源 ${id}`,
    url: '',
    updatedAt: null,
    nodeCount: 0,
    traffic: null,
    lastError: null,
    ...extra,
  };
}

const NODES: ProxyNode[] = [
  node('HK', 's1', { delayMs: 300, delayStatus: 'ok' }),
  node('JP', 's1', { delayMs: 80, delayStatus: 'ok', protocol: 'trojan' }),
  node('US', 's1', { delayStatus: 'timeout' }),
  node('SG', 's1', { delayMs: 120, delayStatus: 'ok' }),
  node('Home', 'manual', { protocol: 'socks5', server: '203.0.113.24', port: 1080 }),
  node('Lost', 'gone'),
];

describe('filterAndSortNodes', () => {
  it('按名称 / 地址 / 协议搜索，忽略大小写与首尾空白', () => {
    expect(filterAndSortNodes(NODES, ' hk ', 'default').map((n) => n.name)).toEqual(['HK']);
    expect(filterAndSortNodes(NODES, 'TROJAN', 'default').map((n) => n.name)).toEqual(['JP']);
    expect(filterAndSortNodes(NODES, '203.0.113', 'default').map((n) => n.name)).toEqual(['Home']);
    expect(filterAndSortNodes(NODES, '113.24:1080', 'default').map((n) => n.name)).toEqual(['Home']);
  });

  it('延迟优先：可用的按毫秒升序，超时与未测在后且保持原顺序', () => {
    expect(filterAndSortNodes(NODES, '', 'latency').map((n) => n.name)).toEqual([
      'JP',
      'SG',
      'HK',
      'US',
      'Home',
      'Lost',
    ]);
  });
});

describe('buildNodeGroups', () => {
  it('按来源分组，保留没有节点的来源，找不到来源的节点放到最后', () => {
    const groups = buildNodeGroups(
      [sub('s1', { url: 'https://a.com/sub' }), sub('manual'), sub('empty')],
      NODES,
      '',
      'default',
    );
    expect(groups.map((g) => g.id)).toEqual(['s1', 'manual', 'empty', ORPHAN_GROUP_ID]);
    expect(groups[0].remote).toBe(true);
    expect(groups[1].remote).toBe(false);
    expect(groups[0].nodes.map((n) => n.name)).toEqual(['HK', 'JP', 'US', 'SG']);
    expect(groups[2].allNodes).toEqual([]);
    expect(groups[3].subscription).toBeNull();
    expect(groups[3].nodes.map((n) => n.name)).toEqual(['Lost']);
  });

  it('搜索只影响 nodes，不影响 allNodes', () => {
    const [g] = buildNodeGroups([sub('s1')], NODES, 'jp', 'default');
    expect(g.nodes.map((n) => n.name)).toEqual(['JP']);
    expect(g.allNodes).toHaveLength(4);
  });
});

describe('来源流量与说明', () => {
  const now = new Date(2026, 5, 1).getTime();
  const expire = Math.floor(new Date(2026, 11, 31, 12).getTime() / 1000);
  const updatedAt = Math.floor(new Date(2026, 4, 30, 9, 5).getTime() / 1000);

  it('计算已用、剩余与百分比；没有总量时返回 null', () => {
    const s = sub('s', { traffic: { upload: 10 * GB, download: 70 * GB, total: 100 * GB, expire: null } });
    expect(getSourceTraffic(s)).toEqual({ used: 80 * GB, total: 100 * GB, remaining: 20 * GB, usedPct: 80 });
    expect(getSourceTraffic(sub('t', { traffic: { upload: 1, download: 1, total: 0, expire } }))).toBeNull();
    expect(getSourceTraffic(sub('u'))).toBeNull();
  });

  it('进度条沿用原阈值配色', () => {
    expect(trafficBarColor(95)).toBe('#dc2626');
    expect(trafficBarColor(80)).toBe('#d97706');
    expect(trafficBarColor(10)).toBe('var(--accent)');
  });

  it('到期日格式化为 YYYY-MM-DD', () => {
    expect(formatExpireYmd(expire, now)).toBe('2026-12-31 到期');
    expect(formatExpireYmd(Math.floor(new Date(2026, 0, 5).getTime() / 1000), now)).toBe('2026-01-05 已过期');
    expect(formatExpireYmd(null, now)).toBeNull();
    expect(formatExpireYmd(0, now)).toBeNull();
  });

  it('远程订阅显示剩余、到期与更新时间，缺项省略；非远程显示「粘贴导入的节点」', () => {
    const remote = sub('r', {
      url: 'https://a.com/sub',
      updatedAt,
      traffic: { upload: 0, download: 50 * GB, total: 100 * GB, expire },
    });
    expect(buildSourceMeta(remote, now)).toBe('剩余 50.0 GB · 2026-12-31 到期 · 更新于 5 月 30 日 09:05');
    expect(buildSourceMeta(sub('r2', { url: 'https://a.com/sub', updatedAt }), now)).toBe(
      '更新于 5 月 30 日 09:05',
    );
    expect(buildSourceMeta(sub('r3', { url: 'https://a.com/sub' }), now)).toBe('尚未更新');
    expect(buildSourceMeta(sub('m'), now)).toBe('粘贴导入的节点');
    expect(buildSourceMeta(null, now)).toBe('粘贴导入的节点');
  });
});
