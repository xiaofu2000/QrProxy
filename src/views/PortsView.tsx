import React from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Globe,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Wifi,
} from 'lucide-react';
import { NodePickerModal } from '../components/NodePickerModal';
import { PortFormModal } from '../components/PortFormModal';
import { Switch } from '../components/Switch';
import {
  buildProxyAddress,
  formatSpeed,
  getDelayLevel,
} from '../models/formatters';
import type { usePortsViewModel } from '../viewmodels/usePortsViewModel';

interface PortsViewProps {
  vm: ReturnType<typeof usePortsViewModel>;
  /** 跳到「节点」页（订阅来源已并入该页） */
  onGoToNodes: () => void;
}

/**
 * 端口映射主视图：单跳端口保持简洁展示，链式端口以“前置 → 落地”流向胶囊展示并支持点击原地热切
 */
export const PortsView: React.FC<PortsViewProps> = ({
  vm,
  onGoToNodes: onGoToSubscriptions,
}) => {
  const pickerRow = vm.pickerTarget
    ? vm.rows.find((r) => r.mapping.id === vm.pickerTarget!.portId) ?? null
    : null;
  const pickerHop =
    pickerRow && vm.pickerTarget
      ? pickerRow.hops[vm.pickerTarget.hopIndex] ?? null
      : null;

  const pickerTitle = (() => {
    if (!pickerRow || !pickerHop) return '';
    if (!pickerRow.isChain) {
      return `切换端口 ${pickerRow.mapping.port} 的出口节点`;
    }
    const roleText = pickerHop.isExit
      ? '落地出口（最终 IP）'
      : pickerHop.hopIndex === 0
        ? '前置中转'
        : `第 ${pickerHop.hopIndex + 1} 跳中转`;
    return `切换端口 ${pickerRow.mapping.port} 的${roleText}`;
  })();

  const pickerSubtitle = (() => {
    if (!pickerRow || !pickerHop) return '';
    if (pickerRow.isChain && pickerHop.hopIndex === 0) {
      return '零重载热切换前置中转，落地 IP 保持不变且不影响其他端口';
    }
    return '点击后立即生效，不影响其他端口连接';
  })();

  const pickerDisabledNodes = (() => {
    if (!pickerRow || !pickerHop) return [];
    return pickerRow.hops
      .filter((h) => h.hopIndex !== pickerHop.hopIndex && !h.isAuto)
      .map((h) => h.currentNodeName)
      .filter((n): n is string => Boolean(n));
  })();

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 顶部标题与新建端口按钮 */}
      <div className="flex shrink-0 items-center justify-between px-6 pt-5 pb-4">
        <div>
          <h2
            className="text-[18px] font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            端口映射
          </h2>
        </div>

        <button
          type="button"
          onClick={vm.openCreateModal}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-[13.5px] font-medium transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>新建端口</span>
        </button>
      </div>

      {/* 列表主体 */}
      <div className="flex-1 overflow-y-auto px-6 pb-6">
        {vm.rows.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <div
              className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <Globe className="h-5 w-5" />
            </div>
            <h3
              className="text-[15px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              还没有配置代理端口
            </h3>
            <p
              className="mt-1.5 max-w-[410px] text-[13px]"
              style={{ color: 'var(--text-muted)' }}
            >
              每个本地端口（如 8888）支持 HTTP / SOCKS5，可绑定单跳节点或组建「前置中转 → 家宽落地」链式代理，绝不修改系统代理。
            </p>
            <div className="mt-5 flex items-center gap-2.5">
              {vm.nodes.length === 0 ? (
                <>
                  <button
                    type="button"
                    onClick={onGoToSubscriptions}
                    className="cursor-pointer rounded-lg px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    第 1 步：导入机场订阅
                  </button>
                  <button
                    type="button"
                    onClick={vm.openCreateModal}
                    className="cursor-pointer rounded-lg border px-4 py-2 text-[13px] font-medium transition-colors hover:bg-black/[0.03]"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    直接粘贴落地 IP 建端口
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={vm.openCreateModal}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Plus className="h-4 w-4" />
                  <span>新建第一个端口</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div
            className="overflow-hidden rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="divide-y"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {vm.rows.map((row) => {
                const { mapping } = row;
                const delayLevel = getDelayLevel(row.delayMs, row.delayStatus);
                const delayColor = (() => {
                  if (!mapping.enabled) return 'var(--text-disabled)';
                  switch (delayLevel) {
                    case 'good':
                      return 'var(--success-text)';
                    case 'medium':
                      return 'var(--warn-text)';
                    case 'poor':
                    case 'timeout':
                      return 'var(--danger-text)';
                    default:
                      return 'var(--text-muted)';
                  }
                })();

                const delayText = (() => {
                  if (!mapping.enabled) return '—';
                  if (row.isTestingDelay) return '测速中';
                  if (row.delayStatus === 'timeout') return '超时';
                  if (row.delayStatus === 'ok' && row.delayMs) {
                    return `${row.delayMs} ms`;
                  }
                  return '测速';
                })();

                const copyHint = buildProxyAddress(mapping, {
                  scheme: mapping.authEnabled ? 'http' : 'none',
                });

                return (
                  <div
                    key={mapping.id}
                    className="group flex items-center gap-4 px-4 py-3.5 transition-colors"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-surface)',
                    }}
                  >
                    {/* 1. 启停开关 */}
                    <div className="flex shrink-0 items-center">
                      <Switch
                        checked={mapping.enabled}
                        disabled={row.isToggling}
                        onChange={(next) => vm.togglePort(mapping.id, next)}
                        ariaLabel={`${mapping.enabled ? '停用' : '启用'}端口 ${mapping.port}`}
                      />
                    </div>

                    {/* 2. 端口号与局域网/认证微型标记 */}
                    <div className="w-[70px] shrink-0">
                      <div
                        className="font-mono-tabular text-[15px] font-semibold tracking-tight"
                        style={{
                          color: mapping.enabled
                            ? 'var(--text-primary)'
                            : 'var(--text-disabled)',
                        }}
                      >
                        {mapping.port}
                      </div>
                      {(mapping.allowLan || mapping.authEnabled) && (
                        <div className="mt-0.5 flex items-center gap-1.5">
                          {mapping.allowLan && (
                            <span
                              title={`允许局域网访问（${vm.lanIp ?? '本机 IP'}:${mapping.port}）`}
                              className="inline-flex items-center gap-0.5 text-[10px] font-medium"
                              style={{ color: 'var(--accent)' }}
                            >
                              <Wifi className="h-2.5 w-2.5" />
                              LAN
                            </span>
                          )}
                          {mapping.authEnabled && (
                            <span
                              title="已开启用户名密码认证"
                              className="inline-flex items-center"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Lock className="h-2.5 w-2.5" />
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 3. 单跳节点名 或 多跳链式流向胶囊（均支持点击原地热切） */}
                    <div className="min-w-0 flex-1">
                      {row.isChain ? (
                        <div className="flex flex-wrap items-center gap-1">
                          {row.hops.map((hop, idx) => (
                            <React.Fragment key={hop.hopIndex}>
                              <button
                                type="button"
                                onClick={() => {
                                  if (vm.nodes.length > 0) {
                                    vm.setPickerTarget({
                                      portId: mapping.id,
                                      hopIndex: hop.hopIndex,
                                    });
                                  }
                                }}
                                title={`点击切换${hop.roleLabel ?? ''}节点`}
                                className="inline-flex max-w-[190px] cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[12.5px] transition-colors hover:border-blue-500 focus-visible:outline-2 focus-visible:outline-blue-500"
                                style={{
                                  borderColor: 'var(--border-subtle)',
                                  backgroundColor: 'var(--bg-canvas)',
                                  color: mapping.enabled
                                    ? 'var(--text-primary)'
                                    : 'var(--text-muted)',
                                }}
                              >
                                {hop.roleLabel && (
                                  <span
                                    className="shrink-0 rounded px-1 py-0 text-[10.5px] font-medium"
                                    style={{
                                      backgroundColor: hop.isExit
                                        ? 'var(--success-bg)'
                                        : 'var(--accent-soft)',
                                      color: hop.isExit
                                        ? 'var(--success-text)'
                                        : 'var(--accent)',
                                    }}
                                  >
                                    {hop.roleLabel}
                                  </span>
                                )}
                                <span className="truncate font-medium">
                                  {hop.displayLabel}
                                </span>
                              </button>
                              {idx < row.hops.length - 1 && (
                                <ArrowRight
                                  className="h-3.5 w-3.5 shrink-0"
                                  style={{ color: 'var(--text-muted)' }}
                                  aria-hidden="true"
                                />
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (vm.nodes.length > 0) {
                              vm.setPickerTarget({
                                portId: mapping.id,
                                hopIndex: 0,
                              });
                            }
                          }}
                          title="点击快速切换出口节点"
                          className="group/node inline-flex max-w-full cursor-pointer items-center gap-1 rounded text-left focus-visible:outline-2 focus-visible:outline-blue-500"
                        >
                          <span
                            className="truncate text-[14.5px] font-medium"
                            style={{
                              color: mapping.enabled
                                ? 'var(--text-primary)'
                                : 'var(--text-muted)',
                            }}
                          >
                            {row.displayNodeName}
                          </span>
                          {vm.nodes.length > 0 && (
                            <ChevronDown
                              className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover/node:opacity-70 group-hover:opacity-50"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          )}
                        </button>
                      )}

                      <div
                        className="mt-0.5 truncate text-[12px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {row.subtitle}
                      </div>
                    </div>

                    {/* 4. 实时延迟（点击单测；链式端口测整条链端到端延迟） */}
                    <div className="w-[70px] shrink-0 text-right">
                      <button
                        type="button"
                        disabled={!mapping.enabled || row.isTestingDelay}
                        onClick={() => vm.testRowDelay(row)}
                        title={
                          !mapping.enabled
                            ? '端口已停用'
                            : row.isChain
                              ? '点击测试整条链路的端到端真实延迟'
                              : '点击测试当前出口节点延迟'
                        }
                        className="font-mono-tabular cursor-pointer rounded px-1.5 py-0.5 text-[13.5px] font-medium transition-colors hover:bg-black/[0.04] disabled:cursor-default disabled:hover:bg-transparent"
                        style={{ color: delayColor }}
                      >
                        {row.isTestingDelay ? (
                          <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin" />
                        ) : (
                          delayText
                        )}
                      </button>
                    </div>

                    {/* 5. 实时速率 / 空闲 */}
                    <div
                      className="flex w-[92px] shrink-0 items-center justify-end gap-1.5"
                      title={
                        mapping.enabled
                          ? `活跃连接：${row.activeConnections} | 上行：${formatSpeed(row.uploadBps)} | 下行：${formatSpeed(row.downloadBps)}`
                          : '端口已停用'
                      }
                    >
                      {mapping.enabled && !row.isIdle && (
                        <Activity
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className="font-mono-tabular text-[13px]"
                        style={{
                          color:
                            !mapping.enabled || row.isIdle
                              ? 'var(--text-muted)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {row.speedText}
                      </span>
                    </div>

                    {/* 6. 复制代理地址、编辑与删除操作 */}
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          vm.copyAddress(mapping, {
                            scheme: mapping.authEnabled ? 'http' : 'none',
                          })
                        }
                        title={`复制代理地址：${copyHint}`}
                        aria-label={`复制端口 ${mapping.port} 代理地址`}
                        className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/[0.06] focus-visible:outline-2 focus-visible:outline-blue-500"
                        style={{
                          color: row.isCopied
                            ? 'var(--success-text)'
                            : 'var(--text-muted)',
                        }}
                      >
                        {row.isCopied ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </button>

                      {mapping.allowLan && vm.lanIp && (
                        <button
                          type="button"
                          onClick={() =>
                            vm.copyAddress(mapping, {
                              useLanIp: true,
                              scheme: mapping.authEnabled ? 'http' : 'none',
                            })
                          }
                          title={`复制局域网地址：${vm.lanIp}:${mapping.port}`}
                          aria-label={`复制端口 ${mapping.port} 局域网代理地址`}
                          className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/[0.06] focus-visible:outline-2 focus-visible:outline-blue-500"
                          style={{ color: 'var(--accent)' }}
                        >
                          <Wifi className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => vm.openEditModal(mapping)}
                        title="编辑端口与链式配置"
                        aria-label={`编辑端口 ${mapping.port}`}
                        className="cursor-pointer rounded-lg p-1.5 opacity-60 transition-all hover:bg-black/[0.06] hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-blue-500"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={vm.deletingPortId === mapping.id}
                        onClick={() => vm.deletePort(mapping)}
                        title="删除此端口映射"
                        aria-label={`删除端口 ${mapping.port}`}
                        className="cursor-pointer rounded-lg p-1.5 opacity-60 transition-all hover:bg-red-500/10 hover:text-red-600 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-blue-500"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 底部简要使用提示 */}
        {vm.rows.length > 0 && (
          <p
            className="mt-3 px-1 text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            提示：将 antify 或浏览器代理指向{' '}
            <code className="font-mono-tabular">127.0.0.1:端口号</code>
            ；链式端口可直接点击「前置」或「落地」胶囊原地切换节点。
          </p>
        )}
      </div>

      {/* 新建/编辑端口（含链式积木编辑器与住宅 IP 快捷粘贴） */}
      <PortFormModal
        open={vm.modalOpen}
        editingPort={vm.editingPort}
        preselectedNode={vm.preselectedNode}
        suggestedPort={vm.suggestedPort}
        nodes={vm.nodes}
        lanIp={vm.lanIp}
        saving={vm.savingPort}
        quickImporting={vm.quickImporting}
        portCheck={vm.portCheck}
        checkingPort={vm.checkingPort}
        onCheckPort={vm.checkPortAvailability}
        onQuickImportLanding={vm.quickImportLanding}
        onClose={vm.closeModal}
        onSubmit={vm.savePort}
        onGoToSubscriptions={onGoToSubscriptions}
      />

      {/* 行内快捷换节点弹窗（支持单跳与链式任意跳） */}
      <NodePickerModal
        open={Boolean(pickerRow && pickerHop)}
        title={pickerTitle}
        subtitle={pickerSubtitle}
        currentNodeName={pickerHop?.currentNodeName ?? null}
        disabledNodeNames={pickerDisabledNodes}
        nodes={vm.nodes}
        onSelect={(nodeName) => {
          if (pickerRow && pickerHop) {
            void vm.switchHop(pickerRow.mapping.id, pickerHop.hopIndex, nodeName);
          }
        }}
        onClose={() => vm.setPickerTarget(null)}
      />
    </div>
  );
};
