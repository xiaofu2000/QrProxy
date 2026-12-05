import { describe, expect, it } from 'vitest';
import { countRegionCandidates, matchRegionFilter } from './portRegion';
import type { ProxyNode } from './types';

/** 构造测试用节点 */
function node(name: string, delayStatus: ProxyNode['delayStatus'] = 'ok'): ProxyNode {
  return {
    name,
    protocol: 'trojan',
    server: 'example.com',
    port: 443,
    subscriptionId: 'sub-1',
    rawConfig: {},
    delayMs: delayStatus === 'ok' ? 100 : null,
    delayStatus,
  };
}

describe('portRegion 地区匹配', () => {
  it('预设地区按关键词扩展匹配，且与后端规则一致', () => {
    expect(matchRegionFilter('美国 洛杉矶 01', '美国')).toBe(true);
    expect(matchRegionFilter('US San Jose 02', '美国')).toBe(true);
    expect(matchRegionFilter('日本 东京 03', '美国')).toBe(false);
    // 2 字符国家码要求词边界，避免 AUS 误匹配 US
    expect(matchRegionFilter('Australia 01', '美国')).toBe(false);
    expect(matchRegionFilter('AUS 01', '美国')).toBe(false);
    expect(matchRegionFilter('🇯🇵 Node', '日本')).toBe(true);
    expect(matchRegionFilter('hk-iepl-01', '香港')).toBe(true);
  });

  it('全部 / 空值匹配所有节点', () => {
    expect(matchRegionFilter('任意节点', '全部')).toBe(true);
    expect(matchRegionFilter('任意节点', null)).toBe(true);
    expect(matchRegionFilter('任意节点', '  ')).toBe(true);
  });

  it('自定义关键词按 | 分隔且不区分大小写', () => {
    expect(matchRegionFilter('香港 IEPL 01', 'iepl|专线')).toBe(true);
    expect(matchRegionFilter('日本 专线 02', 'iepl|专线')).toBe(true);
    expect(matchRegionFilter('日本 普通 02', 'iepl|专线')).toBe(false);
  });

  it('统计候选节点数时排除同链已用节点，并区分超时', () => {
    const nodes = [node('日本 01'), node('日本 02', 'timeout'), node('日本 03'), node('美国 01')];
    expect(countRegionCandidates(nodes, '日本')).toEqual({ total: 3, usable: 2 });
    expect(countRegionCandidates(nodes, '日本', ['日本 01'])).toEqual({ total: 2, usable: 1 });
    expect(countRegionCandidates(nodes, '全部')).toEqual({ total: 4, usable: 3 });
    expect(countRegionCandidates(nodes, '德国')).toEqual({ total: 0, usable: 0 });
  });
});
