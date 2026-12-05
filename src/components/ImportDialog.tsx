import React from 'react';
import type { useImportViewModel } from '../viewmodels/useImportViewModel';

interface ImportDialogProps {
  vm: ReturnType<typeof useImportViewModel>;
}

/**
 * 全局「导入节点」弹窗（公共约定占位，待实现）。
 * 层级约定：编辑抽屉 z-40 < 节点选择器 z-50 < 本弹窗与确认框 z-[60] < 轻提示 z-[70]。
 */
export const ImportDialog: React.FC<ImportDialogProps> = () => null;
