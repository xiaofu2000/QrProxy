import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getEffectiveHops, suggestNextPort } from '../models/formatters';
import {
  buildPickerMeta,
  describeHopChoice,
  getHopRole,
  insertEditorHop,
  removeEditorHop,
  replaceEditorHop,
  type PickerMeta,
} from '../models/portChain';
import {
  buildUpsertInput,
  createDraftFromMapping,
  createNewDraft,
  getDraftProblems,
  mappingToUpsertInput,
  parsePortText,
  type PortEditorDraft,
} from '../models/portForm';
import {
  buildCopyFormats,
  buildPortRows,
  getDefaultCopyText,
  summarizePorts,
  type CopyFormatOption,
  type PortRowModel,
} from '../models/portRows';
import type {
  AppConfig,
  AppSnapshot,
  ChainHop,
  KernelStatus,
  PortCheckResult,
  PortMapping,
  PortRuntimeStats,
  PushToast,
} from '../models/types';
import {
  copyToClipboard,
  extractErrorMessage,
  tauriBridge,
} from '../services/tauriBridge';

/** 端口行视图模型：静态展示信息 + 切换中、测速中、已复制等瞬时状态 */
export interface PortRowViewModel extends PortRowModel {
  isBusy: boolean;
  isTestingDelay: boolean;
  isCopied: boolean;
  isDeleting: boolean;
  /** 主复制按钮复制的默认地址 */
  defaultCopyText: string;
  /** 复制格式菜单 */
  copyFormats: CopyFormatOption[];
}

/** 统一节点选择器的打开目标 */
export type PickerTarget =
  | { source: 'row'; portId: string; hopIndex: number }
  | { source: 'editor'; action: 'replace' | 'insert'; index: number };

/** 正在打开的节点选择器：目标 + 标题、限制等上下文 */
export interface PickerState extends PickerMeta {
  target: PickerTarget;
}

interface UsePortsViewModelParams {
  config: AppConfig;
  kernel: KernelStatus;
  /** 内核启动/停止请求进行中（端口页「内核未运行」横幅用） */
  kernelBusy: boolean;
  /** 启动内核（端口页横幅上的按钮） */
  startKernel: () => void;
  /** 打开全局「导入节点」弹窗（节点选择器底部入口用） */
  openImport: () => void;
  portStats: PortRuntimeStats[];
  pendingBindNode: string | null;
  clearPendingBindNode: () => void;
  applySnapshot: (snapshot: AppSnapshot) => void;
  /** 第三个参数可带操作按钮，如删除端口后的「撤销」 */
  pushToast: PushToast;
}

/**
 * 端口页 ViewModel：端口列表与启停、行内热切（统一节点选择器）、编辑抽屉草稿与校验、
 * 复制地址、删除与撤销
 */
export function usePortsViewModel({
  config,
  kernel,
  kernelBusy,
  startKernel,
  openImport,
  portStats,
  pendingBindNode,
  clearPendingBindNode,
  applySnapshot,
  pushToast,
}: UsePortsViewModelParams) {
  const kernelRunning = kernel.state === 'running';

  // 编辑抽屉：draft 为 null 表示关闭；editorSession 每次打开自增，用于重置抽屉内的界面状态
  const [draft, setDraft] = useState<PortEditorDraft | null>(null);
  const [editorSession, setEditorSession] = useState(0);
  const [savingPort, setSavingPort] = useState(false);
  const [portCheck, setPortCheck] = useState<PortCheckResult | null>(null);
  const [checkingPort, setCheckingPort] = useState(false);
  /** 端口占用检测的序号：只接受最新一次检测的返回，丢弃过期结果 */
  const portCheckSeqRef = useRef(0);
  /** 抽屉当前是否打开（供轻提示里的「撤销」这类延后触发的回调读取最新状态） */
  const draftOpenRef = useRef(false);

  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);

  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [testingIds, setTestingIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const setBusy = useCallback((portId: string, busy: boolean) => {
    setBusyIds((prev) => ({ ...prev, [portId]: busy }));
  }, []);

  const suggestedPort = useMemo(() => suggestNextPort(config.ports), [config.ports]);

  /** 打开编辑抽屉并重置端口检测结果 */
  const openDraft = useCallback((next: PortEditorDraft) => {
    portCheckSeqRef.current += 1;
    setCheckingPort(false);
    setDraft(next);
    setPortCheck(null);
    setPickerTarget(null);
    setEditorSession((n) => n + 1);
  }, []);

  // 响应从「节点」页发起的「用它建端口」：预填该节点
  useEffect(() => {
    if (!pendingBindNode) return;
    openDraft(createNewDraft(suggestNextPort(config.ports), pendingBindNode));
    clearPendingBindNode();
  }, [pendingBindNode, clearPendingBindNode, config.ports, openDraft]);

  const rows: PortRowViewModel[] = useMemo(() => {
    const base = buildPortRows(config.ports, config.nodes, portStats, kernelRunning);
    return base.map((row) => ({
      ...row,
      isBusy: Boolean(busyIds[row.mapping.id]),
      isTestingDelay: Boolean(testingIds[row.mapping.id]),
      isCopied: copiedId === row.mapping.id,
      isDeleting: deletingId === row.mapping.id,
      defaultCopyText: getDefaultCopyText(row.mapping),
      copyFormats: buildCopyFormats(row.mapping, kernel.lanIp),
    }));
  }, [
    config.ports,
    config.nodes,
    portStats,
    kernelRunning,
    kernel.lanIp,
    busyIds,
    testingIds,
    copiedId,
    deletingId,
  ]);

  const summary = useMemo(
    () => summarizePorts(config.ports, kernelRunning),
    [config.ports, kernelRunning],
  );

  // ───────────── 编辑抽屉 ─────────────

  const openCreateEditor = useCallback(() => {
    openDraft(createNewDraft(suggestedPort, null));
  }, [openDraft, suggestedPort]);

  const openEditEditor = useCallback(
    (mapping: PortMapping) => {
      openDraft(createDraftFromMapping(mapping));
    },
    [openDraft],
  );

  const closeEditor = useCallback(() => {
    if (savingPort) return;
    setDraft(null);
    setPortCheck(null);
    setPickerTarget((cur) => (cur?.source === 'editor' ? null : cur));
  }, [savingPort]);

  /** 修改草稿中的普通字段（端口、备注、访问控制） */
  const updateDraft = useCallback(
    (
      patch: Partial<
        Pick<
          PortEditorDraft,
          'portText' | 'name' | 'allowLan' | 'authEnabled' | 'username' | 'password'
        >
      >,
    ) => {
      setDraft((cur) => (cur ? { ...cur, ...patch } : cur));
    },
    [],
  );

  /** 移除草稿中的某一跳（只剩一跳时无效） */
  const removeDraftHop = useCallback((index: number) => {
    setDraft((cur) => (cur ? { ...cur, hops: removeEditorHop(cur.hops, index) } : cur));
  }, []);

  /** 检测本机端口占用（ignorePortId 为编辑中的端口自身） */
  const checkPortAvailability = useCallback(
    async (port: number, allowLan: boolean, ignorePortId?: string) => {
      const seq = (portCheckSeqRef.current += 1);
      const isLatest = () => seq === portCheckSeqRef.current;
      setCheckingPort(true);
      try {
        const res = await tauriBridge.checkPort(port, allowLan, ignorePortId);
        if (isLatest()) setPortCheck(res);
      } catch (err) {
        if (isLatest()) {
          setPortCheck({ port, available: false, reason: extractErrorMessage(err) });
        }
      } finally {
        if (isLatest()) setCheckingPort(false);
      }
    },
    [],
  );

  // 端口号或局域网开关变化时防抖检测端口占用
  const draftOpen = draft !== null;
  useEffect(() => {
    draftOpenRef.current = draftOpen;
  }, [draftOpen]);
  const draftPortText = draft?.portText ?? '';
  const draftAllowLan = draft?.allowLan ?? false;
  const draftId = draft?.id ?? undefined;
  useEffect(() => {
    if (!draftOpen) return;
    const port = parsePortText(draftPortText);
    if (port === null) return;
    const timer = window.setTimeout(() => {
      void checkPortAvailability(port, draftAllowLan, draftId);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [draftOpen, draftPortText, draftAllowLan, draftId, checkPortAvailability]);

  const draftProblems = useMemo(
    () => (draft ? getDraftProblems(draft, config.nodes, portCheck) : []),
    [draft, config.nodes, portCheck],
  );

  const saveDraft = useCallback(async () => {
    if (!draft || savingPort) return;
    if (getDraftProblems(draft, config.nodes, portCheck).length > 0) return;
    const input = buildUpsertInput(draft);
    setSavingPort(true);
    try {
      const snapshot = await tauriBridge.upsertPort(input);
      applySnapshot(snapshot);
      setDraft(null);
      setPortCheck(null);
      const running = snapshot.kernel.state === 'running';
      if (input.id) {
        pushToast(
          'success',
          `端口 ${input.port} 已更新${running && input.enabled ? '并生效' : ''}`,
        );
      } else {
        pushToast(
          'success',
          running
            ? `端口 ${input.port} 已创建并开始监听`
            : `端口 ${input.port} 已创建，启动内核后开始监听`,
        );
      }
    } catch (err) {
      pushToast('error', extractErrorMessage(err));
    } finally {
      setSavingPort(false);
    }
  }, [draft, savingPort, config.nodes, portCheck, applySnapshot, pushToast]);

  // ───────────── 统一节点选择器 ─────────────

  /** 行内点胶囊：打开某端口某一跳的选择器 */
  const openRowPicker = useCallback((portId: string, hopIndex: number) => {
    setPickerTarget({ source: 'row', portId, hopIndex });
  }, []);

  /** 抽屉内「更换」：替换某一跳 */
  const openEditorReplacePicker = useCallback((index: number) => {
    setPickerTarget({ source: 'editor', action: 'replace', index });
  }, []);

  /** 抽屉内「+」：在某个位置插入新跳（选中节点才真正插入） */
  const openEditorInsertPicker = useCallback((index: number) => {
    setPickerTarget({ source: 'editor', action: 'insert', index });
  }, []);

  const closePicker = useCallback(() => setPickerTarget(null), []);

  const picker: PickerState | null = useMemo(() => {
    if (!pickerTarget) return null;
    if (pickerTarget.source === 'row') {
      const mapping = config.ports.find((p) => p.id === pickerTarget.portId);
      if (!mapping) return null;
      const hops = getEffectiveHops(mapping);
      if (pickerTarget.hopIndex >= hops.length) return null;
      return {
        target: pickerTarget,
        ...buildPickerMeta(hops, pickerTarget.hopIndex, false, mapping.port),
      };
    }
    if (!draft) return null;
    const inserting = pickerTarget.action === 'insert';
    return {
      target: pickerTarget,
      ...buildPickerMeta(draft.hops, pickerTarget.index, inserting, null),
    };
  }, [pickerTarget, config.ports, draft]);

  /** 行内热切：固定节点走 switchPortHop，自动模式提交整条端口配置 */
  const applyRowPick = useCallback(
    async (portId: string, hopIndex: number, hop: ChainHop) => {
      const mapping = config.ports.find((p) => p.id === portId);
      if (!mapping) return;
      const hops = getEffectiveHops(mapping);
      const role = getHopRole(hopIndex, hops.length);
      setBusy(portId, true);
      try {
        let snapshot: AppSnapshot;
        if (hop.mode === 'fixed' && hop.nodeName) {
          snapshot = await tauriBridge.switchPortHop(portId, hopIndex, hop.nodeName);
        } else {
          const nextHops = hops.map((h, i) => (i === hopIndex ? hop : h));
          snapshot = await tauriBridge.upsertPort(mappingToUpsertInput(mapping, nextHops));
        }
        applySnapshot(snapshot);
        pushToast(
          'success',
          `端口 ${mapping.port} 的${role.short}已切到「${describeHopChoice(hop)}」`,
        );
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
      } finally {
        setBusy(portId, false);
      }
    },
    [config.ports, applySnapshot, pushToast, setBusy],
  );

  /** 选择器选中后的统一入口：行内立即生效；抽屉内只改草稿 */
  const applyPick = useCallback(
    (hop: ChainHop) => {
      const target = pickerTarget;
      if (!target) return;
      setPickerTarget(null);
      if (target.source === 'row') {
        // 这条链路还有别的跳也缺节点时，后端会因整条链路校验不过而拒绝单跳切换：
        // 改为打开编辑抽屉并带上这次选择，让用户一次补齐
        const row = rows.find((r) => r.mapping.id === target.portId);
        if (row && row.hops.some((h) => h.missing && h.hopIndex !== target.hopIndex)) {
          const base = createDraftFromMapping(row.mapping);
          openDraft({
            ...base,
            hops: replaceEditorHop(base.hops, target.hopIndex, hop),
          });
          pushToast(
            'info',
            `端口 ${row.mapping.port} 还有其他跳的节点已被移除，请在这里一并重选后保存`,
          );
          return;
        }
        void applyRowPick(target.portId, target.hopIndex, hop);
        return;
      }
      setDraft((cur) => {
        if (!cur) return cur;
        const hops =
          target.action === 'insert'
            ? insertEditorHop(cur.hops, target.index, hop)
            : replaceEditorHop(cur.hops, target.index, hop);
        return { ...cur, hops };
      });
    },
    [pickerTarget, applyRowPick, rows, openDraft, pushToast],
  );

  // ───────────── 端口行操作 ─────────────

  /** 启停端口；有节点已被移除时拦住启用 */
  const togglePort = useCallback(
    async (row: PortRowViewModel, enabled: boolean) => {
      const { mapping } = row;
      if (enabled && row.hasMissingNode) {
        pushToast('warn', `端口 ${mapping.port} 有节点已被移除，请先点红色标签重选`);
        return;
      }
      setBusy(mapping.id, true);
      try {
        const snapshot = await tauriBridge.togglePort(mapping.id, enabled);
        applySnapshot(snapshot);
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
      } finally {
        setBusy(mapping.id, false);
      }
    },
    [applySnapshot, pushToast, setBusy],
  );

  /**
   * 删除端口：立即删除，轻提示里可「撤销」（用原配置重新创建）。
   * 原配置已无法直接恢复时（节点已被移除、端口被别的程序占用等），改为打开编辑抽屉让用户处理后保存
   */
  const deletePort = useCallback(
    async (mapping: PortMapping) => {
      setDeletingId(mapping.id);
      try {
        const snapshot = await tauriBridge.deletePort(mapping.id);
        applySnapshot(snapshot);
        pushToast('info', `已删除端口 ${mapping.port}`, {
          label: '撤销',
          onClick: () => {
            void (async () => {
              try {
                const restored = await tauriBridge.upsertPort(
                  mappingToUpsertInput(mapping, undefined, false),
                );
                applySnapshot(restored);
                pushToast('success', `已恢复端口 ${mapping.port}`);
              } catch (err) {
                const reason = extractErrorMessage(err);
                if (draftOpenRef.current) {
                  pushToast('error', `恢复失败：${reason}`);
                  return;
                }
                openDraft({ ...createDraftFromMapping(mapping), id: null, enabled: true });
                pushToast(
                  'warn',
                  `端口 ${mapping.port} 没能直接恢复（${reason}），已打开编辑抽屉，处理后保存即可`,
                );
              }
            })();
          },
        });
      } catch (err) {
        pushToast('error', extractErrorMessage(err));
      } finally {
        setDeletingId(null);
      }
    },
    [applySnapshot, pushToast, openDraft],
  );

  /** 复制地址到剪贴板，并在按钮上短暂显示「已复制」 */
  const copyText = useCallback(
    async (mapping: PortMapping, text: string) => {
      try {
        await copyToClipboard(text);
        setCopiedId(mapping.id);
        pushToast('success', `已复制 ${text}`);
        window.setTimeout(() => {
          setCopiedId((cur) => (cur === mapping.id ? null : cur));
        }, 1800);
      } catch {
        pushToast('error', '复制失败，请手动复制端口地址');
      }
    },
    [pushToast],
  );

  /** 测试端口延迟（链式端口测整条链端到端延迟，单跳端口测出口节点） */
  const testRowDelay = useCallback(
    async (row: PortRowViewModel) => {
      if (row.delayUnavailable) return;
      setTestingIds((prev) => ({ ...prev, [row.mapping.id]: true }));
      try {
        const snapshot = await tauriBridge.testPortDelay(row.mapping.id);
        applySnapshot(snapshot);
      } catch (err) {
        pushToast('error', `测速失败：${extractErrorMessage(err)}`);
      } finally {
        setTestingIds((prev) => ({ ...prev, [row.mapping.id]: false }));
      }
    },
    [applySnapshot, pushToast],
  );

  return {
    rows,
    summary,
    nodes: config.nodes,
    subscriptions: config.subscriptions,
    kernelState: kernel.state,
    kernelErrorMessage: kernel.errorMessage,
    kernelBusy,
    startKernel,
    openImport,
    lanIp: kernel.lanIp,

    // 编辑抽屉
    draft,
    editorSession,
    draftProblems,
    savingPort,
    portCheck,
    checkingPort,
    openCreateEditor,
    openEditEditor,
    closeEditor,
    updateDraft,
    removeDraftHop,
    saveDraft,

    // 节点选择器
    picker,
    openRowPicker,
    openEditorReplacePicker,
    openEditorInsertPicker,
    closePicker,
    applyPick,

    // 端口行
    togglePort,
    deletePort,
    copyText,
    testRowDelay,
  };
}
