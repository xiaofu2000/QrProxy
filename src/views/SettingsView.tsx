import React from 'react';
import {
  FolderOpen,
  Loader2,
  Play,
  RotateCw,
  Save,
  SearchCheck,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { Switch } from '../components/Switch';
import type { CloseBehavior, ThemeMode } from '../models/types';
import type { useSettingsViewModel } from '../viewmodels/useSettingsViewModel';

interface SettingsViewProps {
  vm: ReturnType<typeof useSettingsViewModel>;
}

/**
 * 设置与内核管理视图
 */
export const SettingsView: React.FC<SettingsViewProps> = ({ vm }) => {
  const { draft, kernel } = vm;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 顶部标题与保存按钮 */}
      <div className="flex shrink-0 items-center justify-between px-6 pt-5 pb-4">
        <h2
          className="text-[18px] font-semibold tracking-tight"
          style={{ color: 'var(--text-primary)' }}
        >
          设置
        </h2>

        <button
          type="button"
          disabled={!vm.isDirty || vm.saving}
          onClick={vm.saveSettings}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          {vm.saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          <span>{vm.isDirty ? '保存设置' : '已保存'}</span>
        </button>
      </div>

      {/* 设置卡片区域 */}
      <div className="flex-1 space-y-4 overflow-y-auto px-6 pb-6">
        {/* 1. mihomo 内核管理 */}
        <section
          className="rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                className="text-[14.5px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                mihomo 内核
              </h3>
              <p
                className="mt-0.5 text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {kernel.state === 'running'
                  ? `运行中 · 版本 ${kernel.version ?? '未知'} · PID ${kernel.pid ?? '-'} · 控制端 ${kernel.controllerAddr ?? '-'}`
                  : kernel.errorMessage ?? '当前未运行'}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              {kernel.state !== 'running' ? (
                <button
                  type="button"
                  disabled={vm.kernelBusy}
                  onClick={vm.startKernel}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-[12.5px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>启动</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={vm.kernelBusy}
                    onClick={vm.restartKernel}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium hover:bg-black/[0.03] disabled:opacity-50"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>重启</span>
                  </button>
                  <button
                    type="button"
                    disabled={vm.kernelBusy}
                    onClick={vm.stopKernel}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium text-red-600 hover:bg-red-500/10 disabled:opacity-50"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    <Square className="h-3 w-3" />
                    <span>停止</span>
                  </button>
                </>
              )}
            </div>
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
                value={draft.mihomoPath ?? ''}
                onChange={(e) =>
                  vm.updateField(
                    'mihomoPath',
                    e.target.value ? e.target.value : null,
                  )
                }
                placeholder={
                  kernel.binaryPath ??
                  '例如：/opt/homebrew/bin/mihomo 或 C:\\mihomo\\mihomo.exe'
                }
                className="font-mono-tabular min-w-0 flex-1 rounded-lg border px-3 py-1.5 text-[12.5px] focus:border-blue-500 focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                disabled={vm.probing}
                onClick={vm.probeBinary}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium hover:bg-black/[0.03] disabled:opacity-50"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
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
        </section>

        {/* 2. 网络与出站规则（适配 antify 与多 VPN 共存场景） */}
        <section
          className="space-y-3.5 rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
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
              value={draft.outboundInterface ?? ''}
              onChange={(e) =>
                vm.updateField(
                  'outboundInterface',
                  e.target.value ? e.target.value : null,
                )
              }
              className="font-mono-tabular w-full rounded-lg border px-3 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">默认（跟随系统路由，不强制绑定网卡）</option>
              {vm.networkInterfaces.map((iface) => (
                <option key={iface.name} value={iface.name}>
                  {iface.name} ({iface.ip})
                  {iface.isVirtual ? ' [虚拟网卡]' : ' [物理网卡]'}
                </option>
              ))}
              {draft.outboundInterface &&
                !vm.networkInterfaces.some(
                  (i) => i.name === draft.outboundInterface,
                ) && (
                  <option value={draft.outboundInterface}>
                    {draft.outboundInterface}（当前未检测到）
                  </option>
                )}
            </select>
            <p
              className="mt-1.5 text-[12px]"
              style={{ color: 'var(--text-muted)' }}
            >
              若本机同时开启了其他全局 VPN，可选择物理网卡（如 Mac Wi-Fi 的{' '}
              <code className="font-mono-tabular">en0</code>
              ）让节点直连宽带出站，避免套娃断流。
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
                ），仅转发 TCP 流量，配合 antify 等场景更干净
              </div>
            </div>
            <Switch
              checked={draft.enableUdp}
              onChange={(v) => vm.updateField('enableUdp', v)}
              ariaLabel="开启 UDP 流量转发"
            />
          </div>
        </section>

        {/* 3. 测速与自动选最快参数 */}
        <section
          className="space-y-3 rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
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
              value={draft.speedTestUrl}
              onChange={(e) => vm.updateField('speedTestUrl', e.target.value)}
              className="font-mono-tabular w-full rounded-lg border px-3 py-1.5 text-[12.5px] focus:border-blue-500 focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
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
                value={draft.speedTestTimeoutMs}
                onChange={(e) =>
                  vm.updateField('speedTestTimeoutMs', Number(e.target.value))
                }
                className="font-mono-tabular w-full rounded-lg border px-3 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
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
                value={draft.autoTestIntervalSec}
                onChange={(e) =>
                  vm.updateField('autoTestIntervalSec', Number(e.target.value))
                }
                className="font-mono-tabular w-full rounded-lg border px-3 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>
        </section>

        {/* 3. 常规与外观 */}
        <section
          className="space-y-3.5 rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <h3
            className="text-[14.5px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            常规与外观
          </h3>

          <div className="flex items-center justify-between gap-3">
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
              checked={draft.autoStartKernel}
              onChange={(v) => vm.updateField('autoStartKernel', v)}
              ariaLabel="启动应用时自动拉起内核"
            />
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
                点击关闭窗口时
              </div>
              <div
                className="text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                选择托盘常驻或直接退出并停止所有代理端口
              </div>
            </div>
            <select
              value={draft.closeBehavior}
              onChange={(e) =>
                vm.updateField('closeBehavior', e.target.value as CloseBehavior)
              }
              className="rounded-lg border px-2.5 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="minimizeToTray">最小化到系统托盘</option>
              <option value="quit">直接退出并停止内核</option>
            </select>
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
                界面主题
              </div>
            </div>
            <div
              className="flex rounded-lg p-0.5"
              style={{ backgroundColor: 'var(--bg-canvas)' }}
            >
              {(
                [
                  { id: 'light', label: '浅色' },
                  { id: 'dark', label: '深色' },
                  { id: 'system', label: '跟随系统' },
                ] as Array<{ id: ThemeMode; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => vm.updateField('theme', item.id)}
                  className="cursor-pointer rounded-md px-3 py-1 text-[12.5px] font-medium transition-colors"
                  style={{
                    backgroundColor:
                      draft.theme === item.id
                        ? 'var(--bg-surface)'
                        : 'transparent',
                    color:
                      draft.theme === item.id
                        ? 'var(--text-primary)'
                        : 'var(--text-muted)',
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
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
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>打开目录</span>
            </button>
          </div>
        </section>

        {/* 4. 零系统侵入原则声明 */}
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
            <strong>不修改系统设置：</strong>
            内核配置已显式锁死{' '}
            <code className="font-mono-tabular">tun.enable: false</code> 与{' '}
            <code className="font-mono-tabular">MATCH,REJECT</code>
            ，绝不改动系统全局代理，也不安装虚拟网卡；退出软件后内核自动终止，电脑立即恢复原样。
          </div>
        </section>
      </div>
    </div>
  );
};
