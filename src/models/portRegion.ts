import { normalizeRegionFilter } from './portChain';
import type { ProxyNode } from './types';

/**
 * 地区预设对应的匹配关键词（与后端 config_gen.rs 的 match_region_filter 保持一致）
 */
const REGION_KEYWORDS: Record<string, string[]> = {
  香港: ['香港', 'HK', 'HONG KONG', 'HONGKONG', '🇭🇰'],
  日本: ['日本', 'JP', 'JAPAN', 'TOKYO', 'OSAKA', '东京', '大阪', '🇯🇵'],
  美国: [
    '美国',
    'US',
    'USA',
    'UNITED STATES',
    'LOS ANGELES',
    'SAN JOSE',
    'SEATTLE',
    'SILICON',
    'NEW YORK',
    'DALLAS',
    'CHICAGO',
    '洛杉矶',
    '圣何塞',
    '西雅图',
    '纽约',
    '🇺🇸',
  ],
  新加坡: ['新加坡', '狮城', 'SG', 'SINGAPORE', '🇸🇬'],
  台湾: ['台湾', 'TW', 'TAIWAN', 'TAIPEI', '台北', '🇹🇼'],
  英国: ['英国', 'UK', 'GB', 'LONDON', 'BRITAIN', '伦敦', '🇬🇧'],
  韩国: ['韩国', 'KR', 'KOREA', 'SEOUL', '首尔', '🇰🇷'],
  德国: ['德国', 'DE', 'GERMANY', 'FRANKFURT', '法兰克福', '🇩🇪'],
};

/** 判断字符串是否全部由 ASCII 字符组成 */
function isAscii(text: string): boolean {
  return /^[\x00-\x7f]*$/.test(text);
}

/** 判断字符是否为 ASCII 字母 */
function isAsciiAlpha(ch: string | undefined): boolean {
  return ch !== undefined && /^[A-Za-z]$/.test(ch);
}

/**
 * 检查大写节点名中是否包含 ASCII 关键词；2 字符国家码要求左右不是字母，避免 AUS 误匹配 US
 */
function containsAsciiToken(upperName: string, keyword: string): boolean {
  if (keyword.length > 2) {
    return upperName.includes(keyword);
  }
  let start = 0;
  while (start <= upperName.length) {
    const pos = upperName.indexOf(keyword, start);
    if (pos < 0) return false;
    const leftOk = pos === 0 || !isAsciiAlpha(upperName[pos - 1]);
    const rightOk = !isAsciiAlpha(upperName[pos + keyword.length]);
    if (leftOk && rightOk) return true;
    start = pos + 1;
  }
  return false;
}

/**
 * 判断节点名是否匹配「自动选最快」的地区筛选（预设地区走关键词扩展，其余按 `|` 分隔的自定义关键词匹配）
 */
export function matchRegionFilter(
  nodeName: string,
  regionFilter: string | null | undefined,
): boolean {
  const filter = normalizeRegionFilter(regionFilter);
  if (filter === null) return true;

  const keywords = REGION_KEYWORDS[filter];
  if (keywords) {
    const upper = nodeName.toUpperCase();
    return keywords.some((kw) =>
      isAscii(kw) ? containsAsciiToken(upper, kw) : nodeName.includes(kw),
    );
  }

  const lower = nodeName.toLowerCase();
  return filter.split('|').some((part) => {
    const p = part.trim().toLowerCase();
    return p.length > 0 && lower.includes(p);
  });
}

/** 某地区筛选下的候选节点统计 */
export interface RegionCandidateCount {
  /** 后端会纳入自动测速的候选节点数（已排除同链其他跳占用的节点） */
  total: number;
  /** 其中最近一次测速没有超时的节点数（界面上标为「可用」） */
  usable: number;
}

/**
 * 统计地区筛选下的候选节点数，排除同一条链路其他跳已固定使用的节点
 */
export function countRegionCandidates(
  nodes: ProxyNode[],
  regionFilter: string | null | undefined,
  excludedNodeNames: string[] = [],
): RegionCandidateCount {
  const excluded = new Set(excludedNodeNames);
  let total = 0;
  let usable = 0;
  for (const node of nodes) {
    if (excluded.has(node.name)) continue;
    if (!matchRegionFilter(node.name, regionFilter)) continue;
    total += 1;
    if (node.delayStatus !== 'timeout') usable += 1;
  }
  return { total, usable };
}
