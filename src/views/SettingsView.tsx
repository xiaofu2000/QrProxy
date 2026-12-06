import React from 'react';
import {
  Check,
  FolderOpen,
  Loader2,
  RotateCw,
  SearchCheck,
  ShieldCheck,
} from 'lucide-react';
import { SegmentedControl, type SegmentedOption } from '../components/SegmentedControl';
import { Switch } from '../components/Switch';
import {
  FIELD_STYLE,
  OUTLINE_BUTTON_STYLE,
  SURFACE_STYLE,
} from '../components/uiStyles';
import {
  OUTBOUND_INTERFACE_AUTO,
  type SettingsTextField,
} from '../models/settingsForm';
import type { CloseBehavior, ThemeMode } from '../models/types';
import type {
  SettingsSaveStatus,
  useSettingsViewModel,
} from '../viewmodels/useSettingsViewModel';

interface SettingsViewProps {
  vm: ReturnType<typeof useSettingsViewModel>;
}

const THEME_OPTIONS: Array<SegmentedOption<ThemeMode>> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
];

/** 等宽字体的整行输入框 / 下拉框（网卡、测速超时、检测周期） */
const MONO_FIELD_CLASS =
  'font-mono-tabular w-full rounded-lg border px-3 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none';

/**
 * 页头右侧的保存状态文字
 */
const SaveStatusText: React.FC<{ status: SettingsSaveStatus }> = ({ status }) => {
  const base = 'inline-flex min-w-0 items-center gap-1 text-[12.5px]';
  let content: React.ReactNode;
  switch (status.kind) {
    case 'saving':
      content = (
        <span className={base} style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
          <span>保存中…</span>
        </span>
      );
      break;
    case 'saved':
      content = (
        <span className={base} style={{ color: 'var(--success-text)' }}>
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>已保存</span>
        </span>
      );
      break;
    case 'error':
      content = (
        <span
          className={base}
          style={{ color: 'var(--danger-text)' }}
          title={status.message}
        >
          <span className="truncate">{status.message}</span>
        </span>
      );
      break;
    default:
      content = (
        <span className={base} style={{ color: 'var(--text-muted)' }}>
          更改即时生效
        </span>
      );
  }
  return (
    <div role="status" aria-live="polite" className="flex min-w-0 justify-end">
      {content}
    </div>
  );
};

/**
 * 设置视图：所有设置项即时生效——开关、下拉、分段改动后立即保存，
 * 文本与数字输入在失焦或回车时保存（内核启停在顶栏状态按钮里）
 */
export const SettingsView: React.FC<SettingsViewProps> = ({ vm }) => {
  const { settings, kernel } = vm;

  /** 文本/数字输入框的通用绑定：本地编辑，失焦或回车时提交 */
  const bindText = (field: SettingsTextField) => ({
    value: vm.textValue(field),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      vm.editText(field, e.target.value),
    onBlur: () => vm.commitText(field),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        vm.commitText(field);
      }
    },
  });

  const primaryPhysical = vm.networkInterfaces.find((i) => !i.isVirtual) ?? null;

  const kernelSummary =
    kernel.state === 'running'
      ? `运行中 · 版本 ${kernel.version ?? '未知'} · PID ${kernel.pid ?? '-'} · 控制端 ${kernel.controllerAddr ?? '-'}`
      : kernel.state === 'starting'
        ? '正在启动…'
        : kernel.errorMessage ?? '当前未运行';

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 顶部标题与保存状态 */}
      <div className="flex shrink-0 items-center justify-between gap-4 px-6 pt-5 pb-4">
        <h2
          className="shrink-0 text-[18px] font-semibold tracking-tight"
          style={{ color: 'var(--text-primary)' }}
        >
          设置
        </h2>
        <SaveStatusText status={vm.saveStatus} />
      </div>

      {/* 设置卡片区域 */}
      <div className="flex-1 space-y-4 overflow-y-auto px-6 pb-6">
        {/* 1. mihomo 内核管理 */}
        <section
          className="rounded-xl border p-4"
          style={SURFACE_STYLE}
        >
          <div>
            <h3
              className="text-[14.5px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              mihomo 内核
            </h3>
            <p
              className="mt-0.5 text-[12px] break-all"
              style={{ color: 'var(--text-muted)' }}
            >
              {kernelSummary}
            </p>
            <p
              className="mt-0.5 text-[12px]"
              style={{ color: 'var(--text-muted)' }}
            >
              启停内核在右上角的状态按钮里
            </p>
          </div>

          <div className="mt-3.5">
            <label
              htmlFor="mihomo-path"
              className="mb-1.5 block text-[12.5px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              自定义内核路径（留空则自动探测内置或系统安装的 mihomo）
            </label>
            <div className="flex gap-2">
              <input
                id="mihomo-path"
                type="text"
                spellCheck={false}
                {...bindText('mihomoPath')}
                placeholder={
                  kernel.binaryPath ??
                  '例如：/opt/homebrew/bin/mihomo 或 C:\\mihomo\\mihomo.exe'
                }
                className="font-mono-tabular min-w-0 flex-1 rounded-lg border px-3 py-1.5 text-[12.5px] focus:border-blue-500 focus:outline-none"
                style={FIELD_STYLE}
              />
              <button
                type="button"
                disabled={vm.probing}
                onClick={vm.probeBinary}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium hover:bg-black/[0.03] disabled:opacity-50"
                style={OUTLINE_BUTTON_STYLE}
              >
                {vm.probing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <SearchCheck className="h-3.5 w-3.5" />
                )}
                <span>检测内核</span>
              </button>
            </div>
            {vm.probeMessage && (
              <p
                className="mt-1.5 text-[12px]"
                style={{
                  color: vm.probeMessage.startsWith('检测通过')
                    ? 'var(--success-text)'
                    : 'var(--danger-text)',
                }}
              >
                {vm.probeMessage}
              </p>
            )}
          </div>

          <div
            className="mt-3.5 flex items-center justify-between gap-3 border-t pt-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <div
                className="text-[13.5px] font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                启动应用时自动拉起内核
              </div>
              <div
                className="text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                启动前会自动检测端口占用，发生冲突的端口将被安全暂挂
              </div>
            </div>
            <Switch
              checked={settings.autoStartKernel}
              onChange={(v) => vm.updateField('autoStartKernel', v)}
              ariaLabel="启动应用时自动拉起内核"
            />
          </div>
        </section>

        {/* 2. 网络与出站规则（适配 antify 与多 VPN 共存场景） */}
        <section
          className="space-y-3.5 rounded-xl border p-4"
          style={SURFACE_STYLE}
        >
          <h3
            className="text-[14.5px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            网络与出站规则
          </h3>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="outbound-iface"
                className="text-[13px] font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                指定出站物理网卡（interface-name）
              </label>
              <button
                type="button"
                disabled={vm.loadingInterfaces}
                onClick={vm.refreshInterfaces}
                className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-blue-600 hover:underline disabled:opacity-50"
              >
                <RotateCw
                  className={`h-3 w-3 ${vm.loadingInterfaces ? 'animate-spin' : ''}`}
                />
                <span>刷新网卡</span>
              </button>
            </div>
            <select
              id="outbound-iface"
              value={settings.outboundInterface ?? ''}
              onChange={(e) =>
                vm.updateField(
                  'outboundInterface',
                  e.target.value ? e.target.value : null,
                )
              }
              className={MONO_FIELD_CLASS}
              style={FIELD_STYLE}
            >
              <option value={OUTBOUND_INTERFACE_AUTO}>
                自动选择活跃物理网卡（推荐
                {primaryPhysical
                  ? `，当前：${primaryPhysical.name} · ${primaryPhysical.ip}`
                  : ''}
                ）
              </option>
              <option value="">跟随系统路由（不绑定网卡）</option>
              {vm.networkInterfaces.map((iface) => (
                <option key={iface.name} value={iface.name}>
                  {iface.name} ({iface.ip})
                  {iface.isVirtual ? ' [虚拟网卡]' : ' [物理网卡]'}
                </option>
              ))}
              {settings.outboundInterface &&
                settings.outboundInterface !== OUTBOUND_INTERFACE_AUTO &&
                !vm.networkInterfaces.some(
                  (i) => i.name === settings.outboundInterface,
                ) && (
                  <option value={settings.outboundInterface}>
                    {settings.outboundInterface}（当前未检测到）
                  </option>
                )}
            </select>
            <p
              className="mt-1.5 text-[12px]"
              style={{ color: 'var(--text-muted)' }}
            >
              默认自动绑定活跃物理网卡（如 Mac Wi-Fi 的{' '}
              <code className="font-mono-tabular">en0</code>
              ），并强制走该网卡的加密 DoH 解析节点域名，与本机其他全局 VPN 彻底隔离不套娃；即使切为「跟随系统路由」也会保留内置加密 DoH 兜底。
            </p>
          </div>

          <div
            className="flex items-center justify-between gap-3 border-t pt-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <div
                className="text-[13.5px] font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                开启 UDP 流量转发
              </div>
              <div
                className="text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                默认关闭（<code className="font-mono-tabular">udp: false</code>
                ），仅转发 TCP 流量，防止代理端口转发 UDP/WebRTC，配合指纹浏览器等场景更干净
              </div>
            </div>
            <Switch
              checked={settings.enableUdp}
              onChange={(v) => vm.updateField('enableUdp', v)}
              ariaLabel="开启 UDP 流量转发"
            />
          </div>
        </section>

        {/* 3. 测速与自动选最快参数 */}
        <section
          className="space-y-3 rounded-xl border p-4"
          style={SURFACE_STYLE}
        >
          <h3
            className="text-[14.5px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            延迟测速与自动切换
          </h3>

          <div>
            <label
              htmlFor="speed-test-url"
              className="mb-1 block text-[12.5px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              测速测试地址
            </label>
            <input
              id="speed-test-url"
              type="url"
              spellCheck={false}
              {...bindText('speedTestUrl')}
              className="font-mono-tabular w-full rounded-lg border px-3 py-1.5 text-[12.5px] focus:border-blue-500 focus:outline-none"
              style={FIELD_STYLE}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="timeout-input"
                className="mb-1 block text-[12.5px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                测速超时（毫秒）
              </label>
              <input
                id="timeout-input"
                type="number"
                min={1000}
                max={30000}
                step={500}
                {...bindText('speedTestTimeoutMs')}
                className={MONO_FIELD_CLASS}
                style={FIELD_STYLE}
              />
            </div>

            <div>
              <label
                htmlFor="interval-input"
                className="mb-1 block text-[12.5px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                自动选最快检测周期（秒）
              </label>
              <input
                id="interval-input"
                type="number"
                min={30}
                max={3600}
                step={30}
                {...bindText('autoTestIntervalSec')}
                className={MONO_FIELD_CLASS}
                style={FIELD_STYLE}
              />
            </div>
          </div>
        </section>

        {/* 4. 常规与外观 */}
        <section
          className="space-y-3.5 rounded-xl border p-4"
          style={SURFACE_STYLE}
        >
          <h3
            className="text-[14.5px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            常规与外观
          </h3>

          <div className="flex items-center justify-between gap-3">
            <div>
              <label
                htmlFor="close-behavior"
                className="block text-[13.5px] font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                点击关闭窗口时
              </label>
              <div
                className="text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                选择托盘常驻或直接退出并停止所有代理端口
              </div>
            </div>
            <select
              id="close-behavior"
              value={settings.closeBehavior}
              onChange={(e) =>
                vm.updateField('closeBehavior', e.target.value as CloseBehavior)
              }
              className="shrink-0 rounded-lg border px-2.5 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
              style={FIELD_STYLE}
            >
              <option value="minimizeToTray">最小化到系统托盘</option>
              <option value="quit">直接退出并停止内核</option>
            </select>
          </div>

          <div
            className="flex items-center justify-between gap-3 border-t pt-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div
              className="text-[13.5px] font-medium"
              style={{ color: 'var(--text-primary)' }}
            >
              界面主题
            </div>
            <SegmentedControl
              ariaLabel="界面主题"
              options={THEME_OPTIONS}
              value={settings.theme}
              onChange={(v) => vm.updateField('theme', v)}
            />
          </div>

          <div
            className="flex items-center justify-between gap-3 border-t pt-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="min-w-0 flex-1">
              <div
                className="text-[13.5px] font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                配置与运行数据目录
              </div>
              <div
                className="font-mono-tabular truncate text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {vm.dataDir || '—'}
              </div>
            </div>
            <button
              type="button"
              onClick={vm.openDataDir}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium hover:bg-black/[0.03]"
              style={OUTLINE_BUTTON_STYLE}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>打开目录</span>
            </button>
          </div>
        </section>

        {/* 5. 零系统侵入原则声明 */}
        <section
          className="flex items-start gap-2.5 rounded-xl border p-3.5 text-[12.5px]"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'transparent',
            color: 'var(--accent)',
          }}
        >
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>零系统侵入与防泄漏原则：</strong>
            内核显式锁死{' '}
            <code className="font-mono-tabular">tun.enable: false</code>、
            <code className="font-mono-tabular">ipv6: false</code>、
            <code className="font-mono-tabular">udp: false</code> 与{' '}
            <code className="font-mono-tabular">MATCH,REJECT</code>
            ，绝不改动系统代理也不安装虚拟网卡；配合浏览器/指纹浏览器时优先使用{' '}
            <code className="font-mono-tabular">HTTP</code> 或{' '}
            <code className="font-mono-tabular">SOCKS5h</code>（远程 DNS）并在浏览器侧开启 WebRTC 保护，可避免本地 DNS 与 WebRTC 泄漏。
          </div>
        </section>
      </div>
    </div>
  );
};
