import { useCallback, useEffect, useMemo, useState } from 'react';
import { detectImportContent } from '../models/importDetect';
import type { AppConfig, AppSnapshot, PushToast } from '../models/types';
import { extractErrorMessage, tauriBridge } from '../services/tauriBridge';

export interface UseImportViewModelParams {
  /** 弹窗是否打开（由 useAppViewModel.importOpen 驱动） */
  open: boolean;
  /** 关闭弹窗（导入成功后也应调用） */
  onClose: () => void;
  config: AppConfig;
  applySnapshot: (snapshot: AppSnapshot) => void;
  pushToast: PushToast;
}

/** 住宅 IP / 落地代理的协议 */
export type LandingProtocol = 'socks5' | 'http';

/**
 * 根据导入前后的来源列表，描述这次新增了什么（用于成功提示）
 */
function describeNewSource(before: AppConfig, after: AppConfig): string | null {
  const known = new Set(before.subscriptions.map((s) => s.id));
  const added = after.subscriptions.find((s) => !known.has(s.id));
  if (!added) return null;
  const count = after.nodes.filter((n) => n.subscriptionId === added.id).length;
  return `「${added.name}」${count} 个节点`;
}

/**
 * 全局「导入节点」弹窗 ViewModel：一个输入框，自动识别订阅链接 / 分享链接 /
 * Clash YAML / Base64 订阅内容 / 住宅 IP，并分发到对应的后端命令。
 */
export function useImportViewModel({
  open,
  onClose,
  config,
  applySnapshot,
  pushToast,
}: UseImportViewModelParams) {
  const [text, setTextState] = useState('');
  const [name, setName] = useState('');
  const [protocol, setProtocol] = useState<LandingProtocol>('socks5');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 每次打开都从空白开始
  useEffect(() => {
    if (!open) return;
    setTextState('');
    setName('');
    setProtocol('socks5');
    setError(null);
  }, [open]);

  const detection = useMemo(() => detectImportContent(text), [text]);

  /** 名称输入的标签：订阅链接为「订阅名称」，住宅 IP 为「节点名称」，其余可导入内容为「分组名称」 */
  const nameLabel =
    detection.kind === 'subscription'
      ? '订阅名称（可选）'
      : detection.kind === 'landing'
        ? '节点名称（可选）'
        : detection.kind === 'empty' || detection.kind === 'unknown'
          ? null
          : '分组名称（可选，默认“手动导入节点”）';
  const showProtocol = detection.kind === 'landing';

  const canSubmit =
    !busy && detection.kind !== 'empty' && detection.kind !== 'unknown';

  const submitLabel = busy
    ? '导入中…'
    : detection.kind === 'subscription'
      ? '拉取订阅'
      : '导入';

  const setText = useCallback((value: string) => {
    setTextState(value);
    setError(null);
  }, []);

  const close = useCallback(() => {
    if (busy) return;
    onClose();
  }, [busy, onClose]);

  const submit = useCallback(async () => {
    if (!canSubmit) return;
    const customName = name.trim() || null;
    setBusy(true);
    setError(null);
    try {
      let message: string;
      switch (detection.kind) {
        case 'subscription': {
          const snapshot = await tauriBridge.addSubscription(customName, detection.payload);
          applySnapshot(snapshot);
          const what = describeNewSource(config, snapshot.config);
          message = what ? `已添加订阅${what}` : '订阅已添加';
          break;
        }
        case 'landing': {
          const result = await tauriBridge.quickImportLandingNode(
            detection.payload,
            protocol,
            customName,
          );
          applySnapshot(result.snapshot);
          message = `已导入节点「${result.nodeName}」`;
          break;
        }
        default: {
          // clashYaml / shareLinks / base64 都交给手动导入
          const snapshot = await tauriBridge.importManualNodes(customName, detection.payload);
          applySnapshot(snapshot);
          const what = describeNewSource(config, snapshot.config);
          message = what ? `已导入${what}` : '节点已导入';
          break;
        }
      }
      pushToast('success', message);
      setTextState('');
      setName('');
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [canSubmit, name, detection, protocol, config, applySnapshot, pushToast, onClose]);

  return {
    open,
    text,
    setText,
    name,
    setName,
    nameLabel,
    protocol,
    setProtocol,
    showProtocol,
    detection,
    busy,
    error,
    canSubmit,
    submitLabel,
    submit,
    close,
  };
}
