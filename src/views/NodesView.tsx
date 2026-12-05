import React from 'react';
import {
  AlertCircle,
  Cable,
  ChevronDown,
  ChevronRight,
  Copy,
  Gauge,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DelayButton } from '../components/DelayButton';
import { SegmentedControl } from '../components/SegmentedControl';
import {
  buildSourceMeta,
  getSourceTraffic,
  trafficBarColor,
  type NodeGroup,
  type NodeSortMode,
} from '../models/nodeGroups';
import type { NodeUsage } from '../models/nodeUsage';
import type { ProxyNode } from '../models/types';
import type { useNodesViewModel } from '../viewmodels/useNodesViewModel';
import type { useSubscriptionsViewModel } from '../viewmodels/useSubscriptionsViewModel';

interface NodesViewProps {
  vm: ReturnType<typeof useNodesViewModel>;
  /** 订阅来源（刷新、删除、流量与到期信息）并入本页，按来源分组展示节点 */
  subsVm: ReturnType<typeof useSubscriptionsViewModel>;
  /** 跳到「端口」页（点击节点上的「已被端口使用」标记时用） */
  onGoToPorts: () => void;
}

const SORT_OPTIONS: Array<{ value: NodeSortMode; label: string }> = [
  { value: 'default', label: '默认顺序' },
  { value: 'latency', label: '延迟优先' },
];

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500';

/** 次要按钮（描边） */
const SECONDARY_BTN = `inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

/** 图标按钮 */
const ICON_BTN = `shrink-0 cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/[0.06] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

/**
 * 节点页：节点按来源（远程订阅 / 粘贴导入）分组展示，来源的刷新、流量与删除也在这里；
 * 新增节点统一通过「导入」弹窗。
 */
export const NodesView: React.FC<NodesViewProps> = ({ vm, subsVm, onGoToPorts }) => {
  const hasSources = vm.groups.length > 0;
  const searching = vm.searchQuery.trim().length > 0;
  const noMatches = searching && vm.matchedCount === 0;

  const pendingRemoval = subsVm.pendingRemoval;
  const pendingDelete = vm.pendingDelete;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 页头：标题、摘要与批量操作 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-6 pt-5 pb-3">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h2
            className="text-[18px] font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            节点
          </h2>
          <span
            className="truncate tabular-nums text-[12.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            共 {vm.totalCount} 个 · {vm.sourceCount} 个来源
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={vm.testingAll || vm.totalCount === 0}
            onClick={vm.testAllNodes}
            className={SECONDARY_BTN}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            {vm.testingAll ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{vm.testingAll ? '测速中…' : '全部测速'}</span>
          </button>

          {subsVm.hasRemote && (
            <button
              type="button"
              disabled={subsVm.refreshingAll}
              onClick={subsVm.refreshAll}
              className={SECONDARY_BTN}
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${subsVm.refreshingAll ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{subsVm.refreshingAll ? '更新中…' : '更新全部订阅'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={vm.openImport}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 ${FOCUS_RING}`}
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>导入</span>
          </button>
        </div>
      </div>

      {/* 工具条：搜索与排序 */}
      {hasSources && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-6 pb-3.5">
          <div className="relative min-w-[180px] flex-1">
            <Search
              className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5"
              style={{ color: 'var(--text-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={vm.searchQuery}
              onChange={(e) => vm.setSearchQuery(e.target.value)}
              aria-label="搜索节点"
              placeholder="搜索节点名称、地址或协议"
              className="w-full rounded-lg border py-1.5 pr-3 pl-8 text-[13px] focus:border-blue-500 focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <SegmentedControl
            ariaLabel="排序方式"
            options={SORT_OPTIONS}
            value={vm.sortMode}
            onChange={vm.setSortMode}
          />
        </div>
      )}

      {/* 分组列表 */}
      <div className="flex-1 overflow-y-auto px-6 pb-6">
        {!hasSources ? (
          <EmptyState onImport={vm.openImport} />
        ) : noMatches ? (
          <div
            className="flex flex-col items-center rounded-xl border px-6 py-12 text-center"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <SearchX
              className="mb-2.5 h-7 w-7 opacity-50"
              style={{ color: 'var(--text-muted)' }}
              aria-hidden="true"
            />
            <div
              className="max-w-full truncate text-[13.5px] font-medium"
              style={{ color: 'var(--text-primary)' }}
            >
              没有找到匹配「{vm.searchQuery.trim()}」的节点
            </div>
            <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              可以按节点名称、服务器地址或协议搜索。
            </p>
            <button
              type="button"
              onClick={() => vm.setSearchQuery('')}
              className={`${SECONDARY_BTN} mt-3.5`}
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              清除搜索
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {vm.groups.map((group) => (
              <SourceGroupCard
                key={group.id}
                group={group}
                vm={vm}
                subsVm={subsVm}
                searching={searching}
                onGoToPorts={onGoToPorts}
              />
            ))}
          </div>
        )}
      </div>

      {/* 删除来源确认 */}
      <ConfirmDialog
        open={pendingRemoval !== null}
        title={pendingRemoval ? `删除来源「${pendingRemoval.subscription.name}」？` : ''}
        body={
          pendingRemoval
            ? `会同时移除它的 ${pendingRemoval.nodeCount} 个节点。` +
              (pendingRemoval.subscription.url ? '以后可以重新粘贴订阅链接恢复。' : '')
            : ''
        }
        impactTitle="这些端口正在用其中的节点，会被停用并标记待重选："
        impactItems={pendingRemoval?.affectedPorts}
        confirmLabel="删除来源"
        danger
        busy={subsVm.removing}
        onConfirm={() => void subsVm.confirmRemoveSubscription()}
        onCancel={subsVm.cancelRemoveSubscription}
      />

      {/* 删除单个节点确认 */}
      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete ? `删除节点「${pendingDelete.node.name}」？` : ''}
        body={
          pendingDelete
            ? (pendingDelete.affectedPorts.length > 0 ? '这个节点正在被端口使用。' : '') +
              '删除后要重新粘贴才能恢复。' +
              (pendingDelete.emptiesSource
                ? `它是「${pendingDelete.emptiesSource}」里的最后一个节点，这个来源也会一并移除。`
                : '')
            : ''
        }
        impactTitle="这些端口正在用这个节点，会被停用并标记待重选："
        impactItems={pendingDelete?.affectedPorts}
        confirmLabel="删除节点"
        danger
        busy={vm.deletingNode}
        onConfirm={() => void vm.confirmDeleteNode()}
        onCancel={vm.cancelDeleteNode}
      />
    </div>
  );
};

/**
 * 完全没有来源时的空状态
 */
const EmptyState: React.FC<{ onImport: () => void }> = ({ onImport }) => (
  <div
    className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center"
    style={{
      borderColor: 'var(--border-strong)',
      backgroundColor: 'var(--bg-surface)',
    }}
  >
    <Globe
      className="mb-3 h-9 w-9 opacity-40"
      style={{ color: 'var(--text-muted)' }}
      aria-hidden="true"
    />
    <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
      还没有节点
    </h3>
    <p
      className="mt-1 max-w-[420px] text-[13px]"
      style={{ color: 'var(--text-muted)' }}
    >
      订阅链接、分享链接、Clash YAML、住宅 IP 都从同一个入口粘贴，会自动识别。
    </p>
    <button
      type="button"
      onClick={onImport}
      className={`mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 ${FOCUS_RING}`}
      style={{ backgroundColor: 'var(--accent)' }}
    >
      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
      <span>导入节点</span>
    </button>
  </div>
);

interface SourceGroupCardProps {
  group: NodeGroup;
  vm: NodesViewProps['vm'];
  subsVm: NodesViewProps['subsVm'];
  searching: boolean;
  onGoToPorts: () => void;
}

/**
 * 单个来源的分组卡片：组头（折叠、名称、流量与到期、更新 / 复制链接 / 删除）+ 节点列表
 */
const SourceGroupCard: React.FC<SourceGroupCardProps> = ({
  group,
  vm,
  subsVm,
  searching,
  onGoToPorts,
}) => {
  const sub = group.subscription;
  const expanded = !vm.collapsedIds[group.id];
  const refreshing = sub ? Boolean(subsVm.refreshingIds[sub.id]) : false;
  const traffic = sub && group.remote ? getSourceTraffic(sub) : null;
  const listId = `node-group-${group.id}`;
  const total = group.allNodes.length;

  return (
    <section
      className="overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
      aria-label={`来源 ${group.name}`}
    >
      {/* 组头 */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2 pr-2.5 pl-2">
        <button
          type="button"
          onClick={() => vm.toggleGroup(group.id)}
          aria-expanded={expanded}
          aria-controls={listId}
          className={`flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-black/[0.04] ${FOCUS_RING}`}
        >
          {expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          )}
          <span
            className="truncate text-[14px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            {group.name}
          </span>
          <span
            className="shrink-0 tabular-nums text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {total} 个节点
            {searching && group.nodes.length !== total ? ` · 匹配 ${group.nodes.length}` : ''}
          </span>
        </button>

        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2.5 gap-y-1">
          <span className="min-w-0 text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {sub ? buildSourceMeta(sub) : '找不到所属来源'}
          </span>

          {traffic && (
            <div
              className="h-1.5 w-[72px] shrink-0 overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--bg-canvas)' }}
              role="progressbar"
              aria-label="已用流量"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={traffic.usedPct}
              title={`已用 ${traffic.usedPct}%`}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${traffic.usedPct}%`,
                  backgroundColor: trafficBarColor(traffic.usedPct),
                }}
              />
            </div>
          )}

          <div className="flex shrink-0 items-center gap-0.5">
            {sub && group.remote && (
              <>
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void subsVm.refreshOne(sub)}
                  title="重新拉取节点、剩余流量与到期时间"
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-medium transition-colors hover:bg-black/[0.05] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{refreshing ? '更新中…' : '更新'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void subsVm.copySubscriptionUrl(sub.url)}
                  title="复制订阅链接"
                  aria-label={`复制订阅「${sub.name}」的链接`}
                  className={ICON_BTN}
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            {sub && (
              <button
                type="button"
                onClick={() => subsVm.requestRemoveSubscription(sub)}
                title="删除这个来源"
                aria-label={`删除来源「${sub.name}」`}
                className={`${ICON_BTN} hover:bg-red-500/10 hover:text-red-600`}
                style={{ color: 'var(--text-muted)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {sub?.lastError && (
        <div
          className="mx-3 mb-2.5 flex items-start gap-2 rounded-lg px-3 py-2 text-[12px]"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger-text)',
          }}
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">上次更新失败：{sub.lastError}</span>
        </div>
      )}

      {/* 节点列表 */}
      {expanded && (
        <div id={listId} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          {group.nodes.length === 0 ? (
            <div
              className="px-4 py-4 text-center text-[12.5px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {total === 0 ? '这个来源下没有节点' : '没有匹配的节点'}
            </div>
          ) : (
            <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {group.nodes.map((node) => (
                <NodeRow
                  key={node.name}
                  node={node}
                  usages={vm.usagesByNode.get(node.name) ?? []}
                  testing={vm.testingAll || Boolean(vm.testingNames[node.name])}
                  deletable={!group.remote}
                  onTest={() => void vm.testSingleNode(node.name)}
                  onBind={() => vm.bindPortForNode(node.name)}
                  onDelete={() => vm.requestDeleteNode(node)}
                  onGoToPorts={onGoToPorts}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};

interface NodeRowProps {
  node: ProxyNode;
  usages: NodeUsage[];
  testing: boolean;
  /** 非远程来源的节点可单独删除（远程订阅的节点会在下次更新时回来） */
  deletable: boolean;
  onTest: () => void;
  onBind: () => void;
  onDelete: () => void;
  onGoToPorts: () => void;
}

/**
 * 单个节点行：名称、协议、被哪些端口使用；地址；延迟、用它建端口、删除
 */
const NodeRow: React.FC<NodeRowProps> = ({
  node,
  usages,
  testing,
  deletable,
  onTest,
  onBind,
  onDelete,
  onGoToPorts,
}) => (
  <li
    className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 pr-2.5 pl-4 transition-colors hover:bg-black/[0.015]"
    style={{ borderColor: 'var(--border-subtle)' }}
  >
    <div className="min-w-0 flex-[1_1_220px]">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className="max-w-full truncate text-[13.5px] font-medium"
          style={{ color: 'var(--text-primary)' }}
          title={node.name}
        >
          {node.name}
        </span>
        <span
          className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium uppercase"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            color: 'var(--text-muted)',
          }}
        >
          {node.protocol}
        </span>
        {usages.map((u, i) => (
          <button
            key={`${u.portId}-${i}`}
            type="button"
            onClick={onGoToPorts}
            title="跳到端口页"
            aria-label={`端口 ${u.port}（${u.role}）正在使用，跳到端口页`}
            className={`font-mono-tabular shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-opacity hover:opacity-80 ${FOCUS_RING}`}
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            :{u.port} {u.role}
          </button>
        ))}
      </div>
      <div
        className="font-mono-tabular mt-0.5 truncate text-[12px]"
        style={{ color: 'var(--text-muted)' }}
      >
        {node.server}:{node.port}
      </div>
    </div>

    <div className="flex shrink-0 items-center gap-1.5">
      <DelayButton
        delayMs={node.delayMs}
        status={node.delayStatus}
        testing={testing}
        title="点击重测该节点延迟"
        ariaLabel={`重测节点「${node.name}」的延迟`}
        onTest={onTest}
      />
      <button
        type="button"
        onClick={onBind}
        title="新建一个端口，出口用这个节点"
        className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors hover:bg-black/[0.03] ${FOCUS_RING}`}
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        <Cable className="h-3.5 w-3.5" aria-hidden="true" />
        <span>用它建端口</span>
      </button>
      {deletable && (
        <button
          type="button"
          onClick={onDelete}
          title="删除节点"
          aria-label={`删除节点「${node.name}」`}
          className={`${ICON_BTN} hover:bg-red-500/10 hover:text-red-600`}
          style={{ color: 'var(--text-muted)' }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  </li>
);
