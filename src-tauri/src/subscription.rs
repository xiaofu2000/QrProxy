use std::collections::{HashMap, HashSet};
use std::time::Duration;

use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD, URL_SAFE, URL_SAFE_NO_PAD};
use base64::Engine;
use percent_encoding::percent_decode_str;
use serde_json::{json, Map as JsonMap, Value as JsonValue};
use url::Url;

use crate::models::{DelayStatus, ProxyNode, SubscriptionTraffic};

/// 拉取并解析远程订阅后的返回结果
#[derive(Debug, Clone)]
pub struct SubscriptionFetchResult {
    /// 响应头建议的订阅名称（若有）
    pub suggested_name: Option<String>,
    /// 流量与到期时间信息（若有）
    pub traffic: Option<SubscriptionTraffic>,
    /// 解析出的代理节点列表
    pub nodes: Vec<ProxyNode>,
}

/// 从远程订阅链接拉取内容，解析流量响应头与节点列表
pub async fn fetch_subscription(
    url: &str,
    subscription_id: &str,
) -> Result<SubscriptionFetchResult, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("订阅链接必须以 http:// 或 https:// 开头".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("clash.meta/1.19 qrProxy/0.1")
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败：{}", e))?;

    let response = client
        .get(trimmed)
        .header("Accept", "application/yaml, text/yaml, text/plain, */*")
        .send()
        .await
        .map_err(|e| format!("请求订阅链接失败：{}", e))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!("订阅服务器返回异常状态码：HTTP {}", status.as_u16()));
    }

    // 解析流量响应头（Subscription-Userinfo）
    let traffic = response
        .headers()
        .get("subscription-userinfo")
        .and_then(|v| v.to_str().ok())
        .and_then(parse_subscription_userinfo);

    // 解析建议名称（profile-title 或 content-disposition）
    let suggested_name = response
        .headers()
        .get("profile-title")
        .and_then(|v| v.to_str().ok())
        .and_then(parse_profile_title)
        .or_else(|| {
            response
                .headers()
                .get("content-disposition")
                .and_then(|v| v.to_str().ok())
                .and_then(parse_content_disposition_name)
        });

    let body = response
        .text()
        .await
        .map_err(|e| format!("读取订阅响应内容失败：{}", e))?;

    let nodes = parse_nodes_from_content(&body, subscription_id)?;
    if nodes.is_empty() {
        return Err("订阅内容解析成功，但未发现任何有效代理节点".to_string());
    }

    Ok(SubscriptionFetchResult {
        suggested_name,
        traffic,
        nodes,
    })
}

/// 解析 Subscription-Userinfo 响应头
///
/// 典型格式：`upload=1024; download=2048; total=107374182400; expire=1798761600`
pub fn parse_subscription_userinfo(header: &str) -> Option<SubscriptionTraffic> {
    let mut upload: u64 = 0;
    let mut download: u64 = 0;
    let mut total: u64 = 0;
    let mut expire: Option<i64> = None;
    let mut found_any = false;

    for part in header.split(';') {
        let mut kv = part.trim().splitn(2, '=');
        let key = kv.next()?.trim().to_ascii_lowercase();
        let val = match kv.next() {
            Some(v) => v.trim(),
            None => continue,
        };
        match key.as_str() {
            "upload" => {
                if let Ok(n) = val.parse::<u64>() {
                    upload = n;
                    found_any = true;
                }
            }
            "download" => {
                if let Ok(n) = val.parse::<u64>() {
                    download = n;
                    found_any = true;
                }
            }
            "total" => {
                if let Ok(n) = val.parse::<u64>() {
                    total = n;
                    found_any = true;
                }
            }
            "expire" => {
                if let Ok(n) = val.parse::<i64>() {
                    if n > 0 {
                        expire = Some(n);
                    }
                    found_any = true;
                }
            }
            _ => {}
        }
    }

    if found_any {
        Some(SubscriptionTraffic {
            upload,
            download,
            total,
            expire,
        })
    } else {
        None
    }
}

/// 解析 profile-title 响应头（支持 `base64:...` 编码）
fn parse_profile_title(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if let Some(b64) = trimmed.strip_prefix("base64:") {
        let decoded = decode_base64_flex(b64)?;
        let s = String::from_utf8(decoded).ok()?.trim().to_string();
        if !s.is_empty() {
            return Some(s);
        }
    }
    if !trimmed.is_empty() {
        Some(trimmed.to_string())
    } else {
        None
    }
}

/// 从 Content-Disposition 中提取文件名作为订阅建议名称
fn parse_content_disposition_name(raw: &str) -> Option<String> {
    for part in raw.split(';') {
        let p = part.trim();
        if let Some(rest) = p.strip_prefix("filename*=") {
            let clean = rest
                .trim_matches('"')
                .split("''")
                .last()
                .unwrap_or(rest);
            let decoded = percent_decode_str(clean).decode_utf8_lossy().trim().to_string();
            let stripped = decoded
                .trim_end_matches(".yaml")
                .trim_end_matches(".yml")
                .trim_end_matches(".txt")
                .trim()
                .to_string();
            if !stripped.is_empty() {
                return Some(stripped);
            }
        } else if let Some(rest) = p.strip_prefix("filename=") {
            let decoded = percent_decode_str(rest.trim_matches('"'))
                .decode_utf8_lossy()
                .trim()
                .to_string();
            let stripped = decoded
                .trim_end_matches(".yaml")
                .trim_end_matches(".yml")
                .trim_end_matches(".txt")
                .trim()
                .to_string();
            if !stripped.is_empty() {
                return Some(stripped);
            }
        }
    }
    None
}

/// 从订阅文本（支持 Clash/mihomo YAML、Base64 节点列表、纯文本节点链接）解析出节点列表
pub fn parse_nodes_from_content(content: &str, subscription_id: &str) -> Result<Vec<ProxyNode>, String> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err("订阅内容为空".to_string());
    }

    // 1. 优先尝试按 Clash / mihomo YAML 解析
    if let Ok(yaml_nodes) = parse_clash_yaml(trimmed, subscription_id) {
        if !yaml_nodes.is_empty() {
            return Ok(yaml_nodes);
        }
    }

    // 2. 尝试作为纯文本节点链接解析
    let direct_nodes = parse_share_uri_lines(trimmed, subscription_id);
    if !direct_nodes.is_empty() {
        return Ok(direct_nodes);
    }

    // 3. 尝试 Base64 解码后再按 YAML 或分享链接解析
    if let Some(decoded_bytes) = decode_base64_flex(trimmed) {
        if let Ok(decoded_str) = String::from_utf8(decoded_bytes) {
            if let Ok(yaml_nodes) = parse_clash_yaml(decoded_str.trim(), subscription_id) {
                if !yaml_nodes.is_empty() {
                    return Ok(yaml_nodes);
                }
            }
            let uri_nodes = parse_share_uri_lines(&decoded_str, subscription_id);
            if !uri_nodes.is_empty() {
                return Ok(uri_nodes);
            }
        }
    }

    Err("无法识别该订阅格式（支持 Clash/mihomo YAML 或 Base64 节点订阅）".to_string())
}

/// 解析单条快速粘贴的落地节点（支持住宅代理简写 `ip:port:user:pass`、`user:pass@ip:port`、`ip:port` 以及标准分享链接/YAML）
pub fn parse_quick_landing_node(
    raw_input: &str,
    protocol_hint: Option<&str>,
    custom_name: Option<&str>,
    subscription_id: &str,
) -> Result<ProxyNode, String> {
    let trimmed = raw_input.trim();
    if trimmed.is_empty() {
        return Err("请输入或粘贴落地节点信息".to_string());
    }

    let default_proto = match protocol_hint.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("http") | Some("https") => "http",
        _ => "socks5",
    };

    // 1. 优先尝试标准分享链接或 YAML
    if let Ok(mut parsed) = parse_nodes_from_content(trimmed, subscription_id) {
        if let Some(mut node) = parsed.drain(..).next() {
            apply_custom_node_name(&mut node, custom_name);
            return Ok(node);
        }
    }

    // 2. 尝试解析住宅代理常见简写格式（单行）
    let first_line = trimmed
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or(trimmed);

    // 拆分可选尾部 `#备注`
    let (body, frag_name) = match first_line.split_once('#') {
        Some((l, r)) => (
            l.trim(),
            Some(percent_decode_str(r.trim()).decode_utf8_lossy().trim().to_string())
                .filter(|s| !s.is_empty()),
        ),
        None => (first_line, None),
    };

    let parsed_shorthand = parse_residential_shorthand(body, default_proto, subscription_id);
    if let Some(mut node) = parsed_shorthand {
        let preferred_name = custom_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .or(frag_name);
        apply_custom_node_name(&mut node, preferred_name.as_deref());
        return Ok(node);
    }

    Err("未能识别该落地节点格式。支持：ip:port:user:pass、user:pass@ip:port、socks5://、http://、vless://、ss://、trojan://、hy2:// 或 Clash YAML".to_string())
}

/// 解析住宅代理简写格式：`ip:port:user:pass` / `user:pass@ip:port` / `ip:port`
fn parse_residential_shorthand(
    body: &str,
    protocol: &str,
    subscription_id: &str,
) -> Option<ProxyNode> {
    // 形式 A：`user:pass@host:port`（仅当 `@` 右侧确为合法 host:port 时生效，避免密码内含 `@` 误判）
    if let Some((userinfo, hostport)) = body.rsplit_once('@') {
        if let Some((server, port)) = split_host_port(hostport) {
            if !server.is_empty() && port > 0 && !server.contains(' ') {
                let (username, password) = match userinfo.split_once(':') {
                    Some((u, p)) => (Some(u.to_string()), Some(p.to_string())),
                    None if !userinfo.is_empty() => (Some(userinfo.to_string()), None),
                    None => (None, None),
                };
                return Some(build_simple_proxy_node(
                    protocol,
                    server,
                    port,
                    username,
                    password,
                    subscription_id,
                ));
            }
        }
    }

    // 形式 B：`host:port:user:pass`（住宅静态 IP 商家最常用格式；密码中可能含冒号或 `@`，用 splitn(4) 保护）
    let parts: Vec<&str> = body.splitn(4, ':').collect();
    if parts.len() == 4 {
        let server = parts[0].trim();
        if let Ok(port) = parts[1].trim().parse::<u16>() {
            let user = parts[2].trim();
            let pass = parts[3];
            if !server.is_empty() && port > 0 {
                return Some(build_simple_proxy_node(
                    protocol,
                    server.to_string(),
                    port,
                    if user.is_empty() { None } else { Some(user.to_string()) },
                    if pass.is_empty() { None } else { Some(pass.to_string()) },
                    subscription_id,
                ));
            }
        }
    }

    // 形式 C：`host:port`（无认证）
    if let Some((server, port)) = split_host_port(body) {
        if !server.is_empty() && port > 0 && !server.contains(' ') {
            return Some(build_simple_proxy_node(
                protocol,
                server,
                port,
                None,
                None,
                subscription_id,
            ));
        }
    }

    None
}

fn build_simple_proxy_node(
    protocol: &str,
    server: String,
    port: u16,
    username: Option<String>,
    password: Option<String>,
    subscription_id: &str,
) -> ProxyNode {
    let name = format!("住宅落地 {}", server);
    let mut cfg = JsonMap::new();
    cfg.insert("name".into(), json!(name));
    cfg.insert("type".into(), json!(protocol));
    cfg.insert("server".into(), json!(server));
    cfg.insert("port".into(), json!(port));
    cfg.insert("udp".into(), json!(false));
    if let Some(u) = username.filter(|s| !s.is_empty()) {
        cfg.insert("username".into(), json!(u));
    }
    if let Some(p) = password.filter(|s| !s.is_empty()) {
        cfg.insert("password".into(), json!(p));
    }

    ProxyNode {
        name,
        protocol: protocol.to_string(),
        server,
        port,
        subscription_id: subscription_id.to_string(),
        raw_config: JsonValue::Object(cfg),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    }
}

fn apply_custom_node_name(node: &mut ProxyNode, custom_name: Option<&str>) {
    if let Some(name) = custom_name.map(str::trim).filter(|s| !s.is_empty()) {
        node.name = name.to_string();
        if let Some(obj) = node.raw_config.as_object_mut() {
            obj.insert("name".to_string(), JsonValue::String(node.name.clone()));
        }
    }
}

/// 确保全局节点名称唯一（避免多个订阅出现重名节点导致 mihomo 启动失败）
pub fn deduplicate_nodes(nodes: &mut [ProxyNode]) {
    let mut seen: HashSet<String> = HashSet::new();
    let mut counters: HashMap<String, usize> = HashMap::new();

    for node in nodes.iter_mut() {
        let base = if node.name.trim().is_empty() {
            format!("{}:{}", node.server, node.port)
        } else {
            node.name.trim().to_string()
        };

        let final_name = if !seen.contains(&base) {
            seen.insert(base.clone());
            base
        } else {
            let count = counters.entry(base.clone()).or_insert(1);
            loop {
                *count += 1;
                let candidate = format!("{} ({})", base, *count);
                if !seen.contains(&candidate) {
                    seen.insert(candidate.clone());
                    break candidate;
                }
            }
        };

        node.name = final_name.clone();
        if let Some(obj) = node.raw_config.as_object_mut() {
            obj.insert("name".to_string(), JsonValue::String(final_name));
        }
    }
}

/// 解析 Clash / mihomo YAML 中的 proxies 段落
fn parse_clash_yaml(content: &str, subscription_id: &str) -> Result<Vec<ProxyNode>, String> {
    let doc: serde_yaml::Value =
        serde_yaml::from_str(content).map_err(|e| format!("YAML 解析失败：{}", e))?;

    let proxies_seq = match &doc {
        serde_yaml::Value::Mapping(map) => map
            .get(serde_yaml::Value::String("proxies".to_string()))
            .and_then(|v| v.as_sequence()),
        serde_yaml::Value::Sequence(seq) => Some(seq),
        _ => None,
    };

    let Some(seq) = proxies_seq else {
        return Ok(Vec::new());
    };

    let mut nodes = Vec::new();
    for item in seq {
        let json_val = match serde_json::to_value(item) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let Some(obj) = json_val.as_object() else {
            continue;
        };

        let name = obj
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let protocol = obj
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let server = obj
            .get("server")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let port = obj
            .get("port")
            .and_then(|v| {
                v.as_u64()
                    .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
            })
            .and_then(|p| u16::try_from(p).ok())
            .unwrap_or(0);

        if protocol.is_empty() || server.is_empty() || port == 0 {
            continue;
        }

        let display_name = if name.is_empty() {
            format!("{}:{}", server, port)
        } else {
            name
        };

        nodes.push(ProxyNode {
            name: display_name,
            protocol,
            server,
            port,
            subscription_id: subscription_id.to_string(),
            raw_config: json_val,
            delay_ms: None,
            delay_status: DelayStatus::Untested,
        });
    }

    Ok(nodes)
}

/// 按行解析常见代理分享链接（ss / vmess / vless / trojan / hysteria2 / tuic / socks5 / http）
fn parse_share_uri_lines(content: &str, subscription_id: &str) -> Vec<ProxyNode> {
    let mut nodes = Vec::new();
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let parsed = if line.starts_with("vmess://") {
            parse_vmess_uri(line, subscription_id)
        } else if line.starts_with("vless://") {
            parse_vless_uri(line, subscription_id)
        } else if line.starts_with("ss://") {
            parse_ss_uri(line, subscription_id)
        } else if line.starts_with("trojan://") {
            parse_trojan_uri(line, subscription_id)
        } else if line.starts_with("hysteria2://") || line.starts_with("hy2://") {
            parse_hysteria2_uri(line, subscription_id)
        } else if line.starts_with("tuic://") {
            parse_tuic_uri(line, subscription_id)
        } else if line.starts_with("socks5://") || line.starts_with("socks://") {
            parse_basic_proxy_uri(line, "socks5", subscription_id)
        } else if line.starts_with("http://") || line.starts_with("https://") {
            // 排除普通网页链接，仅解析明确携带 # 备注或 user@host:port 的代理链接
            if line.contains('@') {
                parse_basic_proxy_uri(line, "http", subscription_id)
            } else {
                None
            }
        } else {
            None
        };

        if let Some(node) = parsed {
            nodes.push(node);
        }
    }
    nodes
}

/// 解析 vmess:// Base64 JSON 链接
fn parse_vmess_uri(uri: &str, subscription_id: &str) -> Option<ProxyNode> {
    let encoded = uri.strip_prefix("vmess://")?.trim();
    let decoded = decode_base64_flex(encoded)?;
    let obj: JsonValue = serde_json::from_slice(&decoded).ok()?;

    let server = obj.get("add")?.as_str()?.trim().to_string();
    let port = json_to_u16(obj.get("port")?)?;
    let uuid = obj.get("id")?.as_str()?.trim().to_string();
    if server.is_empty() || uuid.is_empty() {
        return None;
    }

    let name = obj
        .get("ps")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("VMess {}:{}", server, port));
    let alter_id = obj
        .get("aid")
        .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0);
    let cipher = obj
        .get("scy")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("auto");
    let net = obj
        .get("net")
        .and_then(|v| v.as_str())
        .unwrap_or("tcp")
        .to_ascii_lowercase();
    let tls = obj
        .get("tls")
        .and_then(|v| v.as_str())
        .map(|s| s.eq_ignore_ascii_case("tls"))
        .unwrap_or(false);

    let mut cfg = JsonMap::new();
    cfg.insert("name".into(), json!(name));
    cfg.insert("type".into(), json!("vmess"));
    cfg.insert("server".into(), json!(server));
    cfg.insert("port".into(), json!(port));
    cfg.insert("uuid".into(), json!(uuid));
    cfg.insert("alterId".into(), json!(alter_id));
    cfg.insert("cipher".into(), json!(cipher));
    cfg.insert("udp".into(), json!(false));

    if tls {
        cfg.insert("tls".into(), json!(true));
        if let Some(sni) = obj
            .get("sni")
            .or_else(|| obj.get("host"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            cfg.insert("servername".into(), json!(sni));
        }
    }

    if net == "ws" {
        cfg.insert("network".into(), json!("ws"));
        let mut ws_opts = JsonMap::new();
        if let Some(path) = obj.get("path").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            ws_opts.insert("path".into(), json!(path));
        }
        if let Some(host) = obj.get("host").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            ws_opts.insert("headers".into(), json!({ "Host": host }));
        }
        if !ws_opts.is_empty() {
            cfg.insert("ws-opts".into(), JsonValue::Object(ws_opts));
        }
    } else if net == "grpc" {
        cfg.insert("network".into(), json!("grpc"));
        if let Some(path) = obj.get("path").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            cfg.insert("grpc-opts".into(), json!({ "grpc-service-name": path }));
        }
    }

    Some(ProxyNode {
        name,
        protocol: "vmess".to_string(),
        server,
        port,
        subscription_id: subscription_id.to_string(),
        raw_config: JsonValue::Object(cfg),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    })
}

/// 解析 ss:// 分享链接（兼容 SIP002 与传统整体 Base64 格式）
fn parse_ss_uri(uri: &str, subscription_id: &str) -> Option<ProxyNode> {
    let body = uri.strip_prefix("ss://")?.trim();
    let (main_part, fragment) = match body.split_once('#') {
        Some((l, r)) => (l, Some(percent_decode_str(r).decode_utf8_lossy().to_string())),
        None => (body, None),
    };
    let main_no_query = main_part.split('?').next().unwrap_or(main_part);

    let (cipher, password, server, port) = if let Some((userinfo, hostport)) = main_no_query.split_once('@') {
        let decoded_user = decode_base64_flex(userinfo)
            .and_then(|b| String::from_utf8(b).ok())
            .unwrap_or_else(|| percent_decode_str(userinfo).decode_utf8_lossy().to_string());
        let (method, pass) = decoded_user.split_once(':')?;
        let (srv, prt) = split_host_port(hostport)?;
        (method.to_string(), pass.to_string(), srv, prt)
    } else {
        let decoded = String::from_utf8(decode_base64_flex(main_no_query)?).ok()?;
        let (userinfo, hostport) = decoded.rsplit_once('@')?;
        let (method, pass) = userinfo.split_once(':')?;
        let (srv, prt) = split_host_port(hostport)?;
        (method.to_string(), pass.to_string(), srv, prt)
    };

    let name = fragment
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("SS {}:{}", server, port));

    let raw_config = json!({
        "name": name,
        "type": "ss",
        "server": server,
        "port": port,
        "cipher": cipher,
        "password": password,
        "udp": false
    });

    Some(ProxyNode {
        name,
        protocol: "ss".to_string(),
        server,
        port,
        subscription_id: subscription_id.to_string(),
        raw_config,
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    })
}

/// 解析 vless:// 分享链接（支持 TLS / Reality / WS / gRPC）
fn parse_vless_uri(uri: &str, subscription_id: &str) -> Option<ProxyNode> {
    let parsed = Url::parse(uri).ok()?;
    let server = parsed.host_str()?.to_string();
    let port = parsed.port()?;
    let uuid = percent_decode_str(parsed.username()).decode_utf8_lossy().to_string();
    if uuid.is_empty() {
        return None;
    }

    let params: HashMap<String, String> = parsed
        .query_pairs()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();

    let name = parsed
        .fragment()
        .map(|f| percent_decode_str(f).decode_utf8_lossy().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("VLESS {}:{}", server, port));

    let mut cfg = JsonMap::new();
    cfg.insert("name".into(), json!(name));
    cfg.insert("type".into(), json!("vless"));
    cfg.insert("server".into(), json!(server));
    cfg.insert("port".into(), json!(port));
    cfg.insert("uuid".into(), json!(uuid));
    cfg.insert("udp".into(), json!(false));

    if let Some(flow) = params.get("flow").filter(|s| !s.is_empty()) {
        cfg.insert("flow".into(), json!(flow));
    }

    let security = params.get("security").map(|s| s.as_str()).unwrap_or("");
    if security.eq_ignore_ascii_case("tls") || security.eq_ignore_ascii_case("reality") {
        cfg.insert("tls".into(), json!(true));
    }
    if let Some(sni) = params.get("sni").filter(|s| !s.is_empty()) {
        cfg.insert("servername".into(), json!(sni));
    }
    if let Some(fp) = params.get("fp").filter(|s| !s.is_empty()) {
        cfg.insert("client-fingerprint".into(), json!(fp));
    }
    if security.eq_ignore_ascii_case("reality") {
        let mut reality = JsonMap::new();
        if let Some(pbk) = params.get("pbk").filter(|s| !s.is_empty()) {
            reality.insert("public-key".into(), json!(pbk));
        }
        if let Some(sid) = params.get("sid").filter(|s| !s.is_empty()) {
            reality.insert("short-id".into(), json!(sid));
        }
        if !reality.is_empty() {
            cfg.insert("reality-opts".into(), JsonValue::Object(reality));
        }
    }

    let net_type = params.get("type").map(|s| s.as_str()).unwrap_or("tcp");
    if net_type == "ws" {
        cfg.insert("network".into(), json!("ws"));
        let mut ws_opts = JsonMap::new();
        if let Some(path) = params.get("path").filter(|s| !s.is_empty()) {
            ws_opts.insert("path".into(), json!(path));
        }
        if let Some(host) = params.get("host").filter(|s| !s.is_empty()) {
            ws_opts.insert("headers".into(), json!({ "Host": host }));
        }
        if !ws_opts.is_empty() {
            cfg.insert("ws-opts".into(), JsonValue::Object(ws_opts));
        }
    } else if net_type == "grpc" {
        cfg.insert("network".into(), json!("grpc"));
        if let Some(svc) = params.get("serviceName").filter(|s| !s.is_empty()) {
            cfg.insert("grpc-opts".into(), json!({ "grpc-service-name": svc }));
        }
    }

    Some(ProxyNode {
        name,
        protocol: "vless".to_string(),
        server,
        port,
        subscription_id: subscription_id.to_string(),
        raw_config: JsonValue::Object(cfg),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    })
}

/// 解析 trojan:// 分享链接
fn parse_trojan_uri(uri: &str, subscription_id: &str) -> Option<ProxyNode> {
    let parsed = Url::parse(uri).ok()?;
    let server = parsed.host_str()?.to_string();
    let port = parsed.port().unwrap_or(443);
    let password = percent_decode_str(parsed.username()).decode_utf8_lossy().to_string();
    if password.is_empty() {
        return None;
    }

    let params: HashMap<String, String> = parsed
        .query_pairs()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();

    let name = parsed
        .fragment()
        .map(|f| percent_decode_str(f).decode_utf8_lossy().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("Trojan {}:{}", server, port));

    let mut cfg = JsonMap::new();
    cfg.insert("name".into(), json!(name));
    cfg.insert("type".into(), json!("trojan"));
    cfg.insert("server".into(), json!(server));
    cfg.insert("port".into(), json!(port));
    cfg.insert("password".into(), json!(password));
    cfg.insert("udp".into(), json!(false));

    if let Some(sni) = params.get("sni").or_else(|| params.get("peer")).filter(|s| !s.is_empty()) {
        cfg.insert("sni".into(), json!(sni));
    }
    if params
        .get("allowInsecure")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
    {
        cfg.insert("skip-cert-verify".into(), json!(true));
    }
    if params.get("type").map(|s| s.as_str()) == Some("ws") {
        cfg.insert("network".into(), json!("ws"));
        let mut ws_opts = JsonMap::new();
        if let Some(path) = params.get("path").filter(|s| !s.is_empty()) {
            ws_opts.insert("path".into(), json!(path));
        }
        if let Some(host) = params.get("host").filter(|s| !s.is_empty()) {
            ws_opts.insert("headers".into(), json!({ "Host": host }));
        }
        if !ws_opts.is_empty() {
            cfg.insert("ws-opts".into(), JsonValue::Object(ws_opts));
        }
    }

    Some(ProxyNode {
        name,
        protocol: "trojan".to_string(),
        server,
        port,
        subscription_id: subscription_id.to_string(),
        raw_config: JsonValue::Object(cfg),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    })
}

/// 解析 hysteria2:// 或 hy2:// 分享链接
fn parse_hysteria2_uri(uri: &str, subscription_id: &str) -> Option<ProxyNode> {
    let normalized = if let Some(rest) = uri.strip_prefix("hy2://") {
        format!("hysteria2://{}", rest)
    } else {
        uri.to_string()
    };
    let parsed = Url::parse(&normalized).ok()?;
    let server = parsed.host_str()?.to_string();
    let port = parsed.port().unwrap_or(443);
    let password = percent_decode_str(parsed.username()).decode_utf8_lossy().to_string();
    if password.is_empty() {
        return None;
    }

    let params: HashMap<String, String> = parsed
        .query_pairs()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();

    let name = parsed
        .fragment()
        .map(|f| percent_decode_str(f).decode_utf8_lossy().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("Hysteria2 {}:{}", server, port));

    let mut cfg = JsonMap::new();
    cfg.insert("name".into(), json!(name));
    cfg.insert("type".into(), json!("hysteria2"));
    cfg.insert("server".into(), json!(server));
    cfg.insert("port".into(), json!(port));
    cfg.insert("password".into(), json!(password));

    if let Some(sni) = params.get("sni").filter(|s| !s.is_empty()) {
        cfg.insert("sni".into(), json!(sni));
    }
    if params
        .get("insecure")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
    {
        cfg.insert("skip-cert-verify".into(), json!(true));
    }
    if let Some(obfs) = params.get("obfs").filter(|s| !s.is_empty()) {
        cfg.insert("obfs".into(), json!(obfs));
    }
    if let Some(obfs_pw) = params.get("obfs-password").filter(|s| !s.is_empty()) {
        cfg.insert("obfs-password".into(), json!(obfs_pw));
    }

    Some(ProxyNode {
        name,
        protocol: "hysteria2".to_string(),
        server,
        port,
        subscription_id: subscription_id.to_string(),
        raw_config: JsonValue::Object(cfg),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    })
}

/// 解析 tuic:// 分享链接
fn parse_tuic_uri(uri: &str, subscription_id: &str) -> Option<ProxyNode> {
    let parsed = Url::parse(uri).ok()?;
    let server = parsed.host_str()?.to_string();
    let port = parsed.port().unwrap_or(443);
    let uuid = percent_decode_str(parsed.username()).decode_utf8_lossy().to_string();
    let password = parsed
        .password()
        .map(|p| percent_decode_str(p).decode_utf8_lossy().to_string())
        .unwrap_or_default();
    if uuid.is_empty() {
        return None;
    }

    let params: HashMap<String, String> = parsed
        .query_pairs()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();

    let name = parsed
        .fragment()
        .map(|f| percent_decode_str(f).decode_utf8_lossy().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("TUIC {}:{}", server, port));

    let mut cfg = JsonMap::new();
    cfg.insert("name".into(), json!(name));
    cfg.insert("type".into(), json!("tuic"));
    cfg.insert("server".into(), json!(server));
    cfg.insert("port".into(), json!(port));
    cfg.insert("uuid".into(), json!(uuid));
    cfg.insert("password".into(), json!(password));

    if let Some(sni) = params.get("sni").filter(|s| !s.is_empty()) {
        cfg.insert("sni".into(), json!(sni));
    }
    if let Some(cc) = params.get("congestion_control").filter(|s| !s.is_empty()) {
        cfg.insert("congestion-controller".into(), json!(cc));
    }

    Some(ProxyNode {
        name,
        protocol: "tuic".to_string(),
        server,
        port,
        subscription_id: subscription_id.to_string(),
        raw_config: JsonValue::Object(cfg),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    })
}

/// 解析 socks5:// 或 http:// 基础代理链接
fn parse_basic_proxy_uri(uri: &str, protocol: &str, subscription_id: &str) -> Option<ProxyNode> {
    let parsed = Url::parse(uri).ok()?;
    let server = parsed.host_str()?.to_string();
    let port = parsed.port()?;
    let name = parsed
        .fragment()
        .map(|f| percent_decode_str(f).decode_utf8_lossy().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{} {}:{}", protocol.to_uppercase(), server, port));

    let mut cfg = JsonMap::new();
    cfg.insert("name".into(), json!(name));
    cfg.insert("type".into(), json!(protocol));
    cfg.insert("server".into(), json!(server));
    cfg.insert("port".into(), json!(port));

    let username = percent_decode_str(parsed.username()).decode_utf8_lossy().to_string();
    if !username.is_empty() {
        cfg.insert("username".into(), json!(username));
    }
    if let Some(password) = parsed.password() {
        cfg.insert(
            "password".into(),
            json!(percent_decode_str(password).decode_utf8_lossy().to_string()),
        );
    }

    Some(ProxyNode {
        name,
        protocol: protocol.to_string(),
        server,
        port,
        subscription_id: subscription_id.to_string(),
        raw_config: JsonValue::Object(cfg),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    })
}

/// 兼容标准 / URL-safe / 无填充的 Base64 解码
fn decode_base64_flex(input: &str) -> Option<Vec<u8>> {
    let compact: String = input.chars().filter(|c| !c.is_whitespace()).collect();
    STANDARD
        .decode(&compact)
        .or_else(|_| STANDARD_NO_PAD.decode(&compact))
        .or_else(|_| URL_SAFE.decode(&compact))
        .or_else(|_| URL_SAFE_NO_PAD.decode(&compact))
        .ok()
}

/// 拆分 `host:port`（兼容 IPv6 `[::1]:443`）
fn split_host_port(hostport: &str) -> Option<(String, u16)> {
    let cleaned = hostport.trim().trim_end_matches('/');
    if let Some(rest) = cleaned.strip_prefix('[') {
        let (host, port_part) = rest.split_once("]:")?;
        let port = port_part.parse::<u16>().ok()?;
        Some((host.to_string(), port))
    } else {
        let (host, port_part) = cleaned.rsplit_once(':')?;
        let port = port_part.parse::<u16>().ok()?;
        Some((host.to_string(), port))
    }
}

/// 将 JSON 数字或字符串端口号转换为 u16
fn json_to_u16(val: &JsonValue) -> Option<u16> {
    val.as_u64()
        .or_else(|| val.as_str().and_then(|s| s.parse::<u64>().ok()))
        .and_then(|n| u16::try_from(n).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_subscription_userinfo() {
        let header = "upload=1073741824; download=2147483648; total=107374182400; expire=1798761600";
        let info = parse_subscription_userinfo(header).expect("应成功解析流量头");
        assert_eq!(info.upload, 1073741824);
        assert_eq!(info.download, 2147483648);
        assert_eq!(info.total, 107374182400);
        assert_eq!(info.expire, Some(1798761600));
    }

    #[test]
    fn test_parse_clash_yaml_and_deduplicate() {
        let yaml = r#"
proxies:
  - name: "美国 洛杉矶 01"
    type: trojan
    server: us1.example.com
    port: 443
    password: secret
  - name: "美国 洛杉矶 01"
    type: ss
    server: us2.example.com
    port: 8388
    cipher: aes-256-gcm
    password: pass
"#;
        let mut nodes = parse_nodes_from_content(yaml, "sub-1").unwrap();
        assert_eq!(nodes.len(), 2);
        deduplicate_nodes(&mut nodes);
        assert_eq!(nodes[0].name, "美国 洛杉矶 01");
        assert_eq!(nodes[1].name, "美国 洛杉矶 01 (2)");
        assert_eq!(
            nodes[1].raw_config.get("name").and_then(|v| v.as_str()),
            Some("美国 洛杉矶 01 (2)")
        );
    }

    #[test]
    fn test_parse_base64_share_links() {
        let ss_user = STANDARD.encode("aes-256-gcm:mypass");
        let lines = format!(
            "ss://{}@jp.example.com:8388#%E6%97%A5%E6%9C%AC%20%E4%B8%9C%E4%BA%AC%2003\nhy2://pass123@uk.example.com:443?sni=uk.example.com#%E8%8B%B1%E5%9B%BD%20%E4%BC%A6%E6%95%A6%2001\n",
            ss_user
        );
        let b64 = STANDARD.encode(lines);
        let nodes = parse_nodes_from_content(&b64, "sub-2").unwrap();
        assert_eq!(nodes.len(), 2);
        assert_eq!(nodes[0].name, "日本 东京 03");
        assert_eq!(nodes[0].protocol, "ss");
        assert_eq!(nodes[1].name, "英国 伦敦 01");
        assert_eq!(nodes[1].protocol, "hysteria2");
    }

    #[test]
    fn test_parse_quick_landing_residential_shorthand() {
        let n1 = parse_quick_landing_node(
            "154.17.6.170:1080:demo:p@ss:word",
            Some("socks5"),
            Some("美国家宽 01"),
            "quick",
        )
        .unwrap();
        assert_eq!(n1.name, "美国家宽 01");
        assert_eq!(n1.protocol, "socks5");
        assert_eq!(n1.server, "154.17.6.170");
        assert_eq!(n1.port, 1080);
        assert_eq!(n1.raw_config["username"], "demo");
        assert_eq!(n1.raw_config["password"], "p@ss:word");

        let n2 = parse_quick_landing_node("alice:123456@203.0.113.5:8080#英国住宅", Some("http"), None, "quick")
            .unwrap();
        assert_eq!(n2.name, "英国住宅");
        assert_eq!(n2.protocol, "http");
        assert_eq!(n2.server, "203.0.113.5");
        assert_eq!(n2.port, 8080);
        assert_eq!(n2.raw_config["username"], "alice");
    }
}
