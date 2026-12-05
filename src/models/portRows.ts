import { buildProxyAddress, formatSpeed, getEffectiveHops } from './formatters';
import { getHopRole, regionLabel } from './portChain';
import type {
  DelayStatus,
  PortMapping,
  PortRuntimeStats,
  ProxyNode,
} from './types';

/** 端口行链路胶囊的展示模型 */
export interface PortHopChip {
  hopIndex: number;
  /** 角色短称呼：出口 / 前置 / 中转 / 落地 */
  roleLabel: string;
  /** 角色完整称呼：出口节点 / 前置中转 / 二级中转 / 落地出口 */
  roleLong: string;
  isExit: boolean;
  isAuto: boolean;
  /** 自动模式的地区标签，如「自动 · 日本」；固定模式为 null */
  autoTag: string | null;
  /** 胶囊主体文字：固定节点名 / 自动选中的节点名 / 「节点已移除，点此重选」 */
  label: string;
  /** 固定模式引用的节点已不在节点列表里 */
  missing: boolean;
}

/** 端口行的静态展示模型（不含测速中、切换中等瞬时状态） */
export interface PortRowModel {
  mapping: PortMapping;
  isChain: boolean;
  hops: PortHopChip[];
  /** 端口启用且内核在运行，真正在监听 */
  listening: boolean;
  /** 至少有一跳引用的节点已被移除 */
  hasMissingNode: boolean;
  delayMs: number | null;
  delayStatus: DelayStatus;
  /** 端口停用或内核未运行时无法测速 */
  delayUnavailable: boolean;
  delayTitle: string;
  /** 实时速率文本：未监听为「—」，无流量为「空闲」 */
  speedText: string;
  isIdle: boolean;
  speedTitle: string;
  /** 开关的悬停说明 */
  switchTitle: string;
}

/**
 * 合并端口配置、节点列表与实时遥测，生成端口行展示模型
 */
export function buildPortRows(
  ports: PortMapping[],
  nodes: ProxyNode[],
  portStats: PortRuntimeStats[],
  kernelRunning: boolean,
): PortRowModel[] {
  const statsMap = new Map(portStats.map((s) => [s.portId, s]));
  const nodeMap = new Map(nodes.map((n) => [n.name, n]));

  return ports.map((mapping) => {
    const stats = statsMap.get(mapping.id);
    const effective = getEffectiveHops(mapping);
    const count = effective.length;
    const isChain = count > 1;
    const listening = mapping.enabled && kernelRunning;
    const liveChain = listening ? (stats?.activeChain ?? []) : [];

    const hops: PortHopChip[] = effective.map((hop, idx) => {
      const role = getHopRole(idx, count);
      const isAuto = hop.mode === 'autoFastest';
      const missing = !isAuto && (!hop.nodeName || !nodeMap.has(hop.nodeName));
      let label: string;
      if (missing) {
        label = '节点已移除，点此重选';
      } else if (isAuto) {
        const liveName =
          liveChain[idx] || (!isChain && listening ? stats?.activeNode : null);
        label = liveName || (listening ? '正在选择…' : '运行后自动选出');
      } else {
        label = hop.nodeName as string;
      }
      return {
        hopIndex: idx,
        roleLabel: role.short,
        roleLong: role.long,
        isExit: idx === count - 1,
        isAuto,
        autoTag: isAuto ? `自动 · ${regionLabel(hop.regionFilter)}` : null,
        label,
        missing,
      };
    });

    const hasMissingNode = hops.some((h) => h.missing);

    // 单跳固定端口在遥测还没有结果时，回退显示节点页缓存的延迟
    const singleFixedNode =
      !isChain && effective[0].mode === 'fixed' && effective[0].nodeName
        ? nodeMap.get(effective[0].nodeName)
        : undefined;
    const delayMs = stats?.delayMs ?? singleFixedNode?.delayMs ?? null;
    const delayStatus: DelayStatus =
      stats?.delayStatus && stats.delayStatus !== 'untested'
        ? stats.delayStatus
        : (singleFixedNode?.delayStatus ?? 'untested');

    const totalBps = listening ? (stats?.totalBps ?? 0) : 0;

    const delayTitle = !mapping.enabled
      ? '端口已停用'
      : !kernelRunning
        ? '内核未运行'
        : isChain
          ? '点击重测整条链路的端到端延迟'
          : '点击重测出口节点延迟';

    const speedTitle = listening
      ? `活跃连接 ${stats?.activeConnections ?? 0} · 上行 ${formatSpeed(stats?.uploadBps ?? 0)} · 下行 ${formatSpeed(stats?.downloadBps ?? 0)}`
      : '未在监听';

    const switchTitle = !mapping.enabled
      ? hasMissingNode
        ? '有节点已被移除，先点红色标签重选'
        : '点击启用'
      : kernelRunning
        ? '点击停用'
        : '已设为启用，内核启动后开始监听';

    return {
      mapping,
      isChain,
      hops,
      listening,
      hasMissingNode,
      delayMs: listening ? delayMs : null,
      delayStatus: listening ? delayStatus : 'untested',
      delayUnavailable: !listening,
      delayTitle,
      speedText: listening ? formatSpeed(totalBps) : '—',
      isIdle: listening && totalBps <= 0,
      speedTitle,
      switchTitle,
    };
  });
}

/**
 * 页头摘要：「N 个端口 · M 个监听中」（内核未运行时 M 为 0）
 */
export function summarizePorts(ports: PortMapping[], kernelRunning: boolean): string {
  const listening = kernelRunning ? ports.filter((p) => p.enabled).length : 0;
  return `${ports.length} 个端口 · ${listening} 个监听中`;
}

/** 复制格式菜单中的一项 */
export interface CopyFormatOption {
  key: 'plain' | 'http' | 'socks5' | 'lan';
  /** 格式说明：主机:端口 / HTTP / SOCKS5 / 局域网 */
  note: string;
  text: string;
}

/**
 * 主复制按钮的默认格式：无认证为 `127.0.0.1:端口`，有认证为 `http://user:pass@127.0.0.1:端口`
 */
export function getDefaultCopyText(mapping: PortMapping): string {
  return buildProxyAddress(mapping, {
    scheme: mapping.authEnabled ? 'http' : 'none',
  });
}

/**
 * 复制格式菜单列表：主机:端口、http://、socks5://，开了局域网且有 lanIp 时再加局域网地址
 */
export function buildCopyFormats(
  mapping: PortMapping,
  lanIp: string | null,
): CopyFormatOption[] {
  const options: CopyFormatOption[] = [
    { key: 'plain', note: '主机:端口', text: `127.0.0.1:${mapping.port}` },
    {
      key: 'http',
      note: 'HTTP',
      text: buildProxyAddress(mapping, { scheme: 'http' }),
    },
    {
      key: 'socks5',
      note: 'SOCKS5',
      text: buildProxyAddress(mapping, { scheme: 'socks5' }),
    },
  ];
  if (mapping.allowLan && lanIp) {
    options.push({
      key: 'lan',
      note: '局域网',
      text: buildProxyAddress(mapping, {
        useLanIp: true,
        lanIp,
        scheme: mapping.authEnabled ? 'http' : 'none',
      }),
    });
  }
  return options;
}
