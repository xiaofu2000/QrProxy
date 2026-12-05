import { describe, expect, it } from 'vitest';
import {
  IMPORT_EMPTY_HINT,
  countYamlProxies,
  detectImportContent,
  isShareLink,
  parseLandingShorthand,
  tryDecodeBase64,
} from './importDetect';

/** 把 UTF-8 文本编码为 Base64（测试用） */
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

const VMESS =
  'vmess://' +
  toBase64(JSON.stringify({ v: '2', ps: '香港 01', add: 'hk.example.com', port: '443', id: 'uuid' }));

describe('detectImportContent：空输入', () => {
  it('空串与纯空白都提示自动识别', () => {
    for (const t of ['', '   ', '\n\n \t\n']) {
      const d = detectImportContent(t);
      expect(d.kind).toBe('empty');
      expect(d.summary).toBe(IMPORT_EMPTY_HINT);
      expect(d.payload).toBe('');
    }
  });
});

describe('detectImportContent：订阅链接', () => {
  it('单行 https 链接识别为订阅，并去掉首尾空白', () => {
    const d = detectImportContent('  https://sub.example.com/link/xyz?clash=1  \n');
    expect(d.kind).toBe('subscription');
    expect(d.payload).toBe('https://sub.example.com/link/xyz?clash=1');
    expect(d.nodeCount).toBeNull();
  });

  it('协议头大小写不敏感，交给后端前统一小写，其余部分原样保留', () => {
    const d = detectImportContent('HTTPS://Sub.Example.com/Token=AbC');
    expect(d.kind).toBe('subscription');
    expect(d.payload).toBe('https://Sub.Example.com/Token=AbC');
  });

  it('查询参数里带 @ 的仍然是订阅链接', () => {
    expect(detectImportContent('https://a.com/sub?mail=a@b.com').kind).toBe('subscription');
  });

  it('多行订阅链接提示逐个粘贴', () => {
    const d = detectImportContent('https://a.com/1\nhttps://b.com/2');
    expect(d.kind).toBe('unknown');
    expect(d.summary).toContain('一次只能添加一个订阅链接');
  });

  it('前后有注释行时仍按单个订阅处理', () => {
    expect(detectImportContent('# 我的机场\nhttps://a.com/sub').kind).toBe('subscription');
  });
});

describe('detectImportContent：Clash YAML', () => {
  it('含 proxies: 的 YAML 识别并数出节点数', () => {
    const yaml = [
      'port: 7890',
      'proxies:',
      '  - name: 香港 01',
      '    type: ss',
      '    server: hk.example.com',
      '    port: 443',
      '  - {name: 日本 01, type: trojan, server: jp.example.com, port: 443}',
      'proxy-groups:',
      '  - name: 自动',
      '    type: url-test',
    ].join('\n');
    const d = detectImportContent(yaml);
    expect(d.kind).toBe('clashYaml');
    expect(d.nodeCount).toBe(2);
    expect(d.summary).toContain('2 个节点');
  });

  it('列表项与 proxies 同级缩进、含空行与注释、CRLF 换行', () => {
    const yaml = 'proxies:\r\n- name: a\r\n  type: ss\r\n\r\n  # 注释\r\n  server: a.com\r\n- name: b\r\n  type: ss\r\n  server: b.com\r\n';
    expect(countYamlProxies(yaml)).toBe(2);
    expect(detectImportContent(yaml).kind).toBe('clashYaml');
  });

  it('流式写法 proxies: [...] 按 server 字段计数', () => {
    const yaml = 'proxies: [{name: a, type: ss, server: a.com, port: 1}, {name: b, type: ss, server: b.com, port: 2}]';
    expect(detectImportContent(yaml).nodeCount).toBe(2);
  });

  it('顶层直接是节点列表也能识别（后端同样支持）', () => {
    const yaml = '- name: a\n  type: socks5\n  server: 1.2.3.4\n  port: 1080\n- name: b\n  type: http\n  server: 5.6.7.8\n  port: 8080';
    const d = detectImportContent(yaml);
    expect(d.kind).toBe('clashYaml');
    expect(d.nodeCount).toBe(2);
  });

  it('proxies 为空时判为识别不了', () => {
    const d = detectImportContent('proxies:\nproxy-groups: []');
    expect(d.kind).toBe('unknown');
    expect(d.summary).toContain('没有找到');
  });
});

describe('detectImportContent：分享链接', () => {
  it('多行分享链接（含空行、首尾空白）逐条计数', () => {
    const text = `\n  trojan://secret@hk.example.net:443#香港 03 \n\n vless://uuid@jp.example.net:443?security=tls#日本 03\n${VMESS}\n`;
    const d = detectImportContent(text);
    expect(d.kind).toBe('shareLinks');
    expect(d.nodeCount).toBe(3);
    expect(d.ignoredLines).toBe(0);
    expect(d.payload.split('\n')).toHaveLength(3);
    expect(d.payload.startsWith('trojan://')).toBe(true);
  });

  it('覆盖后端支持的全部协议头', () => {
    const lines = [
      'ss://YWVzLTI1Ni1nY206cGFzcw@1.2.3.4:8388#ss',
      'vmess://abc',
      'vless://u@h:1',
      'trojan://p@h:1',
      'hysteria2://p@h:1',
      'hy2://p@h:1',
      'tuic://u:p@h:1',
      'socks5://u:p@h:1',
      'socks://h:1',
      'http://u:p@h:8080',
      'https://u:p@h:8443',
    ];
    for (const l of lines) expect(isShareLink(l)).toBe(true);
    expect(detectImportContent(lines.join('\n')).nodeCount).toBe(lines.length);
  });

  it('协议头大写也能识别，交给后端前统一小写', () => {
    const d = detectImportContent('TROJAN://Secret@h.com:443#A\nHy2://Pass@h.com:443');
    expect(d.kind).toBe('shareLinks');
    expect(d.payload).toBe('trojan://Secret@h.com:443#A\nhy2://Pass@h.com:443');
  });

  it('不带 @ 的 http 链接不算代理分享链接；不支持的协议头不算', () => {
    expect(isShareLink('http://example.com/page')).toBe(false);
    expect(isShareLink('ssr://abc')).toBe(false);
    expect(isShareLink('wireguard://abc')).toBe(false);
    expect(isShareLink('hello')).toBe(false);
  });

  it('单行 http 代理链接（带账号、端口、无路径）按分享链接导入而不是订阅', () => {
    const d = detectImportContent('http://user:pass@1.2.3.4:8080');
    expect(d.kind).toBe('shareLinks');
    expect(d.nodeCount).toBe(1);
  });

  it('混杂内容：能识别的照常导入，并说明会忽略几行', () => {
    const d = detectImportContent('trojan://p@h:443\n随便写的一行\n# 注释行不算\nssr://xxx');
    expect(d.kind).toBe('shareLinks');
    expect(d.nodeCount).toBe(1);
    expect(d.ignoredLines).toBe(2);
    expect(d.summary).toContain('2 行无法识别');
    expect(d.payload).toBe('trojan://p@h:443');
  });

  it('全是不支持的协议时明确说明', () => {
    const d = detectImportContent('ssr://abcdef');
    expect(d.kind).toBe('unknown');
    expect(d.summary).toContain('ssr://');
  });
});

describe('detectImportContent：Base64 订阅内容', () => {
  it('Base64 编码的分享链接列表', () => {
    const encoded = toBase64('trojan://p@hk.com:443#香港\nvless://u@jp.com:443#日本\n');
    const d = detectImportContent(encoded);
    expect(d.kind).toBe('base64');
    expect(d.nodeCount).toBe(2);
    expect(d.payload).toBe(encoded);
  });

  it('URL-safe、无填充、带换行的 Base64 也能识别', () => {
    const encoded = toBase64('trojan://p@h.com:443#节点?\n'.repeat(3))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const wrapped = encoded.replace(/(.{20})/g, '$1\n');
    const d = detectImportContent(wrapped);
    expect(d.kind).toBe('base64');
    expect(d.nodeCount).toBe(3);
  });

  it('Base64 编码的 Clash YAML', () => {
    const d = detectImportContent(toBase64('proxies:\n  - {name: a, type: ss, server: a.com, port: 1}\n'));
    expect(d.kind).toBe('base64');
    expect(d.nodeCount).toBe(1);
  });

  it('解码后不是节点内容的不算 Base64', () => {
    expect(detectImportContent(toBase64('hello world, just text')).kind).toBe('unknown');
    expect(tryDecodeBase64('a:b')).toBeNull();
  });
});

describe('detectImportContent：住宅 IP / 落地代理', () => {
  it('ip:port', () => {
    const d = detectImportContent('203.0.113.24:1080');
    expect(d.kind).toBe('landing');
    expect(d.summary).toContain('203.0.113.24:1080');
    expect(d.summary).not.toContain('账号');
  });

  it('ip:port:user:pass（密码里可以有冒号和 @）', () => {
    const d = detectImportContent('  203.0.113.24:1080:user01:pa:ss@1 \n');
    expect(d.kind).toBe('landing');
    expect(d.payload).toBe('203.0.113.24:1080:user01:pa:ss@1');
    expect(d.summary).toContain('带账号密码');
  });

  it('user:pass@ip:port 与带 #备注 的写法', () => {
    expect(detectImportContent('user01:pass01@203.0.113.24:1080').kind).toBe('landing');
    const d = detectImportContent('user:pass@proxy.example.com:8000#美国住宅');
    expect(d.kind).toBe('landing');
    expect(d.payload).toBe('user:pass@proxy.example.com:8000#美国住宅');
  });

  it('域名与 IPv6 也支持', () => {
    expect(parseLandingShorthand('res.example.com:9000')).toEqual({ host: 'res.example.com', port: 9000, hasAuth: false });
    expect(parseLandingShorthand('[2001:db8::1]:1080')?.port).toBe(1080);
  });

  it('非法端口、残缺格式不识别', () => {
    expect(parseLandingShorthand('1.2.3.4:99999')).toBeNull();
    expect(parseLandingShorthand('1.2.3.4:abc')).toBeNull();
    expect(parseLandingShorthand('1.2.3.4:80:user')).toBeNull();
    expect(parseLandingShorthand('1.2.3.4')).toBeNull();
    expect(parseLandingShorthand('a b:80')).toBeNull();
    expect(detectImportContent('1.2.3.4:80:user').kind).toBe('unknown');
  });

  it('多行住宅 IP 提示逐条粘贴', () => {
    const d = detectImportContent('1.2.3.4:1080:u:p\n5.6.7.8:1080:u:p');
    expect(d.kind).toBe('unknown');
    expect(d.summary).toContain('一次只能导入一条');
  });
});

describe('detectImportContent：识别不了', () => {
  it('普通文字给出支持格式的说明', () => {
    const d = detectImportContent('这是一段随便的文字');
    expect(d.kind).toBe('unknown');
    expect(d.payload).toBe('');
    expect(d.summary).toContain('识别不了');
  });
});
