import { describe, expect, it } from 'vitest';
import { insertEditorHop } from './portChain';
import {
  buildUpsertInput,
  createDraftFromMapping,
  createNewDraft,
  describeEditorHops,
  getAccessSummary,
  getDraftProblems,
  getExitNote,
  getPortInputHint,
  mappingToUpsertInput,
  parsePortText,
  type PortEditorDraft,
} from './portForm';
import type { PortMapping, ProxyNode } from './types';

function node(name: string): ProxyNode {
  return {
    name,
    protocol: 'socks5',
    server: 'example.com',
    port: 1080,
    subscriptionId: 'sub-1',
    rawConfig: {},
    delayMs: 120,
    delayStatus: 'ok',
  };
}

const nodes = [node('香港 01'), node('日本 01'), node('ATT 家宽 01')];

function draft(patch: Partial<PortEditorDraft> = {}): PortEditorDraft {
  return {
    ...createNewDraft(8888, '香港 01'),
    ...patch,
  };
}

const mapping: PortMapping = {
  id: 'p1',
  port: 8890,
  name: '局域网共享',
  enabled: false,
  mode: 'fixed',
  nodeName: 'ATT 家宽 01',
  regionFilter: null,
  chainHops: [
    { mode: 'autoFastest', nodeName: null, regionFilter: '日本' },
    { mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: null },
  ],
  allowLan: true,
  authEnabled: true,
  username: 'team',
  password: 'secret',
};

describe('portForm 草稿创建', () => {
  it('新建时默认不选节点；从节点页进来时预填', () => {
    const empty = createNewDraft(8888, null);
    expect(empty.enabled).toBe(true);
    expect(empty.id).toBeNull();
    expect(empty.hops).toEqual([{ mode: 'fixed', nodeName: null, regionFilter: null }]);
    expect(createNewDraft(8888, '香港 01').hops[0].nodeName).toBe('香港 01');
  });

  it('编辑时沿用原配置，保持原 enabled', () => {
    const d = createDraftFromMapping(mapping);
    expect(d.id).toBe('p1');
    expect(d.enabled).toBe(false);
    expect(d.portText).toBe('8890');
    expect(d.hops).toHaveLength(2);
    expect(d.username).toBe('team');
  });
});

describe('portForm 校验', () => {
  it('端口号解析与输入提示', () => {
    expect(parsePortText('8888')).toBe(8888);
    expect(parsePortText(' 8888 ')).toBe(8888);
    expect(parsePortText('80')).toBeNull();
    expect(parsePortText('70000')).toBeNull();
    expect(parsePortText('88.8')).toBeNull();
    expect(parsePortText('')).toBeNull();

    expect(getPortInputHint('80', null, false)?.tone).toBe('error');
    expect(getPortInputHint('8888', null, true)).toEqual({
      tone: 'checking',
      text: '正在检测端口占用…',
    });
    expect(getPortInputHint('8888', { port: 8888, available: true, reason: null }, false)?.tone).toBe('ok');
    expect(
      getPortInputHint('8888', { port: 8888, available: false, reason: '已被占用' }, false),
    ).toEqual({ tone: 'error', text: '已被占用' });
    // 检测结果与当前输入不一致时不显示
    expect(getPortInputHint('8889', { port: 8888, available: true, reason: null }, false)).toBeNull();
  });

  it('合法草稿没有问题', () => {
    expect(getDraftProblems(draft(), nodes, null)).toEqual([]);
  });

  it('出口未选择节点时提示', () => {
    const problems = getDraftProblems(createNewDraft(8888, null), nodes, null);
    expect(problems).toEqual(['请为「出口节点」选择节点']);
  });

  it('端口被占用：仅在启用时拦截', () => {
    const check = { port: 8888, available: false, reason: '端口 8888 已被占用' };
    expect(getDraftProblems(draft(), nodes, check)).toEqual(['端口 8888 已被占用']);
    expect(getDraftProblems(draft({ enabled: false }), nodes, check)).toEqual([]);
  });

  it('自动跳被挤到后面时报错，直到重选', () => {
    const d = draft({
      hops: insertEditorHop([{ mode: 'autoFastest', nodeName: null, regionFilter: '日本' }], 0, {
        mode: 'fixed',
        nodeName: '香港 01',
        regionFilter: null,
      }),
    });
    expect(getDraftProblems(d, nodes, null)).toEqual([
      '自动选最快只能放在第 1 跳，请改选固定节点',
    ]);
    const views = describeEditorHops(d.hops, nodes);
    expect(views[1]).toMatchObject({
      roleLong: '落地出口',
      missing: true,
      label: '未选择节点',
      sub: '自动选最快只能放在第 1 跳，请改选固定节点',
    });
  });

  it('同链重复节点、节点已移除、认证为空、地区无候选', () => {
    const dup = draft({
      hops: [
        { mode: 'fixed', nodeName: '香港 01', regionFilter: null },
        { mode: 'fixed', nodeName: '香港 01', regionFilter: null },
      ],
    });
    expect(getDraftProblems(dup, nodes, null)).toEqual([
      '同一条链路不能重复选择「香港 01」（会形成循环代理）',
    ]);

    const removed = draft({
      hops: [{ mode: 'fixed', nodeName: '旧节点', regionFilter: null }],
    });
    expect(getDraftProblems(removed, nodes, null)).toEqual([
      '「出口节点」的节点「旧节点」已被移除，请重新选择',
    ]);

    const auth = draft({ authEnabled: true, username: ' ', password: 'x' });
    expect(getDraftProblems(auth, nodes, null)).toEqual(['开启认证后，用户名和密码不能为空']);

    const noRegion = draft({
      hops: [{ mode: 'autoFastest', nodeName: null, regionFilter: '德国' }],
    });
    expect(getDraftProblems(noRegion, nodes, null)[0]).toContain('地区「德国」下没有可用的候选节点');
  });

  it('多个问题按顺序返回，端口问题在前', () => {
    const d = draft({ portText: '80', hops: [{ mode: 'fixed', nodeName: null, regionFilter: null }] });
    expect(getDraftProblems(d, nodes, null)).toEqual([
      '端口号需为 1024 – 65535 的整数',
      '请为「出口节点」选择节点',
    ]);
  });
});

describe('portForm 展示文案', () => {
  it('出口说明与访问控制摘要', () => {
    expect(getExitNote([{ mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: null }], nodes)).toBe(
      '看到的出口 IP 来自「ATT 家宽 01」',
    );
    expect(getExitNote([{ mode: 'autoFastest', nodeName: null, regionFilter: null }], nodes)).toBe(
      '出口 IP 跟随自动选中的节点变化',
    );
    expect(getExitNote([{ mode: 'fixed', nodeName: null, regionFilter: null }], nodes)).toBe(
      '还没有确定出口',
    );
    expect(getAccessSummary(false, false)).toBe('仅本机 · 无认证');
    expect(getAccessSummary(true, true)).toBe('局域网可访问 · 需要认证');
  });

  it('跳卡片：固定节点显示协议与延迟，自动显示候选数', () => {
    const views = describeEditorHops(
      [
        { mode: 'autoFastest', nodeName: null, regionFilter: '全部' },
        { mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: null },
      ],
      nodes,
    );
    expect(views[0]).toMatchObject({
      roleLong: '前置中转',
      label: '自动选最快 · 全部',
      sub: '2 个候选节点，按延迟自动选择',
      missing: false,
    });
    expect(views[1]).toMatchObject({
      roleLong: '落地出口',
      isExit: true,
      label: 'ATT 家宽 01',
      sub: 'SOCKS5 · 120 ms',
    });
  });
});

describe('portForm 提交数据组装', () => {
  it('新建：取最后一跳为出口，非第 1 跳固定，地区「全部」转 null', () => {
    const input = buildUpsertInput(
      draft({
        portText: ' 9000 ',
        name: '  浏览器 ',
        hops: [
          { mode: 'autoFastest', nodeName: '残留', regionFilter: '全部' },
          { mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: '日本' },
        ],
        authEnabled: false,
        username: 'ignored',
        password: 'ignored',
      }),
    );
    expect(input).toEqual({
      id: undefined,
      port: 9000,
      name: '浏览器',
      enabled: true,
      mode: 'fixed',
      nodeName: 'ATT 家宽 01',
      regionFilter: null,
      chainHops: [
        { mode: 'autoFastest', nodeName: null, regionFilter: null },
        { mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: null },
      ],
      allowLan: false,
      authEnabled: false,
      username: null,
      password: null,
    });
  });

  it('编辑：带 id，保持原 enabled，单跳自动的地区作为出口地区', () => {
    const input = buildUpsertInput({
      ...createDraftFromMapping(mapping),
      hops: [{ mode: 'autoFastest', nodeName: null, regionFilter: ' 日本 ' }],
      username: ' team ',
    });
    expect(input.id).toBe('p1');
    expect(input.enabled).toBe(false);
    expect(input.mode).toBe('autoFastest');
    expect(input.regionFilter).toBe('日本');
    expect(input.username).toBe('team');
    expect(input.password).toBe('secret');
  });

  it('由已有端口组装：行内切换自动模式与删除后撤销重建', () => {
    const switched = mappingToUpsertInput(mapping, [
      { mode: 'autoFastest', nodeName: null, regionFilter: '全部' },
      { mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: null },
    ]);
    expect(switched.id).toBe('p1');
    expect(switched.chainHops[0]).toEqual({
      mode: 'autoFastest',
      nodeName: null,
      regionFilter: null,
    });

    const restored = mappingToUpsertInput(mapping, undefined, false);
    expect(restored.id).toBeUndefined();
    expect(restored).toMatchObject({
      port: 8890,
      name: '局域网共享',
      enabled: false,
      mode: 'fixed',
      nodeName: 'ATT 家宽 01',
      allowLan: true,
      authEnabled: true,
      username: 'team',
      password: 'secret',
    });
    expect(restored.chainHops).toEqual([
      { mode: 'autoFastest', nodeName: null, regionFilter: '日本' },
      { mode: 'fixed', nodeName: 'ATT 家宽 01', regionFilter: null },
    ]);
  });
});
