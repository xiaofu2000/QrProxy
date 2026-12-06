use std::collections::HashMap;

use chrono::Utc;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

use crate::config_gen::{
    chain_exit_proxy_name, group_name_for_port, hop1_group_name_for_port, validate_chain_hops,
};
use crate::models::{
    AppConfig, AppSettings, AppSnapshot, ChainHop, DelayStatus, KernelState, KernelStatus,
    LogEntry, NetworkInterfaceInfo, PortCheckResult, PortMapping, PortMode, PortRuntimeStats,
    PortUpsertInput, ProxyNode, QuickImportResult, Subscription,
};
use crate::port_check::{check_port_available, list_network_interfaces as detect_interfaces};
use crate::subscription::{
    deduplicate_nodes, fetch_subscription, parse_nodes_from_content, parse_quick_landing_node,
};
use crate::AppState;

/// 获取应用完整状态快照（用于初始化和变更后同步）
#[tauri::command]
pub async fn get_app_snapshot(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    build_snapshot(&state).await
}

/// 实时检测某个端口是否可用（同时检查配置重复与系统实际端口占用）
#[tauri::command]
pub async fn check_port(
    state: State<'_, AppState>,
    port: u16,
    allow_lan: bool,
    ignore_port_id: Option<String>,
) -> Result<PortCheckResult, String> {
    let config = state.config.lock().await.clone();
    if let Some(existing) = find_port_conflict(&config.ports, port, ignore_port_id.as_deref()) {
        return Ok(PortCheckResult {
            port,
            available: false,
            reason: Some(format!(
                "端口 {} 已在端口映射列表中存在{}",
                existing.port,
                if existing.name.is_empty() {
                    String::new()
                } else {
                    format!("（{}）", existing.name)
                }
            )),
        });
    }

    let owned = state.mihomo.owned_ports().await;
    Ok(check_port_available(port, allow_lan, &owned))
}

/// 新建或编辑端口映射，并即时同步到 mihomo 内核
#[tauri::command]
pub async fn upsert_port(
    state: State<'_, AppState>,
    input: PortUpsertInput,
) -> Result<AppSnapshot, String> {
    let owned_ports = state.mihomo.owned_ports().await;

    let mut config = state.config.lock().await;

    // 1. 校验端口号合法性与配置内唯一性
    if input.port < 1024 {
        return Err("端口号必须在 1024 - 65535 之间（无需管理员权限）".to_string());
    }
    if find_port_conflict(&config.ports, input.port, input.id.as_deref()).is_some() {
        return Err(format!("端口 {} 已存在，请更换其他端口号", input.port));
    }

    // 2. 规范化链路跳数组（支持单跳与 2-3 跳链式代理）并校验合法性
    let normalized_hops: Vec<ChainHop> = if !input.chain_hops.is_empty() {
        input
            .chain_hops
            .into_iter()
            .map(|h| ChainHop {
                mode: h.mode,
                node_name: trim_to_option(h.node_name),
                region_filter: trim_to_option(h.region_filter),
            })
            .collect()
    } else {
        vec![ChainHop {
            mode: input.mode.clone(),
            node_name: trim_to_option(input.node_name.clone()),
            region_filter: trim_to_option(input.region_filter.clone()),
        }]
    };

    validate_chain_hops(&normalized_hops, &config.nodes)?;

    // 3. 校验鉴权参数
    if input.auth_enabled {
        let user = input.username.as_deref().unwrap_or("").trim();
        let pass = input.password.as_deref().unwrap_or("");
        if user.is_empty() || pass.is_empty() {
            return Err("开启代理认证时，用户名和密码均不能为空".to_string());
        }
    }

    // 4. 若启用该端口，检查本机端口是否被其他进程占用
    if input.enabled {
        let check = check_port_available(input.port, input.allow_lan, &owned_ports);
        if !check.available {
            return Err(check
                .reason
                .unwrap_or_else(|| format!("端口 {} 已被占用", input.port)));
        }
    }

    let is_edit = input.id.is_some();
    let hop_count = normalized_hops.len();
    let mut mapping = PortMapping {
        id: input.id.unwrap_or_else(|| Uuid::new_v4().to_string()),
        port: input.port,
        name: input.name.trim().to_string(),
        enabled: input.enabled,
        // 链路与兼容单跳旧配置的字段由下方 set_chain_hops 统一写入
        mode: PortMode::Fixed,
        node_name: None,
        region_filter: None,
        chain_hops: Vec::new(),
        allow_lan: input.allow_lan,
        auth_enabled: input.auth_enabled,
        username: trim_to_option(input.username),
        password: input.password.filter(|s| !s.is_empty()),
    };
    set_chain_hops(&mut mapping, normalized_hops);

    let previous_mapping = if is_edit {
        config.ports.iter().find(|p| p.id == mapping.id).cloned()
    } else {
        None
    };
    let ports_to_reset =
        ports_requiring_connection_reset_on_upsert(previous_mapping.as_ref(), &mapping);

    if is_edit {
        if let Some(slot) = config.ports.iter_mut().find(|p| p.id == mapping.id) {
            *slot = mapping.clone();
        } else {
            config.ports.push(mapping.clone());
        }
    } else {
        config.ports.push(mapping.clone());
    }

    // 按端口号升序排列，界面展示更整齐
    config.ports.sort_by_key(|p| p.port);
    state.storage.save_config(&config)?;
    let snapshot_cfg = config.clone();
    drop(config);

    state
        .mihomo
        .push_log(
            "info",
            "app",
            format!(
                "{}端口映射 {}（{}，{}）",
                if is_edit { "更新" } else { "新建" },
                mapping.port,
                if hop_count > 1 {
                    format!("{} 跳链式", hop_count)
                } else {
                    "单跳".to_string()
                },
                if mapping.enabled { "已启用" } else { "已停用" }
            ),
        )
        .await;

    sync_kernel_after_config_change(&state, &snapshot_cfg, mapping.enabled).await?;
    close_ports_and_log(&state, &ports_to_reset, "变更端口配置").await;
    build_snapshot(&state).await
}

/// 切换单个端口的启用/停用状态并即时生效
#[tauri::command]
pub async fn toggle_port(
    state: State<'_, AppState>,
    port_id: String,
    enabled: bool,
) -> Result<AppSnapshot, String> {
    let owned_ports = state.mihomo.owned_ports().await;
    let mut config = state.config.lock().await;

    let idx = config
        .ports
        .iter()
        .position(|p| p.id == port_id)
        .ok_or_else(|| "未找到指定的端口映射记录".to_string())?;

    let target_port = config.ports[idx].port;
    let allow_lan = config.ports[idx].allow_lan;
    let hops = config.ports[idx].effective_hops();

    if enabled {
        // 启用前重新检查端口占用与整条链路出口有效性
        let check = check_port_available(target_port, allow_lan, &owned_ports);
        if !check.available {
            return Err(check
                .reason
                .unwrap_or_else(|| format!("端口 {} 已被占用，无法开启", target_port)));
        }
        validate_chain_hops(&hops, &config.nodes)?;
    }

    config.ports[idx].enabled = enabled;
    state.storage.save_config(&config)?;
    let snapshot_cfg = config.clone();
    drop(config);

    state
        .mihomo
        .push_log(
            "info",
            "app",
            format!(
                "端口 {} 已{}",
                target_port,
                if enabled { "开启" } else { "停用" }
            ),
        )
        .await;

    sync_kernel_after_config_change(&state, &snapshot_cfg, enabled).await?;
    if !enabled {
        close_ports_and_log(&state, &[target_port], "停用端口").await;
    }
    build_snapshot(&state).await
}

/// 快捷切换某个端口中指定跳（前置中转或落地出口）的节点
///
/// 第 0 跳固定模式下通过 mihomo REST API 零中断热切换；切换后续落地跳时自动热重载配置生效。
#[tauri::command]
pub async fn switch_port_hop(
    state: State<'_, AppState>,
    port_id: String,
    hop_index: usize,
    node_name: String,
) -> Result<AppSnapshot, String> {
    let mut config = state.config.lock().await;
    if !config.nodes.iter().any(|n| n.name == node_name) {
        return Err(format!("节点「{}」不存在", node_name));
    }

    let idx = config
        .ports
        .iter()
        .position(|p| p.id == port_id)
        .ok_or_else(|| "未找到指定的端口映射记录".to_string())?;

    let mut hops = config.ports[idx].effective_hops();
    if hop_index >= hops.len() {
        return Err("要切换的链路跳索引超出范围".to_string());
    }

    let was_hop0_fixed = hops[0].mode == PortMode::Fixed;
    let is_chain = hops.len() > 1;
    let is_enabled = config.ports[idx].enabled;
    let port_num = config.ports[idx].port;

    hops[hop_index] = ChainHop {
        mode: PortMode::Fixed,
        node_name: Some(node_name.clone()),
        region_filter: None,
    };

    // 校验整条链路不出现同节点回环
    validate_chain_hops(&hops, &config.nodes)?;

    set_chain_hops(&mut config.ports[idx], hops);

    state.storage.save_config(&config)?;
    let snapshot_cfg = config.clone();
    drop(config);

    if is_enabled {
        let status = state.mihomo.get_status().await;
        if status.state == KernelState::Running && hop_index == 0 && was_hop0_fixed {
            let group_name = if is_chain {
                hop1_group_name_for_port(port_num)
            } else {
                group_name_for_port(port_num)
            };
            state
                .mihomo
                .switch_port_group_node(&snapshot_cfg, port_num, &group_name, &node_name)
                .await?;
        } else {
            sync_kernel_after_config_change(&state, &snapshot_cfg, true).await?;
            // 切换链式第 2/3 跳落地节点或由自动切为固定模式后，定向断开该端口旧长连接防串 IP
            close_ports_and_log(&state, &[port_num], "切换出口链路").await;
        }
    }

    build_snapshot(&state).await
}

/// 「导入节点」弹窗快捷粘贴住宅 IP / 落地代理并导入节点池
#[tauri::command]
pub async fn quick_import_landing_node(
    state: State<'_, AppState>,
    raw_input: String,
    protocol_hint: Option<String>,
    custom_name: Option<String>,
) -> Result<QuickImportResult, String> {
    const QUICK_SUB_ID: &str = "quick-landing";
    const QUICK_SUB_NAME: &str = "快捷导入落地";

    let parsed_node = parse_quick_landing_node(
        &raw_input,
        protocol_hint.as_deref(),
        custom_name.as_deref(),
        QUICK_SUB_ID,
    )?;

    let (final_node_name, snapshot_cfg) = {
        let mut config = state.config.lock().await;
        config.nodes.push(parsed_node);
        deduplicate_nodes(&mut config.nodes);
        let final_name = config
            .nodes
            .last()
            .map(|n| n.name.clone())
            .ok_or_else(|| "导入落地节点失败".to_string())?;

        let quick_count = config
            .nodes
            .iter()
            .filter(|n| n.subscription_id == QUICK_SUB_ID)
            .count();

        if let Some(sub) = config
            .subscriptions
            .iter_mut()
            .find(|s| s.id == QUICK_SUB_ID)
        {
            sub.node_count = quick_count;
            sub.updated_at = Some(Utc::now().timestamp());
        } else {
            config.subscriptions.push(Subscription {
                id: QUICK_SUB_ID.to_string(),
                name: QUICK_SUB_NAME.to_string(),
                url: String::new(),
                updated_at: Some(Utc::now().timestamp()),
                node_count: quick_count,
                traffic: None,
                last_error: None,
            });
        }

        state.storage.save_config(&config)?;
        (final_name, config.clone())
    };

    state
        .mihomo
        .push_log(
            "info",
            "app",
            format!("已快捷导入落地节点「{}」", final_node_name),
        )
        .await;

    let _ = sync_kernel_after_config_change(&state, &snapshot_cfg, false).await;

    let snapshot = build_snapshot(&state).await?;
    Ok(QuickImportResult {
        snapshot,
        node_name: final_node_name,
    })
}

/// 测试指定端口的端到端真实延迟（链式端口直测整条链，单跳端口测活跃出口节点）
#[tauri::command]
pub async fn test_port_delay(
    state: State<'_, AppState>,
    port_id: String,
) -> Result<AppSnapshot, String> {
    let (port_num, hops, test_url, timeout_ms) = {
        let config = state.config.lock().await;
        let mapping = config
            .ports
            .iter()
            .find(|p| p.id == port_id)
            .ok_or_else(|| "未找到指定的端口映射记录".to_string())?;
        if !mapping.enabled {
            return Err("该端口已停用，请先开启后再测速".to_string());
        }
        (
            mapping.port,
            mapping.effective_hops(),
            config.settings.speed_test_url.clone(),
            config.settings.speed_test_timeout_ms,
        )
    };

    if let Some(chain_proxy) = chain_exit_proxy_name(port_num, hops.len()) {
        // 链式端口：直接测派生落地节点，得到本机 -> 前置 -> 落地的端到端延迟
        let delay = state
            .mihomo
            .test_node_delay(&chain_proxy, &test_url, timeout_ms)
            .await?;
        state.mihomo.record_chain_delay(port_num, delay).await;
    } else {
        // 单跳端口：查询当前活跃节点并同步更新节点缓存
        let stats = {
            let cfg = state.config.lock().await.clone();
            state.mihomo.collect_port_stats(&cfg).await
        };
        let target_node = stats
            .into_iter()
            .find(|s| s.port_id == port_id)
            .and_then(|s| s.active_node)
            .or_else(|| hops[0].node_name.clone())
            .ok_or_else(|| "该端口尚未确定活跃出口节点".to_string())?;

        let delay = state
            .mihomo
            .test_node_delay(&target_node, &test_url, timeout_ms)
            .await?;
        let mut config = state.config.lock().await;
        if let Some(node) = config.nodes.iter_mut().find(|n| n.name == target_node) {
            apply_node_delay(node, delay);
            let _ = state.storage.save_config(&config);
        }
    }

    build_snapshot(&state).await
}

/// 删除端口映射并同步内核配置
#[tauri::command]
pub async fn delete_port(
    state: State<'_, AppState>,
    port_id: String,
) -> Result<AppSnapshot, String> {
    let mut config = state.config.lock().await;
    let removed = config
        .ports
        .iter()
        .position(|p| p.id == port_id)
        .map(|idx| config.ports.remove(idx))
        .ok_or_else(|| "未找到要删除的端口映射".to_string())?;

    state.storage.save_config(&config)?;
    let snapshot_cfg = config.clone();
    drop(config);

    state
        .mihomo
        .push_log("info", "app", format!("已删除端口映射 {}", removed.port))
        .await;

    sync_kernel_after_config_change(&state, &snapshot_cfg, false).await?;
    if removed.enabled {
        close_ports_and_log(&state, &[removed.port], "删除端口").await;
    }

    build_snapshot(&state).await
}

/// 添加或更新远程机场订阅链接
#[tauri::command]
pub async fn add_subscription(
    state: State<'_, AppState>,
    name: Option<String>,
    url: String,
) -> Result<AppSnapshot, String> {
    let trimmed_url = url.trim().to_string();
    let sub_id = Uuid::new_v4().to_string();

    state
        .mihomo
        .push_log("info", "app", format!("正在拉取订阅：{}", trimmed_url))
        .await;

    let fetched = fetch_subscription(&trimmed_url, &sub_id).await?;
    let display_name = trim_to_option(name)
        .or(fetched.suggested_name)
        .unwrap_or_else(|| derive_name_from_url(&trimmed_url));

    let node_count = fetched.nodes.len();
    let subscription = Subscription {
        id: sub_id.clone(),
        name: display_name.clone(),
        url: trimmed_url,
        updated_at: Some(Utc::now().timestamp()),
        node_count,
        traffic: fetched.traffic,
        last_error: None,
    };

    let snapshot_cfg = {
        let mut config = state.config.lock().await;
        config.subscriptions.push(subscription);
        config.nodes.extend(fetched.nodes);
        deduplicate_nodes(&mut config.nodes);
        state.storage.save_config(&config)?;
        config.clone()
    };

    state
        .mihomo
        .push_log(
            "info",
            "app",
            format!("订阅「{}」导入成功，共解析 {} 个节点", display_name, node_count),
        )
        .await;

    let auto_start = snapshot_cfg.settings.auto_start_kernel;
    let _ = sync_kernel_after_config_change(&state, &snapshot_cfg, auto_start).await;

    build_snapshot(&state).await
}

/// 刷新已有远程订阅的节点和流量到期信息
#[tauri::command]
pub async fn refresh_subscription(
    state: State<'_, AppState>,
    subscription_id: String,
) -> Result<AppSnapshot, String> {
    let (sub_name, sub_url) = {
        let config = state.config.lock().await;
        let sub = config
            .subscriptions
            .iter()
            .find(|s| s.id == subscription_id)
            .ok_or_else(|| "未找到指定的订阅".to_string())?;
        if sub.url.trim().is_empty() {
            return Err("手动导入的节点组不支持远程刷新".to_string());
        }
        (sub.name.clone(), sub.url.clone())
    };

    state
        .mihomo
        .push_log("info", "app", format!("正在刷新订阅「{}」...", sub_name))
        .await;

    match fetch_subscription(&sub_url, &subscription_id).await {
        Ok(fetched) => {
            let new_count = fetched.nodes.len();
            let (affected_ports, snapshot_cfg) = {
                let mut config = state.config.lock().await;

                // 记录刷新前的节点原始配置与延迟，用于识别节点变更后需清理旧连接的已启用端口
                let old_nodes_snapshot: HashMap<String, serde_json::Value> = config
                    .nodes
                    .iter()
                    .filter(|n| n.subscription_id == subscription_id)
                    .map(|n| (n.name.clone(), n.raw_config.clone()))
                    .collect();

                // 保留已有节点的延迟缓存，避免刷新后延迟全部清空
                let old_delays: HashMap<String, (Option<u32>, DelayStatus)> = config
                    .nodes
                    .iter()
                    .filter(|n| n.subscription_id == subscription_id)
                    .map(|n| (n.name.clone(), (n.delay_ms, n.delay_status.clone())))
                    .collect();

                let mut incoming = fetched.nodes;
                for node in &mut incoming {
                    if let Some((ms, st)) = old_delays.get(&node.name) {
                        node.delay_ms = *ms;
                        node.delay_status = st.clone();
                    }
                }

                config.nodes.retain(|n| n.subscription_id != subscription_id);
                config.nodes.extend(incoming);
                deduplicate_nodes(&mut config.nodes);

                let affected = collect_ports_affected_by_subscription_refresh(
                    &config,
                    &subscription_id,
                    &old_nodes_snapshot,
                );

                if let Some(sub) = config
                    .subscriptions
                    .iter_mut()
                    .find(|s| s.id == subscription_id)
                {
                    sub.updated_at = Some(Utc::now().timestamp());
                    sub.node_count = new_count;
                    if fetched.traffic.is_some() {
                        sub.traffic = fetched.traffic;
                    }
                    sub.last_error = None;
                }

                state.storage.save_config(&config)?;
                (affected, config.clone())
            };

            state
                .mihomo
                .push_log(
                    "info",
                    "app",
                    format!("订阅「{}」刷新成功，共 {} 个节点", sub_name, new_count),
                )
                .await;

            let _ = sync_kernel_after_config_change(&state, &snapshot_cfg, false).await;
            close_ports_and_log(&state, &affected_ports, "刷新订阅更新节点").await;

            build_snapshot(&state).await
        }
        Err(err) => {
            {
                let mut config = state.config.lock().await;
                if let Some(sub) = config
                    .subscriptions
                    .iter_mut()
                    .find(|s| s.id == subscription_id)
                {
                    sub.last_error = Some(err.clone());
                }
                let _ = state.storage.save_config(&config);
            }
            state
                .mihomo
                .push_log(
                    "error",
                    "app",
                    format!("刷新订阅「{}」失败：{}", sub_name, err),
                )
                .await;
            Err(err)
        }
    }
}

/// 手动导入 Clash YAML 或节点分享链接（适用于自建节点或本地配置）
#[tauri::command]
pub async fn import_manual_nodes(
    state: State<'_, AppState>,
    name: Option<String>,
    content: String,
) -> Result<AppSnapshot, String> {
    let sub_id = Uuid::new_v4().to_string();
    let parsed = parse_nodes_from_content(&content, &sub_id)?;
    if parsed.is_empty() {
        return Err("未能从粘贴内容中识别出有效代理节点".to_string());
    }

    let display_name = trim_to_option(name).unwrap_or_else(|| "手动导入节点".to_string());
    let count = parsed.len();

    let snapshot_cfg = {
        let mut config = state.config.lock().await;
        config.subscriptions.push(Subscription {
            id: sub_id,
            name: display_name.clone(),
            url: String::new(),
            updated_at: Some(Utc::now().timestamp()),
            node_count: count,
            traffic: None,
            last_error: None,
        });
        config.nodes.extend(parsed);
        deduplicate_nodes(&mut config.nodes);
        state.storage.save_config(&config)?;
        config.clone()
    };

    state
        .mihomo
        .push_log(
            "info",
            "app",
            format!("手动导入「{}」成功，共 {} 个节点", display_name, count),
        )
        .await;

    let auto_start = snapshot_cfg.settings.auto_start_kernel;
    let _ = sync_kernel_after_config_change(&state, &snapshot_cfg, auto_start).await;

    build_snapshot(&state).await
}

/// 删除订阅及其包含的所有节点
#[tauri::command]
pub async fn delete_subscription(
    state: State<'_, AppState>,
    subscription_id: String,
) -> Result<AppSnapshot, String> {
    let (removed_name, disabled_ports, snapshot_cfg) = {
        let mut config = state.config.lock().await;
        let sub_name = config
            .subscriptions
            .iter()
            .find(|s| s.id == subscription_id)
            .map(|s| s.name.clone())
            .ok_or_else(|| "未找到要删除的订阅".to_string())?;

        config.subscriptions.retain(|s| s.id != subscription_id);
        config.nodes.retain(|n| n.subscription_id != subscription_id);

        let disabled_ports = disable_ports_with_invalid_hops(&mut config);

        state.storage.save_config(&config)?;
        (sub_name, disabled_ports, config.clone())
    };

    state
        .mihomo
        .push_log("info", "app", format!("已删除订阅「{}」", removed_name))
        .await;

    let _ = sync_kernel_after_config_change(&state, &snapshot_cfg, false).await;
    close_ports_and_log(&state, &disabled_ports, "删除订阅停用端口").await;

    build_snapshot(&state).await
}

/// 删除单个节点（主要用于手动 / 快捷导入的节点），并停用依赖该节点的端口
#[tauri::command]
pub async fn delete_node(
    state: State<'_, AppState>,
    node_name: String,
) -> Result<AppSnapshot, String> {
    let (disabled_ports, snapshot_cfg) = {
        let mut config = state.config.lock().await;
        let disabled = remove_node_from_config(&mut config, &node_name)?;
        state.storage.save_config(&config)?;
        (disabled, config.clone())
    };

    let message = if !disabled_ports.is_empty() {
        format!(
            "已删除节点「{}」，并停用了 {} 个依赖该节点的端口",
            node_name,
            disabled_ports.len()
        )
    } else {
        format!("已删除节点「{}」", node_name)
    };
    state.mihomo.push_log("info", "app", message).await;

    let _ = sync_kernel_after_config_change(&state, &snapshot_cfg, false).await;
    close_ports_and_log(&state, &disabled_ports, "删除节点停用端口").await;

    build_snapshot(&state).await
}

/// 测试单个节点的实时延迟并更新缓存
#[tauri::command]
pub async fn test_node_delay(
    state: State<'_, AppState>,
    node_name: String,
) -> Result<ProxyNode, String> {
    let (test_url, timeout_ms) = {
        let config = state.config.lock().await;
        (
            config.settings.speed_test_url.clone(),
            config.settings.speed_test_timeout_ms,
        )
    };

    let delay = state
        .mihomo
        .test_node_delay(&node_name, &test_url, timeout_ms)
        .await?;

    let mut config = state.config.lock().await;
    let node = config
        .nodes
        .iter_mut()
        .find(|n| n.name == node_name)
        .ok_or_else(|| format!("节点「{}」不存在", node_name))?;

    apply_node_delay(node, delay);
    let updated = node.clone();
    state.storage.save_config(&config)?;
    Ok(updated)
}

/// 并发测试全部节点的延迟
#[tauri::command]
pub async fn test_all_nodes_delay(state: State<'_, AppState>) -> Result<Vec<ProxyNode>, String> {
    let (node_names, test_url, timeout_ms) = {
        let config = state.config.lock().await;
        (
            config.nodes.iter().map(|n| n.name.clone()).collect::<Vec<_>>(),
            config.settings.speed_test_url.clone(),
            config.settings.speed_test_timeout_ms,
        )
    };

    if node_names.is_empty() {
        return Ok(Vec::new());
    }

    state
        .mihomo
        .push_log(
            "info",
            "app",
            format!("开始批量测速，共 {} 个节点...", node_names.len()),
        )
        .await;

    let results = state
        .mihomo
        .test_nodes_delay_batch(node_names, test_url, timeout_ms)
        .await?;

    let mut ok_count = 0usize;
    let updated_nodes = {
        let mut config = state.config.lock().await;
        for node in &mut config.nodes {
            if let Some(delay_opt) = results.get(&node.name) {
                if delay_opt.is_some() {
                    ok_count += 1;
                }
                apply_node_delay(node, *delay_opt);
            }
        }
        state.storage.save_config(&config)?;
        config.nodes.clone()
    };

    state
        .mihomo
        .push_log(
            "info",
            "app",
            format!("批量测速完成：{} / {} 个节点可达", ok_count, updated_nodes.len()),
        )
        .await;

    Ok(updated_nodes)
}

/// 获取各端口的实时网速、延迟与活跃节点状态
#[tauri::command]
pub async fn get_port_stats(state: State<'_, AppState>) -> Result<Vec<PortRuntimeStats>, String> {
    let config = state.config.lock().await.clone();
    Ok(state.mihomo.collect_port_stats(&config).await)
}

/// 启动内核
#[tauri::command]
pub async fn start_kernel(state: State<'_, AppState>) -> Result<KernelStatus, String> {
    let config = state.config.lock().await.clone();
    state.mihomo.start(&config).await
}

/// 停止内核
#[tauri::command]
pub async fn stop_kernel(state: State<'_, AppState>) -> Result<KernelStatus, String> {
    state.mihomo.stop().await;
    Ok(state.mihomo.get_status().await)
}

/// 重启内核
#[tauri::command]
pub async fn restart_kernel(state: State<'_, AppState>) -> Result<KernelStatus, String> {
    let config = state.config.lock().await.clone();
    state.mihomo.start(&config).await
}

/// 检测 mihomo 可执行文件路径与版本信息
#[tauri::command]
pub async fn probe_mihomo_binary(
    state: State<'_, AppState>,
    custom_path: Option<String>,
) -> Result<(String, String), String> {
    state.mihomo.probe_binary(custom_path.as_deref()).await
}

/// 获取全部内存日志
#[tauri::command]
pub async fn get_logs(state: State<'_, AppState>) -> Result<Vec<LogEntry>, String> {
    Ok(state.mihomo.get_logs().await)
}

/// 清空日志
#[tauri::command]
pub async fn clear_logs(state: State<'_, AppState>) -> Result<(), String> {
    state.mihomo.clear_logs().await;
    Ok(())
}

/// 获取本机可用的 IPv4 网络接口列表（供选择物理出站网卡）
#[tauri::command]
pub async fn list_network_interfaces() -> Result<Vec<NetworkInterfaceInfo>, String> {
    Ok(detect_interfaces())
}

/// 更新应用全局设置
#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSnapshot, String> {
    let (need_restart, need_reload, snapshot_cfg) = {
        let mut config = state.config.lock().await;
        // 切换内核路径、出站物理网卡或 UDP 开关时需要完整重启内核，
        // 以断开残留旧连接（如旧 VPN 虚拟网卡上的长连接）并清空 DNS 缓存
        let need_restart = config.settings.mihomo_path != settings.mihomo_path
            || config.settings.outbound_interface != settings.outbound_interface
            || config.settings.enable_udp != settings.enable_udp;
        let need_reload = config.settings.speed_test_url != settings.speed_test_url
            || config.settings.auto_test_interval_sec != settings.auto_test_interval_sec;
        config.settings = settings;
        state.storage.save_config(&config)?;
        (need_restart, need_reload, config.clone())
    };

    state.mihomo.push_log("info", "app", "已保存应用设置").await;

    let status = state.mihomo.get_status().await;
    if status.state == KernelState::Running {
        if need_restart {
            let _ = state.mihomo.start(&snapshot_cfg).await?;
        } else if need_reload {
            let _ = state.mihomo.reload_config(&snapshot_cfg).await?;
        }
    }

    build_snapshot(&state).await
}

/// 在系统文件管理器中打开数据目录
#[tauri::command]
pub async fn open_data_dir(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.storage.data_dir().to_string_lossy().to_string();
    app.opener()
        .open_path(dir, None::<&str>)
        .map_err(|e| format!("打开数据目录失败：{}", e))
}

/// 辅助：组装完整前端快照
async fn build_snapshot(state: &AppState) -> Result<AppSnapshot, String> {
    let config = state.config.lock().await.clone();
    let kernel = state.mihomo.get_status().await;
    let port_stats = state.mihomo.collect_port_stats(&config).await;
    let data_dir = state.storage.data_dir().to_string_lossy().to_string();
    Ok(AppSnapshot {
        config,
        kernel,
        port_stats,
        data_dir,
    })
}

/// 辅助：在配置变化后同步 mihomo 内核（运行中则热重载，未运行且 `start_if_stopped` 为真时尝试自动拉起）
async fn sync_kernel_after_config_change(
    state: &AppState,
    config: &AppConfig,
    start_if_stopped: bool,
) -> Result<(), String> {
    let status = state.mihomo.get_status().await;
    if status.state == KernelState::Running {
        let _ = state.mihomo.reload_config(config).await?;
    } else if start_if_stopped {
        let _ = state.mihomo.start(config).await?;
    }
    Ok(())
}

/// 辅助：查找配置中与指定端口号冲突的其他端口映射（`ignore_port_id` 为正在编辑的端口自身）
fn find_port_conflict<'a>(
    ports: &'a [PortMapping],
    port: u16,
    ignore_port_id: Option<&str>,
) -> Option<&'a PortMapping> {
    ports
        .iter()
        .find(|p| p.port == port && ignore_port_id.map(|id| id != p.id).unwrap_or(true))
}

/// 辅助：写入端口链路，并把最后一跳同步到兼容单跳旧配置的 mode / node_name / region_filter 字段
fn set_chain_hops(mapping: &mut PortMapping, hops: Vec<ChainHop>) {
    let exit_hop = hops.last().cloned().unwrap_or(ChainHop {
        mode: PortMode::Fixed,
        node_name: None,
        region_filter: None,
    });
    mapping.mode = exit_hop.mode;
    mapping.node_name = exit_hop.node_name;
    mapping.region_filter = exit_hop.region_filter;
    mapping.chain_hops = hops;
}

/// 辅助：把测速结果写入节点延迟缓存（None 表示超时或不可达）
fn apply_node_delay(node: &mut ProxyNode, delay: Option<u32>) {
    match delay {
        Some(ms) => {
            node.delay_ms = Some(ms);
            node.delay_status = DelayStatus::Ok;
        }
        None => {
            node.delay_ms = None;
            node.delay_status = DelayStatus::Timeout;
        }
    }
}

/// 辅助：去除首尾空白，结果为空时视为未填写
fn trim_to_option(value: Option<String>) -> Option<String> {
    value
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// 辅助：定向断开受影响端口的旧长连接，并在实际断开连接时记录中文日志
async fn close_ports_and_log(state: &AppState, ports: &[u16], reason: &str) {
    if ports.is_empty() {
        return;
    }
    let closed = state.mihomo.close_port_connections(ports).await;
    if closed > 0 {
        let port_list = ports
            .iter()
            .map(|p| p.to_string())
            .collect::<Vec<_>>()
            .join(", ");
        state
            .mihomo
            .push_log(
                "info",
                "app",
                format!(
                    "端口 {} 因{}已断开 {} 条旧长连接，防止串 IP",
                    port_list, reason, closed
                ),
            )
            .await;
    }
}

/// 辅助：计算编辑端口映射后需要清理旧长连接的端口号列表
///
/// 仅当原端口处于启用状态，且端口号、启停状态、出口链路或访问控制发生变化时清理旧端口连接；
/// 仅修改备注名不会打断正在运行的连接。
fn ports_requiring_connection_reset_on_upsert(
    previous: Option<&PortMapping>,
    next: &PortMapping,
) -> Vec<u16> {
    let Some(prev) = previous else {
        return Vec::new();
    };
    if !prev.enabled {
        return Vec::new();
    }

    let changed = prev.port != next.port
        || !next.enabled
        || prev.effective_hops() != next.effective_hops()
        || prev.allow_lan != next.allow_lan
        || prev.auth_enabled != next.auth_enabled
        || prev.username != next.username
        || prev.password != next.password;

    if changed {
        vec![prev.port]
    } else {
        Vec::new()
    }
}

/// 辅助：计算刷新订阅后需要清理旧长连接的已启用端口列表
///
/// 当该订阅下的某个节点被移除、或节点原始连接配置（服务器/端口/密码等）发生变化时，
/// 任何引用该节点（或处于自动选最快模式）的已启用端口都应清理残留长连接。
fn collect_ports_affected_by_subscription_refresh(
    config: &AppConfig,
    subscription_id: &str,
    old_sub_nodes: &HashMap<String, serde_json::Value>,
) -> Vec<u16> {
    let new_sub_nodes: HashMap<&str, &serde_json::Value> = config
        .nodes
        .iter()
        .filter(|n| n.subscription_id == subscription_id)
        .map(|n| (n.name.as_str(), &n.raw_config))
        .collect();

    let mut changed_or_removed: std::collections::HashSet<&str> = std::collections::HashSet::new();
    for (name, old_raw) in old_sub_nodes {
        match new_sub_nodes.get(name.as_str()) {
            Some(new_raw) if *new_raw == old_raw => {}
            _ => {
                changed_or_removed.insert(name.as_str());
            }
        }
    }

    let sub_has_any_change = !changed_or_removed.is_empty() || new_sub_nodes.len() != old_sub_nodes.len();
    if !sub_has_any_change {
        return Vec::new();
    }

    config
        .ports
        .iter()
        .filter(|p| p.enabled)
        .filter(|p| {
            p.effective_hops().iter().any(|hop| match hop.mode {
                PortMode::Fixed => hop
                    .node_name
                    .as_deref()
                    .map(|name| changed_or_removed.contains(name))
                    .unwrap_or(false),
                PortMode::AutoFastest => true,
            })
        })
        .map(|p| p.port)
        .collect()
}

/// 辅助：从配置中移除单个节点，同步所属来源的节点数并停用依赖该节点的端口
///
/// 非远程来源（手动导入组 / 快捷导入组）删空后连同来源条目一起移除；远程订阅删空也保留条目。
/// 端口中引用的节点名保持不变，便于前端提示「节点已移除」并引导重选。返回本次被停用的端口号列表。
fn remove_node_from_config(config: &mut AppConfig, node_name: &str) -> Result<Vec<u16>, String> {
    let idx = config
        .nodes
        .iter()
        .position(|n| n.name == node_name)
        .ok_or_else(|| format!("未找到要删除的节点「{}」", node_name))?;
    let removed = config.nodes.remove(idx);

    // 与快捷导入一致：按剩余节点重新统计所属来源的节点数
    let sub_id = removed.subscription_id;
    let remaining_count = config
        .nodes
        .iter()
        .filter(|n| n.subscription_id == sub_id)
        .count();
    if let Some(pos) = config.subscriptions.iter().position(|s| s.id == sub_id) {
        if remaining_count == 0 && config.subscriptions[pos].url.trim().is_empty() {
            config.subscriptions.remove(pos);
        } else {
            config.subscriptions[pos].node_count = remaining_count;
        }
    }

    Ok(disable_ports_with_invalid_hops(config))
}

/// 辅助：若任意启用端口（含链式代理任一跳）依赖的节点已被删除，自动停用避免内核重载报错
///
/// 返回本次被停用的端口号列表。
fn disable_ports_with_invalid_hops(config: &mut AppConfig) -> Vec<u16> {
    let mut disabled_ports = Vec::new();
    for port in &mut config.ports {
        if port.enabled {
            let hops = port.effective_hops();
            if validate_chain_hops(&hops, &config.nodes).is_err() {
                port.enabled = false;
                disabled_ports.push(port.port);
            }
        }
    }
    disabled_ports
}

/// 辅助：从订阅 URL 推导默认展示名称
fn derive_name_from_url(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_string()))
        .unwrap_or_else(|| "机场订阅".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const MANUAL_SUB: &str = "manual-1";
    const QUICK_SUB: &str = "quick-landing";
    const REMOTE_SUB: &str = "remote-1";

    fn node(name: &str, sub_id: &str, port: u16) -> ProxyNode {
        ProxyNode {
            name: name.to_string(),
            protocol: "socks5".to_string(),
            server: "127.0.0.1".to_string(),
            port,
            subscription_id: sub_id.to_string(),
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

    fn subscription(id: &str, url: &str, node_count: usize) -> Subscription {
        Subscription {
            id: id.to_string(),
            name: id.to_string(),
            url: url.to_string(),
            updated_at: None,
            node_count,
            traffic: None,
            last_error: None,
        }
    }

    fn fixed_hop(name: &str) -> ChainHop {
        ChainHop {
            mode: PortMode::Fixed,
            node_name: Some(name.to_string()),
            region_filter: None,
        }
    }

    /// 构造端口映射：hops 长度为 1 时为单跳，长度 2-3 时为链式代理
    fn port(id: &str, port_num: u16, enabled: bool, hops: Vec<ChainHop>) -> PortMapping {
        let exit = hops.last().cloned().unwrap();
        PortMapping {
            id: id.to_string(),
            port: port_num,
            name: String::new(),
            enabled,
            mode: exit.mode,
            node_name: exit.node_name,
            region_filter: exit.region_filter,
            chain_hops: hops,
            allow_lan: false,
            auth_enabled: false,
            username: None,
            password: None,
        }
    }

    /// 测试用配置：手动导入组 2 个节点、快捷导入组 1 个节点、远程订阅 1 个节点
    fn sample_config() -> AppConfig {
        AppConfig {
            nodes: vec![
                node("手动 A", MANUAL_SUB, 10801),
                node("手动 B", MANUAL_SUB, 10802),
                node("住宅 IP", QUICK_SUB, 10803),
                node("机场 香港 01", REMOTE_SUB, 10804),
            ],
            subscriptions: vec![
                subscription(MANUAL_SUB, "", 2),
                subscription(QUICK_SUB, "", 1),
                subscription(REMOTE_SUB, "https://example.com/sub", 1),
            ],
            ports: vec![],
            settings: AppSettings::default(),
        }
    }

    fn find_port<'a>(config: &'a AppConfig, id: &str) -> &'a PortMapping {
        config.ports.iter().find(|p| p.id == id).unwrap()
    }

    #[test]
    fn test_remove_node_removes_node_and_updates_count() {
        let mut cfg = sample_config();
        remove_node_from_config(&mut cfg, "手动 A").unwrap();

        assert!(!cfg.nodes.iter().any(|n| n.name == "手动 A"));
        assert_eq!(cfg.nodes.len(), 3);
        let manual = cfg
            .subscriptions
            .iter()
            .find(|s| s.id == MANUAL_SUB)
            .unwrap();
        assert_eq!(manual.node_count, 1);
        // 其他来源不受影响
        assert_eq!(cfg.subscriptions.len(), 3);
        let remote = cfg
            .subscriptions
            .iter()
            .find(|s| s.id == REMOTE_SUB)
            .unwrap();
        assert_eq!(remote.node_count, 1);
    }

    #[test]
    fn test_remove_last_node_of_local_source_removes_source() {
        let mut cfg = sample_config();
        remove_node_from_config(&mut cfg, "手动 A").unwrap();
        remove_node_from_config(&mut cfg, "手动 B").unwrap();
        assert!(!cfg.subscriptions.iter().any(|s| s.id == MANUAL_SUB));

        remove_node_from_config(&mut cfg, "住宅 IP").unwrap();
        assert!(!cfg.subscriptions.iter().any(|s| s.id == QUICK_SUB));

        assert_eq!(cfg.subscriptions.len(), 1);
        assert_eq!(cfg.nodes.len(), 1);
    }

    #[test]
    fn test_remove_last_node_of_remote_source_keeps_source() {
        let mut cfg = sample_config();
        remove_node_from_config(&mut cfg, "机场 香港 01").unwrap();

        let remote = cfg
            .subscriptions
            .iter()
            .find(|s| s.id == REMOTE_SUB)
            .expect("远程订阅删空后应保留条目");
        assert_eq!(remote.node_count, 0);
        assert!(!cfg.nodes.iter().any(|n| n.subscription_id == REMOTE_SUB));
    }

    #[test]
    fn test_remove_node_disables_dependent_single_hop_port() {
        let mut cfg = sample_config();
        cfg.ports = vec![port("p1", 8001, true, vec![fixed_hop("手动 A")])];

        let disabled = remove_node_from_config(&mut cfg, "手动 A").unwrap();

        assert_eq!(disabled, vec![8001]);
        let p1 = find_port(&cfg, "p1");
        assert!(!p1.enabled);
        // 端口中引用的节点名保持不变，供前端提示重选
        assert_eq!(p1.node_name.as_deref(), Some("手动 A"));
        assert_eq!(p1.chain_hops[0].node_name.as_deref(), Some("手动 A"));
    }

    #[test]
    fn test_remove_node_disables_dependent_chain_ports() {
        let mut cfg = sample_config();
        cfg.ports = vec![
            // 被删节点作为前置中转
            port(
                "relay",
                8001,
                true,
                vec![fixed_hop("手动 A"), fixed_hop("住宅 IP")],
            ),
            // 被删节点作为最终落地
            port(
                "landing",
                8002,
                true,
                vec![fixed_hop("机场 香港 01"), fixed_hop("手动 A")],
            ),
        ];

        let disabled = remove_node_from_config(&mut cfg, "手动 A").unwrap();

        assert_eq!(disabled, vec![8001, 8002]);
        let relay = find_port(&cfg, "relay");
        assert!(!relay.enabled);
        assert_eq!(relay.chain_hops[0].node_name.as_deref(), Some("手动 A"));
        let landing = find_port(&cfg, "landing");
        assert!(!landing.enabled);
        assert_eq!(landing.chain_hops[1].node_name.as_deref(), Some("手动 A"));
        assert_eq!(landing.node_name.as_deref(), Some("手动 A"));
    }

    #[test]
    fn test_remove_node_keeps_unrelated_and_already_disabled_ports() {
        let mut cfg = sample_config();
        cfg.ports = vec![
            port("single", 8001, true, vec![fixed_hop("手动 B")]),
            port(
                "chain",
                8002,
                true,
                vec![fixed_hop("机场 香港 01"), fixed_hop("住宅 IP")],
            ),
            port("off-dep", 8003, false, vec![fixed_hop("手动 A")]),
            port("off-other", 8004, false, vec![fixed_hop("手动 B")]),
        ];

        let disabled = remove_node_from_config(&mut cfg, "手动 A").unwrap();

        assert!(disabled.is_empty());
        assert!(find_port(&cfg, "single").enabled);
        assert!(find_port(&cfg, "chain").enabled);
        assert!(!find_port(&cfg, "off-dep").enabled);
        assert!(!find_port(&cfg, "off-other").enabled);
        assert_eq!(
            find_port(&cfg, "off-dep").node_name.as_deref(),
            Some("手动 A")
        );
    }

    #[test]
    fn test_remove_missing_node_returns_error_without_changes() {
        let mut cfg = sample_config();
        cfg.ports = vec![port("p1", 8001, true, vec![fixed_hop("手动 A")])];

        let err = remove_node_from_config(&mut cfg, "不存在的节点").unwrap_err();

        assert!(err.contains("不存在的节点"));
        assert_eq!(cfg.nodes.len(), 4);
        assert_eq!(cfg.subscriptions.len(), 3);
        assert!(find_port(&cfg, "p1").enabled);
    }

    #[test]
    fn test_ports_requiring_connection_reset_on_upsert() {
        let base = port("p1", 8888, true, vec![fixed_hop("手动 A")]);

        // 新建端口或原本停用的端口无需清理旧连接
        assert!(ports_requiring_connection_reset_on_upsert(None, &base).is_empty());
        let disabled_base = port("p1", 8888, false, vec![fixed_hop("手动 A")]);
        assert!(ports_requiring_connection_reset_on_upsert(Some(&disabled_base), &base).is_empty());

        // 仅修改备注名不应打断现有连接
        let mut renamed = base.clone();
        renamed.name = "新备注".to_string();
        assert!(ports_requiring_connection_reset_on_upsert(Some(&base), &renamed).is_empty());

        // 变更出口节点、停用、修改端口号或修改鉴权，均须清理原端口旧连接
        let changed_hop = port("p1", 8888, true, vec![fixed_hop("手动 B")]);
        assert_eq!(
            ports_requiring_connection_reset_on_upsert(Some(&base), &changed_hop),
            vec![8888]
        );

        let mut changed_port = base.clone();
        changed_port.port = 8889;
        assert_eq!(
            ports_requiring_connection_reset_on_upsert(Some(&base), &changed_port),
            vec![8888]
        );

        let mut turned_off = base.clone();
        turned_off.enabled = false;
        assert_eq!(
            ports_requiring_connection_reset_on_upsert(Some(&base), &turned_off),
            vec![8888]
        );
    }

    #[test]
    fn test_collect_ports_affected_by_subscription_refresh() {
        let mut cfg = sample_config();
        cfg.ports = vec![
            port("p-sub", 8888, true, vec![fixed_hop("机场 香港 01")]),
            port("p-local", 8889, true, vec![fixed_hop("手动 A")]),
            port("p-off", 8890, false, vec![fixed_hop("机场 香港 01")]),
        ];

        let old_nodes: HashMap<String, serde_json::Value> = cfg
            .nodes
            .iter()
            .filter(|n| n.subscription_id == REMOTE_SUB)
            .map(|n| (n.name.clone(), n.raw_config.clone()))
            .collect();

        // 节点配置未变化时无需清理
        assert!(
            collect_ports_affected_by_subscription_refresh(&cfg, REMOTE_SUB, &old_nodes).is_empty()
        );

        // 修改远程节点端口后，仅引用该节点的已启用端口 8888 需要清理连接
        if let Some(n) = cfg.nodes.iter_mut().find(|n| n.name == "机场 香港 01") {
            n.raw_config["port"] = json!(19999);
        }
        assert_eq!(
            collect_ports_affected_by_subscription_refresh(&cfg, REMOTE_SUB, &old_nodes),
            vec![8888]
        );
    }
}
