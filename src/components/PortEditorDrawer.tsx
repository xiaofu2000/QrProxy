import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Globe,
  Loader2,
  Lock,
  Monitor,
  Plus,
  Wifi,
  X,
} from 'lucide-react';
import { getInsertSlots } from '../models/portChain';
import {
  describeEditorHops,
  getAccessSummary,
  getExitNote,
  getPortInputHint,
  type PortEditorDraft,
} from '../models/portForm';
import {
  MAX_CHAIN_HOPS,
  type PortCheckResult,
  type ProxyNode,
} from '../models/types';
import { Switch } from './Switch';
import { useEscapeKey } from './useEscapeKey';

/** 抽屉内可直接修改的草稿字段 */
type DraftPatch = Partial<
  Pick<
    PortEditorDraft,
    'portText' | 'name' | 'allowLan' | 'authEnabled' | 'username' | 'password'
  >
>;

interface PortEditorDrawerProps {
  draft: PortEditorDraft;
  nodes: ProxyNode[];
  lanIp: string | null;
  /** 表单问题列表（底栏显示第一条，有问题时禁止保存） */
  problems: string[];
  saving: boolean;
  portCheck: PortCheckResult | null;
  checkingPort: boolean;
  onChange: (patch: DraftPatch) => void;
  /** 打开选择器替换某一跳 */
  onReplaceHop: (index: number) => void;
  /** 打开选择器在某个位置插入新跳（选中才插入） */
  onInsertHop: (index: number) => void;
  onRemoveHop: (index: number) => void;
  onSave: () => void;
  onClose: () => void;
}

const inputClass =
  'w-full rounded-lg border px-3 py-1.5 text-[13.5px] focus:border-blue-500 focus:outline-none';
const inputStyle: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface)',
  borderColor: 'var(--border-strong)',
  color: 'var(--text-primary)',
};

/** 链路竖线上的圆点标记 */
const RailDot: React.FC<{ color: string }> = ({ color }) => (
  <span
    aria-hidden="true"
    className="absolute top-1/2 -left-[19px] h-2 w-2 -translate-y-1/2 rounded-full"
    style={{ backgroundColor: color, boxShadow: '0 0 0 3px var(--bg-surface)' }}
  />
);

/**
 * 端口编辑抽屉（右侧滑出）：端口与备注、整条链路（只画一次）、访问控制折叠区、底栏状态与保存。
 * 只在打开时挂载；父组件用 key 保证每次打开都重置界面状态。
 */
export const PortEditorDrawer: React.FC<PortEditorDrawerProps> = ({
  draft,
  nodes,
  lanIp,
  problems,
  saving,
  portCheck,
  checkingPort,
  onChange,
  onReplaceHop,
  onInsertHop,
  onRemoveHop,
  onSave,
  onClose,
}) => {
  // 编辑已开启局域网或认证的端口时默认展开
  const [accessOpen, setAccessOpen] = useState(draft.allowLan || draft.authEnabled);

  useEscapeKey(true, onClose);

  const hopViews = useMemo(() => describeEditorHops(draft.hops, nodes), [draft.hops, nodes]);
  const insertSlots = useMemo(() => getInsertSlots(draft.hops.length), [draft.hops.length]);
  const slotAt = (index: number) => insertSlots.find((s) => s.index === index) ?? null;
  const portHint = getPortInputHint(draft.portText, portCheck, checkingPort);
  const exitNote = getExitNote(draft.hops, nodes);
  const hopCount = draft.hops.length;
  const chainNote =
    hopCount === 1
      ? '单跳直出'
      : `${hopCount} 跳链式${hopCount >= MAX_CHAIN_HOPS ? '（已达上限）' : ''}`;

  const firstProblem = problems[0] ?? null;
  const statusText =
    firstProblem ??
    (draft.id
      ? draft.enabled
        ? '保存后立即生效'
        : '保存后端口仍保持停用'
      : '创建后直接启用');

  const renderInsertSlot = (index: number) => {
    const slot = slotAt(index);
    if (!slot) return null;
    return (
      <li className="relative">
        <button
          type="button"
          onClick={() => onInsertHop(slot.index)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-blue-500"
          style={{ color: 'var(--accent)' }}
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          <span>{slot.label}</span>
        </button>
      </li>
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/30"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="port-editor-title"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
        className="flex h-full w-[460px] max-w-full flex-col border-l shadow-2xl transition-transform duration-200 ease-out starting:translate-x-full"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* 头部 */}
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <h2
              id="port-editor-title"
              className="truncate text-[16px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {draft.id ? '编辑端口' : '新建端口'}
            </h2>
            <span
              className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: hopCount > 1 ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                color: hopCount > 1 ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {chainNote}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="关闭编辑抽屉"
            className="shrink-0 cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主体 */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* 端口与备注 */}
          <section>
            <div className="flex gap-3">
              <div className="w-[120px] shrink-0">
                <label
                  htmlFor="port-editor-port"
                  className="mb-1 block text-[12.5px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  本地端口
                </label>
                <input
                  id="port-editor-port"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={draft.portText}
                  onChange={(e) => onChange({ portText: e.target.value })}
                  placeholder="8888"
                  className={`font-mono-tabular ${inputClass}`}
                  style={inputStyle}
                />
              </div>
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="port-editor-name"
                  className="mb-1 block text-[12.5px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  用途备注（可选）
                </label>
                <input
                  id="port-editor-name"
                  type="text"
                  autoComplete="off"
                  value={draft.name}
                  onChange={(e) => onChange({ name: e.target.value })}
                  placeholder="例如：antify 美国家宽、浏览器"
                  className={inputClass}
                  style={inputStyle}
                />
              </div>
            </div>
            <div className="mt-1.5 flex min-h-[18px] items-center gap-1.5 text-[12px]" aria-live="polite">
              {portHint?.tone === 'checking' && (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                  <span style={{ color: 'var(--text-muted)' }}>{portHint.text}</span>
                </>
              )}
              {portHint?.tone === 'ok' && (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--success-text)' }} aria-hidden="true" />
                  <span style={{ color: 'var(--success-text)' }}>{portHint.text}</span>
                </>
              )}
              {portHint?.tone === 'error' && (
                <>
                  <AlertCircle className="h-3.5 w-3.5" style={{ color: 'var(--danger-text)' }} aria-hidden="true" />
                  <span style={{ color: 'var(--danger-text)' }}>{portHint.text}</span>
                </>
              )}
            </div>
          </section>

          {/* 链路：整条只画这一次 */}
          <section>
            <h3
              className="mb-2 text-[12.5px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              链路
            </h3>
            <div className="relative pl-6">
              <span
                aria-hidden="true"
                className="absolute top-3 bottom-3 left-[9px] w-px"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
              <ol className="space-y-1.5">
                {/* 本机入口 */}
                <li className="relative flex min-w-0 items-center gap-2 py-1 text-[12.5px]">
                  <RailDot color="var(--accent)" />
                  <Monitor className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  <span style={{ color: 'var(--text-muted)' }}>本机入口</span>
                  <span
                    className="font-mono-tabular truncate font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    127.0.0.1:{draft.portText.trim() || '—'}
                  </span>
                </li>

                {hopViews.map((view, idx) => {
                  const roleBg = view.missing
                    ? 'var(--danger-bg)'
                    : view.isExit
                      ? 'var(--success-bg)'
                      : 'var(--accent-soft)';
                  const roleFg = view.missing
                    ? 'var(--danger-text)'
                    : view.isExit
                      ? 'var(--success-text)'
                      : 'var(--accent)';
                  return (
                    <React.Fragment key={idx}>
                      {renderInsertSlot(idx)}
                      <li
                        className="relative flex items-center gap-2.5 rounded-lg border px-3 py-2"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: view.missing ? 'var(--danger-text)' : 'var(--border-subtle)',
                        }}
                      >
                        <RailDot color={roleFg} />
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: roleBg, color: roleFg }}
                        >
                          {view.roleLong}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className="truncate text-[13px] font-medium"
                            style={{
                              color: view.missing ? 'var(--danger-text)' : 'var(--text-primary)',
                            }}
                            title={view.label}
                          >
                            {view.label}
                          </div>
                          <div
                            className="truncate text-[11.5px]"
                            style={{
                              color: view.missing ? 'var(--danger-text)' : 'var(--text-muted)',
                            }}
                            title={view.sub}
                          >
                            {view.sub}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onReplaceHop(idx)}
                          aria-label={`${view.missing ? '选择' : '更换'}${view.roleLong}`}
                          className="shrink-0 cursor-pointer rounded-md border px-2 py-0.5 text-[12px] font-medium transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-blue-500"
                          style={{
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-secondary)',
                            backgroundColor: 'var(--bg-surface)',
                          }}
                        >
                          {view.missing ? '选择' : '更换'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveHop(idx)}
                          disabled={hopCount <= 1}
                          title={hopCount <= 1 ? '至少保留一跳' : '移除这一跳'}
                          aria-label={`移除${view.roleLong}`}
                          className="shrink-0 cursor-pointer rounded p-1 transition-colors hover:bg-red-500/10 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    </React.Fragment>
                  );
                })}
                {renderInsertSlot(hopCount)}

                {/* 目标网站 */}
                <li className="relative flex min-w-0 items-center gap-2 py-1 text-[12.5px]">
                  <RailDot color="var(--text-muted)" />
                  <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
                    目标网站
                  </span>
                  <span className="truncate" style={{ color: 'var(--text-secondary)' }} title={exitNote}>
                    · {exitNote}
                  </span>
                </li>
              </ol>
            </div>
          </section>

          {/* 访问控制（默认收起） */}
          <section
            className="rounded-xl border"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => setAccessOpen((v) => !v)}
              aria-expanded={accessOpen}
              aria-controls="port-editor-access"
              className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-black/[0.02] focus-visible:outline-2 focus-visible:outline-blue-500"
            >
              <span className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                访问控制
              </span>
              <span
                className="min-w-0 flex-1 truncate text-right text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {getAccessSummary(draft.allowLan, draft.authEnabled)}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 transition-transform ${accessOpen ? 'rotate-180' : ''}`}
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              />
            </button>

            {accessOpen && (
              <div
                id="port-editor-access"
                className="space-y-3 border-t px-3.5 py-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Wifi className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        允许局域网访问
                      </div>
                      <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        {draft.allowLan
                          ? `监听 0.0.0.0 · 局域网地址 ${lanIp ?? '本机 IP'}:${draft.portText.trim() || '—'}`
                          : '只监听 127.0.0.1，仅本机可用'}
                      </div>
                    </div>
                  </div>
                  <Switch
                    checked={draft.allowLan}
                    onChange={(v) => onChange({ allowLan: v })}
                    ariaLabel="允许局域网访问"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Lock className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        用户名密码认证
                      </div>
                      <div
                        className="text-[12px]"
                        style={{
                          color:
                            draft.allowLan && !draft.authEnabled
                              ? 'var(--warn-text)'
                              : 'var(--text-muted)',
                        }}
                      >
                        {draft.allowLan && !draft.authEnabled
                          ? '已开放局域网，建议开启认证'
                          : '访问端口时需要用户名和密码'}
                      </div>
                    </div>
                  </div>
                  <Switch
                    checked={draft.authEnabled}
                    onChange={(v) => onChange({ authEnabled: v })}
                    ariaLabel="用户名密码认证"
                  />
                </div>

                {draft.authEnabled && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={draft.username}
                      onChange={(e) => onChange({ username: e.target.value })}
                      placeholder="用户名"
                      aria-label="认证用户名"
                      autoComplete="off"
                      className={inputClass}
                      style={inputStyle}
                    />
                    <input
                      type="password"
                      value={draft.password}
                      onChange={(e) => onChange({ password: e.target.value })}
                      placeholder="密码"
                      aria-label="认证密码"
                      autoComplete="new-password"
                      className={inputClass}
                      style={inputStyle}
                    />
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* 底栏 */}
        <div
          className="flex shrink-0 items-center gap-3 border-t px-5 py-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <p
            className="line-clamp-2 min-w-0 flex-1 text-[12px]"
            style={{ color: firstProblem ? 'var(--danger-text)' : 'var(--text-muted)' }}
            aria-live="polite"
          >
            {statusText}
          </p>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="shrink-0 cursor-pointer rounded-lg border px-4 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving || firstProblem !== null}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>{draft.id ? '保存' : '创建端口'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
