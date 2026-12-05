import type { AppSettings } from './types';

/** 出站物理网卡“自动选择当前活跃物理网卡”模式标识 */
export const OUTBOUND_INTERFACE_AUTO = 'auto';

/** 测速地址为空时回落的默认值 */
export const DEFAULT_SPEED_TEST_URL = 'https://www.gstatic.com/generate_204';

/** 数值类设置项的取值范围与回落默认值 */
export interface SettingNumberRange {
  min: number;
  max: number;
  /** 输入为空、非数字或 0 时使用的默认值 */
  fallback: number;
}

/** 测速超时（毫秒）：1000–30000，默认 5000 */
export const SPEED_TEST_TIMEOUT_RANGE: SettingNumberRange = {
  min: 1000,
  max: 30000,
  fallback: 5000,
};

/** 自动选最快检测周期（秒）：30–3600，默认 300 */
export const AUTO_TEST_INTERVAL_RANGE: SettingNumberRange = {
  min: 30,
  max: 3600,
  fallback: 300,
};

/** 设置页里「本地编辑、失焦或回车时保存」的文本 / 数字输入项 */
export type SettingsTextField =
  | 'mihomoPath'
  | 'speedTestUrl'
  | 'speedTestTimeoutMs'
  | 'autoTestIntervalSec';

const SETTINGS_KEYS: Array<keyof AppSettings> = [
  'mihomoPath',
  'outboundInterface',
  'enableUdp',
  'speedTestUrl',
  'speedTestTimeoutMs',
  'autoTestIntervalSec',
  'autoStartKernel',
  'closeBehavior',
  'theme',
];

/**
 * 可选文本（内核路径、出站网卡）：去掉首尾空白，空串转 null
 */
export function normalizeOptionalText(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  return trimmed ? trimmed : null;
}

/**
 * 测速地址：去掉首尾空白，为空时回落到默认地址
 */
export function normalizeSpeedTestUrl(raw: string | null | undefined): string {
  return (raw ?? '').trim() || DEFAULT_SPEED_TEST_URL;
}

/**
 * 数值设置项：非数字或 0 回落到默认值，取整后钳制到范围内（后端字段为 u32）
 */
export function clampSettingNumber(raw: unknown, range: SettingNumberRange): number {
  const num = Math.round(Number(raw)) || range.fallback;
  return Math.max(range.min, Math.min(range.max, num));
}

/**
 * 按统一规则清洗整份设置，得到可直接发给后端保存的完整对象
 */
export function sanitizeSettings(settings: AppSettings): AppSettings {
  return {
    ...settings,
    mihomoPath: normalizeOptionalText(settings.mihomoPath),
    outboundInterface: normalizeOptionalText(settings.outboundInterface),
    enableUdp: Boolean(settings.enableUdp),
    autoStartKernel: Boolean(settings.autoStartKernel),
    speedTestUrl: normalizeSpeedTestUrl(settings.speedTestUrl),
    speedTestTimeoutMs: clampSettingNumber(
      settings.speedTestTimeoutMs,
      SPEED_TEST_TIMEOUT_RANGE,
    ),
    autoTestIntervalSec: clampSettingNumber(
      settings.autoTestIntervalSec,
      AUTO_TEST_INTERVAL_RANGE,
    ),
  };
}

/**
 * 在已知设置上叠加一次改动并清洗，得到本次要保存的完整设置
 */
export function applySettingsPatch(
  base: AppSettings,
  patch: Partial<AppSettings>,
): AppSettings {
  return sanitizeSettings({ ...base, ...patch });
}

/**
 * 逐项比较两份设置是否完全一致
 */
export function settingsEqual(a: AppSettings, b: AppSettings): boolean {
  return SETTINGS_KEYS.every((key) => a[key] === b[key]);
}

/**
 * 保存失败后的回滚：本次请求里发出去、且发出后没有再被改动的项回滚到已保存的值；
 * 发出后用户又改过的项保留最新值（它们会由排在后面的保存请求继续提交）
 *
 * @param current 当前最新的本地设置
 * @param sent 失败的那次请求发送的设置
 * @param confirmed 后端最近一次确认保存成功的设置
 */
export function rollbackFailedSettings(
  current: AppSettings,
  sent: AppSettings,
  confirmed: AppSettings,
): AppSettings {
  const result: AppSettings = { ...current };
  for (const key of SETTINGS_KEYS) {
    if (current[key] === sent[key]) {
      (result as unknown as Record<string, unknown>)[key] = confirmed[key];
    }
  }
  return result;
}

/**
 * 把设置项格式化为输入框中显示的文本
 */
export function formatSettingsTextField(
  settings: AppSettings,
  field: SettingsTextField,
): string {
  switch (field) {
    case 'mihomoPath':
      return settings.mihomoPath ?? '';
    case 'speedTestUrl':
      return settings.speedTestUrl;
    case 'speedTestTimeoutMs':
      return String(settings.speedTestTimeoutMs);
    case 'autoTestIntervalSec':
      return String(settings.autoTestIntervalSec);
  }
}

/**
 * 把输入框里的原始文本转换成设置改动（清洗交给 sanitizeSettings 统一处理）
 */
export function parseSettingsTextField(
  field: SettingsTextField,
  raw: string,
): Partial<AppSettings> {
  switch (field) {
    case 'mihomoPath':
      return { mihomoPath: raw };
    case 'speedTestUrl':
      return { speedTestUrl: raw };
    case 'speedTestTimeoutMs':
      return { speedTestTimeoutMs: Number(raw.trim()) };
    case 'autoTestIntervalSec':
      return { autoTestIntervalSec: Number(raw.trim()) };
  }
}
