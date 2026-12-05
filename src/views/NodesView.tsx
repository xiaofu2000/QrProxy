import React from 'react';
import {
  ArrowDownUp,
  Cable,
  Gauge,
  Globe,
  Loader2,
  Search,
} from 'lucide-react';
import { getDelayLevel } from '../models/formatters';
import type { useNodesViewModel } from '../viewmodels/useNodesViewModel';
import type { useSubscriptionsViewModel } from '../viewmodels/useSubscriptionsViewModel';

interface NodesViewProps {
  vm: ReturnType<typeof useNodesViewModel>;
  /** 订阅来源（刷新、删除、流量与到期信息）并入本页，按来源分组展示节点 */
  subsVm: ReturnType<typeof useSubscriptionsViewModel>;
  /** 跳到「端口」页（点击节点上的「已被端口使用」标记时用） */
  onGoToPorts: () => void;
}

/**
 * 节点管理与测速视图（公共约定：props 已固定；按来源分组的合并页待实现）
 */
export const NodesView: React.FC<NodesViewProps> = ({ vm }) => {
  const onGoToSubscriptions = vm.openImport;
  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 头部标题与批量测速 */}
      <div className="flex shrink-0 items-center justify-between px-6 pt-5 pb-3">
        <div className="flex items-baseline gap-2.5">
          <h2
            className="text-[18px] font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            节点列表
          </h2>
          <span
            className="tabular-nums text-[12.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            共 {vm.totalCount} 个
          </span>
        </div>

        <button
          type="button"
          disabled={vm.testingAll || vm.totalCount === 0}
          onClick={vm.testAllNodes}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {vm.testingAll ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Gauge className="h-3.5 w-3.5" />
          )}
          <span>{vm.testingAll ? '测速中...' : '全部测速'}</span>
        </button>
      </div>

      {/* 搜索、协议筛选与排序条 */}
      {vm.totalCount > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-6 pb-3.5">
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={vm.searchQuery}
              onChange={(e) => vm.setSearchQuery(e.target.value)}
              placeholder="搜索节点名称、地址或协议..."
              className="w-full rounded-lg border py-1.5 pr-3 pl-8 text-[13px] focus:border-blue-500 focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => vm.setProtocolFilter('all')}
              className="cursor-pointer rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors"
              style={{
                backgroundColor:
                  vm.protocolFilter === 'all'
                    ? 'var(--accent-soft)'
                    : 'var(--bg-canvas)',
                color:
                  vm.protocolFilter === 'all'
                    ? 'var(--accent)'
                    : 'var(--text-secondary)',
              }}
            >
              全部协议
            </button>
            {vm.availableProtocols.map((proto) => (
              <button
                key={proto}
                type="button"
                onClick={() => vm.setProtocolFilter(proto)}
                className="cursor-pointer rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor:
                    vm.protocolFilter === proto
                      ? 'var(--accent-soft)'
                      : 'var(--bg-canvas)',
                  color:
                    vm.protocolFilter === proto
                      ? 'var(--accent)'
                      : 'var(--text-secondary)',
                }}
              >
                {proto}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              vm.setSortMode(vm.sortMode === 'default' ? 'latency' : 'default')
            }
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors hover:bg-black/[0.03]"
            style={{
              borderColor:
                vm.sortMode === 'latency'
                  ? 'var(--accent)'
                  : 'var(--border-subtle)',
              color:
                vm.sortMode === 'latency'
                  ? 'var(--accent)'
                  : 'var(--text-secondary)',
            }}
          >
            <ArrowDownUp className="h-3.5 w-3.5" />
            <span>{vm.sortMode === 'latency' ? '按延迟排序' : '默认顺序'}</span>
          </button>
        </div>
      )}

      {/* 节点列表 */}
      <div className="flex-1 overflow-y-auto px-6 pb-6">
        {vm.totalCount === 0 ? (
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
            />
            <h3
              className="text-[15px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              暂无可用节点
            </h3>
            <p
              className="mt-1 text-[13px]"
              style={{ color: 'var(--text-muted)' }}
            >
              导入机场订阅或粘贴自建节点后，即可在此查看延迟并绑定端口。
            </p>
            <button
              type="button"
              onClick={onGoToSubscriptions}
              className="mt-4 cursor-pointer rounded-lg px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              前往导入订阅
            </button>
          </div>
        ) : vm.filteredNodes.length === 0 ? (
          <div
            className="rounded-xl border py-12 text-center text-[13px]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            没有符合筛选条件的节点
          </div>
        ) : (
          <div
            className="divide-y overflow-hidden rounded-xl border"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            {vm.filteredNodes.map((node) => {
              const testing = Boolean(vm.testingNames[node.name]);
              const boundPorts = vm.boundPortsByNode.get(node.name) ?? [];
              const subName = vm.subscriptionNameMap.get(node.subscriptionId);
              const level = getDelayLevel(node.delayMs, node.delayStatus);
              const delayColor =
                level === 'good'
                  ? 'var(--success-text)'
                  : level === 'medium'
                    ? 'var(--warn-text)'
                    : level === 'poor' || level === 'timeout'
                      ? 'var(--danger-text)'
                      : 'var(--text-muted)';

              return (
                <div
                  key={node.name}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-black/[0.015]"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="truncate text-[14px] font-medium"
                        style={{ color: 'var(--text-primary)' }}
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
                      {boundPorts.map((p) => (
                        <span
                          key={p}
                          className="font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent)',
                          }}
                        >
                          :{p}
                        </span>
                      ))}
                    </div>
                    <div
                      className="mt-0.5 truncate text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span className="font-mono-tabular">
                        {node.server}:{node.port}
                      </span>
                      {subName ? ` · ${subName}` : ''}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <button
                      type="button"
                      disabled={testing}
                      onClick={() => vm.testSingleNode(node.name)}
                      title="点击单测该节点延迟"
                      className="font-mono-tabular min-w-[66px] cursor-pointer rounded-md px-2 py-1 text-right text-[13px] font-medium transition-colors hover:bg-black/[0.04]"
                      style={{ color: delayColor }}
                    >
                      {testing ? (
                        <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin" />
                      ) : node.delayStatus === 'timeout' ? (
                        '超时'
                      ) : node.delayStatus === 'ok' && node.delayMs ? (
                        `${node.delayMs} ms`
                      ) : (
                        '测速'
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => vm.bindPortForNode(node.name)}
                      title="新建端口并绑定到此节点"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors hover:bg-black/[0.03]"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <Cable className="h-3.5 w-3.5" />
                      <span>绑端口</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
