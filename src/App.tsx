import React from 'react';
import { HeaderBar } from './components/HeaderBar';
import { ImportDialog } from './components/ImportDialog';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ToastContainer';
import { useAppViewModel } from './viewmodels/useAppViewModel';
import { useDocumentTheme } from './viewmodels/useDocumentTheme';
import { useImportViewModel } from './viewmodels/useImportViewModel';
import { useLogsViewModel } from './viewmodels/useLogsViewModel';
import { useNodesViewModel } from './viewmodels/useNodesViewModel';
import { usePortsViewModel } from './viewmodels/usePortsViewModel';
import { useSettingsViewModel } from './viewmodels/useSettingsViewModel';
import { useSubscriptionsViewModel } from './viewmodels/useSubscriptionsViewModel';
import { LogsView } from './views/LogsView';
import { NodesView } from './views/NodesView';
import { PortsView } from './views/PortsView';
import { SettingsView } from './views/SettingsView';

/**
 * qrProxy 根视图：仅负责装配各模块 ViewModel 与对应 View，不包含业务逻辑。
 * 导航为 4 项（端口 / 节点 / 日志 / 设置）：订阅来源并入「节点」页；
 * 内核启停在顶栏；「导入节点」弹窗全局唯一，由各页面通过 openImport 调起。
 */
export const App: React.FC = () => {
  const appVm = useAppViewModel();

  const portsVm = usePortsViewModel({
    config: appVm.config,
    kernel: appVm.kernel,
    kernelBusy: appVm.kernelBusy,
    startKernel: appVm.startKernel,
    portStats: appVm.portStats,
    pendingBindNode: appVm.pendingBindNode,
    clearPendingBindNode: appVm.clearPendingBindNode,
    applySnapshot: appVm.applySnapshot,
    openImport: appVm.openImport,
    pushToast: appVm.pushToast,
  });

  const nodesVm = useNodesViewModel({
    config: appVm.config,
    kernel: appVm.kernel,
    updateNodesInConfig: appVm.updateNodesInConfig,
    updateSingleNodeInConfig: appVm.updateSingleNodeInConfig,
    requestBindPortForNode: appVm.requestBindPortForNode,
    applySnapshot: appVm.applySnapshot,
    openImport: appVm.openImport,
    pushToast: appVm.pushToast,
  });

  const subscriptionsVm = useSubscriptionsViewModel({
    config: appVm.config,
    applySnapshot: appVm.applySnapshot,
    pushToast: appVm.pushToast,
  });

  const importVm = useImportViewModel({
    open: appVm.importOpen,
    onClose: appVm.closeImport,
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
    applySnapshot: appVm.applySnapshot,
    pushToast: appVm.pushToast,
  });

  // 主题跟随设置页的本地值：切换立即生效，不等保存请求返回（保存失败会随设置一起回滚）
  useDocumentTheme(settingsVm.settings.theme);

  const enabledPortsCount = appVm.config.ports.filter((p) => p.enabled).length;

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      <HeaderBar
        kernel={appVm.kernel}
        kernelBusy={appVm.kernelBusy}
        onStartKernel={appVm.startKernel}
        onStopKernel={appVm.stopKernel}
        onRestartKernel={appVm.restartKernel}
        onViewLogs={() => appVm.setActiveTab('logs')}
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
              onGoToNodes={() => appVm.setActiveTab('nodes')}
            />
          )}
          {appVm.activeTab === 'nodes' && (
            <NodesView
              vm={nodesVm}
              subsVm={subscriptionsVm}
              onGoToPorts={() => appVm.setActiveTab('ports')}
            />
          )}
          {appVm.activeTab === 'logs' && <LogsView vm={logsVm} />}
          {appVm.activeTab === 'settings' && <SettingsView vm={settingsVm} />}
        </main>
      </div>

      <ImportDialog vm={importVm} />

      <ToastContainer toasts={appVm.toasts} onDismiss={appVm.dismissToast} />
    </div>
  );
};

export default App;
