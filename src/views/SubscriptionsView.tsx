import React from 'react';
import {
  AlertCircle,
  Copy,
  FileCode2,
  Loader2,
  Plus,
  RefreshCw,
  Rss,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatBytes,
  formatExpireDate,
  formatUpdatedTime,
} from '../models/formatters';
import type { useSubscriptionsViewModel } from '../viewmodels/useSubscriptionsViewModel';

interface SubscriptionsViewProps {
  vm: ReturnType<typeof useSubscriptionsViewModel>;
}

/**
 * 订阅管理视图：支持粘贴机场订阅链接拉取、刷新剩余流量与到期时间，以及手动导入 YAML/分享链接
 */
export const SubscriptionsView: React.FC<SubscriptionsViewProps> = ({ vm }) => {
  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void vm.submitSubscription();
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 顶部标题栏 */}
      <div className="flex shrink-0 items-center justify-between px-6 pt-5 pb-4">
        <h2
          className="text-[18px] font-semibold tracking-tight"
          style={{ color: 'var(--text-primary)' }}
        >
          订阅管理
        </h2>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => vm.setManualModalOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/[0.03]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>手动粘贴节点</span>
          </button>

          {vm.subscriptions.some((s) => Boolean(s.url)) && (
            <button
              type="button"
              onClick={vm.refreshAll}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/[0.03]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>全部更新</span>
            </button>
          )}
        </div>
      </div>

      {/* 主滚动区 */}
      <div className="flex-1 space-y-4 overflow-y-auto px-6 pb-6">
        {/* 添加订阅输入卡片 */}
        <form
          onSubmit={handleAddSubmit}
          className="rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div
            className="mb-2.5 text-[13.5px] font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            导入机场订阅链接
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="url"
              value={vm.urlInput}
              onChange={(e) => vm.setUrlInput(e.target.value)}
              placeholder="粘贴 Clash / mihomo / Base64 订阅链接（https://...）"
              className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-[13.5px] focus:border-blue-500 focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <input
              type="text"
              value={vm.nameInput}
              onChange={(e) => vm.setNameInput(e.target.value)}
              placeholder="名称（可选）"
              className="w-full rounded-lg border px-3 py-2 text-[13.5px] focus:border-blue-500 focus:outline-none sm:w-[150px]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="submit"
              disabled={vm.adding}
              className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-[13.5px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {vm.adding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>{vm.adding ? '拉取中...' : '拉取订阅'}</span>
            </button>
          </div>
          <p
            className="mt-2 text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            支持 Clash/mihomo YAML 与通用 Base64 订阅（SS / VMess / VLESS / Trojan / Hysteria2 / WireGuard / TUIC），自动解析剩余流量与到期时间。
          </p>
        </form>

        {/* 已导入订阅列表 */}
        {vm.subscriptions.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <Rss
              className="mb-2.5 h-8 w-8 opacity-40"
              style={{ color: 'var(--text-muted)' }}
            />
            <div
              className="text-[14.5px] font-medium"
              style={{ color: 'var(--text-primary)' }}
            >
              还没有订阅源
            </div>
            <p
              className="mt-1 text-[12.5px]"
              style={{ color: 'var(--text-muted)' }}
            >
              在上方粘贴机场订阅链接，或点击右上角“手动粘贴节点”导入自建节点。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {vm.subscriptions.map((sub) => {
              const refreshing = Boolean(vm.refreshingIds[sub.id]);
              const deleting = Boolean(vm.deletingIds[sub.id]);
              const used = sub.traffic
                ? sub.traffic.upload + sub.traffic.download
                : 0;
              const total = sub.traffic?.total ?? 0;
              const remaining = Math.max(0, total - used);
              const usedPct =
                total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;

              return (
                <div
                  key={sub.id}
                  className="rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3
                          className="truncate text-[15px] font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {sub.name}
                        </h3>
                        <span
                          className="tabular-nums rounded-full px-2 py-0.5 text-[11.5px] font-medium"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {sub.nodeCount} 个节点
                        </span>
                      </div>
                      <div
                        className="mt-1 truncate text-[12px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {sub.url || '手动导入节点组'} · 更新于{' '}
                        {formatUpdatedTime(sub.updatedAt)}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {sub.url && (
                        <>
                          <button
                            type="button"
                            disabled={refreshing}
                            onClick={() => vm.refreshOne(sub)}
                            title="刷新订阅节点与流量"
                            aria-label={`刷新订阅 ${sub.name}`}
                            className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/[0.06] disabled:opacity-50"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <RefreshCw
                              className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => vm.copySubscriptionUrl(sub.url)}
                            title="复制订阅链接"
                            aria-label={`复制订阅 ${sub.name} 链接`}
                            className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/[0.06]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => vm.removeSubscription(sub)}
                        title="删除此订阅及所属节点"
                        aria-label={`删除订阅 ${sub.name}`}
                        className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* 流量进度与到期信息 */}
                  {sub.traffic && total > 0 && (
                    <div className="mt-3.5">
                      <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
                        <span
                          className="tabular-nums font-medium"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          剩余 {formatBytes(remaining)}
                          <span
                            className="ml-2 font-normal"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            （已用 {formatBytes(used)} / 总计 {formatBytes(total)}）
                          </span>
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {formatExpireDate(sub.traffic.expire)}
                        </span>
                      </div>
                      <div
                        className="h-2 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--bg-canvas)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${usedPct}%`,
                            backgroundColor:
                              usedPct > 90
                                ? '#dc2626'
                                : usedPct > 75
                                  ? '#d97706'
                                  : 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {sub.lastError && (
                    <div
                      className="mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-[12px]"
                      style={{
                        backgroundColor: 'var(--danger-bg)',
                        color: 'var(--danger-text)',
                      }}
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{sub.lastError}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 手动粘贴节点/YAML 弹窗 */}
      {vm.manualModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !vm.importingManual) {
              vm.setManualModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="手动导入节点"
            className="w-full max-w-[540px] overflow-hidden rounded-2xl border shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <h3
                className="text-[15.5px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                手动粘贴节点或 Clash YAML
              </h3>
              <button
                type="button"
                onClick={() => vm.setManualModalOpen(false)}
                aria-label="关闭"
                className="cursor-pointer rounded-lg p-1.5 hover:bg-black/5"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-5">
              <input
                type="text"
                value={vm.manualName}
                onChange={(e) => vm.setManualName(e.target.value)}
                placeholder="分组名称（可选，默认“手动导入节点”）"
                className="w-full rounded-lg border px-3 py-2 text-[13.5px] focus:border-blue-500 focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <textarea
                rows={8}
                value={vm.manualContent}
                onChange={(e) => vm.setManualContent(e.target.value)}
                placeholder={
                  '支持粘贴以下任一格式：\n1. Clash / mihomo YAML（包含 proxies: 段落）\n2. 多行分享链接（ss:// / vmess:// / vless:// / trojan:// / hy2://）\n3. Base64 编码的订阅内容'
                }
                className="font-mono-tabular w-full rounded-lg border p-3 text-[12.5px] focus:border-blue-500 focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={vm.importingManual}
                  onClick={() => vm.setManualModalOpen(false)}
                  className="cursor-pointer rounded-lg border px-4 py-1.5 text-[13px] font-medium hover:bg-black/5"
                  style={{
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={vm.importingManual}
                  onClick={vm.submitManualImport}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-[13px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {vm.importingManual && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>解析并导入</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
