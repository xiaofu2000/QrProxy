import { useCallback, useEffect, useState } from 'react';
import type {
  AppSettings,
  AppSnapshot,
  KernelStatus,
  NetworkInterfaceInfo,
  ToastItem,
} from '../models/types';
import { extractErrorMessage, tauriBridge } from '../services/tauriBridge';

interface UseSettingsViewModelParams {
  settings: AppSettings;
  kernel: KernelStatus;
  dataDir: string;
  setKernel: (status: KernelStatus) => void;
  applySnapshot: (snapshot: AppSnapshot) => void;
  pushToast: (kind: ToastItem['kind'], message: string) => void;
}

/**
 * 设置视图 ViewModel：负责常规配置修改、mihomo 内核路径检测与启停控制
 */
export function useSettingsViewModel({
  settings,
  kernel,
  dataDir,
  setKernel,
  applySnapshot,
  pushToast,
}: UseSettingsViewModelParams) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [kernelBusy, setKernelBusy] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeMessage, setProbeMessage] = useState<string | null>(null);
  const [networkInterfaces, setNetworkInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [loadingInterfaces, setLoadingInterfaces] = useState(false);

  const refreshInterfaces = useCallback(async () => {
    setLoadingInterfaces(true);
    try {
      const list = await tauriBridge.listNetworkInterfaces();
      setNetworkInterfaces(list);
    } catch {
      // 忽略预览环境异常
    } finally {
      setLoadingInterfaces(false);
    }
  }, []);

  useEffect(() => {
    void refreshInterfaces();
  }, [refreshInterfaces]);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const isDirty =
    draft.mihomoPath !== settings.mihomoPath ||
    draft.outboundInterface !== settings.outboundInterface ||
    draft.enableUdp !== settings.enableUdp ||
    draft.speedTestUrl !== settings.speedTestUrl ||
    draft.speedTestTimeoutMs !== settings.speedTestTimeoutMs ||
    draft.autoTestIntervalSec !== settings.autoTestIntervalSec ||
    draft.autoStartKernel !== settings.autoStartKernel ||
    draft.closeBehavior !== settings.closeBehavior ||
    draft.theme !== settings.theme;

  const updateField = useCallback(
    <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setDraft((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const saveSettings = useCallback(async () => {
    const cleaned: AppSettings = {
      ...draft,
      mihomoPath: draft.mihomoPath?.trim() ? draft.mihomoPath.trim() : null,
      outboundInterface: draft.outboundInterface?.trim()
        ? draft.outboundInterface.trim()
        : null,
      enableUdp: Boolean(draft.enableUdp),
      speedTestUrl:
        draft.speedTestUrl.trim() || 'https://www.gstatic.com/generate_204',
      speedTestTimeoutMs: Math.max(1000, Math.min(30000, Number(draft.speedTestTimeoutMs) || 5000)),
      autoTestIntervalSec: Math.max(30, Math.min(3600, Number(draft.autoTestIntervalSec) || 300)),
    };

    setSaving(true);
    try {
      const snapshot = await tauriBridge.updateSettings(cleaned);
      applySnapshot(snapshot);
      pushToast('success', '设置已保存');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }, [draft, applySnapshot, pushToast]);

  const probeBinary = useCallback(async () => {
    setProbing(true);
    setProbeMessage(null);
    try {
      const [path, version] = await tauriBridge.probeMihomoBinary(
        draft.mihomoPath?.trim() || null,
      );
      setProbeMessage(`检测通过：${version}（${path}）`);
      pushToast('success', '已检测到可用的 mihomo 内核');
    } catch (err) {
      const msg = extractErrorMessage(err);
      setProbeMessage(`检测失败：${msg}`);
      pushToast('error', msg);
    } finally {
      setProbing(false);
    }
  }, [draft.mihomoPath, pushToast]);

  const startKernel = useCallback(async () => {
    setKernelBusy(true);
    try {
      const st = await tauriBridge.startKernel();
      setKernel(st);
      pushToast('success', 'mihomo 内核已启动');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setKernelBusy(false);
    }
  }, [pushToast, setKernel]);

  const stopKernel = useCallback(async () => {
    setKernelBusy(true);
    try {
      const st = await tauriBridge.stopKernel();
      setKernel(st);
      pushToast('info', 'mihomo 内核已停止，全部端口已释放');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setKernelBusy(false);
    }
  }, [pushToast, setKernel]);

  const restartKernel = useCallback(async () => {
    setKernelBusy(true);
    try {
      const st = await tauriBridge.restartKernel();
      setKernel(st);
      pushToast('success', 'mihomo 内核已重启');
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setKernelBusy(false);
    }
  }, [pushToast, setKernel]);

  const openDataDir = useCallback(async () => {
    try {
      await tauriBridge.openDataDir();
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    }
  }, [pushToast]);

  return {
    draft,
    kernel,
    dataDir,
    isDirty,
    saving,
    kernelBusy,
    probing,
    probeMessage,
    networkInterfaces,
    loadingInterfaces,
    refreshInterfaces,
    updateField,
    saveSettings,
    probeBinary,
    startKernel,
    stopKernel,
    restartKernel,
    openDataDir,
  };
}
