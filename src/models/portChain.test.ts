import { describe, expect, it } from 'vitest';
import {
  AUTO_REJECTED_HINT,
  buildPickerMeta,
  describeHopChoice,
  getHopRole,
  getInsertSlots,
  getUsedNodeNames,
  insertEditorHop,
  normalizeEditorHops,
  normalizeRegionFilter,
  removeEditorHop,
  replaceEditorHop,
  type EditorHop,
} from './portChain';
import type { ChainHop } from './types';

const fixed = (nodeName: string | null): ChainHop => ({
  mode: 'fixed',
  nodeName,
  regionFilter: null,
});
const auto = (regionFilter: string | null): ChainHop => ({
  mode: 'autoFastest',
  nodeName: null,
  regionFilter,
});

describe('portChain 链路编辑', () => {
  it('按位置给出角色称呼', () => {
    expect(getHopRole(0, 1)).toEqual({ short: '出口', long: '出口节点' });
    expect(getHopRole(0, 2)).toEqual({ short: '前置', long: '前置中转' });
    expect(getHopRole(1, 2)).toEqual({ short: '落地', long: '落地出口' });
    expect(getHopRole(0, 3)).toEqual({ short: '前置', long: '前置中转' });
    expect(getHopRole(1, 3)).toEqual({ short: '中转', long: '二级中转' });
    expect(getHopRole(2, 3)).toEqual({ short: '落地', long: '落地出口' });
  });

  it('地区筛选规范化与描述', () => {
    expect(normalizeRegionFilter('全部')).toBeNull();
    expect(normalizeRegionFilter('  ')).toBeNull();
    expect(normalizeRegionFilter(' 日本 ')).toBe('日本');
    expect(describeHopChoice(auto(null))).toBe('自动选最快 · 全部');
    expect(describeHopChoice(auto('日本'))).toBe('自动选最快 · 日本');
    expect(describeHopChoice(fixed('香港 01'))).toBe('香港 01');
  });

  it('非第 1 跳的自动模式被清空为未选择的固定跳，且不替用户选节点', () => {
    const hops = normalizeEditorHops([fixed('香港 01'), auto('日本')]);
    expect(hops[1]).toEqual({
      mode: 'fixed',
      nodeName: null,
      regionFilter: null,
      autoRejected: true,
    });
    expect(hops[0]).toEqual(fixed('香港 01'));
  });

  it('在自动跳前面插入新跳时，原自动跳被拒', () => {
    const hops = insertEditorHop([auto('日本')], 0, fixed('香港 01'));
    expect(hops).toHaveLength(2);
    expect(hops[0]).toEqual(fixed('香港 01'));
    expect(hops[1].autoRejected).toBe(true);
    expect(hops[1].nodeName).toBeNull();
  });

  it('在后面和中间插入新跳', () => {
    let hops: EditorHop[] = [fixed('A')];
    hops = insertEditorHop(hops, 1, fixed('C'));
    expect(hops.map((h) => h.nodeName)).toEqual(['A', 'C']);
    hops = insertEditorHop(hops, 1, fixed('B'));
    expect(hops.map((h) => h.nodeName)).toEqual(['A', 'B', 'C']);
    // 已达上限不再插入
    expect(insertEditorHop(hops, 0, fixed('D'))).toBe(hops);
  });

  it('替换跳：把自动模式放到后面会被拒，替换回固定节点后清除标记', () => {
    let hops: EditorHop[] = [fixed('A'), fixed('B')];
    hops = replaceEditorHop(hops, 1, auto('日本'));
    expect(hops[1].autoRejected).toBe(true);
    hops = replaceEditorHop(hops, 1, fixed('C'));
    expect(hops[1]).toEqual(fixed('C'));
    hops = replaceEditorHop(hops, 0, auto('香港'));
    expect(hops[0]).toEqual(auto('香港'));
  });

  it('移除跳：只剩一跳时不允许；被拒跳移到第 1 跳时去掉标记', () => {
    const single: EditorHop[] = [fixed('A')];
    expect(removeEditorHop(single, 0)).toBe(single);
    const hops = insertEditorHop([auto('日本')], 0, fixed('A'));
    const removed = removeEditorHop(hops, 0);
    expect(removed).toEqual([fixed(null)]);
    expect(removed[0].autoRejected).toBeUndefined();
  });

  it('列出可插入位置', () => {
    expect(getInsertSlots(1)).toEqual([
      { index: 0, label: '在前面加一跳（前置中转）' },
      { index: 1, label: '在后面加一跳（新的落地出口）' },
    ]);
    expect(getInsertSlots(2).map((s) => s.label)).toEqual([
      '在前面加一跳（前置中转）',
      '在中间加一跳',
      '在后面加一跳（新的落地出口）',
    ]);
    expect(getInsertSlots(3)).toEqual([]);
  });

  it('收集同链其他跳已用节点', () => {
    const hops = [auto('日本'), fixed('B'), fixed('C')];
    expect(getUsedNodeNames(hops, 1)).toEqual(['C']);
    expect(getUsedNodeNames(hops, null)).toEqual(['B', 'C']);
  });

  it('选择器上下文：行内与抽屉的标题、自动模式限制', () => {
    const hops = [fixed('A'), fixed('B')];
    const row = buildPickerMeta(hops, 0, false, 8888);
    expect(row.title).toBe('端口 8888 · 前置中转');
    expect(row.subtitle).toBe('选中后立即生效，不影响其他端口');
    expect(row.autoAllowed).toBe(true);
    expect(row.currentHop).toEqual(fixed('A'));
    expect(row.usedNodeNames).toEqual(['B']);

    const replaceExit = buildPickerMeta(hops, 1, false, null);
    expect(replaceExit.title).toBe('选择落地出口');
    expect(replaceExit.subtitle).toBe('保存端口后生效');
    expect(replaceExit.autoAllowed).toBe(false);

    const insertFront = buildPickerMeta([fixed('A')], 0, true, null);
    expect(insertFront.title).toBe('添加前置中转');
    expect(insertFront.currentHop).toBeNull();
    expect(insertFront.usedNodeNames).toEqual(['A']);
    expect(insertFront.autoAllowed).toBe(true);

    const insertBack = buildPickerMeta([fixed('A')], 1, true, null);
    expect(insertBack.title).toBe('添加落地出口');
    expect(insertBack.autoAllowed).toBe(false);
  });

  it('被拒提示文案', () => {
    expect(AUTO_REJECTED_HINT).toBe('自动选最快只能放在第 1 跳，请改选固定节点');
  });
});
