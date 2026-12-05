pub mod commands;
pub mod config_gen;
pub mod mihomo;
pub mod models;
pub mod port_check;
pub mod storage;
pub mod subscription;
pub mod tray;

use std::sync::Arc;

use tauri::{Emitter, Manager, RunEvent, WindowEvent};
use tokio::sync::Mutex;

use crate::mihomo::MihomoManager;
use crate::models::{AppConfig, CloseBehavior};
use crate::port_check::check_port_available;
use crate::storage::StorageManager;

/// 全局托管应用状态（注入至所有 Tauri Command）
pub struct AppState {
    pub storage: StorageManager,
    pub config: Arc<Mutex<AppConfig>>,
    pub mihomo: Arc<MihomoManager>,
}

/// 启动桌面应用主入口
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("无法获取应用数据目录：{}", e))?;
            let storage = StorageManager::new(data_dir)?;
            let initial_config = storage.load_config().unwrap_or_default();
            let mihomo = Arc::new(MihomoManager::new(storage.clone(), app.handle().clone())?);

            let state = AppState {
                storage,
                config: Arc::new(Mutex::new(initial_config)),
                mihomo,
            };
            app.manage(state);

            // 初始化系统托盘
            if let Err(err) = tray::setup_tray(app.handle()) {
                eprintln!("初始化系统托盘失败：{}", err);
            }

            // 后台执行启动端口占用预检，并根据设置自动拉起内核
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                startup_check_and_boot(handle).await;
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let minimize_to_tray = state
                    .config
                    .try_lock()
                    .map(|c| c.settings.close_behavior == CloseBehavior::MinimizeToTray)
                    .unwrap_or(true);

                if minimize_to_tray {
                    // 隐藏主窗口至系统托盘，保持后台端口映射不断开
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    // 用户选择直接退出时，立即终止 mihomo 内核释放所有端口
                    state.mihomo.kill_on_exit_sync();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_snapshot,
            commands::check_port,
            commands::upsert_port,
            commands::toggle_port,
            commands::switch_port_node,
            commands::switch_port_hop,
            commands::delete_port,
            commands::add_subscription,
            commands::refresh_subscription,
            commands::import_manual_nodes,
            commands::quick_import_landing_node,
            commands::delete_subscription,
            commands::delete_node,
            commands::test_node_delay,
            commands::test_all_nodes_delay,
            commands::test_port_delay,
            commands::get_port_stats,
            commands::start_kernel,
            commands::stop_kernel,
            commands::restart_kernel,
            commands::probe_mihomo_binary,
            commands::get_logs,
            commands::clear_logs,
            commands::list_network_interfaces,
            commands::update_settings,
            commands::open_data_dir,
        ])
        .build(tauri::generate_context!())
        .expect("构建 qrProxy Tauri 应用失败");

    app.run(|app_handle, event| match event {
        RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.mihomo.kill_on_exit_sync();
            }
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            tray::show_main_window(app_handle);
        }
        _ => {}
    });
}

/// 启动自检：逐一检查已启用端口是否被系统其他进程占用，避免内核启动失败
async fn startup_check_and_boot(app: tauri::AppHandle) {
    let state = app.state::<AppState>();
    let mut warnings: Vec<String> = Vec::new();

    let snapshot_cfg = {
        let mut config = state.config.lock().await;
        let mut modified = false;

        for mapping in &mut config.ports {
            if !mapping.enabled {
                continue;
            }
            let res = check_port_available(mapping.port, mapping.allow_lan, &[]);
            if !res.available {
                let reason = res
                    .reason
                    .unwrap_or_else(|| format!("端口 {} 已被占用", mapping.port));
                let msg = format!("启动自检：{}，已自动暂挂该端口", reason);
                warnings.push(msg);
                mapping.enabled = false;
                modified = true;
            }
        }

        if modified {
            let _ = state.storage.save_config(&config);
        }
        config.clone()
    };

    for warn in &warnings {
        state.mihomo.push_log("warn", "app", warn.clone()).await;
        let _ = app.emit("startup-warning", warn);
    }

    if snapshot_cfg.settings.auto_start_kernel {
        let _ = state.mihomo.start(&snapshot_cfg).await;
    } else {
        state
            .mihomo
            .push_log("info", "app", "应用已启动（未开启自动启动内核）")
            .await;
    }
}
