import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Globe,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { DelayButton } from '../components/DelayButton';
import { NodePickerModal } from '../components/NodePickerModal';
import { PortCopyButton } from '../components/PortCopyButton';
import { PortEditorDrawer } from '../components/PortEditorDrawer';
import { Switch } from '../components/Switch';
import type { PortHopChip } from '../models/portRows';
import type {
  PortRowViewModel,
  usePortsViewModel,
} from '../viewmodels/usePortsViewModel';

interface PortsViewProps {
  vm: ReturnType<typeof usePortsViewModel>;
  /** 跳到「节点」页（订阅来源已并入该页） */
  onGoToNodes: () => void;
}

/** 端口号旁的小标签（局域网 / 认证） */
const MiniTag: React.FC<{ children: React.ReactNode; title: string; accent?: boolean }> = ({
  children,
  title,
  accent = false,
}) => (
  <span
    title={title}
    className="shrink-0 rounded px-1 py-px text-[10.5px] font-medium"
    style={{
      backgroundColor: accent ? 'var(--accent-soft)' : 'var(--bg-canvas)',
      color: accent ? 'var(--accent)' : 'var(--text-muted)',
    }}
  >
    {children}
  </span>
);

/** 链路中的一个胶囊：点击打开统一节点选择器 */
const HopChipButton: React.FC<{
  hop: PortHopChip;
  enabled: boolean;
  onClick: () => void;
}> = ({ hop, enabled, onClick }) => {
  const roleBg = hop.missing
    ? 'var(--danger-bg)'
    : hop.isExit
      ? 'var(--success-bg)'
      : 'var(--accent-soft)';
  const roleFg = hop.missing
    ? 'var(--danger-text)'
    : hop.isExit
      ? 'var(--success-text)'
      : 'var(--accent)';
  const labelColor = hop.missing
    ? 'var(--danger-text)'
    : enabled
      ? 'var(--text-primary)'
      : 'var(--text-muted)';
  return (
    <button
      type="button"
      onClick={onClick}
      title={`更换${hop.roleLong}（固定节点或自动选最快）`}
      aria-label={`更换${hop.roleLong}：${hop.autoTag ? `${hop.autoTag}，` : ''}${hop.label}`}
      className="inline-flex max-w-[280px] min-w-0 cursor-pointer items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[12.5px] transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-blue-500"
      style={{
        borderColor: hop.missing ? 'var(--danger-text)' : 'var(--border-subtle)',
        backgroundColor: 'var(--bg-canvas)',
      }}
    >
      <span
        className="shrink-0 rounded px-1 text-[10.5px] font-medium"
        style={{ backgroundColor: roleBg, color: roleFg }}
      >
        {hop.roleLabel}
      </span>
      {hop.autoTag && (
        <span
          className="shrink-0 text-[11px] font-medium"
          style={{ color: 'var(--accent)' }}
        >
          {hop.autoTag}
        </span>
      )}
      <span className="truncate font-medium" style={{ color: labelColor }}>
        {hop.label}
      </span>
    </button>
  );
};

/**
 * 端口页：页头摘要、内核未运行横幅、端口列表（上层开关/端口/延迟/速率/操作，下层链路胶囊），
 * 以及编辑抽屉与统一节点选择器
 */
export const PortsView: React.FC<PortsViewProps> = ({ vm, onGoToNodes }) => {
  const kernelStarting = vm.kernelBusy || vm.kernelState === 'starting';

  const renderRow = (row: PortRowViewModel) => {
    const { mapping } = row;
    return (
      <li
        key={mapping.id}
        className="border-b px-4 py-3 last:border-b-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {/* 上层：开关、端口与备注、延迟、速率、操作 */}
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex shrink-0" title={row.switchTitle}>
            <Switch
              checked={mapping.enabled}
              disabled={row.isBusy}
              onChange={(next) => void vm.togglePort(row, next)}
              ariaLabel={`${mapping.enabled ? '停用' : '启用'}端口 ${mapping.port}`}
            />
          </span>

          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              className="font-mono-tabular shrink-0 text-[15px] font-semibold tracking-tight"
              style={{
                color: mapping.enabled ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {mapping.port}
            </span>
            {mapping.allowLan && (
              <MiniTag
                accent
                title={
                  vm.lanIp
                    ? `允许局域网访问（${vm.lanIp}:${mapping.port}）`
                    : '允许局域网访问'
                }
              >
                局域网
              </MiniTag>
            )}
            {mapping.authEnabled && (
              <MiniTag title="已开启用户名密码认证">认证</MiniTag>
            )}
            {mapping.name && (
              <span
                className="ml-1 min-w-0 truncate text-[13px]"
                style={{ color: 'var(--text-secondary)' }}
                title={mapping.name}
              >
                {mapping.name}
              </span>
            )}
          </div>

          <DelayButton
            delayMs={row.delayMs}
            status={row.delayStatus}
            testing={row.isTestingDelay}
            unavailable={row.delayUnavailable}
            title={row.delayTitle}
            ariaLabel={`测试端口 ${mapping.port} 的延迟`}
            onTest={() => void vm.testRowDelay(row)}
          />

          <div
            className="flex w-[68px] shrink-0 items-center justify-end gap-1"
            title={row.speedTitle}
          >
            {row.listening && !row.isIdle && (
              <Activity
                className="hidden h-3.5 w-3.5 shrink-0 @2xl:block"
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              />
            )}
            <span
              className="font-mono-tabular truncate text-[12.5px]"
              style={{
                color:
                  row.listening && !row.isIdle
                    ? 'var(--text-secondary)'
                    : 'var(--text-muted)',
              }}
            >
              {row.speedText}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <PortCopyButton
              port={mapping.port}
              copied={row.isCopied}
              defaultText={row.defaultCopyText}
              formats={row.copyFormats}
              onCopy={(text) => void vm.copyText(mapping, text)}
            />
            <button
              type="button"
              onClick={() => vm.openEditEditor(mapping)}
              title="编辑端口"
              aria-label={`编辑端口 ${mapping.port}`}
              className="ml-1 cursor-pointer rounded-md p-1.5 transition-colors hover:bg-black/[0.05] focus-visible:outline-2 focus-visible:outline-blue-500"
              style={{ color: 'var(--text-muted)' }}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={row.isDeleting}
              onClick={() => void vm.deletePort(mapping)}
              title="删除端口（可撤销）"
              aria-label={`删除端口 ${mapping.port}`}
              className="cursor-pointer rounded-md p-1.5 transition-colors hover:bg-red-500/10 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ color: 'var(--text-muted)' }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 下层：链路胶囊（可换行），与端口号左对齐 */}
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1 pl-[52px]">
          {row.hops.map((hop, idx) => (
            <React.Fragment key={hop.hopIndex}>
              {idx > 0 && (
                <ArrowRight
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                  aria-hidden="true"
                />
              )}
              <HopChipButton
                hop={hop}
                enabled={mapping.enabled}
                onClick={() => vm.openRowPicker(mapping.id, hop.hopIndex)}
              />
            </React.Fragment>
          ))}
        </div>
      </li>
    );
  };

  const pickerKey = vm.picker
    ? vm.picker.target.source === 'row'
      ? `row-${vm.picker.target.portId}-${vm.picker.target.hopIndex}`
      : `editor-${vm.picker.target.action}-${vm.picker.target.index}`
    : '';

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 页头 */}
      <div className="flex shrink-0 items-center justify-between gap-3 px-6 pt-5 pb-3">
        <div className="min-w-0">
          <h2
            className="text-[18px] font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            端口
          </h2>
          <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            {vm.summary}
          </p>
        </div>
        <button
          type="button"
          onClick={vm.openCreateEditor}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>新建端口</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 pb-6">
        {/* 内核未运行横幅 */}
        {vm.kernelState !== 'running' && vm.rows.length > 0 && (
          <div
            role="status"
            className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3.5 py-2.5"
            style={{ backgroundColor: 'var(--warn-bg)' }}
          >
            <AlertTriangle
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--warn-text)' }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 text-[12.5px]">
              <p style={{ color: 'var(--warn-text)' }}>
                内核未运行：下面的端口都没有在监听。开关表示“内核启动后是否启用”。
              </p>
              {vm.kernelState === 'error' && vm.kernelErrorMessage && (
                <p className="mt-0.5 break-words" style={{ color: 'var(--danger-text)' }}>
                  {vm.kernelErrorMessage}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={vm.startKernel}
              disabled={kernelStarting}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
              style={{
                borderColor: 'var(--warn-text)',
                color: 'var(--warn-text)',
              }}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{kernelStarting ? '启动中…' : '启动内核'}</span>
            </button>
          </div>
        )}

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
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Globe className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              还没有端口
            </h3>
            <p className="mt-1.5 max-w-[420px] text-[13px]" style={{ color: 'var(--text-muted)' }}>
              每个本地端口（如 8888）同时支持 HTTP 与 SOCKS5，可以走单个节点，也可以组成「前置中转 → 落地」链路；不会改动系统代理。
            </p>
            <button
              type="button"
              onClick={vm.openCreateEditor}
              className="mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>新建第一个端口</span>
            </button>
            {vm.nodes.length === 0 && (
              <p className="mt-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                还没有节点也可以先建：选节点时能直接粘贴住宅 IP 或节点链接。
                <button
                  type="button"
                  onClick={onGoToNodes}
                  className="ml-1 cursor-pointer rounded font-medium hover:underline focus-visible:outline-2 focus-visible:outline-blue-500"
                  style={{ color: 'var(--accent)' }}
                >
                  管理节点与订阅
                </button>
              </p>
            )}
          </div>
        ) : (
          <ul
            className="@container rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {vm.rows.map(renderRow)}
          </ul>
        )}
      </div>

      {/* 端口编辑抽屉（z-40） */}
      {vm.draft && (
        <PortEditorDrawer
          key={vm.editorSession}
          draft={vm.draft}
          nodes={vm.nodes}
          lanIp={vm.lanIp}
          problems={vm.draftProblems}
          saving={vm.savingPort}
          portCheck={vm.portCheck}
          checkingPort={vm.checkingPort}
          onChange={vm.updateDraft}
          onReplaceHop={vm.openEditorReplacePicker}
          onInsertHop={vm.openEditorInsertPicker}
          onRemoveHop={vm.removeDraftHop}
          onSave={() => void vm.saveDraft()}
          onClose={vm.closeEditor}
        />
      )}

      {/* 统一节点选择器（z-50，行内热切与抽屉共用） */}
      {vm.picker && (
        <NodePickerModal
          key={pickerKey}
          title={vm.picker.title}
          subtitle={vm.picker.subtitle}
          nodes={vm.nodes}
          subscriptions={vm.subscriptions}
          currentHop={vm.picker.currentHop}
          usedNodeNames={vm.picker.usedNodeNames}
          autoAllowed={vm.picker.autoAllowed}
          onPick={vm.applyPick}
          onOpenImport={vm.openImport}
          onClose={vm.closePicker}
        />
      )}
    </div>
  );
};
