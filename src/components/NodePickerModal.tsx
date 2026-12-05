import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardPaste, Search, X } from 'lucide-react';
import { getDelayLevel } from '../models/formatters';
import { AUTO_ONLY_FIRST_HOP_HINT, normalizeRegionFilter } from '../models/portChain';
import { countRegionCandidates } from '../models/portRegion';
import {
  REGION_PRESETS,
  type ChainHop,
  type ProxyNode,
  type Subscription,
} from '../models/types';
import { SegmentedControl } from './SegmentedControl';
import { useEscapeKey } from './useEscapeKey';

type PickerTab = 'fixed' | 'auto';

interface NodePickerModalProps {
  title: string;
  subtitle: string;
  nodes: ProxyNode[];
  /** 用于在节点下方显示来源名 */
  subscriptions: Subscription[];
  /** 正在被替换的当前跳；插入新跳时为 null */
  currentHop: ChainHop | null;
  /** 同链其他跳已使用的节点（禁用并注明原因） */
  usedNodeNames: string[];
  /** 只有第 1 跳允许自动选最快 */
  autoAllowed: boolean;
  onPick: (hop: ChainHop) => void;
  /** 打开全局导入弹窗（会盖在选择器上方，导入后节点自动出现在列表里） */
  onOpenImport: () => void;
  onClose: () => void;
}

/** 节点延迟的文字与颜色 */
function delayDisplay(node: ProxyNode): { text: string; color: string } {
  const level = getDelayLevel(node.delayMs, node.delayStatus);
  switch (level) {
    case 'good':
      return { text: `${node.delayMs} ms`, color: 'var(--success-text)' };
    case 'medium':
      return { text: `${node.delayMs} ms`, color: 'var(--warn-text)' };
    case 'poor':
      return { text: `${node.delayMs} ms`, color: 'var(--danger-text)' };
    case 'timeout':
      return { text: '超时', color: 'var(--danger-text)' };
    default:
      return { text: '未测', color: 'var(--text-muted)' };
  }
}

/**
 * 统一节点选择器：端口行内热切与编辑抽屉共用。顶部切换「固定节点 | 自动选最快」，
 * 固定页可搜索并从底部入口粘贴导入新节点；自动页按地区预设或自定义关键词应用。
 * 只在打开时挂载（由父组件条件渲染）。
 */
export const NodePickerModal: React.FC<NodePickerModalProps> = ({
  title,
  subtitle,
  nodes,
  subscriptions,
  currentHop,
  usedNodeNames,
  autoAllowed,
  onPick,
  onOpenImport,
  onClose,
}) => {
  const currentIsAuto = currentHop?.mode === 'autoFastest';
  const currentRegion = currentIsAuto
    ? (normalizeRegionFilter(currentHop?.regionFilter) ?? '全部')
    : null;
  const currentIsPreset =
    currentRegion !== null &&
    (REGION_PRESETS as readonly string[]).includes(currentRegion);

  const [tab, setTab] = useState<PickerTab>(
    currentIsAuto && autoAllowed ? 'auto' : 'fixed',
  );
  const [query, setQuery] = useState('');
  const [keyword, setKeyword] = useState(
    currentRegion !== null && !currentIsPreset ? currentRegion : '',
  );

  useEscapeKey(true, onClose);

  // 通过底部入口导入了新节点后，回到固定节点页并清空搜索，让新节点直接可见
  const prevCountRef = useRef(nodes.length);
  useEffect(() => {
    if (nodes.length > prevCountRef.current) {
      setTab('fixed');
      setQuery('');
    }
    prevCountRef.current = nodes.length;
  }, [nodes.length]);

  const usedSet = useMemo(() => new Set(usedNodeNames), [usedNodeNames]);
  const sourceNames = useMemo(
    () => new Map(subscriptions.map((s) => [s.id, s.name])),
    [subscriptions],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter(
      (n) =>
        n.name.toLowerCase().includes(q) || n.protocol.toLowerCase().includes(q),
    );
  }, [nodes, query]);

  const regionCounts = useMemo(
    () =>
      REGION_PRESETS.map((region) => ({
        region,
        ...countRegionCandidates(nodes, region, usedNodeNames),
      })),
    [nodes, usedNodeNames],
  );

  const keywordTrimmed = keyword.trim();
  const keywordCount = useMemo(
    () =>
      keywordTrimmed
        ? countRegionCandidates(nodes, keywordTrimmed, usedNodeNames)
        : null,
    [nodes, keywordTrimmed, usedNodeNames],
  );

  const pickAuto = (region: string) => {
    onPick({ mode: 'autoFastest', nodeName: null, regionFilter: region });
  };

  const activeTab: PickerTab = autoAllowed ? tab : 'fixed';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="node-picker-title"
        className="flex max-h-[80vh] w-full max-w-[440px] flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* 标题 */}
        <div
          className="flex items-start justify-between gap-2 border-b px-4 py-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0">
            <h3
              id="node-picker-title"
              className="truncate text-[15px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {title}
            </h3>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭节点选择器"
            className="shrink-0 cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-500"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 模式切换 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pt-3">
          <SegmentedControl<PickerTab>
            ariaLabel="选择方式"
            size="sm"
            value={activeTab}
            onChange={setTab}
            options={[
              { value: 'fixed', label: '固定节点' },
              {
                value: 'auto',
                label: '自动选最快',
                disabled: !autoAllowed,
                title: autoAllowed ? undefined : AUTO_ONLY_FIRST_HOP_HINT,
              },
            ]}
          />
          {!autoAllowed && (
            <span
              className="min-w-0 flex-1 text-[11.5px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {AUTO_ONLY_FIRST_HOP_HINT}
            </span>
          )}
        </div>

        {activeTab === 'fixed' ? (
          <>
            <div className="px-4 pt-2.5 pb-2.5">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5"
                  style={{ color: 'var(--text-muted)' }}
                  aria-hidden="true"
                />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索节点名称或协议…"
                  aria-label="搜索节点"
                  className="w-full rounded-lg border py-1.5 pr-3 pl-8 text-[13px] focus:border-blue-500 focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>

            <div
              className="min-h-[96px] flex-1 overflow-y-auto border-t"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {filtered.length === 0 ? (
                <div
                  className="px-4 py-8 text-center text-[13px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {nodes.length === 0
                    ? '还没有节点，可以从下方粘贴住宅 IP 或节点链接导入'
                    : '没有匹配的节点'}
                </div>
              ) : (
                filtered.map((node) => {
                  const isCurrent =
                    currentHop?.mode === 'fixed' && currentHop.nodeName === node.name;
                  const blocked = !isCurrent && usedSet.has(node.name);
                  const delay = delayDisplay(node);
                  const sourceName = sourceNames.get(node.subscriptionId);
                  return (
                    <button
                      key={node.name}
                      type="button"
                      disabled={blocked}
                      aria-current={isCurrent ? 'true' : undefined}
                      onClick={() =>
                        onPick({ mode: 'fixed', nodeName: node.name, regionFilter: null })
                      }
                      className="flex w-full cursor-pointer items-center gap-3 border-b px-4 py-2 text-left transition-colors last:border-b-0 hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: isCurrent ? 'var(--accent-soft)' : undefined,
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          className="truncate text-[13.5px] font-medium"
                          style={{
                            color: isCurrent ? 'var(--accent)' : 'var(--text-primary)',
                          }}
                        >
                          {node.name}
                        </div>
                        <div
                          className="truncate text-[11.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {node.protocol.toUpperCase()}
                          {sourceName ? ` · ${sourceName}` : ''}
                          {blocked ? ' · 这条链路的其他跳已在用' : ''}
                        </div>
                      </div>
                      <span
                        className="font-mono-tabular shrink-0 text-[12px]"
                        style={{ color: delay.color }}
                      >
                        {delay.text}
                      </span>
                      <span className="flex w-4 shrink-0 justify-center">
                        {isCurrent && (
                          <Check
                            className="h-4 w-4"
                            style={{ color: 'var(--accent)' }}
                            aria-label="当前选择"
                          />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* 底部固定入口：粘贴导入新节点 */}
            <div className="border-t px-3 py-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={onOpenImport}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-blue-500"
                style={{ color: 'var(--accent)' }}
              >
                <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                <span>粘贴住宅 IP 或新节点</span>
              </button>
            </div>
          </>
        ) : (
          <div className="flex-1 space-y-3 overflow-y-auto px-4 pt-3 pb-4">
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              定期测速，自动使用所选地区里延迟最低的节点。
            </p>
            <div className="grid grid-cols-3 gap-2">
              {regionCounts.map(({ region, total, usable }) => {
                const active = currentRegion === region;
                return (
                  <button
                    key={region}
                    type="button"
                    disabled={total === 0}
                    aria-pressed={active}
                    onClick={() => pickAuto(region)}
                    title={total === 0 ? '该地区暂无候选节点' : `应用「${region}」`}
                    className="flex cursor-pointer flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
                    style={{
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      backgroundColor: active ? 'var(--accent-soft)' : undefined,
                    }}
                  >
                    <span
                      className="text-[13px] font-medium"
                      style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                    >
                      {region}
                    </span>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {usable} 个可用
                    </span>
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="picker-region-keyword"
                className="mb-1 block text-[12px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                自定义关键词（用 | 分隔多个）
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="picker-region-keyword"
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    // 输入法里用回车确认候选词时不应用
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter' && keywordCount && keywordCount.total > 0) {
                      pickAuto(keywordTrimmed);
                    }
                  }}
                  placeholder="例如：IEPL|专线"
                  className="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  disabled={!keywordCount || keywordCount.total === 0}
                  onClick={() => pickAuto(keywordTrimmed)}
                  className="shrink-0 cursor-pointer rounded-lg px-3 py-1.5 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  应用
                </button>
              </div>
              {keywordCount && (
                <p
                  className="mt-1 text-[11.5px]"
                  style={{
                    color:
                      keywordCount.total === 0 ? 'var(--danger-text)' : 'var(--text-muted)',
                  }}
                >
                  {keywordCount.total === 0
                    ? '没有匹配的节点'
                    : `匹配 ${keywordCount.total} 个节点，其中 ${keywordCount.usable} 个可用`}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
