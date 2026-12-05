import { MAX_CHAIN_HOPS, type ChainHop } from './types';

/** 编辑抽屉里的单跳：在 ChainHop 基础上记录「自动选最快被挤到了非第 1 跳」 */
export interface EditorHop extends ChainHop {
  /** 该跳原本是自动选最快，因位置不在第 1 跳而被清空为未选择的固定跳 */
  autoRejected?: boolean;
}

/** 某一跳在链路中的角色称呼 */
export interface HopRole {
  /** 胶囊上的短称呼：出口 / 前置 / 中转 / 落地 */
  short: string;
  /** 卡片与标题里的完整称呼：出口节点 / 前置中转 / 二级中转 / 落地出口 */
  long: string;
}

/** 自动选最快只能用在第 1 跳时的统一提示 */
export const AUTO_ONLY_FIRST_HOP_HINT =
  '自动选最快只能用在第 1 跳，后面的跳需要固定节点';

/** 自动选最快被挤到后面的跳时，卡片与底栏的红字提示 */
export const AUTO_REJECTED_HINT = '自动选最快只能放在第 1 跳，请改选固定节点';

/**
 * 按位置与总跳数给出某一跳的角色称呼
 */
export function getHopRole(index: number, count: number): HopRole {
  if (count <= 1) return { short: '出口', long: '出口节点' };
  if (index === count - 1) return { short: '落地', long: '落地出口' };
  if (index === 0) return { short: '前置', long: '前置中转' };
  return { short: '中转', long: '二级中转' };
}

/**
 * 把「全部」或空白的地区筛选规范化为 null，其余去除首尾空白
 */
export function normalizeRegionFilter(
  regionFilter: string | null | undefined,
): string | null {
  const trimmed = regionFilter?.trim() ?? '';
  if (!trimmed || trimmed === '全部') return null;
  return trimmed;
}

/**
 * 地区筛选的展示文本（空值显示为「全部」）
 */
export function regionLabel(regionFilter: string | null | undefined): string {
  return normalizeRegionFilter(regionFilter) ?? '全部';
}

/**
 * 某一跳选择的简短描述：自动模式为「自动选最快 · 地区」，固定模式为节点名
 */
export function describeHopChoice(hop: ChainHop): string {
  if (hop.mode === 'autoFastest') {
    return `自动选最快 · ${regionLabel(hop.regionFilter)}`;
  }
  return hop.nodeName ?? '未选择节点';
}

/**
 * 规范化编辑中的链路：非第 1 跳的自动模式一律变成「未选择节点」的固定跳并打上标记，
 * 不替用户挑节点；回到第 1 跳的被拒跳去掉标记（只是普通的未选择）。
 */
export function normalizeEditorHops(hops: EditorHop[]): EditorHop[] {
  return hops.map((hop, idx) => {
    if (idx > 0 && hop.mode === 'autoFastest') {
      return { mode: 'fixed', nodeName: null, regionFilter: null, autoRejected: true };
    }
    if (idx === 0 && hop.autoRejected) {
      return { mode: hop.mode, nodeName: hop.nodeName, regionFilter: hop.regionFilter };
    }
    return hop;
  });
}

/**
 * 在指定位置插入一跳（超出上限时原样返回）
 */
export function insertEditorHop(
  hops: EditorHop[],
  index: number,
  hop: ChainHop,
): EditorHop[] {
  if (hops.length >= MAX_CHAIN_HOPS) return hops;
  const at = Math.max(0, Math.min(index, hops.length));
  const next: EditorHop[] = [...hops];
  next.splice(at, 0, { ...hop });
  return normalizeEditorHops(next);
}

/**
 * 替换指定位置的一跳
 */
export function replaceEditorHop(
  hops: EditorHop[],
  index: number,
  hop: ChainHop,
): EditorHop[] {
  if (index < 0 || index >= hops.length) return hops;
  const next: EditorHop[] = hops.map((h, i) => (i === index ? { ...hop } : h));
  return normalizeEditorHops(next);
}

/**
 * 移除指定位置的一跳（只剩一跳时不允许移除）
 */
export function removeEditorHop(hops: EditorHop[], index: number): EditorHop[] {
  if (hops.length <= 1 || index < 0 || index >= hops.length) return hops;
  return normalizeEditorHops(hops.filter((_, i) => i !== index));
}

/** 链路上一个可插入新跳的位置 */
export interface HopInsertSlot {
  /** 插入后新跳所在的下标 */
  index: number;
  label: string;
}

/**
 * 列出当前链路所有可插入新跳的位置：最前面、每两跳之间、最后面；已满则为空
 */
export function getInsertSlots(count: number): HopInsertSlot[] {
  if (count >= MAX_CHAIN_HOPS) return [];
  const slots: HopInsertSlot[] = [];
  for (let i = 0; i <= count; i += 1) {
    if (i === 0) {
      slots.push({ index: 0, label: '在前面加一跳（前置中转）' });
    } else if (i === count) {
      slots.push({ index: count, label: '在后面加一跳（新的落地出口）' });
    } else {
      slots.push({ index: i, label: '在中间加一跳' });
    }
  }
  return slots;
}

/**
 * 收集同一条链路中其他跳已固定使用的节点名（用于选择器禁用与自动候选排除）
 *
 * @param excludeIndex 正在替换的那一跳下标；插入新跳时传 null
 */
export function getUsedNodeNames(
  hops: ChainHop[],
  excludeIndex: number | null,
): string[] {
  const names: string[] = [];
  hops.forEach((hop, idx) => {
    if (idx === excludeIndex) return;
    if (hop.mode === 'fixed' && hop.nodeName && !names.includes(hop.nodeName)) {
      names.push(hop.nodeName);
    }
  });
  return names;
}

/** 统一节点选择器的上下文信息 */
export interface PickerMeta {
  title: string;
  subtitle: string;
  /** 目标跳的角色称呼 */
  role: HopRole;
  /** 只有第 1 跳允许自动选最快 */
  autoAllowed: boolean;
  /** 被替换的当前跳；插入新跳时为 null */
  currentHop: ChainHop | null;
  /** 同链其他跳已使用、需禁用的节点 */
  usedNodeNames: string[];
}

/**
 * 计算节点选择器的标题、副标题与限制条件
 *
 * @param hops 当前链路
 * @param index 目标跳下标（插入时为新跳将处的位置）
 * @param inserting 是否为插入新跳
 * @param rowPort 行内热切时的端口号；编辑抽屉内为 null
 */
export function buildPickerMeta(
  hops: ChainHop[],
  index: number,
  inserting: boolean,
  rowPort: number | null,
): PickerMeta {
  const count = hops.length + (inserting ? 1 : 0);
  const role = getHopRole(index, count);
  const currentHop = inserting ? null : (hops[index] ?? null);
  const title =
    rowPort !== null
      ? `端口 ${rowPort} · ${role.long}`
      : `${inserting ? '添加' : '选择'}${role.long}`;
  return {
    title,
    subtitle:
      rowPort !== null ? '选中后立即生效，不影响其他端口' : '保存端口后生效',
    role,
    autoAllowed: index === 0,
    currentHop,
    usedNodeNames: getUsedNodeNames(hops, inserting ? null : index),
  };
}
