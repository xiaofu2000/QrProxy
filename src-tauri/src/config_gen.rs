use std::collections::{HashMap, HashSet};

use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};
use serde_yaml::{Mapping, Value as YamlValue};

use crate::models::{
    AppConfig, ChainHop, PortMapping, PortMode, ProxyNode, OUTBOUND_INTERFACE_AUTO,
};

/// DNS URL Fragment（`#<网卡名>`）中需要百分号编码的字符集，兼容 Windows 含空格或中文的网卡名
const DNS_FRAGMENT_ENCODE_SET: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'#')
    .add(b'&')
    .add(b'=')
    .add(b'%')
    .add(b'?');

/// 允许的最大链式跳数（前置中转 -> 中转 -> 最终落地）
const MAX_CHAIN_HOPS: usize = 3;

/// 生成指定端口对应的 mihomo listener 名称（也是 `/connections` 中的 `inboundName`）
pub fn listener_name_for_port(port: u16) -> String {
    format!("port-{}", port)
}

/// 生成指定端口对应的 mihomo 最终出口策略组名称
pub fn group_name_for_port(port: u16) -> String {
    format!("grp-port-{}", port)
}

/// 链式代理第 1 跳（前置中转）的策略组名称
pub fn hop1_group_name_for_port(port: u16) -> String {
    format!("grp-port-{}-hop1", port)
}

/// 链式代理第 `hop_index + 1` 跳（`hop_index >= 1`）的派生代理副本名称
fn chain_proxy_name(port: u16, hop_index: usize) -> String {
    format!("__chain-{}-hop{}", port, hop_index + 1)
}

/// 若端口为多跳链式代理，返回最终落地派生代理名称（用于端到端链式测速）
pub fn chain_exit_proxy_name(port: u16, hop_count: usize) -> Option<String> {
    if hop_count >= 2 {
        Some(chain_proxy_name(port, hop_count - 1))
    } else {
        None
    }
}

/// 校验端口链路配置是否合法（跳数、节点存在性、防循环引用、自动筛选非空）
pub fn validate_chain_hops(hops: &[ChainHop], nodes: &[ProxyNode]) -> Result<(), String> {
    if hops.is_empty() {
        return Err("端口至少需要配置 1 个出口节点".to_string());
    }
    if hops.len() > MAX_CHAIN_HOPS {
        return Err(format!("链式代理最多支持 {} 跳", MAX_CHAIN_HOPS));
    }

    let valid_names: HashSet<&str> = nodes.iter().map(|n| n.name.as_str()).collect();
    let mut used_fixed: HashSet<String> = HashSet::new();

    // 先收集后续中转/落地跳（下标 1..n），保证它们全部是有效且不重复的固定节点
    for (idx, hop) in hops.iter().enumerate().skip(1) {
        if hop.mode != PortMode::Fixed {
            return Err(format!("第 {} 跳必须为固定节点", idx + 1));
        }
        let target =
            fixed_node_name(hop).ok_or_else(|| format!("第 {} 跳尚未选择节点", idx + 1))?;
        if !valid_names.contains(target) {
            return Err(format!("第 {} 跳选中的节点「{}」不存在", idx + 1, target));
        }
        if !used_fixed.insert(target.to_string()) {
            return Err(format!(
                "同一条链路不能重复选择节点「{}」（会形成循环代理）",
                target
            ));
        }
    }

    // 再校验第 0 跳（单跳出口或链式前置中转）
    let first = &hops[0];
    match first.mode {
        PortMode::Fixed => {
            let target = fixed_node_name(first).ok_or_else(|| {
                if hops.len() > 1 {
                    "第 1 跳（前置中转）必须选择一个节点".to_string()
                } else {
                    "固定节点模式下必须选择一个出口节点".to_string()
                }
            })?;
            if !valid_names.contains(target) {
                return Err(format!("选中的节点「{}」不存在，请先添加或刷新订阅", target));
            }
            if !used_fixed.insert(target.to_string()) {
                return Err(format!(
                    "前置中转与落地节点不能同为「{}」（会形成循环代理）",
                    target
                ));
            }
        }
        PortMode::AutoFastest => {
            if auto_candidates_excluding(nodes, first, &used_fixed).is_empty() {
                return Err(format!(
                    "地区筛选「{}」下没有匹配到可用的前置节点（已自动排除下游落地节点）",
                    region_label(first)
                ));
            }
        }
    }

    Ok(())
}

/// 根据地区筛选关键词判断节点是否匹配
///
/// 支持中文常用地区名自动扩展常见英文/国家代码/旗帜匹配，
/// 也支持用户输入自定义关键词（大小写不敏感）。
fn match_region_filter(node_name: &str, region_filter: Option<&str>) -> bool {
    let filter = match region_filter {
        Some(f) if !f.trim().is_empty() && f.trim() != "全部" => f.trim(),
        _ => return true,
    };

    let upper = node_name.to_ascii_uppercase();
    let presets: &[(&str, &[&str])] = &[
        (
            "香港",
            &["香港", "HK", "HONG KONG", "HONGKONG", "🇭🇰"],
        ),
        (
            "日本",
            &["日本", "JP", "JAPAN", "TOKYO", "OSAKA", "东京", "大阪", "🇯🇵"],
        ),
        (
            "美国",
            &[
                "美国",
                "US",
                "USA",
                "UNITED STATES",
                "LOS ANGELES",
                "SAN JOSE",
                "SEATTLE",
                "SILICON",
                "NEW YORK",
                "DALLAS",
                "CHICAGO",
                "洛杉矶",
                "圣何塞",
                "西雅图",
                "纽约",
                "🇺🇸",
            ],
        ),
        (
            "新加坡",
            &["新加坡", "狮城", "SG", "SINGAPORE", "🇸🇬"],
        ),
        (
            "台湾",
            &["台湾", "TW", "TAIWAN", "TAIPEI", "台北", "🇹🇼"],
        ),
        (
            "英国",
            &["英国", "UK", "GB", "LONDON", "BRITAIN", "伦敦", "🇬🇧"],
        ),
        (
            "韩国",
            &["韩国", "KR", "KOREA", "SEOUL", "首尔", "🇰🇷"],
        ),
        (
            "德国",
            &["德国", "DE", "GERMANY", "FRANKFURT", "法兰克福", "🇩🇪"],
        ),
    ];

    for (region, keywords) in presets {
        if *region == filter {
            return keywords.iter().any(|kw| {
                if kw.is_ascii() {
                    contains_ascii_token(&upper, kw)
                } else {
                    node_name.contains(kw)
                }
            });
        }
    }

    // 自定义关键词：支持用 `|` 分隔多个关键词
    filter.split('|').any(|part| {
        let p = part.trim();
        !p.is_empty() && node_name.to_lowercase().contains(&p.to_lowercase())
    })
}

/// 检查节点名中是否包含 ASCII 关键词（对 2 字符国家码做词边界判断，减少误匹配）
fn contains_ascii_token(upper_name: &str, keyword: &str) -> bool {
    if keyword.len() > 2 {
        return upper_name.contains(keyword);
    }
    let bytes = upper_name.as_bytes();
    let kw_bytes = keyword.as_bytes();
    let mut start = 0;
    while let Some(pos) = upper_name[start..].find(keyword) {
        let abs_pos = start + pos;
        let left_ok = abs_pos == 0 || !bytes[abs_pos - 1].is_ascii_alphabetic();
        let right_idx = abs_pos + kw_bytes.len();
        let right_ok = right_idx >= bytes.len() || !bytes[right_idx].is_ascii_alphabetic();
        if left_ok && right_ok {
            return true;
        }
        start = abs_pos + 1;
    }
    false
}

/// 筛选出某个“自动选最快”端口可用的候选节点名称列表
fn resolve_auto_candidates(nodes: &[ProxyNode], region_filter: Option<&str>) -> Vec<String> {
    nodes
        .iter()
        .filter(|n| match_region_filter(&n.name, region_filter))
        .map(|n| n.name.clone())
        .collect()
}

/// “自动选最快”跳的候选节点名称列表，并排除链路下游已占用的节点（防止循环引用）
fn auto_candidates_excluding(
    nodes: &[ProxyNode],
    hop: &ChainHop,
    excluded_nodes: &HashSet<String>,
) -> Vec<String> {
    resolve_auto_candidates(nodes, hop.region_filter.as_deref())
        .into_iter()
        .filter(|n| !excluded_nodes.contains(n))
        .collect()
}

/// 固定节点跳选中的节点名称（去除首尾空白，未选择时为 None）
fn fixed_node_name(hop: &ChainHop) -> Option<&str> {
    hop.node_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

/// 用于提示文字的地区筛选描述（未填写时为「全部」）
fn region_label(hop: &ChainHop) -> &str {
    hop.region_filter
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("全部")
}

/// 配置生成结果：包含 YAML 字符串、真正生效的监听端口列表与解析后的物理出站网卡
#[derive(Debug, Clone)]
pub struct GeneratedMihomoConfig {
    pub yaml: String,
    /// 本次配置中实际创建的监听端口号列表
    pub active_ports: Vec<u16>,
    /// 本次配置实际绑定的物理出站网卡（自动模式已解析为具体网卡名）
    pub resolved_outbound_interface: Option<String>,
    /// 跳过未生效的端口或自动网卡回退提示（用于中文日志）
    pub warnings: Vec<String>,
}

/// 解析最终生效的物理出站网卡：
/// - `"auto"` 模式使用自动探测到的活跃物理网卡；若未探测到则回退跟随系统路由并给出告警
/// - 具体网卡名直接使用
/// - 空值表示显式跟随系统路由
pub fn resolve_effective_outbound_interface(
    configured: Option<&str>,
    detected_physical: Option<&str>,
) -> (Option<String>, Option<String>) {
    let trimmed = configured.map(str::trim).filter(|s| !s.is_empty());
    match trimmed {
        Some(val) if val.eq_ignore_ascii_case(OUTBOUND_INTERFACE_AUTO) => {
            match detected_physical.map(str::trim).filter(|s| !s.is_empty()) {
                Some(iface) => (Some(iface.to_string()), None),
                None => (
                    None,
                    Some("未检测到可用的活跃物理网卡，本次出站暂时回退为跟随系统路由".to_string()),
                ),
            }
        }
        Some(custom) => (Some(custom.to_string()), None),
        None => (None, None),
    }
}

/// 根据应用配置生成 mihomo 运行时 YAML 配置（不依赖宿主机网卡探测，便于纯单元测试）
pub fn generate_runtime_yaml(
    config: &AppConfig,
    controller_addr: &str,
    secret: &str,
) -> Result<GeneratedMihomoConfig, String> {
    generate_runtime_yaml_with_detected_interface(config, controller_addr, secret, None)
}

/// 根据应用配置与探测到的默认物理网卡生成 mihomo 运行时 YAML 配置
///
/// 核心原则：
/// 1. 不配置全局 `port` / `mixed-port` / `tun`，显式关闭 `ipv6`，不修改系统代理；
/// 2. 每个启用端口生成独立的 `mixed` listener（同时支持 HTTP 与 SOCKS5）及专属策略组；
/// 3. 固定节点模式使用 `select` 策略组（目标节点排首位且不含 DIRECT），
///    节点故障即断开绝不偷偷换出口，同时支持通过 REST API 热切换节点；
/// 4. 自动选最快模式使用 `url-test` 策略组，按地区筛选候选节点并自动选择最低延迟节点；
/// 5. 端口内完全不分流，进入该端口的所有流量直接绑定出口策略组；
/// 6. 始终启用内核内置加密 DoH（不监听本地 DNS 端口，且不对目标兜底使用国内 DNS）；
///    绑定物理出站网卡时为所有 DNS 服务器追加 `#<网卡名>` 强制走该网卡直出，未绑定或回退时仍保留加密 DoH 兜底；
///    WireGuard 节点强制开启 `remote-dns-resolve` 走隧道内部解析，防止 L3 节点本地 DNS 泄漏。
pub fn generate_runtime_yaml_with_detected_interface(
    config: &AppConfig,
    controller_addr: &str,
    secret: &str,
    detected_physical_interface: Option<&str>,
) -> Result<GeneratedMihomoConfig, String> {
    let mut root = Mapping::new();
    root.insert(y_str("mode"), y_str("rule"));
    root.insert(y_str("allow-lan"), YamlValue::Bool(false));
    root.insert(y_str("ipv6"), YamlValue::Bool(false));
    root.insert(y_str("log-level"), y_str("info"));
    // 显式关闭 TUN 虚拟网卡，确保绝不接管系统路由
    let mut tun_cfg = Mapping::new();
    tun_cfg.insert(y_str("enable"), YamlValue::Bool(false));
    root.insert(y_str("tun"), YamlValue::Mapping(tun_cfg));
    root.insert(y_str("external-controller"), y_str(controller_addr));
    root.insert(y_str("secret"), y_str(secret));
    root.insert(y_str("unified-delay"), YamlValue::Bool(true));
    root.insert(y_str("tcp-concurrent"), YamlValue::Bool(true));
    root.insert(y_str("find-process-mode"), y_str("off"));

    let enable_udp = config.settings.enable_udp;
    let (resolved_outbound_interface, iface_warning) = resolve_effective_outbound_interface(
        config.settings.outbound_interface.as_deref(),
        detected_physical_interface,
    );
    let outbound_interface = resolved_outbound_interface.as_deref();

    // 始终启用内核内置加密 DNS（不监听本地端口）：
    // - 绑定物理出站网卡时附带 `#<网卡名>`，绕开本机其他全局 VPN 的 FakeIP 劫持；
    // - 跟随系统路由或自动探测回退时仍保留纯 IP 加密 DoH 兜底，避免裸退回系统明文 DNS 泄漏
    root.insert(y_str("dns"), build_dns_config(outbound_interface));

    // 1. 转换全部基础代理节点（若设置了物理出站网卡 en0，仅绑定在基础直出节点上）
    let mut proxies_seq: Vec<YamlValue> = Vec::with_capacity(config.nodes.len());
    let mut valid_node_names: HashSet<String> = HashSet::with_capacity(config.nodes.len());
    let mut ordered_node_names: Vec<String> = Vec::with_capacity(config.nodes.len());
    let mut node_map: HashMap<&str, &ProxyNode> = HashMap::with_capacity(config.nodes.len());

    for node in &config.nodes {
        let mut raw = node.raw_config.clone();
        if let Some(obj) = raw.as_object_mut() {
            obj.insert(
                "name".to_string(),
                serde_json::Value::String(node.name.clone()),
            );
            // 按全局设置显式控制节点 UDP 转发（默认关闭）
            obj.insert("udp".to_string(), serde_json::Value::Bool(enable_udp));
            // 若指定了物理出站网卡（如 en0），绑定到节点出站以绕开本机其他全局 VPN；
            // 若跟随系统路由，移除订阅原始内容中可能自带的 interface-name 防止误绑无效网卡
            if let Some(iface) = outbound_interface {
                obj.insert(
                    "interface-name".to_string(),
                    serde_json::Value::String(iface.to_string()),
                );
            } else {
                obj.remove("interface-name");
            }
            // WireGuard 为三层 IP 隧道，强制开启隧道内远程 DNS 解析，避免目标域名在本地泄漏
            harden_wireguard_dns(obj);
        }
        if let Ok(yaml_node) = serde_yaml::to_value(&raw) {
            proxies_seq.push(yaml_node);
            valid_node_names.insert(node.name.clone());
            ordered_node_names.push(node.name.clone());
            node_map.insert(node.name.as_str(), node);
        }
    }

    // 2. 为每个启用端口生成专属策略组、链式派生节点（如有）与 listener
    let mut groups_seq: Vec<YamlValue> = Vec::new();
    let mut listeners_seq: Vec<YamlValue> = Vec::new();
    let mut active_ports: Vec<u16> = Vec::new();
    let mut warnings: Vec<String> = iface_warning.into_iter().collect();

    for mapping in &config.ports {
        if !mapping.enabled {
            continue;
        }

        let hops = mapping.effective_hops();
        if let Err(err) = validate_chain_hops(&hops, &config.nodes) {
            warnings.push(format!("端口 {} 配置无效（{}），已跳过监听", mapping.port, err));
            continue;
        }

        let group_name = group_name_for_port(mapping.port);

        if hops.len() == 1 {
            // 单跳直出：保持简洁的单策略组结构
            let hop0 = &hops[0];
            let group_value = match build_hop_group(
                mapping.port,
                &group_name,
                hop0,
                &config.nodes,
                &valid_node_names,
                &ordered_node_names,
                &HashSet::new(),
                &config.settings.speed_test_url,
                config.settings.auto_test_interval_sec,
            ) {
                Ok(g) => g,
                Err(warn) => {
                    warnings.push(warn);
                    continue;
                }
            };
            groups_seq.push(group_value);
        } else {
            // 多跳链式代理（2-3 跳）：第 1 跳为前置组，后续各跳派生专属 dialer-proxy 代理副本
            let downstream_names: HashSet<String> = hops
                .iter()
                .skip(1)
                .filter_map(|h| h.node_name.as_deref().map(|s| s.trim().to_string()))
                .collect();

            let hop1_group_name = hop1_group_name_for_port(mapping.port);
            let hop1_group = match build_hop_group(
                mapping.port,
                &hop1_group_name,
                &hops[0],
                &config.nodes,
                &valid_node_names,
                &ordered_node_names,
                &downstream_names,
                &config.settings.speed_test_url,
                config.settings.auto_test_interval_sec,
            ) {
                Ok(g) => g,
                Err(warn) => {
                    warnings.push(warn);
                    continue;
                }
            };

            let mut derived_proxies: Vec<YamlValue> = Vec::with_capacity(hops.len() - 1);
            let mut prev_dialer = hop1_group_name.clone();
            let mut chain_failed = false;

            for (hop_idx, hop) in hops.iter().enumerate().skip(1) {
                let target_name = hop.node_name.as_deref().map(str::trim).unwrap_or("");
                let Some(base_node) = node_map.get(target_name) else {
                    warnings.push(format!(
                        "端口 {} 第 {} 跳节点「{}」不存在，已跳过监听",
                        mapping.port,
                        hop_idx + 1,
                        target_name
                    ));
                    chain_failed = true;
                    break;
                };

                let clone_name = chain_proxy_name(mapping.port, hop_idx);
                let mut raw = base_node.raw_config.clone();
                if let Some(obj) = raw.as_object_mut() {
                    obj.insert("name".to_string(), serde_json::Value::String(clone_name.clone()));
                    obj.insert("udp".to_string(), serde_json::Value::Bool(enable_udp));
                    // 关键：通过 dialer-proxy 出站的后续跳不可带 interface-name，防止与前置通道冲突
                    obj.remove("interface-name");
                    obj.insert(
                        "dialer-proxy".to_string(),
                        serde_json::Value::String(prev_dialer.clone()),
                    );
                    harden_wireguard_dns(obj);
                }

                match serde_yaml::to_value(&raw) {
                    Ok(yaml_node) => {
                        derived_proxies.push(yaml_node);
                        prev_dialer = clone_name;
                    }
                    Err(e) => {
                        warnings.push(format!(
                            "端口 {} 序列化第 {} 跳节点失败：{}",
                            mapping.port,
                            hop_idx + 1,
                            e
                        ));
                        chain_failed = true;
                        break;
                    }
                }
            }

            if chain_failed {
                continue;
            }

            // 最终出口策略组锁定指向链路最后一跳（不含 DIRECT，断线不漏流）
            let mut final_group = Mapping::new();
            final_group.insert(y_str("name"), y_str(&group_name));
            final_group.insert(y_str("type"), y_str("select"));
            final_group.insert(
                y_str("proxies"),
                YamlValue::Sequence(vec![y_str(&prev_dialer)]),
            );

            proxies_seq.extend(derived_proxies);
            groups_seq.push(hop1_group);
            groups_seq.push(YamlValue::Mapping(final_group));
        }

        let listener_value = build_port_listener(mapping, &group_name, enable_udp);
        listeners_seq.push(listener_value);
        active_ports.push(mapping.port);
    }

    root.insert(y_str("proxies"), YamlValue::Sequence(proxies_seq));
    root.insert(y_str("proxy-groups"), YamlValue::Sequence(groups_seq));
    root.insert(y_str("listeners"), YamlValue::Sequence(listeners_seq));
    root.insert(
        y_str("rules"),
        YamlValue::Sequence(vec![y_str("MATCH,REJECT")]),
    );

    let yaml = serde_yaml::to_string(&YamlValue::Mapping(root))
        .map_err(|e| format!("序列化 mihomo 运行时配置失败：{}", e))?;

    Ok(GeneratedMihomoConfig {
        yaml,
        active_ports,
        resolved_outbound_interface,
        warnings,
    })
}

/// 构建单跳或链式第 1 跳对应的策略组（支持排除下游节点以防止循环引用）
#[allow(clippy::too_many_arguments)]
fn build_hop_group(
    port: u16,
    group_name: &str,
    hop: &ChainHop,
    nodes: &[ProxyNode],
    valid_node_names: &HashSet<String>,
    ordered_node_names: &[String],
    excluded_nodes: &HashSet<String>,
    test_url: &str,
    interval_sec: u32,
) -> Result<YamlValue, String> {
    let mut group = Mapping::new();
    group.insert(y_str("name"), y_str(group_name));

    match hop.mode {
        PortMode::Fixed => {
            let target = fixed_node_name(hop)
                .ok_or_else(|| format!("端口 {} 未指定固定节点，已跳过监听", port))?;

            if !valid_node_names.contains(target) {
                return Err(format!(
                    "端口 {} 绑定的节点「{}」在当前订阅中不存在，已跳过监听",
                    port, target
                ));
            }

            // 将当前绑定节点置于首位（启动即默认生效），其余合法候选附后以支持 API 零重载热切换
            let mut proxies: Vec<YamlValue> = Vec::with_capacity(ordered_node_names.len());
            proxies.push(y_str(target));
            for name in ordered_node_names {
                if name != target && !excluded_nodes.contains(name) {
                    proxies.push(y_str(name));
                }
            }

            group.insert(y_str("type"), y_str("select"));
            group.insert(y_str("proxies"), YamlValue::Sequence(proxies));
        }
        PortMode::AutoFastest => {
            let candidates = auto_candidates_excluding(nodes, hop, excluded_nodes);
            if candidates.is_empty() {
                return Err(format!(
                    "端口 {}（自动选最快 · {}）未匹配到任何可用节点，已跳过监听",
                    port,
                    region_label(hop)
                ));
            }

            let proxies: Vec<YamlValue> = candidates.into_iter().map(|n| y_str(&n)).collect();
            group.insert(y_str("type"), y_str("url-test"));
            group.insert(y_str("url"), y_str(test_url));
            group.insert(
                y_str("interval"),
                YamlValue::Number(serde_yaml::Number::from(interval_sec.max(30))),
            );
            group.insert(
                y_str("tolerance"),
                YamlValue::Number(serde_yaml::Number::from(50)),
            );
            group.insert(y_str("lazy"), YamlValue::Bool(false));
            group.insert(y_str("proxies"), YamlValue::Sequence(proxies));
        }
    }

    Ok(YamlValue::Mapping(group))
}

/// 构建单个端口对应的 mihomo mixed listener
fn build_port_listener(mapping: &PortMapping, group_name: &str, enable_udp: bool) -> YamlValue {
    let mut listener = Mapping::new();
    listener.insert(y_str("name"), y_str(&listener_name_for_port(mapping.port)));
    listener.insert(y_str("type"), y_str("mixed"));
    listener.insert(
        y_str("port"),
        YamlValue::Number(serde_yaml::Number::from(mapping.port)),
    );
    listener.insert(
        y_str("listen"),
        y_str(if mapping.allow_lan {
            "0.0.0.0"
        } else {
            "127.0.0.1"
        }),
    );
    listener.insert(y_str("udp"), YamlValue::Bool(enable_udp));
    listener.insert(y_str("proxy"), y_str(group_name));

    if mapping.auth_enabled {
        let user = mapping.username.as_deref().unwrap_or("").trim();
        let pass = mapping.password.as_deref().unwrap_or("");
        if !user.is_empty() {
            let mut auth_entry = Mapping::new();
            auth_entry.insert(y_str("username"), y_str(user));
            auth_entry.insert(y_str("password"), y_str(pass));
            listener.insert(
                y_str("users"),
                YamlValue::Sequence(vec![YamlValue::Mapping(auth_entry)]),
            );
        }
    }

    YamlValue::Mapping(listener)
}

/// 对 WireGuard（L3 协议）节点强制开启远程 DNS 解析，防止访问目标网站时触发本地 DNS 泄漏
fn harden_wireguard_dns(obj: &mut serde_json::Map<String, serde_json::Value>) {
    let is_wireguard = obj
        .get("type")
        .and_then(|v| v.as_str())
        .map(|t| t.eq_ignore_ascii_case("wireguard"))
        .unwrap_or(false);
    if !is_wireguard {
        return;
    }

    obj.entry("remote-dns-resolve".to_string())
        .or_insert(serde_json::Value::Bool(true));

    let has_dns = obj
        .get("dns")
        .and_then(|v| v.as_array())
        .map(|arr| !arr.is_empty())
        .unwrap_or(false);
    if !has_dns {
        obj.insert(
            "dns".to_string(),
            serde_json::Value::Array(vec![
                serde_json::Value::String("1.1.1.1".to_string()),
                serde_json::Value::String("8.8.8.8".to_string()),
            ]),
        );
    }
}

/// 为内核生成内置加密 DNS 配置（仅用于内核内部解析域名，绝不监听本地 DNS 端口）
///
/// 职责隔离：
/// - `default-nameserver`：引导解析器；
/// - `proxy-server-nameserver`（仅解析代理服务器自身域名）：采用国内+海外纯 IP 加密 DoH，
///   既避免明文 UDP 53 投毒，又确保节点在国内外均可顺利建连；
/// - `nameserver`（常规兜底解析）：仅使用海外纯 IP 加密 DoH，绝不放国内 DNS，防止目标域名走国内解析泄漏。
///
/// 若指定了物理出站网卡，则为全部 DNS 服务器追加 `#<网卡名>` 强制走该物理网卡直出以绕开其他 VPN 的 FakeIP 劫持；
/// 未绑定网卡（跟随系统路由或自动探测回退）时不附加网卡后缀，仍保持加密 DoH 与海外兜底。
fn build_dns_config(outbound_interface: Option<&str>) -> YamlValue {
    let iface_suffix = outbound_interface
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|iface| {
            let encoded = utf8_percent_encode(iface, DNS_FRAGMENT_ENCODE_SET).to_string();
            format!("#{}", encoded)
        })
        .unwrap_or_default();

    let with_suffix = |base: &str| y_str(&format!("{}{}", base, iface_suffix));

    let default_servers = vec![
        with_suffix("223.5.5.5"),
        with_suffix("119.29.29.29"),
        with_suffix("1.1.1.1"),
    ];
    let proxy_server_doh = vec![
        with_suffix("https://223.5.5.5/dns-query"),
        with_suffix("https://1.12.12.12/dns-query"),
        with_suffix("https://1.1.1.1/dns-query"),
    ];
    let global_doh = vec![
        with_suffix("https://1.1.1.1/dns-query"),
        with_suffix("https://8.8.8.8/dns-query"),
    ];

    let mut dns = Mapping::new();
    dns.insert(y_str("enable"), YamlValue::Bool(true));
    dns.insert(y_str("ipv6"), YamlValue::Bool(false));
    dns.insert(y_str("enhanced-mode"), y_str("redir-host"));
    dns.insert(
        y_str("default-nameserver"),
        YamlValue::Sequence(default_servers),
    );
    dns.insert(
        y_str("proxy-server-nameserver"),
        YamlValue::Sequence(proxy_server_doh),
    );
    dns.insert(y_str("nameserver"), YamlValue::Sequence(global_doh));
    YamlValue::Mapping(dns)
}

fn y_str(s: &str) -> YamlValue {
    YamlValue::String(s.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AppSettings, DelayStatus};
    use serde_json::json;

    fn socks5_node(name: &str, port: u16) -> ProxyNode {
        ProxyNode {
            name: name.to_string(),
            protocol: "socks5".to_string(),
            server: "127.0.0.1".to_string(),
            port,
            subscription_id: "sub-1".to_string(),
            raw_config: json!({
                "name": name,
                "type": "socks5",
                "server": "127.0.0.1",
                "port": port
            }),
            delay_ms: None,
            delay_status: DelayStatus::Untested,
        }
    }

    fn sample_nodes() -> Vec<ProxyNode> {
        vec![
            socks5_node("美国 洛杉矶 01", 10801),
            socks5_node("日本 东京 03", 10802),
            socks5_node("US San Jose 02", 10803),
        ]
    }

    #[test]
    fn test_region_matching() {
        assert!(match_region_filter("美国 洛杉矶 01", Some("美国")));
        assert!(match_region_filter("US San Jose 02", Some("美国")));
        assert!(!match_region_filter("日本 东京 03", Some("美国")));
        assert!(!match_region_filter("Australia 01", Some("美国"))); // 避免 AUS 误匹配 US
        assert!(match_region_filter("日本 东京 03", Some("日本")));
        assert!(match_region_filter("日本 东京 03", None));
    }

    #[test]
    fn test_generate_runtime_yaml_fixed_and_auto() {
        let mut settings = AppSettings::default();
        // 默认值应为自动绑定活跃物理网卡
        assert_eq!(
            settings.outbound_interface.as_deref(),
            Some(OUTBOUND_INTERFACE_AUTO)
        );
        // 先验证显式跟随系统路由时不写 interface-name，但依然启用无网卡后缀的内置加密 DoH 兜底
        settings.outbound_interface = None;

        let cfg = AppConfig {
            nodes: sample_nodes(),
            subscriptions: vec![],
            settings,
            ports: vec![
                PortMapping {
                    id: "p1".into(),
                    port: 8888,
                    name: "主力".into(),
                    enabled: true,
                    mode: PortMode::Fixed,
                    node_name: Some("日本 东京 03".into()),
                    region_filter: None,
                    chain_hops: vec![],
                    allow_lan: false,
                    auth_enabled: false,
                    username: None,
                    password: None,
                },
                PortMapping {
                    id: "p2".into(),
                    port: 9000,
                    name: "美区自动".into(),
                    enabled: true,
                    mode: PortMode::AutoFastest,
                    node_name: None,
                    region_filter: Some("美国".into()),
                    chain_hops: vec![],
                    allow_lan: true,
                    auth_enabled: true,
                    username: Some("demo".into()),
                    password: Some("123456".into()),
                },
                PortMapping {
                    id: "p3".into(),
                    port: 7001,
                    name: "停用".into(),
                    enabled: false,
                    mode: PortMode::Fixed,
                    node_name: Some("美国 洛杉矶 01".into()),
                    region_filter: None,
                    chain_hops: vec![],
                    allow_lan: false,
                    auth_enabled: false,
                    username: None,
                    password: None,
                },
            ],
        };

        let gen = generate_runtime_yaml(&cfg, "127.0.0.1:19999", "abc").unwrap();
        assert_eq!(gen.active_ports, vec![8888, 9000]);
        assert!(gen.warnings.is_empty());
        assert!(gen.yaml.contains("port-8888"));
        assert!(gen.yaml.contains("port-9000"));
        assert!(!gen.yaml.contains("port-7001"));
        assert!(gen.yaml.contains("username: demo"));
        assert!(gen.yaml.contains("listen: 0.0.0.0"));
        assert!(gen.yaml.contains("listen: 127.0.0.1"));
        assert!(gen.yaml.contains("ipv6: false"));
        assert!(gen.yaml.contains("tun:\n  enable: false"));
        assert!(gen.yaml.contains("udp: false"));
        assert!(!gen.yaml.contains("udp: true"));

        // 验证未指定物理出站网卡时仍保留内置加密 DoH 兜底（无 #网卡 后缀、不监听本地端口、兜底不含国内 DNS）
        assert!(!gen.yaml.contains("interface-name:"));
        let parsed_no_iface: YamlValue = serde_yaml::from_str(&gen.yaml).unwrap();
        assert_eq!(parsed_no_iface["dns"]["enable"].as_bool(), Some(true));
        assert_eq!(parsed_no_iface["dns"]["ipv6"].as_bool(), Some(false));
        assert_eq!(
            parsed_no_iface["dns"]["enhanced-mode"].as_str(),
            Some("redir-host")
        );
        assert!(parsed_no_iface["dns"].get("listen").is_none());
        let no_iface_proxy_ns = parsed_no_iface["dns"]["proxy-server-nameserver"]
            .as_sequence()
            .expect("未绑定网卡时也应生成 proxy-server-nameserver");
        assert!(no_iface_proxy_ns
            .iter()
            .any(|v| v.as_str() == Some("https://223.5.5.5/dns-query")));
        assert!(no_iface_proxy_ns
            .iter()
            .all(|v| !v.as_str().unwrap_or("").contains('#')));
        let no_iface_general_ns = parsed_no_iface["dns"]["nameserver"]
            .as_sequence()
            .expect("未绑定网卡时也应生成 nameserver");
        assert!(no_iface_general_ns
            .iter()
            .all(|v| !v.as_str().unwrap_or("").contains("223.5.5.5")
                && !v.as_str().unwrap_or("").contains("1.12.12.12")
                && !v.as_str().unwrap_or("").contains('#')));
        assert!(no_iface_general_ns
            .iter()
            .any(|v| v.as_str() == Some("https://1.1.1.1/dns-query")));

        // 验证 auto 模式未探测到物理网卡回退跟随系统路由时，同样保留内置加密 DoH 兜底并移除脏 interface-name
        let mut cfg_auto_fallback = cfg.clone();
        cfg_auto_fallback.settings.outbound_interface = Some(OUTBOUND_INTERFACE_AUTO.into());
        if let Some(obj) = cfg_auto_fallback.nodes[0].raw_config.as_object_mut() {
            obj.insert(
                "interface-name".to_string(),
                serde_json::Value::String("stale0".to_string()),
            );
        }
        let gen_fallback = generate_runtime_yaml_with_detected_interface(
            &cfg_auto_fallback,
            "127.0.0.1:19999",
            "abc",
            None,
        )
        .unwrap();
        assert!(gen_fallback.resolved_outbound_interface.is_none());
        assert!(!gen_fallback.warnings.is_empty());
        assert!(!gen_fallback.yaml.contains("stale0"));
        let parsed_fallback: YamlValue = serde_yaml::from_str(&gen_fallback.yaml).unwrap();
        assert_eq!(parsed_fallback["dns"]["enable"].as_bool(), Some(true));
        assert!(parsed_fallback["dns"]["nameserver"]
            .as_sequence()
            .unwrap()
            .iter()
            .any(|v| v.as_str() == Some("https://1.1.1.1/dns-query")));

        // 验证默认 auto 模式能自动解析为探测到的物理网卡 en0
        let mut cfg_auto = cfg.clone();
        cfg_auto.settings.outbound_interface = Some(OUTBOUND_INTERFACE_AUTO.into());
        let gen_auto = generate_runtime_yaml_with_detected_interface(
            &cfg_auto,
            "127.0.0.1:19999",
            "abc",
            Some("en0"),
        )
        .unwrap();
        assert_eq!(gen_auto.resolved_outbound_interface.as_deref(), Some("en0"));
        assert!(gen_auto.warnings.is_empty());
        assert!(gen_auto.yaml.contains("interface-name: en0"));

        // 验证指定物理出站网卡时自动写入节点的 interface-name 以及职责分离的内置 DNS
        let mut cfg_with_iface = cfg.clone();
        cfg_with_iface.settings.outbound_interface = Some("en0".into());
        let gen_iface = generate_runtime_yaml(&cfg_with_iface, "127.0.0.1:19999", "abc").unwrap();
        assert!(gen_iface.yaml.contains("interface-name: en0"));
        let parsed_iface: YamlValue = serde_yaml::from_str(&gen_iface.yaml).unwrap();
        assert_eq!(parsed_iface["dns"]["enable"].as_bool(), Some(true));
        assert_eq!(parsed_iface["dns"]["enhanced-mode"].as_str(), Some("redir-host"));
        assert!(parsed_iface["dns"].get("listen").is_none());
        let proxy_ns = parsed_iface["dns"]["proxy-server-nameserver"]
            .as_sequence()
            .expect("应生成 proxy-server-nameserver");
        assert!(proxy_ns
            .iter()
            .any(|v| v.as_str() == Some("https://223.5.5.5/dns-query#en0")));
        // 目标兜底 nameserver 不应包含国内阿里/腾讯 DNS，避免 DNS 泄漏
        let general_ns = parsed_iface["dns"]["nameserver"]
            .as_sequence()
            .expect("应生成 nameserver");
        assert!(general_ns
            .iter()
            .all(|v| !v.as_str().unwrap_or("").contains("223.5.5.5")));
        assert!(general_ns
            .iter()
            .any(|v| v.as_str() == Some("https://1.1.1.1/dns-query#en0")));

        // 验证含空格的 Windows 网卡名在 DNS Fragment 中会做安全编码
        let mut cfg_win_iface = cfg.clone();
        cfg_win_iface.settings.outbound_interface = Some("Ethernet 2".into());
        let gen_win = generate_runtime_yaml(&cfg_win_iface, "127.0.0.1:19999", "abc").unwrap();
        assert!(gen_win
            .yaml
            .contains("https://223.5.5.5/dns-query#Ethernet%202"));

        // 验证 WireGuard 节点自动加固 remote-dns-resolve 防止 L3 节点本地 DNS 泄漏
        let mut cfg_wg = cfg_with_iface.clone();
        cfg_wg.nodes.push(ProxyNode {
            name: "WG 节点".into(),
            protocol: "wireguard".into(),
            server: "1.2.3.4".into(),
            port: 51820,
            subscription_id: "sub-1".into(),
            raw_config: serde_json::json!({
                "name": "WG 节点",
                "type": "wireguard",
                "server": "1.2.3.4",
                "port": 51820,
                "ip": "10.0.0.2",
                "private-key": "test",
                "public-key": "test"
            }),
            delay_ms: None,
            delay_status: DelayStatus::Untested,
        });
        let gen_wg = generate_runtime_yaml(&cfg_wg, "127.0.0.1:19999", "abc").unwrap();
        let parsed_wg: YamlValue = serde_yaml::from_str(&gen_wg.yaml).unwrap();
        let wg_node = parsed_wg["proxies"]
            .as_sequence()
            .unwrap()
            .iter()
            .find(|p| p["name"].as_str() == Some("WG 节点"))
            .unwrap();
        assert_eq!(wg_node["remote-dns-resolve"].as_bool(), Some(true));
        assert!(wg_node["dns"].as_sequence().unwrap().len() >= 2);
    }

    #[test]
    fn test_generate_chain_2hop_and_3hop_with_en0_isolation() {
        let settings = AppSettings {
            outbound_interface: Some("en0".into()),
            ..Default::default()
        };

        let cfg = AppConfig {
            nodes: sample_nodes(),
            subscriptions: vec![],
            settings,
            ports: vec![
                PortMapping {
                    id: "c2".into(),
                    port: 8889,
                    name: "两跳链式".into(),
                    enabled: true,
                    mode: PortMode::Fixed,
                    node_name: Some("US San Jose 02".into()),
                    region_filter: None,
                    chain_hops: vec![
                        ChainHop {
                            mode: PortMode::Fixed,
                            node_name: Some("日本 东京 03".into()),
                            region_filter: None,
                        },
                        ChainHop {
                            mode: PortMode::Fixed,
                            node_name: Some("US San Jose 02".into()),
                            region_filter: None,
                        },
                    ],
                    allow_lan: false,
                    auth_enabled: false,
                    username: None,
                    password: None,
                },
                PortMapping {
                    id: "c3".into(),
                    port: 8890,
                    name: "三跳链式".into(),
                    enabled: true,
                    mode: PortMode::Fixed,
                    node_name: Some("US San Jose 02".into()),
                    region_filter: None,
                    chain_hops: vec![
                        ChainHop {
                            mode: PortMode::Fixed,
                            node_name: Some("日本 东京 03".into()),
                            region_filter: None,
                        },
                        ChainHop {
                            mode: PortMode::Fixed,
                            node_name: Some("美国 洛杉矶 01".into()),
                            region_filter: None,
                        },
                        ChainHop {
                            mode: PortMode::Fixed,
                            node_name: Some("US San Jose 02".into()),
                            region_filter: None,
                        },
                    ],
                    allow_lan: false,
                    auth_enabled: false,
                    username: None,
                    password: None,
                },
            ],
        };

        let gen = generate_runtime_yaml(&cfg, "127.0.0.1:19999", "abc").unwrap();
        assert_eq!(gen.active_ports, vec![8889, 8890]);
        assert!(gen.warnings.is_empty());

        let parsed: YamlValue = serde_yaml::from_str(&gen.yaml).unwrap();
        let proxies = parsed["proxies"].as_sequence().unwrap();

        // 验证派生的 __chain 节点带有 dialer-proxy 且绝不带 interface-name
        let hop2_8889 = proxies
            .iter()
            .find(|p| p["name"].as_str() == Some("__chain-8889-hop2"))
            .expect("应生成 8889 第 2 跳副本");
        assert_eq!(hop2_8889["dialer-proxy"].as_str(), Some("grp-port-8889-hop1"));
        assert!(hop2_8889.get("interface-name").is_none());

        let hop3_8890 = proxies
            .iter()
            .find(|p| p["name"].as_str() == Some("__chain-8890-hop3"))
            .expect("应生成 8890 第 3 跳副本");
        assert_eq!(hop3_8890["dialer-proxy"].as_str(), Some("__chain-8890-hop2"));
        assert!(hop3_8890.get("interface-name").is_none());

        // 基础前置节点依然保留 interface-name: en0
        let base_jp = proxies
            .iter()
            .find(|p| p["name"].as_str() == Some("日本 东京 03"))
            .unwrap();
        assert_eq!(base_jp["interface-name"].as_str(), Some("en0"));
    }

    #[test]
    fn test_reject_chain_self_loop() {
        let nodes = sample_nodes();
        let bad = vec![
            ChainHop {
                mode: PortMode::Fixed,
                node_name: Some("日本 东京 03".into()),
                region_filter: None,
            },
            ChainHop {
                mode: PortMode::Fixed,
                node_name: Some("日本 东京 03".into()),
                region_filter: None,
            },
        ];
        assert!(validate_chain_hops(&bad, &nodes).is_err());
    }
}
