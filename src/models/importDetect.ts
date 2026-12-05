/**
 * 「导入节点」弹窗的内容识别：用户只管粘贴，这里判断是哪一类内容、该交给哪个后端命令。
 * 识别范围与后端解析器（src-tauri/src/subscription.rs）对齐：
 * - 订阅链接 → add_subscription
 * - Clash / mihomo YAML、分享链接、Base64 订阅内容 → import_manual_nodes
 * - 住宅 IP / 落地代理简写 → quick_import_landing_node
 */

/** 识别出的内容类型 */
export type ImportKind =
  | 'empty'
  | 'subscription'
  | 'clashYaml'
  | 'shareLinks'
  | 'base64'
  | 'landing'
  | 'unknown';

/** 识别结果 */
export interface ImportDetection {
  kind: ImportKind;
  /** 给用户看的识别说明（一句话） */
  summary: string;
  /** 交给后端的规范化内容；empty / unknown 时为空串 */
  payload: string;
  /** 能数出来的节点数（订阅链接、住宅 IP 等无法预知时为 null） */
  nodeCount: number | null;
  /** 分享链接模式下无法识别、会被后端忽略的行数 */
  ignoredLines: number;
}

/** 后端分享链接解析器支持的协议头（http/https 另需携带 `@` 才按代理链接解析） */
export const SHARE_LINK_SCHEMES = [
  'vmess',
  'vless',
  'ss',
  'trojan',
  'hysteria2',
  'hy2',
  'tuic',
  'socks5',
  'socks',
] as const;

const SHARE_SCHEME_SET = new Set<string>(SHARE_LINK_SCHEMES);

/** 空输入时的提示 */
export const IMPORT_EMPTY_HINT = '粘贴后会自动识别类型';

const UNKNOWN_HINT =
  '识别不了这段内容。支持：订阅链接、分享链接（vmess / vless / ss / trojan / hy2 / tuic / socks5）、Clash YAML、ip:port:user:pass';

const SCHEME_RE = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//;

/**
 * 按行拆分并去掉首尾空白与空行（兼容 CRLF）
 */
function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/**
 * 取一行的协议头（小写），不是 `xxx://` 形式时返回 null
 */
function schemeOf(line: string): string | null {
  const m = SCHEME_RE.exec(line);
  return m ? m[1].toLowerCase() : null;
}

/**
 * 把协议头统一成小写（后端按小写前缀匹配），其余部分原样保留
 */
function normalizeScheme(line: string): string {
  return line.replace(SCHEME_RE, (_all, scheme: string) => `${scheme.toLowerCase()}://`);
}

/**
 * 判断单行是否为后端能解析的节点分享链接
 */
export function isShareLink(line: string): boolean {
  const scheme = schemeOf(line);
  if (!scheme) return false;
  if (SHARE_SCHEME_SET.has(scheme)) return true;
  // 后端只把带 `@` 的 http(s) 行当作代理链接，普通网页链接会被忽略
  if (scheme === 'http' || scheme === 'https') return line.includes('@');
  return false;
}

/**
 * 单行 http(s) 链接是否更像「带账号的 HTTP 代理」而非订阅链接：
 * 有用户名、显式端口、没有路径和查询参数（如 http://user:pass@1.2.3.4:8080）
 */
function looksLikeHttpProxyUrl(line: string): boolean {
  try {
    const url = new URL(line);
    return (
      url.username.length > 0 &&
      url.port.length > 0 &&
      (url.pathname === '' || url.pathname === '/') &&
      url.search.length === 0
    );
  } catch {
    return false;
  }
}

/**
 * 粗略统计 Clash YAML 中 proxies 列表的条目数（不做完整 YAML 解析）
 */
export function countYamlProxies(text: string): number {
  const lines = text.split(/\r?\n/);
  const indentOf = (l: string) => l.length - l.trimStart().length;

  const keyIdx = lines.findIndex((l) => /^\s*proxies\s*:/.test(l));
  if (keyIdx >= 0) {
    const keyLine = lines[keyIdx];
    const rest = keyLine.slice(keyLine.indexOf(':') + 1).trim();
    if (rest && !rest.startsWith('#')) {
      // 流式写法 proxies: [{...}, {...}]：按 server 字段计数
      return (rest.match(/(?:^|[\s{,])server\s*:/g) ?? []).length;
    }
    const keyIndent = indentOf(keyLine);
    let itemIndent = -1;
    let count = 0;
    for (let i = keyIdx + 1; i < lines.length; i += 1) {
      const raw = lines[i];
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const indent = indentOf(raw);
      const isItem = trimmed.startsWith('-');
      // 回到与 proxies 同级（或更浅）的其他键：列表结束
      if (indent < keyIndent || (indent === keyIndent && !isItem)) break;
      if (isItem) {
        if (itemIndent < 0) itemIndent = indent;
        if (indent === itemIndent) count += 1;
      }
    }
    return count;
  }

  // 顶层直接是节点列表（- name: ... / type: ... / server: ...）
  if (/(?:^|[\s{,])server\s*:/m.test(text) && /(?:^|[\s{,])type\s*:/m.test(text)) {
    return lines.filter((l) => /^-\s/.test(l) || l === '-').length;
  }
  return 0;
}

/**
 * 文本是否像 Clash / mihomo YAML（含 proxies 键，或顶层即节点列表）
 */
function looksLikeClashYaml(text: string): boolean {
  if (/^\s*proxies\s*:/m.test(text)) return true;
  return (
    /^-\s/m.test(text) &&
    /(?:^|[\s{,])server\s*:/m.test(text) &&
    /(?:^|[\s{,])type\s*:/m.test(text)
  );
}

/**
 * 尝试把整段内容当作 Base64（标准 / URL-safe / 无填充）解码为 UTF-8 文本
 */
export function tryDecodeBase64(text: string): string | null {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 8 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) return null;
  let std = compact.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (std.length % 4 === 1) return null;
  while (std.length % 4 !== 0) std += '=';
  try {
    const binary = atob(std);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return null;
  }
}

/** 住宅 IP / 落地代理简写的解析结果 */
interface LandingShorthand {
  host: string;
  port: number;
  hasAuth: boolean;
}

function isValidHost(host: string): boolean {
  if (/^\[[0-9A-Fa-f:.]+\]$/.test(host)) return true;
  return /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(host);
}

function parsePort(raw: string): number | null {
  if (!/^\d{1,5}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= 65535 ? n : null;
}

/** 拆分 host:port（兼容 [IPv6]:port） */
function splitHostPort(raw: string): { host: string; port: number } | null {
  const cleaned = raw.trim().replace(/\/+$/, '');
  const idx = cleaned.lastIndexOf(':');
  if (idx <= 0) return null;
  const host = cleaned.slice(0, idx);
  const port = parsePort(cleaned.slice(idx + 1));
  if (port === null || !isValidHost(host)) return null;
  return { host, port };
}

/**
 * 解析后端 quick_import_landing_node 支持的住宅代理简写：
 * `user:pass@host:port`、`host:port:user:pass`、`host:port`，可带尾部 `#备注`
 */
export function parseLandingShorthand(line: string): LandingShorthand | null {
  const hashIdx = line.indexOf('#');
  const body = (hashIdx >= 0 ? line.slice(0, hashIdx) : line).trim();
  if (!body || /\s/.test(body) || body.includes('://')) return null;

  // 形式 A：user:pass@host:port（以最后一个 @ 为界，密码里可以有 @）
  const atIdx = body.lastIndexOf('@');
  if (atIdx >= 0) {
    const hp = splitHostPort(body.slice(atIdx + 1));
    if (hp) return { ...hp, hasAuth: atIdx > 0 };
  }

  // 形式 B：host:port:user:pass（密码里可能还有冒号，只拆前三个）
  const parts = body.split(':');
  if (parts.length >= 4) {
    const host = parts[0];
    const port = parsePort(parts[1]);
    if (port !== null && isValidHost(host)) {
      const user = parts[2];
      const pass = parts.slice(3).join(':');
      return { host, port, hasAuth: Boolean(user || pass) };
    }
  }

  // 形式 C：host:port
  if (atIdx < 0) {
    const hp = splitHostPort(body);
    if (hp) return { ...hp, hasAuth: false };
  }
  return null;
}

function unknown(summary: string = UNKNOWN_HINT): ImportDetection {
  return { kind: 'unknown', summary, payload: '', nodeCount: null, ignoredLines: 0 };
}

/**
 * 识别粘贴内容的类型，并给出交给后端的规范化内容
 */
export function detectImportContent(text: string): ImportDetection {
  const trimmed = text.trim();
  if (!trimmed) {
    return { kind: 'empty', summary: IMPORT_EMPTY_HINT, payload: '', nodeCount: null, ignoredLines: 0 };
  }

  // 1. Clash / mihomo YAML
  if (looksLikeClashYaml(trimmed)) {
    const count = countYamlProxies(trimmed);
    if (count === 0) return unknown('YAML 里没有找到 proxies 节点');
    return {
      kind: 'clashYaml',
      summary: `识别为 Clash YAML：${count} 个节点`,
      payload: trimmed,
      nodeCount: count,
      ignoredLines: 0,
    };
  }

  const lines = splitLines(trimmed);
  const contentLines = lines.filter((l) => !l.startsWith('#'));

  // 2. 单行 http(s) 链接：订阅链接（带账号和端口、无路径的按 HTTP 代理处理）
  if (contentLines.length === 1) {
    const only = contentLines[0];
    const scheme = schemeOf(only);
    if ((scheme === 'http' || scheme === 'https') && !looksLikeHttpProxyUrl(only)) {
      if (/\s/.test(only)) return unknown('链接里不能有空格，请检查是否粘贴完整');
      return {
        kind: 'subscription',
        summary: '识别为订阅链接：会拉取节点、剩余流量和到期时间',
        payload: normalizeScheme(only),
        nodeCount: null,
        ignoredLines: 0,
      };
    }
  }

  // 3. 分享链接（每行一条；夹杂的无法识别行会被后端忽略，这里提前说明）
  const shareLines = contentLines.filter(isShareLink);
  if (shareLines.length > 0) {
    const ignored = contentLines.length - shareLines.length;
    return {
      kind: 'shareLinks',
      summary:
        `识别为分享链接：${shareLines.length} 个节点` +
        (ignored > 0 ? `（另有 ${ignored} 行无法识别，会被忽略）` : ''),
      payload: shareLines.map(normalizeScheme).join('\n'),
      nodeCount: shareLines.length,
      ignoredLines: ignored,
    };
  }

  // 4. Base64 订阅内容（解码后是 YAML 或分享链接）
  const decoded = tryDecodeBase64(trimmed);
  if (decoded !== null) {
    let count = 0;
    if (looksLikeClashYaml(decoded.trim())) {
      count = countYamlProxies(decoded.trim());
    } else {
      count = splitLines(decoded).filter(isShareLink).length;
    }
    if (count > 0) {
      return {
        kind: 'base64',
        summary: `识别为 Base64 订阅内容：${count} 个节点`,
        payload: trimmed,
        nodeCount: count,
        ignoredLines: 0,
      };
    }
  }

  // 5. 住宅 IP / 落地代理简写（只支持一条）
  const landingLines = contentLines.filter((l) => parseLandingShorthand(l) !== null);
  if (contentLines.length === 1 && landingLines.length === 1) {
    const parsed = parseLandingShorthand(contentLines[0])!;
    return {
      kind: 'landing',
      summary:
        `识别为住宅 IP / 落地代理：${parsed.host}:${parsed.port}` +
        (parsed.hasAuth ? '（带账号密码）' : ''),
      payload: contentLines[0],
      nodeCount: 1,
      ignoredLines: 0,
    };
  }
  if (landingLines.length > 1 && landingLines.length === contentLines.length) {
    return unknown('住宅 IP 一次只能导入一条，请逐条粘贴');
  }

  // 6. 识别不了：尽量说清楚原因
  const httpLines = contentLines.filter((l) => {
    const s = schemeOf(l);
    return s === 'http' || s === 'https';
  });
  if (httpLines.length > 1 && httpLines.length === contentLines.length) {
    return unknown('一次只能添加一个订阅链接，请逐个粘贴');
  }
  const unsupported = contentLines
    .map(schemeOf)
    .find((s): s is string => s !== null && s !== 'http' && s !== 'https');
  if (unsupported) {
    return unknown(`暂不支持 ${unsupported}:// 链接`);
  }
  return unknown();
}
