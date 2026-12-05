import { describe, expect, it } from 'vitest';
import {
  AUTO_TEST_INTERVAL_RANGE,
  DEFAULT_SPEED_TEST_URL,
  SPEED_TEST_TIMEOUT_RANGE,
  applySettingsPatch,
  clampSettingNumber,
  formatSettingsTextField,
  normalizeOptionalText,
  normalizeSpeedTestUrl,
  parseSettingsTextField,
  rollbackFailedSettings,
  sanitizeSettings,
  settingsEqual,
} from './settingsForm';
import type { AppSettings } from './types';

const BASE: AppSettings = {
  mihomoPath: null,
  outboundInterface: null,
  enableUdp: false,
  speedTestUrl: DEFAULT_SPEED_TEST_URL,
  speedTestTimeoutMs: 5000,
  autoTestIntervalSec: 300,
  autoStartKernel: true,
  closeBehavior: 'minimizeToTray',
  theme: 'light',
};

describe('settingsForm 设置清洗纯函数', () => {
  it('路径与网卡去空白，空串转 null', () => {
    expect(normalizeOptionalText('  /opt/homebrew/bin/mihomo ')).toBe(
      '/opt/homebrew/bin/mihomo',
    );
    expect(normalizeOptionalText('   ')).toBeNull();
    expect(normalizeOptionalText('')).toBeNull();
    expect(normalizeOptionalText(null)).toBeNull();
  });

  it('测速地址为空时回落到默认值', () => {
    expect(normalizeSpeedTestUrl('  ')).toBe(DEFAULT_SPEED_TEST_URL);
    expect(normalizeSpeedTestUrl(' https://cp.cloudflare.com ')).toBe(
      'https://cp.cloudflare.com',
    );
  });

  it('测速超时钳制到 1000–30000 ms，非法输入回落 5000', () => {
    expect(clampSettingNumber(500, SPEED_TEST_TIMEOUT_RANGE)).toBe(1000);
    expect(clampSettingNumber(99999, SPEED_TEST_TIMEOUT_RANGE)).toBe(30000);
    expect(clampSettingNumber(2500, SPEED_TEST_TIMEOUT_RANGE)).toBe(2500);
    expect(clampSettingNumber(NaN, SPEED_TEST_TIMEOUT_RANGE)).toBe(5000);
    expect(clampSettingNumber(0, SPEED_TEST_TIMEOUT_RANGE)).toBe(5000);
    expect(clampSettingNumber('abc', SPEED_TEST_TIMEOUT_RANGE)).toBe(5000);
    expect(clampSettingNumber(1500.6, SPEED_TEST_TIMEOUT_RANGE)).toBe(1501);
  });

  it('检测周期钳制到 30–3600 秒，非法输入回落 300', () => {
    expect(clampSettingNumber(5, AUTO_TEST_INTERVAL_RANGE)).toBe(30);
    expect(clampSettingNumber(7200, AUTO_TEST_INTERVAL_RANGE)).toBe(3600);
    expect(clampSettingNumber(-10, AUTO_TEST_INTERVAL_RANGE)).toBe(30);
    expect(clampSettingNumber(NaN, AUTO_TEST_INTERVAL_RANGE)).toBe(300);
  });

  it('sanitizeSettings 统一清洗整份设置', () => {
    const dirty: AppSettings = {
      ...BASE,
      mihomoPath: '  ',
      outboundInterface: ' en0 ',
      speedTestUrl: '',
      speedTestTimeoutMs: 100,
      autoTestIntervalSec: 99999,
      theme: 'dark',
    };
    expect(sanitizeSettings(dirty)).toEqual({
      ...BASE,
      mihomoPath: null,
      outboundInterface: 'en0',
      speedTestUrl: DEFAULT_SPEED_TEST_URL,
      speedTestTimeoutMs: 1000,
      autoTestIntervalSec: 3600,
      theme: 'dark',
    });
  });

  it('applySettingsPatch 以最新已知设置为底叠加本次改动', () => {
    const latest = { ...BASE, theme: 'dark' as const };
    const next = applySettingsPatch(latest, { enableUdp: true });
    expect(next.theme).toBe('dark');
    expect(next.enableUdp).toBe(true);
    // 清洗后与原值相同的改动应判定为「没变」
    const same = applySettingsPatch(BASE, { speedTestUrl: '   ' });
    expect(settingsEqual(same, BASE)).toBe(true);
  });

  it('settingsEqual 逐项比较', () => {
    expect(settingsEqual(BASE, { ...BASE })).toBe(true);
    expect(settingsEqual(BASE, { ...BASE, closeBehavior: 'quit' })).toBe(false);
  });

  it('保存失败时只回滚发出后未再改动的项', () => {
    const confirmed = BASE;
    const sent = { ...BASE, enableUdp: true, theme: 'dark' as const };
    // 请求发出后用户又把主题改成了跟随系统
    const current = { ...sent, theme: 'system' as const };
    const rolled = rollbackFailedSettings(current, sent, confirmed);
    expect(rolled.enableUdp).toBe(false);
    expect(rolled.theme).toBe('system');
    expect(rolled.speedTestTimeoutMs).toBe(5000);
  });

  it('文本输入项的格式化与解析互逆', () => {
    const s = { ...BASE, mihomoPath: '/usr/local/bin/mihomo' };
    expect(formatSettingsTextField(BASE, 'mihomoPath')).toBe('');
    expect(formatSettingsTextField(s, 'mihomoPath')).toBe('/usr/local/bin/mihomo');
    expect(formatSettingsTextField(s, 'speedTestTimeoutMs')).toBe('5000');
    expect(formatSettingsTextField(s, 'autoTestIntervalSec')).toBe('300');

    expect(parseSettingsTextField('speedTestTimeoutMs', ' 3000 ')).toEqual({
      speedTestTimeoutMs: 3000,
    });
    expect(
      applySettingsPatch(BASE, parseSettingsTextField('autoTestIntervalSec', '')),
    ).toEqual(BASE);
    expect(
      applySettingsPatch(BASE, parseSettingsTextField('mihomoPath', '  ')).mihomoPath,
    ).toBeNull();
    expect(
      applySettingsPatch(BASE, parseSettingsTextField('speedTestUrl', 'http://x.test ')).speedTestUrl,
    ).toBe('http://x.test');
  });
});
