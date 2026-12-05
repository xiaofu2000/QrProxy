import { getEffectiveHops } from './formatters';
import {
  AUTO_REJECTED_HINT,
  describeHopChoice,
  getHopRole,
  getUsedNodeNames,
  normalizeRegionFilter,
  regionLabel,
  type EditorHop,
} from './portChain';
import { countRegionCandidates } from './portRegion';
import type {
  ChainHop,
  PortCheckResult,
  PortMapping,
  PortUpsertInput,
  ProxyNode,
} from './types';

/** 端口编辑抽屉的表单草稿 */
export interface PortEditorDraft {
  /** 编辑已有端口时为其 id；新建为 null */
  id: string | null;
  /** 新建默认启用；编辑保持原值（抽屉里不再提供这个开关） */
  enabled: boolean;
  portText: string;
  name: string;
  hops: EditorHop[];
  allowLan: boolean;
  authEnabled: boolean;
  username: string;
  password: string;
}

/** 本地端口允许的最小值（避免需要管理员权限） */
const MIN_LOCAL_PORT = 1024;
/** 本地端口允许的最大值 */
const MAX_LOCAL_PORT = 65535;

/**
 * 新建端口的初始草稿：出口跳默认未选择节点，只有从节点页「用它建端口」进来时才预填
 */
export function createNewDraft(
  suggestedPort: number,
  preselectedNode: string | null,
): PortEditorDraft {
  return {
    id: null,
    enabled: true,
    portText: String(suggestedPort),
    name: '',
    hops: [{ mode: 'fixed', nodeName: preselectedNode, regionFilter: null }],
    allowLan: false,
    authEnabled: false,
    username: '',
    password: '',
  };
}

/**
 * 由已有端口配置生成编辑草稿
 */
export function createDraftFromMapping(mapping: PortMapping): PortEditorDraft {
  return {
    id: mapping.id,
    enabled: mapping.enabled,
    portText: String(mapping.port),
    name: mapping.name,
    hops: getEffectiveHops(mapping).map((h) => ({
      mode: h.mode,
      nodeName: h.nodeName,
      regionFilter: h.regionFilter,
    })),
    allowLan: mapping.allowLan,
    authEnabled: mapping.authEnabled,
    username: mapping.username ?? '',
    password: mapping.password ?? '',
  };
}

/**
 * 解析端口输入框文本；不是 1024 – 65535 的整数时返回 null
 */
export function parsePortText(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number(trimmed);
  if (!Number.isInteger(port) || port < MIN_LOCAL_PORT || port > MAX_LOCAL_PORT) {
    return null;
  }
  return port;
}

/** 端口号无效时的统一提示 */
const INVALID_PORT_HINT = '端口号需为 1024 – 65535 的整数';

/** 端口输入框下方一行的检测结果 */
export interface PortInputHint {
  tone: 'checking' | 'ok' | 'error';
  text: string;
}

/**
 * 端口输入框下方的检测结果：先做本地范围校验，再展示与当前输入一致的占用检测结果
 */
export function getPortInputHint(
  portText: string,
  portCheck: PortCheckResult | null,
  checking: boolean,
): PortInputHint | null {
  const port = parsePortText(portText);
  if (port === null) return { tone: 'error', text: INVALID_PORT_HINT };
  if (checking) return { tone: 'checking', text: '正在检测端口占用…' };
  if (!portCheck || portCheck.port !== port) return null;
  if (portCheck.available) {
    return { tone: 'ok', text: `端口 ${port} 可用，HTTP 与 SOCKS5 通用` };
  }
  return { tone: 'error', text: portCheck.reason ?? `端口 ${port} 不可用` };
}

/** 编辑抽屉里单跳卡片的展示信息 */
export interface EditorHopView {
  roleLong: string;
  isExit: boolean;
  /** 尚未选择节点、或原节点已被移除、或被拒的自动跳 */
  missing: boolean;
  label: string;
  /** 协议与延迟等小字说明；有问题时为红字原因 */
  sub: string;
}

/** 节点延迟的简短文本 */
function nodeDelayText(node: ProxyNode): string {
  if (node.delayStatus === 'timeout') return '超时';
  if (node.delayStatus === 'ok' && node.delayMs) return `${node.delayMs} ms`;
  return '未测速';
}

/**
 * 计算编辑抽屉中各跳卡片的展示信息
 */
export function describeEditorHops(
  hops: EditorHop[],
  nodes: ProxyNode[],
): EditorHopView[] {
  const nodeMap = new Map(nodes.map((n) => [n.name, n]));
  return hops.map((hop, idx) => {
    const role = getHopRole(idx, hops.length);
    const isExit = idx === hops.length - 1;
    if (hop.mode === 'autoFastest') {
      const { total } = countRegionCandidates(
        nodes,
        hop.regionFilter,
        getUsedNodeNames(hops, idx),
      );
      return {
        roleLong: role.long,
        isExit,
        missing: false,
        label: describeHopChoice(hop),
        sub: total > 0 ? `${total} 个候选节点，按延迟自动选择` : '该地区暂无候选节点',
      };
    }
    const node = hop.nodeName ? nodeMap.get(hop.nodeName) : undefined;
    if (node) {
      return {
        roleLong: role.long,
        isExit,
        missing: false,
        label: node.name,
        sub: `${node.protocol.toUpperCase()} · ${nodeDelayText(node)}`,
      };
    }
    let sub = '必选';
    if (hop.autoRejected) sub = AUTO_REJECTED_HINT;
    else if (hop.nodeName) sub = `原节点「${hop.nodeName}」已被移除，请重新选择`;
    return { roleLong: role.long, isExit, missing: true, label: '未选择节点', sub };
  });
}

/**
 * 链路末尾「目标网站」一行的说明文字
 */
export function getExitNote(hops: ChainHop[], nodes: ProxyNode[]): string {
  const last = hops[hops.length - 1];
  if (!last) return '还没有确定出口';
  if (last.mode === 'autoFastest') return '出口 IP 跟随自动选中的节点变化';
  if (last.nodeName && nodes.some((n) => n.name === last.nodeName)) {
    return `看到的出口 IP 来自「${last.nodeName}」`;
  }
  return '还没有确定出口';
}

/**
 * 访问控制折叠区标题右侧的摘要，如「仅本机 · 无认证」
 */
export function getAccessSummary(allowLan: boolean, authEnabled: boolean): string {
  return `${allowLan ? '局域网可访问' : '仅本机'} · ${authEnabled ? '需要认证' : '无认证'}`;
}

/**
 * 校验表单草稿，返回全部问题（按出现顺序；界面底栏只显示第一条）
 */
export function getDraftProblems(
  draft: PortEditorDraft,
  nodes: ProxyNode[],
  portCheck: PortCheckResult | null,
): string[] {
  const problems: string[] = [];
  const port = parsePortText(draft.portText);
  if (port === null) {
    problems.push(INVALID_PORT_HINT);
  } else if (
    draft.enabled &&
    portCheck &&
    portCheck.port === port &&
    !portCheck.available
  ) {
    problems.push(portCheck.reason ?? `端口 ${port} 不可用`);
  }

  const nodeNames = new Set(nodes.map((n) => n.name));
  const seen = new Set<string>();
  draft.hops.forEach((hop, idx) => {
    const role = getHopRole(idx, draft.hops.length);
    if (hop.mode === 'autoFastest') {
      if (idx > 0) {
        problems.push(AUTO_REJECTED_HINT);
        return;
      }
      const { total } = countRegionCandidates(
        nodes,
        hop.regionFilter,
        getUsedNodeNames(draft.hops, idx),
      );
      if (total === 0) {
        problems.push(
          `地区「${regionLabel(hop.regionFilter)}」下没有可用的候选节点，请换个地区或改用固定节点`,
        );
      }
      return;
    }
    if (hop.autoRejected) {
      problems.push(AUTO_REJECTED_HINT);
      return;
    }
    if (!hop.nodeName) {
      problems.push(`请为「${role.long}」选择节点`);
      return;
    }
    if (!nodeNames.has(hop.nodeName)) {
      problems.push(`「${role.long}」的节点「${hop.nodeName}」已被移除，请重新选择`);
      return;
    }
    if (seen.has(hop.nodeName)) {
      problems.push(`同一条链路不能重复选择「${hop.nodeName}」（会形成循环代理）`);
      return;
    }
    seen.add(hop.nodeName);
  });

  if (draft.authEnabled && (!draft.username.trim() || !draft.password)) {
    problems.push('开启认证后，用户名和密码不能为空');
  }
  return problems;
}

/**
 * 规范化提交用的链路：只有第 1 跳可以是自动，其余一律固定；地区「全部」转为 null
 */
function normalizeHopsForSubmit(hops: ChainHop[]): ChainHop[] {
  return hops.map((h, idx) => {
    const mode = idx === 0 ? h.mode : 'fixed';
    return {
      mode,
      nodeName: mode === 'fixed' ? h.nodeName : null,
      regionFilter: mode === 'autoFastest' ? normalizeRegionFilter(h.regionFilter) : null,
    };
  });
}

/**
 * 提交数据中与链路相关的字段：规范化后的整条链路，以及取最后一跳作为出口的 mode / nodeName / regionFilter
 */
function buildChainFields(
  hops: ChainHop[],
): Pick<PortUpsertInput, 'mode' | 'nodeName' | 'regionFilter' | 'chainHops'> {
  const chainHops = normalizeHopsForSubmit(hops);
  const exit = chainHops[chainHops.length - 1];
  return {
    mode: exit.mode,
    nodeName: exit.nodeName,
    regionFilter: exit.regionFilter,
    chainHops,
  };
}

/**
 * 由表单草稿组装提交数据（调用前应先确认 getDraftProblems 为空）
 */
export function buildUpsertInput(draft: PortEditorDraft): PortUpsertInput {
  return {
    id: draft.id ?? undefined,
    port: parsePortText(draft.portText) ?? Number(draft.portText),
    name: draft.name.trim(),
    enabled: draft.enabled,
    ...buildChainFields(draft.hops),
    allowLan: draft.allowLan,
    authEnabled: draft.authEnabled,
    username: draft.authEnabled ? draft.username.trim() : null,
    password: draft.authEnabled ? draft.password : null,
  };
}

/**
 * 由已有端口配置组装提交数据（行内切换自动模式、删除后撤销重建都用它）
 *
 * @param hops 替换后的整条链路；不传则沿用原链路
 * @param keepId 为 false 时不带 id，表示重新创建
 */
export function mappingToUpsertInput(
  mapping: PortMapping,
  hops: ChainHop[] = getEffectiveHops(mapping),
  keepId = true,
): PortUpsertInput {
  return {
    id: keepId ? mapping.id : undefined,
    port: mapping.port,
    name: mapping.name,
    enabled: mapping.enabled,
    ...buildChainFields(hops),
    allowLan: mapping.allowLan,
    authEnabled: mapping.authEnabled,
    username: mapping.username,
    password: mapping.password,
  };
}
