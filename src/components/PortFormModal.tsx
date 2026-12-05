import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUpDown,
  CheckCircle2,
  ClipboardPaste,
  Info,
  Loader2,
  Lock,
  Plus,
  Search,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { getEffectiveHops } from '../models/formatters';
import {
  MAX_CHAIN_HOPS,
  REGION_PRESETS,
  type ChainHop,
  type PortCheckResult,
  type PortMapping,
  type PortUpsertInput,
  type ProxyNode,
} from '../models/types';
import { Switch } from './Switch';

interface PortFormModalProps {
  open: boolean;
  editingPort: PortMapping | null;
  preselectedNode: string | null;
  suggestedPort: number;
  nodes: ProxyNode[];
  lanIp: string | null;
  saving: boolean;
  quickImporting: boolean;
  portCheck: PortCheckResult | null;
  checkingPort: boolean;
  onCheckPort: (port: number, allowLan: boolean, ignorePortId?: string) => void;
  onQuickImportLanding: (
    rawInput: string,
    protocolHint: 'socks5' | 'http',
    customName: string | null,
  ) => Promise<string | null>;
  onClose: () => void;
  onSubmit: (input: PortUpsertInput) => void;
  onGoToSubscriptions: () => void;
}

/**
 * 新建 / 编辑本地端口映射弹窗表单：支持单跳直出与 2-3 跳积木式链式代理编排 + 落地快捷粘贴住宅 IP
 */
export const PortFormModal: React.FC<PortFormModalProps> = ({
  open,
  editingPort,
  preselectedNode,
  suggestedPort,
  nodes,
  lanIp,
  saving,
  quickImporting,
  portCheck,
  checkingPort,
  onCheckPort,
  onQuickImportLanding,
  onClose,
  onSubmit,
  onGoToSubscriptions,
}) => {
  const [portText, setPortText] = useState(String(suggestedPort));
  const [name, setName] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [hops, setHops] = useState<ChainHop[]>([]);
  const [hopSearchMap, setHopSearchMap] = useState<Record<number, string>>({});
  const [allowLan, setAllowLan] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // 落地卡片“一键粘贴住宅 IP”抽屉状态
  const [pasteDrawerOpen, setPasteDrawerOpen] = useState(false);
  const [pasteRaw, setPasteRaw] = useState('');
  const [pasteProto, setPasteProto] = useState<'socks5' | 'http'>('socks5');
  const [pasteName, setPasteName] = useState('');

  // 打开弹窗时初始化表单数据（兼容单跳与多跳编辑）
  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setHopSearchMap({});
    setPasteDrawerOpen(false);
    setPasteRaw('');
    setPasteName('');
    setPasteProto('socks5');

    if (editingPort) {
      setPortText(String(editingPort.port));
      setName(editingPort.name);
      setEnabled(editingPort.enabled);
      const effective = getEffectiveHops(editingPort).map((h) => ({
        mode: h.mode,
        nodeName: h.nodeName ?? nodes[0]?.name ?? null,
        regionFilter: h.regionFilter ?? '全部',
      }));
      setHops(effective);
      setAllowLan(editingPort.allowLan);
      setAuthEnabled(editingPort.authEnabled);
      setUsername(editingPort.username ?? '');
      setPassword(editingPort.password ?? '');
    } else {
      setPortText(String(suggestedPort));
      setName('');
      setEnabled(true);
      setHops([
        {
          mode: 'fixed',
          nodeName: preselectedNode ?? nodes[0]?.name ?? null,
          regionFilter: '全部',
        },
      ]);
      setAllowLan(false);
      setAuthEnabled(false);
      setUsername('');
      setPassword('');
    }
  }, [open, editingPort, preselectedNode, suggestedPort, nodes]);

  // 端口号或局域网开关变化时防抖检查系统端口占用
  useEffect(() => {
    if (!open) return;
    const portNum = Number(portText);
    const timer = window.setTimeout(() => {
      onCheckPort(portNum, allowLan, editingPort?.id);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [open, portText, allowLan, editingPort?.id, onCheckPort]);

  // 支持 ESC 快速关闭
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const flowPreview = useMemo(() => {
    const parts = [
      `127.0.0.1:${portText || '8888'}`,
      ...hops.map((h) =>
        h.mode === 'autoFastest'
          ? `自动选最快(${h.regionFilter?.trim() || '全部'})`
          : (h.nodeName ?? '未选节点'),
      ),
    ];
    return parts.join('  →  ');
  }, [portText, hops]);

  if (!open) return null;

  const updateHop = (idx: number, patch: Partial<ChainHop>) => {
    setHops((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
  };

  /** 在链路最前端插入一个前置中转跳（最多支持 3 跳） */
  const handleAddPreHop = () => {
    if (hops.length >= MAX_CHAIN_HOPS) return;
    setFormError(null);
    const usedNames = new Set(
      hops
        .filter((h) => h.mode === 'fixed' && h.nodeName)
        .map((h) => h.nodeName!),
    );
    const candidate =
      nodes.find((n) => !usedNames.has(n.name))?.name ??
      nodes[0]?.name ??
      null;

    setHops((prev) => {
      // 原来的第 0 跳变为中转/落地跳，确保模式为 fixed
      const shifted = prev.map((h, i) =>
        i === 0 && h.mode === 'autoFastest'
          ? { ...h, mode: 'fixed' as const, nodeName: h.nodeName ?? candidate }
          : h,
      );
      return [
        {
          mode: 'fixed',
          nodeName: candidate,
          regionFilter: '香港',
        },
        ...shifted,
      ];
    });
  };

  /** 移除指定跳（至少保留 1 跳） */
  const handleRemoveHop = (idx: number) => {
    if (hops.length <= 1) return;
    setFormError(null);
    setHops((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      // 保证非第 0 跳保持 fixed 模式
      return next.map((h, i) =>
        i > 0 && h.mode !== 'fixed' ? { ...h, mode: 'fixed' } : h,
      );
    });
  };

  /** 对调相邻两跳顺序 */
  const handleSwapHops = (upperIdx: number, lowerIdx: number) => {
    setFormError(null);
    setHops((prev) => {
      const next = [...prev];
      const temp = next[upperIdx];
      next[upperIdx] = next[lowerIdx];
      next[lowerIdx] = temp;
      // 保证第 1 跳之后的跳均为 fixed 模式
      return next.map((h, i) =>
        i > 0 && h.mode !== 'fixed'
          ? { ...h, mode: 'fixed', nodeName: h.nodeName ?? nodes[0]?.name ?? null }
          : h,
      );
    });
  };

  /** 快捷粘贴并设为最终落地节点 */
  const handleQuickPasteSubmit = async () => {
    if (!pasteRaw.trim()) {
      setFormError('请先粘贴住宅 IP 或节点链接');
      return;
    }
    setFormError(null);
    const createdName = await onQuickImportLanding(
      pasteRaw.trim(),
      pasteProto,
      pasteName.trim() || null,
    );
    if (createdName) {
      setHops((prev) => {
        if (prev.length === 0) {
          return [{ mode: 'fixed', nodeName: createdName, regionFilter: null }];
        }
        const next = [...prev];
        next[next.length - 1] = {
          mode: 'fixed',
          nodeName: createdName,
          regionFilter: null,
        };
        return next;
      });
      setPasteRaw('');
      setPasteName('');
      setPasteDrawerOpen(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const portNum = Number(portText);
    if (!Number.isInteger(portNum) || portNum < 1024 || portNum > 65535) {
      setFormError('端口号必须为 1024 - 65535 之间的整数');
      return;
    }

    if (nodes.length === 0) {
      setFormError('当前尚无可用节点，请点击落地卡片的「粘贴住宅 IP」或先去「订阅」页导入节点');
      return;
    }

    const normalizedHops: ChainHop[] = hops.map((h, idx) => ({
      mode: idx === 0 ? h.mode : 'fixed',
      nodeName: (idx === 0 ? h.mode : 'fixed') === 'fixed' ? h.nodeName : null,
      regionFilter:
        idx === 0 && h.mode === 'autoFastest'
          ? h.regionFilter?.trim() === '全部' || !h.regionFilter?.trim()
            ? null
            : h.regionFilter.trim()
          : null,
    }));

    // 前端预校验：不允许空节点或同链重复节点
    const seenFixed = new Set<string>();
    for (let i = 0; i < normalizedHops.length; i++) {
      const hop = normalizedHops[i];
      if (hop.mode === 'fixed') {
        if (!hop.nodeName) {
          setFormError(`第 ${i + 1} 跳尚未选择节点`);
          return;
        }
        if (seenFixed.has(hop.nodeName)) {
          setFormError(`同一条链路不能重复选择「${hop.nodeName}」（会形成循环代理）`);
          return;
        }
        seenFixed.add(hop.nodeName);
      }
    }

    if (authEnabled && (!username.trim() || !password)) {
      setFormError('启用访问认证时，用户名和密码不能为空');
      return;
    }

    const exitHop = normalizedHops[normalizedHops.length - 1];
    onSubmit({
      id: editingPort?.id,
      port: portNum,
      name: name.trim(),
      enabled,
      mode: exitHop.mode,
      nodeName: exitHop.nodeName,
      regionFilter: exitHop.regionFilter,
      chainHops: normalizedHops,
      allowLan,
      authEnabled,
      username: authEnabled ? username.trim() : null,
      password: authEnabled ? password : null,
    });
  };

  const isChain = hops.length > 1;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="port-modal-title"
        className="flex max-h-[90vh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* 弹窗头部 */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5">
            <h2
              id="port-modal-title"
              className="text-[16px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {editingPort ? `编辑端口 ${editingPort.port}` : '新建端口映射'}
            </h2>
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: isChain
                  ? 'var(--accent-soft)'
                  : 'var(--bg-canvas)',
                color: isChain ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {isChain ? `${hops.length} 跳链式` : '单跳直出'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/5"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 表单主体 */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4"
        >
          {/* 端口号与备注 */}
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-5">
              <label
                htmlFor="port-input"
                className="mb-1 block text-[12.5px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                本地端口
              </label>
              <input
                id="port-input"
                type="number"
                min={1024}
                max={65535}
                value={portText}
                onChange={(e) => setPortText(e.target.value)}
                placeholder="8888"
                className="font-mono-tabular w-full rounded-lg border px-3 py-1.5 text-[14px] focus:border-blue-500 focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
            <div className="col-span-7">
              <label
                htmlFor="port-remark"
                className="mb-1 block text-[12.5px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                用途备注（可选）
              </label>
              <input
                id="port-remark"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：antify 美国家宽、浏览器"
                className="w-full rounded-lg border px-3 py-1.5 text-[14px] focus:border-blue-500 focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          {/* 端口可用性实时探测反馈 */}
          <div className="flex min-h-[18px] items-center gap-1.5 text-[12px]">
            {checkingPort ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
                <span style={{ color: 'var(--text-muted)' }}>
                  正在检测端口占用...
                </span>
              </>
            ) : portCheck ? (
              portCheck.available ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span style={{ color: 'var(--success-text)' }}>
                    端口 {portCheck.port} 可用（HTTP / SOCKS5 通用）
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-3.5 w-3.5 text-red-500" />
                  <span style={{ color: 'var(--danger-text)' }}>
                    {portCheck.reason ?? '端口不可用'}
                  </span>
                </>
              )
            ) : null}
          </div>

          {/* 积木式代理链路编排区 */}
          <div className="space-y-2">
            {/* 流量入口指示条 */}
            <div
              className="flex items-center justify-between rounded-lg border border-dashed px-3 py-1.5 text-[12px]"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-muted)',
              }}
            >
              <span className="flex items-center gap-2">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: 'var(--accent)' }}
                />
                <span>
                  流量入口：
                  <strong
                    className="font-mono-tabular ml-0.5"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    127.0.0.1:{portText || '8888'}
                  </strong>
                </span>
              </span>
              <span>antify / 浏览器接入</span>
            </div>

            {hops.map((hop, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === hops.length - 1;
              const searchVal = hopSearchMap[idx] ?? '';
              const otherUsedNodes = new Set(
                hops
                  .filter((_, i) => i !== idx)
                  .filter((h) => h.mode === 'fixed' && h.nodeName)
                  .map((h) => h.nodeName!),
              );

              const filteredNodes = nodes.filter((n) => {
                const q = searchVal.trim().toLowerCase();
                if (!q) return true;
                return (
                  n.name.toLowerCase().includes(q) ||
                  n.protocol.toLowerCase().includes(q)
                );
              });

              const roleLabel = !isChain
                ? '出口节点（单跳直出）'
                : isLast
                  ? `第 ${idx + 1} 跳 · 落地出口（最终 IP）`
                  : idx === 0
                    ? '第 1 跳 · 前置中转（加速通道）'
                    : `第 ${idx + 1} 跳 · 二级中转`;

              return (
                <React.Fragment key={idx}>
                  {/* 跳间方向连接器 + 对调按钮 */}
                  {idx > 0 && (
                    <div
                      className="flex items-center justify-between px-2.5 py-0.5 text-[11.5px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span className="inline-flex items-center gap-1">
                        <ArrowDown className="h-3.5 w-3.5" />
                        <span>
                          通过第 {idx} 跳连接第 {idx + 1} 跳
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSwapHops(idx - 1, idx)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11.5px] transition-colors hover:bg-black/[0.04]"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <ArrowUpDown className="h-3 w-3" />
                        <span>对调顺序</span>
                      </button>
                    </div>
                  )}

                  {/* 单跳卡片 */}
                  <div
                    className="space-y-2.5 rounded-xl border p-3"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="inline-flex items-center rounded-md px-2 py-0.5 text-[12px] font-medium"
                        style={{
                          backgroundColor: isLast
                            ? 'var(--success-bg)'
                            : 'var(--accent-soft)',
                          color: isLast
                            ? 'var(--success-text)'
                            : 'var(--accent)',
                        }}
                      >
                        {roleLabel}
                      </span>

                      <div className="flex items-center gap-2">
                        {/* 第 0 跳支持切换 固定节点 / 自动选最快 */}
                        {isFirst && (
                          <div
                            className="inline-flex rounded-md border p-0.5 text-[11.5px]"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              backgroundColor: 'var(--bg-surface)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => updateHop(idx, { mode: 'fixed' })}
                              className="cursor-pointer rounded px-2 py-0.5 font-medium transition-colors"
                              style={{
                                backgroundColor:
                                  hop.mode === 'fixed'
                                    ? 'var(--accent)'
                                    : 'transparent',
                                color:
                                  hop.mode === 'fixed'
                                    ? '#ffffff'
                                    : 'var(--text-muted)',
                              }}
                            >
                              固定节点
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateHop(idx, { mode: 'autoFastest' })
                              }
                              className="cursor-pointer rounded px-2 py-0.5 font-medium transition-colors"
                              style={{
                                backgroundColor:
                                  hop.mode === 'autoFastest'
                                    ? 'var(--accent)'
                                    : 'transparent',
                                color:
                                  hop.mode === 'autoFastest'
                                    ? '#ffffff'
                                    : 'var(--text-muted)',
                              }}
                            >
                              自动选最快
                            </button>
                          </div>
                        )}

                        {/* 落地卡片提供一键粘贴住宅 IP 按钮 */}
                        {isLast && (
                          <button
                            type="button"
                            onClick={() => setPasteDrawerOpen((v) => !v)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11.5px] font-medium transition-colors hover:bg-black/[0.04]"
                            style={{
                              borderColor: pasteDrawerOpen
                                ? 'var(--accent)'
                                : 'var(--border-strong)',
                              color: 'var(--accent)',
                              backgroundColor: 'var(--bg-surface)',
                            }}
                          >
                            <ClipboardPaste className="h-3 w-3" />
                            <span>粘贴住宅 IP</span>
                          </button>
                        )}

                        {isChain && (
                          <button
                            type="button"
                            onClick={() => handleRemoveHop(idx)}
                            title="移出本跳"
                            aria-label={`移出第 ${idx + 1} 跳`}
                            className="cursor-pointer rounded p-1 opacity-70 transition-colors hover:bg-red-500/10 hover:text-red-600 hover:opacity-100"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 落地卡片内嵌：一键粘贴住宅 IP 抽屉 */}
                    {isLast && pasteDrawerOpen && (
                      <div
                        className="space-y-2 rounded-lg border p-2.5"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--accent)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <span
                            className="font-medium"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            快捷粘贴落地节点（支持 ip:port:user:pass / 分享链接）
                          </span>
                          <div
                            className="inline-flex rounded border p-0.5 text-[11px]"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            {(['socks5', 'http'] as const).map((proto) => (
                              <button
                                key={proto}
                                type="button"
                                onClick={() => setPasteProto(proto)}
                                className="cursor-pointer rounded px-1.5 py-0.5 uppercase"
                                style={{
                                  backgroundColor:
                                    pasteProto === proto
                                      ? 'var(--accent-soft)'
                                      : 'transparent',
                                  color:
                                    pasteProto === proto
                                      ? 'var(--accent)'
                                      : 'var(--text-muted)',
                                }}
                              >
                                {proto}
                              </button>
                            ))}
                          </div>
                        </div>

                        <input
                          type="text"
                          value={pasteRaw}
                          onChange={(e) => setPasteRaw(e.target.value)}
                          placeholder="如 154.17.6.170:1080:user:pass 或 socks5:// / vless:// / ss://"
                          className="font-mono-tabular w-full rounded-md border px-2.5 py-1.5 text-[12px] focus:border-blue-500 focus:outline-none"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={pasteName}
                            onChange={(e) => setPasteName(e.target.value)}
                            placeholder="自定义节点名（可选，如：ATT 家宽 01）"
                            className="min-w-0 flex-1 rounded-md border px-2.5 py-1 text-[12px] focus:border-blue-500 focus:outline-none"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <button
                            type="button"
                            disabled={quickImporting}
                            onClick={() => void handleQuickPasteSubmit()}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            {quickImporting && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            <span>识别并设为落地</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 节点选择器或地区筛选 */}
                    {nodes.length === 0 ? (
                      <div
                        className="flex items-center justify-between rounded-lg border border-dashed px-3 py-2.5 text-[12.5px]"
                        style={{
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-muted)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      >
                        <span>暂无节点，可点上方「粘贴住宅 IP」或导入订阅</span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onGoToSubscriptions();
                          }}
                          className="ml-2 shrink-0 cursor-pointer font-medium text-blue-600 hover:underline"
                        >
                          去导入订阅
                        </button>
                      </div>
                    ) : isFirst && hop.mode === 'autoFastest' ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {REGION_PRESETS.map((region) => {
                            const active =
                              (hop.regionFilter || '全部') === region;
                            return (
                              <button
                                key={region}
                                type="button"
                                onClick={() =>
                                  updateHop(idx, { regionFilter: region })
                                }
                                className="cursor-pointer rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition-colors"
                                style={{
                                  borderColor: active
                                    ? 'var(--accent)'
                                    : 'var(--border-subtle)',
                                  backgroundColor: active
                                    ? 'var(--accent-soft)'
                                    : 'var(--bg-surface)',
                                  color: active
                                    ? 'var(--accent)'
                                    : 'var(--text-secondary)',
                                }}
                              >
                                {region}
                              </button>
                            );
                          })}
                        </div>
                        <input
                          type="text"
                          value={hop.regionFilter ?? '全部'}
                          onChange={(e) =>
                            updateHop(idx, { regionFilter: e.target.value })
                          }
                          placeholder="输入地区名或自定义关键词（用 | 分隔多个）"
                          className="w-full rounded-lg border px-2.5 py-1.5 text-[12.5px] focus:border-blue-500 focus:outline-none"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {nodes.length > 6 && (
                          <div className="relative">
                            <Search
                              className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5"
                              style={{ color: 'var(--text-muted)' }}
                            />
                            <input
                              type="text"
                              value={searchVal}
                              onChange={(e) =>
                                setHopSearchMap((prev) => ({
                                  ...prev,
                                  [idx]: e.target.value,
                                }))
                              }
                              placeholder="搜索节点名称或协议..."
                              className="w-full rounded-lg border py-1 pr-2.5 pl-8 text-[12px] focus:border-blue-500 focus:outline-none"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>
                        )}
                        <div
                          className="max-h-[126px] divide-y overflow-y-auto rounded-lg border"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            backgroundColor: 'var(--bg-surface)',
                          }}
                        >
                          {filteredNodes.length === 0 ? (
                            <div
                              className="py-4 text-center text-[12px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              未匹配到节点
                            </div>
                          ) : (
                            filteredNodes.map((n) => {
                              const selected = hop.nodeName === n.name;
                              const usedElsewhere =
                                !selected && otherUsedNodes.has(n.name);
                              return (
                                <button
                                  key={n.name}
                                  type="button"
                                  disabled={usedElsewhere}
                                  onClick={() =>
                                    updateHop(idx, { nodeName: n.name })
                                  }
                                  className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left text-[12.5px] transition-colors disabled:cursor-not-allowed disabled:opacity-45"
                                  style={{
                                    backgroundColor: selected
                                      ? 'var(--accent-soft)'
                                      : 'transparent',
                                    color: selected
                                      ? 'var(--accent)'
                                      : 'var(--text-primary)',
                                  }}
                                >
                                  <span className="truncate pr-2 font-medium">
                                    {n.name}
                                    {usedElsewhere ? '（已在其他跳使用）' : ''}
                                  </span>
                                  <span className="flex shrink-0 items-center gap-2 text-[11px]">
                                    <span
                                      className="rounded px-1.5 py-0.5 uppercase"
                                      style={{
                                        backgroundColor: 'var(--bg-canvas)',
                                        color: 'var(--text-muted)',
                                      }}
                                    >
                                      {n.protocol}
                                    </span>
                                    {n.delayStatus === 'ok' && n.delayMs ? (
                                      <span className="font-mono-tabular text-emerald-600">
                                        {n.delayMs} ms
                                      </span>
                                    ) : null}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}

                    <p
                      className="text-[11.5px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {!isChain
                        ? hop.mode === 'fixed'
                          ? '固定出口：节点离线时断开连接，绝不偷偷切换出口 IP。'
                          : '自动测速：定期选择该地区延迟最低的可用节点。'
                        : isLast
                          ? '最终落地节点：目标网站看到的真实出口 IP；离线即断开，不偷偷换 IP。'
                          : '前置中转负责国内加速通道；若「设置」里指定了物理网卡（如 en0），仅绑定在这一跳。'}
                    </p>
                  </div>
                </React.Fragment>
              );
            })}

            {/* 添加前置中转按钮（最多 3 跳） */}
            {hops.length < MAX_CHAIN_HOPS && (
              <button
                type="button"
                onClick={handleAddPreHop}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed py-2 text-[12.5px] font-medium transition-colors hover:bg-blue-500/5"
                style={{
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                  backgroundColor: 'var(--accent-soft)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>
                  {hops.length === 1
                    ? '添加前置中转（启用链式代理）'
                    : `再加一跳中转（当前 ${hops.length} 跳，最多 ${MAX_CHAIN_HOPS} 跳）`}
                </span>
              </button>
            )}

            {/* 实际流量走向总览 */}
            {isChain && (
              <div
                className="rounded-lg border px-3 py-2 text-[12px]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-canvas)',
                }}
              >
                <div style={{ color: 'var(--text-muted)' }}>
                  实际流量走向预览：
                </div>
                <div
                  className="mt-0.5 break-words font-medium"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {flowPreview}
                </div>
              </div>
            )}
          </div>

          {/* 监听范围与访问鉴权 */}
          <div
            className="space-y-3 rounded-xl border p-3.5"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Wifi
                  className="h-4 w-4 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                />
                <div>
                  <div
                    className="text-[13px] font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    允许局域网访问
                  </div>
                  <div
                    className="text-[12px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {allowLan
                      ? `监听 0.0.0.0（局域网地址：${lanIp ?? '本机 IP'}:${portText || '8888'}）`
                      : '默认仅监听 127.0.0.1（仅本机可用）'}
                  </div>
                </div>
              </div>
              <Switch
                checked={allowLan}
                onChange={setAllowLan}
                ariaLabel="允许局域网访问"
              />
            </div>

            <div
              className="border-t pt-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Lock
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <div>
                    <div
                      className="text-[13px] font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      设置用户名密码认证
                    </div>
                    <div
                      className="text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      开启局域网共享时建议启用认证保护代理端口
                    </div>
                  </div>
                </div>
                <Switch
                  checked={authEnabled}
                  onChange={setAuthEnabled}
                  ariaLabel="设置用户名密码认证"
                />
              </div>

              {authEnabled && (
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="用户名"
                    autoComplete="off"
                    className="rounded-lg border px-3 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="密码"
                    autoComplete="new-password"
                    className="rounded-lg border px-3 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* 端口内不分流说明 */}
          <div
            className="flex items-start gap-2 rounded-lg px-3 py-2 text-[12px]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              端口内不分流：进入此端口的全部流量均严格按以上链路走代理（默认禁用 TUN 与 UDP），绝不改动系统代理设置。
            </span>
          </div>

          {formError && (
            <div
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-[12px]"
              style={{
                backgroundColor: 'var(--danger-bg)',
                color: 'var(--danger-text)',
              }}
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* 弹窗底栏 */}
          <div
            className="flex items-center justify-between border-t pt-3.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <label className="flex cursor-pointer items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 rounded accent-blue-600"
              />
              <span style={{ color: 'var(--text-secondary)' }}>
                保存后立即启用端口
              </span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="cursor-pointer rounded-lg border px-4 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/5"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || (enabled && portCheck?.available === false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{editingPort ? '保存修改' : '创建端口'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
