import { describe, expect, it } from 'vitest';
import {
  buildCopyFormats,
  buildPortRows,
  getDefaultCopyText,
  summarizePorts,
} from './portRows';
import type { PortMapping, PortRuntimeStats, ProxyNode } from './types';

function node(name: string, delayMs: number | null = 120): ProxyNode {
  return {
    name,
    protocol: 'trojan',
    server: 'example.com',
    port: 443,
    subscriptionId: 'sub-1',
    rawConfig: {},
    delayMs,
    delayStatus: delayMs ? 'ok' : 'untested',
  };
}

function port(patch: Partial<PortMapping> = {}): PortMapping {
  return {
    id: 'p1',
    port: 8888,
    name: '',
    enabled: true,
    mode: 'fixed',
    nodeName: '香港 01',
    regionFilter: null,
    allowLan: false,
    authEnabled: false,
    username: null,
    password: null,
    ...patch,
  };
}

function stats(patch: Partial<PortRuntimeStats> = {}): PortRuntimeStats {
  return {
    portId: 'p1',
    port: 8888,
    activeNode: null,
    delayMs: 88,
    delayStatus: 'ok',
    uploadBps: 0,
    downloadBps: 0,
    totalBps: 0,
    activeConnections: 0,
    ...patch,
  };
}

const nodes = [node('香港 01'), node('日本 01'), node('ATT 家宽 01')];

describe('portRows 端口行模型', () => {
  it('单跳固定端口：胶囊角色为「出口」，监听中显示延迟与空闲', () => {
    const [row] = buildPortRows([port()], nodes, [stats()], true);
    expect(row.isChain).toBe(false);
    expect(row.hops).toHaveLength(1);
    expect(row.hops[0]).toMatchObject({
      roleLabel: '出口',
      roleLong: '出口节点',
      isAuto: false,
      autoTag: null,
      label: '香港 01',
      missing: false,
    });
    expect(row.listening).toBe(true);
    expect(row.delayUnavailable).toBe(false);
    expect(row.delayMs).toBe(88);
    expect(row.speedText).toBe('空闲');
    expect(row.isIdle).toBe(true);
  });

  it('链式端口：自动跳显示地区标签和实际选中的节点名', () => {
    const mapping = port({
      chainHops: [
        { mode: 'autoFastest', nodeName: null, regionFilter: '日本' },
        { mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: null },
      ],
    });
    const [row] = buildPortRows(
      [mapping],
      nodes,
      [stats({ activeChain: ['日本 01', 'ATT 家宽 01'], totalBps: 2048 })],
      true,
    );
    expect(row.isChain).toBe(true);
    expect(row.hops[0]).toMatchObject({
      roleLabel: '前置',
      isAuto: true,
      autoTag: '自动 · 日本',
      label: '日本 01',
    });
    expect(row.hops[1]).toMatchObject({ roleLabel: '落地', isExit: true, label: 'ATT 家宽 01' });
    expect(row.speedText).toBe('2 KB/s');
    expect(row.isIdle).toBe(false);
    expect(row.delayTitle).toBe('点击重测整条链路的端到端延迟');
  });

  it('内核未运行：延迟不可测，速率为「—」，开关说明为启动后启用', () => {
    const [row] = buildPortRows([port()], nodes, [stats({ totalBps: 999 })], false);
    expect(row.listening).toBe(false);
    expect(row.delayUnavailable).toBe(true);
    expect(row.delayMs).toBeNull();
    expect(row.speedText).toBe('—');
    expect(row.isIdle).toBe(false);
    expect(row.delayTitle).toBe('内核未运行');
    expect(row.switchTitle).toBe('已设为启用，内核启动后开始监听');
  });

  it('端口停用：延迟不可测，速率为「—」', () => {
    const [row] = buildPortRows([port({ enabled: false })], nodes, [stats()], true);
    expect(row.delayUnavailable).toBe(true);
    expect(row.speedText).toBe('—');
    expect(row.delayTitle).toBe('端口已停用');
    expect(row.switchTitle).toBe('点击启用');
  });

  it('固定跳引用的节点已被移除：标红并提示重选', () => {
    const mapping = port({
      enabled: false,
      chainHops: [
        { mode: 'fixed', nodeName: '已删除的节点', regionFilter: null },
        { mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: null },
      ],
    });
    const [row] = buildPortRows([mapping], nodes, [], true);
    expect(row.hasMissingNode).toBe(true);
    expect(row.hops[0]).toMatchObject({ missing: true, label: '节点已移除，点此重选' });
    expect(row.hops[1].missing).toBe(false);
    expect(row.switchTitle).toBe('有节点已被移除，先点红色标签重选');
  });

  it('单跳固定端口在遥测未测速时回退节点缓存延迟', () => {
    const [row] = buildPortRows(
      [port()],
      [node('香港 01', 66)],
      [stats({ delayMs: null, delayStatus: 'untested' })],
      true,
    );
    expect(row.delayMs).toBe(66);
    expect(row.delayStatus).toBe('ok');
  });

  it('页头摘要：内核未运行时监听数为 0', () => {
    const ports = [port(), port({ id: 'p2', port: 8889, enabled: false })];
    expect(summarizePorts(ports, true)).toBe('2 个端口 · 1 个监听中');
    expect(summarizePorts(ports, false)).toBe('2 个端口 · 0 个监听中');
    expect(summarizePorts([], true)).toBe('0 个端口 · 0 个监听中');
  });
});

describe('portRows 复制格式', () => {
  it('无认证：默认复制 主机:端口', () => {
    const mapping = port();
    expect(getDefaultCopyText(mapping)).toBe('127.0.0.1:8888');
    expect(buildCopyFormats(mapping, '192.168.1.5').map((f) => [f.note, f.text])).toEqual([
      ['主机:端口', '127.0.0.1:8888'],
      ['HTTP', 'http://127.0.0.1:8888'],
      ['SOCKS5', 'socks5://127.0.0.1:8888'],
    ]);
  });

  it('有认证且开局域网：默认 http 带凭据，并追加局域网地址', () => {
    const mapping = port({
      allowLan: true,
      authEnabled: true,
      username: 'team',
      password: 'p@ss',
    });
    expect(getDefaultCopyText(mapping)).toBe('http://team:p%40ss@127.0.0.1:8888');
    const formats = buildCopyFormats(mapping, '192.168.1.5');
    expect(formats.map((f) => f.key)).toEqual(['plain', 'http', 'socks5', 'lan']);
    expect(formats[0].text).toBe('127.0.0.1:8888');
    expect(formats[2].text).toBe('socks5://team:p%40ss@127.0.0.1:8888');
    expect(formats[3]).toEqual({
      key: 'lan',
      note: '局域网',
      text: 'http://team:p%40ss@192.168.1.5:8888',
    });
  });

  it('开了局域网但没有 lanIp 时不显示局域网地址', () => {
    const formats = buildCopyFormats(port({ allowLan: true }), null);
    expect(formats.map((f) => f.key)).toEqual(['plain', 'http', 'socks5']);
  });
});
