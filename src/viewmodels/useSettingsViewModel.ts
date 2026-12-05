import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applySettingsPatch,
  formatSettingsTextField,
  parseSettingsTextField,
  rollbackFailedSettings,
  settingsEqual,
  type SettingsTextField,
} from '../models/settingsForm';
import type {
  AppSettings,
  AppSnapshot,
  KernelStatus,
  NetworkInterfaceInfo,
  PushToast,
} from '../models/types';
import { extractErrorMessage, tauriBridge } from '../services/tauriBridge';

interface UseSettingsViewModelParams {
  settings: AppSettings;
  kernel: KernelStatus;
  dataDir: string;
  applySnapshot: (snapshot: AppSnapshot) => void;
  pushToast: PushToast;
}

/** 页头右侧的保存状态 */
export type SettingsSaveStatus =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'error'; message: string };

/** 「已保存」提示停留时长 */
const SAVED_HINT_MS = 1500;

/**
 * 设置视图 ViewModel：设置项改动即时保存（开关/下拉/分段立即保存，文本/数字输入失焦或回车保存），
 * 以及 mihomo 内核路径检测（内核启停已上移到 useAppViewModel，由顶栏控制）。
 *
 * 并发约定：保存请求串行发送，每次发送时取「最新已知设置」整份提交，
 * 因此连续快速改动会合并、且后发的一定覆盖先发的，不会互相丢失。
 */
export function useSettingsViewModel({
  settings,
  kernel,
  dataDir,
  applySnapshot,
  pushToast,
}: UseSettingsViewModelParams) {
  /** 页面展示用的设置（含尚未保存完成的乐观改动） */
  const [current, setCurrent] = useState<AppSettings>(settings);
  /** 正在编辑、尚未提交的文本输入内容 */
  const [editing, setEditing] = useState<Partial<Record<SettingsTextField, string>>>({});
  const [saveStatus, setSaveStatus] = useState<SettingsSaveStatus>({ kind: 'idle' });
  const [probing, setProbing] = useState(false);
  const [probeMessage, setProbeMessage] = useState<string | null>(null);
  const [networkInterfaces, setNetworkInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [loadingInterfaces, setLoadingInterfaces] = useState(false);

  /** 最新已知设置（同步可读，避免闭包拿到旧值） */
  const latestRef = useRef<AppSettings>(settings);
  /** 后端最近一次确认保存成功的设置 */
  const confirmedRef = useRef<AppSettings>(settings);
  /** 排队中 + 进行中的保存请求数 */
  const pendingRef = useRef(0);
  /** 本轮连续保存中是否出现过失败 */
  const batchErrorRef = useRef<string | null>(null);
  /** 串行保存队列 */
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const savedTimerRef = useRef<number | null>(null);

  // 没有保存在途时，以外部快照为准（初始化加载、其他模块刷新快照等）
  useEffect(() => {
    if (pendingRef.current > 0) return;
    latestRef.current = settings;
    confirmedRef.current = settings;
    setCurrent(settings);
  }, [settings]);

  useEffect(
    () => () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    },
    [],
  );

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

  /** 把一次保存排进串行队列；真正发送时取最新已知设置 */
  const enqueueSave = useCallback(() => {
    if (pendingRef.current === 0) batchErrorRef.current = null;
    pendingRef.current += 1;
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    setSaveStatus({ kind: 'saving' });

    chainRef.current = chainRef.current.then(async () => {
      const payload = latestRef.current;
      try {
        // 前面的请求已把这些改动一并保存时，无需重复发送
        if (!settingsEqual(payload, confirmedRef.current)) {
          const snapshot = await tauriBridge.updateSettings(payload);
          confirmedRef.current = snapshot.config.settings;
          applySnapshot(snapshot);
        }
      } catch (err) {
        const message = extractErrorMessage(err);
        batchErrorRef.current = message;
        const rolled = rollbackFailedSettings(
          latestRef.current,
          payload,
          confirmedRef.current,
        );
        latestRef.current = rolled;
        setCurrent(rolled);
        pushToast('error', `保存设置失败：${message}`);
      } finally {
        pendingRef.current -= 1;
        if (pendingRef.current === 0) {
          const batchError = batchErrorRef.current;
          if (batchError !== null) {
            setSaveStatus({ kind: 'error', message: batchError });
          } else {
            setSaveStatus({ kind: 'saved' });
            savedTimerRef.current = window.setTimeout(() => {
              savedTimerRef.current = null;
              setSaveStatus({ kind: 'idle' });
            }, SAVED_HINT_MS);
          }
        }
      }
    });
  }, [applySnapshot, pushToast]);

  /** 叠加改动到最新已知设置；清洗后与当前一致则不保存 */
  const commitPatch = useCallback(
    (patch: Partial<AppSettings>) => {
      const next = applySettingsPatch(latestRef.current, patch);
      if (settingsEqual(next, latestRef.current)) return;
      latestRef.current = next;
      setCurrent(next);
      enqueueSave();
    },
    [enqueueSave],
  );

  /** 开关、下拉、分段类设置：改动后立即保存 */
  const updateField = useCallback(
    <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      commitPatch({ [key]: value } as Partial<AppSettings>);
    },
    [commitPatch],
  );

  /** 文本/数字输入框当前显示的内容 */
  const textValue = useCallback(
    (field: SettingsTextField) => editing[field] ?? formatSettingsTextField(current, field),
    [editing, current],
  );

  /** 文本/数字输入：仅本地编辑 */
  const editText = useCallback((field: SettingsTextField, raw: string) => {
    setEditing((prev) => ({ ...prev, [field]: raw }));
  }, []);

  /** 文本/数字输入：失焦或回车时提交（值没变不保存） */
  const commitText = useCallback(
    (field: SettingsTextField) => {
      const raw = editing[field];
      if (raw === undefined) return;
      setEditing((prev) => {
        const rest = { ...prev };
        delete rest[field];
        return rest;
      });
      commitPatch(parseSettingsTextField(field, raw));
    },
    [editing, commitPatch],
  );

  const probeBinary = useCallback(async () => {
    setProbing(true);
    setProbeMessage(null);
    try {
      const [path, version] = await tauriBridge.probeMihomoBinary(
        (editing.mihomoPath ?? latestRef.current.mihomoPath ?? '').trim() || null,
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
  }, [editing.mihomoPath, pushToast]);

  const openDataDir = useCallback(async () => {
    try {
      await tauriBridge.openDataDir();
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    }
  }, [pushToast]);

  return {
    settings: current,
    kernel,
    dataDir,
    saveStatus,
    probing,
    probeMessage,
    networkInterfaces,
    loadingInterfaces,
    refreshInterfaces,
    updateField,
    textValue,
    editText,
    commitText,
    probeBinary,
    openDataDir,
  };
}
