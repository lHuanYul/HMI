//! 系統匣（通知區域）圖示
//! - 左鍵單擊：顯示並聚焦主視窗
//! - 右鍵選單：顯示主視窗 / 結束程式
//! - 主視窗按 X 時改為隱藏到系統匣（見 lib.rs 的 on_window_event）
//!
//! 圖示本身宣告在 tauri.conf.json 的 app.trayIcon（Tauri CLI 依此自動開啟 tray-icon feature），
//! 這裡只補上選單與點擊事件

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconEvent},
    AppHandle, Manager,
};

const TRAY_ID: &str = "main-tray"; // 對應 tauri.conf.json app.trayIcon.id
const MENU_SHOW: &str = "tray-show";
const MENU_QUIT: &str = "tray-quit";

/// 顯示、還原並聚焦主視窗
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, MENU_SHOW, "顯示主視窗", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, "結束", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        log::warn!("Tray icon \"{TRAY_ID}\" not found");
        return Ok(());
    };
    tray.set_menu(Some(menu))?;
    tray.on_menu_event(|app, event| match event.id().as_ref() {
        MENU_SHOW => show_main(app),
        MENU_QUIT => app.exit(0),
        _ => {}
    });
    tray.on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } = event
        {
            show_main(tray.app_handle());
        }
    });
    Ok(())
}
