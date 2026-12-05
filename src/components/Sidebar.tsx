import React from 'react';
import { Cable, Globe, Rss, ScrollText, Settings } from 'lucide-react';
import type { SidebarSubscriptionSummary } from '../models/formatters';
import type { NavTab } from '../models/types';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  enabledPortsCount: number;
  totalNodesCount: number;
  subscriptionSummary: SidebarSubscriptionSummary;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'ports', label: '端口', icon: Cable },
  { id: 'nodes', label: '节点', icon: Globe },
  { id: 'subscriptions', label: '订阅', icon: Rss },
  { id: 'logs', label: '日志', icon: ScrollText },
  { id: 'settings', label: '设置', icon: Settings },
];

/**
 * 左侧主导航栏与底部订阅剩余流量/到期时间摘要卡片
 */
export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  enabledPortsCount,
  totalNodesCount,
  subscriptionSummary,
}) => {
  return (
    <aside
      className="flex w-[186px] shrink-0 flex-col justify-between border-r px-3 py-3.5 select-none"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <nav aria-label="主导航" className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const badge =
            item.id === 'ports' && enabledPortsCount > 0
              ? String(enabledPortsCount)
              : item.id === 'nodes' && totalNodesCount > 0
                ? String(totalNodesCount)
                : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className="group flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500"
              style={{
                backgroundColor: isActive ? 'var(--bg-active-nav)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: isActive ? 600 : 400,
              }}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className="h-4 w-4 shrink-0 opacity-80"
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </span>
              {badge && (
                <span
                  className="tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-medium"
                  style={{
                    color: 'var(--text-muted)',
                  }}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 左下角订阅剩余流量与到期时间 */}
      <button
        type="button"
        onClick={() => onSelectTab('subscriptions')}
        className="w-full cursor-pointer border-t pt-3.5 text-left transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
        style={{ borderColor: 'var(--border-subtle)' }}
        title="查看和管理订阅"
      >
        <div
          className="tabular-nums text-[13px] font-medium"
          style={{ color: 'var(--text-primary)' }}
        >
          {subscriptionSummary.remainingText}
        </div>
        {subscriptionSummary.hasTrafficInfo && (
          <div
            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--border-subtle)' }}
          >
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.max(4, Math.round((1 - subscriptionSummary.usedRatio) * 100))}%`,
                backgroundColor:
                  subscriptionSummary.usedRatio > 0.9
                    ? '#dc2626'
                    : subscriptionSummary.usedRatio > 0.75
                      ? '#d97706'
                      : 'var(--accent)',
              }}
            />
          </div>
        )}
        <div
          className="mt-1 text-[12px]"
          style={{ color: 'var(--text-muted)' }}
        >
          {subscriptionSummary.expireText}
        </div>
      </button>
    </aside>
  );
};
