use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::AppState;

/// 托盘菜单项 ID 常量
const MENU_SHOW: &str = "tray_show_window";
const MENU_RESTART_KERNEL: &str = "tray_restart_kernel";
const MENU_QUIT: &str = "tray_quit_app";

/// 初始化系统托盘图标与右键菜单（兼容 macOS 菜单栏与 Windows 任务栏托盘）
pub fn setup_tray(app: &AppHandle) -> Result<(), String> {
    let show_item = MenuItem::with_id(app, MENU_SHOW, "打开主界面", true, None::<&str>)
        .map_err(|e| format!("创建托盘菜单项失败：{}", e))?;
    let restart_item = MenuItem::with_id(
        app,
        MENU_RESTART_KERNEL,
        "重启 mihomo 内核",
        true,
        None::<&str>,
    )
    .map_err(|e| format!("创建托盘菜单项失败：{}", e))?;
    let separator = PredefinedMenuItem::separator(app)
        .map_err(|e| format!("创建托盘分隔线失败：{}", e))?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "退出并停止内核", true, None::<&str>)
        .map_err(|e| format!("创建托盘菜单项失败：{}", e))?;

    let menu = Menu::with_items(app, &[&show_item, &restart_item, &separator, &quit_item])
        .map_err(|e| format!("构建托盘菜单失败：{}", e))?;

    let mut builder = TrayIconBuilder::with_id("qrproxy-tray")
        .menu(&menu)
        .tooltip("qrProxy · VPN 端口管理")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            MENU_SHOW => {
                show_main_window(app);
            }
            MENU_RESTART_KERNEL => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let state = handle.state::<AppState>();
                    let config = state.config.lock().await.clone();
                    let _ = state.mihomo.start(&config).await;
                });
            }
            MENU_QUIT => {
                let state = app.state::<AppState>();
                state.mihomo.kill_on_exit_sync();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .build(app)
        .map_err(|e| format!("注册系统托盘图标失败：{}", e))?;

    Ok(())
}

/// 恢复并置顶主窗口
pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}
