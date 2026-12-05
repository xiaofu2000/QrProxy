import { describe, expect, it } from 'vitest';
import {
  aggregateSubscriptionSummary,
  buildProxyAddress,
  formatBytes,
  formatDelayText,
  formatExpireDate,
  formatSpeed,
  getDelayLevel,
  getEffectiveHops,
  suggestNextPort,
} from './formatters';
import type { PortMapping, Subscription } from './types';

describe('formatters 纯函数测试', () => {
  it('正确格式化字节容量与实时速率', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(86.4 * 1024 * 1024 * 1024)).toBe('86.4 GB');
    expect(formatSpeed(0)).toBe('空闲');
    expect(formatSpeed(310 * 1024)).toBe('310 KB/s');
    expect(formatSpeed(2.4 * 1024 * 1024)).toBe('2.4 MB/s');
  });

  it('正确格式化到期时间', () => {
    const now = new Date('2026-06-01T00:00:00Z').getTime();
    const sameYear = Math.floor(new Date('2026-12-31T12:00:00Z').getTime() / 1000);
    const expired = Math.floor(new Date('2026-01-01T00:00:00Z').getTime() / 1000);
    expect(formatExpireDate(sameYear, now)).toBe('12 月 31 日到期');
    expect(formatExpireDate(expired, now)).toBe('已过期');
    expect(formatExpireDate(null, now)).toBe('长期有效');
  });

  it('正确拼接带鉴权与局域网代理地址', () => {
    const base: PortMapping = {
      id: '1',
      port: 8888,
      name: '',
      enabled: true,
      mode: 'fixed',
      nodeName: '日本 01',
      regionFilter: null,
      allowLan: false,
      authEnabled: false,
      username: null,
      password: null,
    };
    expect(buildProxyAddress(base, { scheme: 'socks5h' })).toBe('socks5h://127.0.0.1:8888');
    expect(buildProxyAddress(base)).toBe('127.0.0.1:8888');
    expect(
      buildProxyAddress(
        {
          ...base,
          allowLan: true,
          authEnabled: true,
          username: 'alice',
          password: 'p@ss',
        },
        { useLanIp: true, lanIp: '192.168.1.20', scheme: 'http' },
      ),
    ).toBe('http://alice:p%40ss@192.168.1.20:8888');
  });

  it('正确计算延迟等级、推荐端口与订阅汇总', () => {
    expect(getDelayLevel(68, 'ok')).toBe('good');
    expect(getDelayLevel(260, 'ok')).toBe('medium');
    expect(getDelayLevel(650, 'ok')).toBe('poor');
    expect(getDelayLevel(null, 'timeout')).toBe('timeout');

    expect(formatDelayText(68, 'ok')).toBe('68 ms');
    expect(formatDelayText(null, 'timeout')).toBe('超时');
    expect(formatDelayText(null, 'untested')).toBe('未测速');
    expect(formatDelayText(0, 'ok')).toBe('未测速');

    const ports: PortMapping[] = [
      {
        id: '1',
        port: 8888,
        name: '',
        enabled: true,
        mode: 'fixed',
        nodeName: 'A',
        regionFilter: null,
        allowLan: false,
        authEnabled: false,
        username: null,
        password: null,
      },
    ];
    expect(suggestNextPort(ports)).toBe(8889);

    const subs: Subscription[] = [
      {
        id: 's1',
        name: '机场',
        url: 'https://example.com/sub',
        updatedAt: 1700000000,
        nodeCount: 12,
        traffic: {
          upload: 10 * 1024 ** 3,
          download: 3.6 * 1024 ** 3,
          total: 100 * 1024 ** 3,
          expire: Math.floor(new Date('2026-12-31T12:00:00Z').getTime() / 1000),
        },
        lastError: null,
      },
    ];
    const summary = aggregateSubscriptionSummary(subs, new Date('2026-06-01T00:00:00Z').getTime());
    expect(summary.remainingText).toBe('剩余 86.4 GB');
    expect(summary.expireText).toBe('12 月 31 日到期');
  });

  it('兼容单跳历史配置并正确解析多跳链式配置', () => {
    const legacy: PortMapping = {
      id: 'legacy',
      port: 8888,
      name: '',
      enabled: true,
      mode: 'fixed',
      nodeName: '日本 01',
      regionFilter: null,
      allowLan: false,
      authEnabled: false,
      username: null,
      password: null,
    };
    expect(getEffectiveHops(legacy)).toEqual([
      { mode: 'fixed', nodeName: '日本 01', regionFilter: null },
    ]);

    const chain: PortMapping = {
      ...legacy,
      id: 'chain',
      port: 8889,
      chainHops: [
        { mode: 'autoFastest', nodeName: null, regionFilter: '香港' },
        { mode: 'fixed', nodeName: 'ATT 家宽落地', regionFilter: null },
      ],
    };
    expect(getEffectiveHops(chain)).toHaveLength(2);
    expect(getEffectiveHops(chain)[1].nodeName).toBe('ATT 家宽落地');
  });
});
