import type { AppConfig, AppSnapshot, PushToast } from '../models/types';

export interface UseImportViewModelParams {
  /** 弹窗是否打开（由 useAppViewModel.importOpen 驱动） */
  open: boolean;
  /** 关闭弹窗（导入成功后也应调用） */
  onClose: () => void;
  config: AppConfig;
  applySnapshot: (snapshot: AppSnapshot) => void;
  pushToast: PushToast;
}

/**
 * 全局「导入节点」弹窗 ViewModel：一个输入框，自动识别订阅链接 / 分享链接 /
 * Clash YAML / 住宅 IP 并分发到对应的后端命令。
 * （公共约定占位：入参签名固定，返回值形状由实现方自定，但必须包含 open。）
 */
export function useImportViewModel({ open, onClose }: UseImportViewModelParams) {
  return { open, close: onClose };
}
