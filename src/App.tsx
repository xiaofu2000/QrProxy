import React from 'react';
import { HeaderBar } from './components/HeaderBar';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ToastContainer';
import { useAppViewModel } from './viewmodels/useAppViewModel';
import { useLogsViewModel } from './viewmodels/useLogsViewModel';
import { useNodesViewModel } from './viewmodels/useNodesViewModel';
import { usePortsViewModel } from './viewmodels/usePortsViewModel';
import { useSettingsViewModel } from './viewmodels/useSettingsViewModel';
import { useSubscriptionsViewModel } from './viewmodels/useSubscriptionsViewModel';
import { LogsView } from './views/LogsView';
import { NodesView } from './views/NodesView';
import { PortsView } from './views/PortsView';
import { SettingsView } from './views/SettingsView';
import { SubscriptionsView } from './views/SubscriptionsView';

/**
 * qrProxy 根视图：仅负责装配各模块 ViewModel 与对应 View，不包含业务逻辑
 */
export const App: React.FC = () => {
  const appVm = useAppViewModel();

  const portsVm = usePortsViewModel({
    config: appVm.config,
    kernel: appVm.kernel,
    portStats: appVm.portStats,
    pendingBindNode: appVm.pendingBindNode,
    clearPendingBindNode: appVm.clearPendingBindNode,
    applySnapshot: appVm.applySnapshot,
    updateSingleNodeInConfig: appVm.updateSingleNodeInConfig,
    pushToast: appVm.pushToast,
  });

  const nodesVm = useNodesViewModel({
    config: appVm.config,
    kernel: appVm.kernel,
    updateNodesInConfig: appVm.updateNodesInConfig,
    updateSingleNodeInConfig: appVm.updateSingleNodeInConfig,
    requestBindPortForNode: appVm.requestBindPortForNode,
    pushToast: appVm.pushToast,
  });

  const subscriptionsVm = useSubscriptionsViewModel({
    config: appVm.config,
    applySnapshot: appVm.applySnapshot,
    pushToast: appVm.pushToast,
  });

  const logsVm = useLogsViewModel({
    logs: appVm.logs,
    clearLogsLocally: appVm.clearLogsLocally,
    pushToast: appVm.pushToast,
  });

  const settingsVm = useSettingsViewModel({
    settings: appVm.config.settings,
    kernel: appVm.kernel,
    dataDir: appVm.dataDir,
    setKernel: appVm.setKernel,
    applySnapshot: appVm.applySnapshot,
    pushToast: appVm.pushToast,
  });

  const enabledPortsCount = appVm.config.ports.filter((p) => p.enabled).length;

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      <HeaderBar
        kernel={appVm.kernel}
        onStatusClick={() => appVm.setActiveTab('settings')}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          activeTab={appVm.activeTab}
          onSelectTab={appVm.setActiveTab}
          enabledPortsCount={enabledPortsCount}
          totalNodesCount={appVm.config.nodes.length}
          subscriptionSummary={subscriptionsVm.sidebarSummary}
        />

        <main
          className="min-w-0 flex-1 overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)' }}
        >
          {appVm.activeTab === 'ports' && (
            <PortsView
              vm={portsVm}
              onGoToSubscriptions={() => appVm.setActiveTab('subscriptions')}
            />
          )}
          {appVm.activeTab === 'nodes' && (
            <NodesView
              vm={nodesVm}
              onGoToSubscriptions={() => appVm.setActiveTab('subscriptions')}
            />
          )}
          {appVm.activeTab === 'subscriptions' && (
            <SubscriptionsView vm={subscriptionsVm} />
          )}
          {appVm.activeTab === 'logs' && <LogsView vm={logsVm} />}
          {appVm.activeTab === 'settings' && <SettingsView vm={settingsVm} />}
        </main>
      </div>

      <ToastContainer toasts={appVm.toasts} onDismiss={appVm.dismissToast} />
    </div>
  );
};

export default App;
