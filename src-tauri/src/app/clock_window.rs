//! 時鐘相關視窗：浮動時鐘的點擊穿透（鎖定）、全螢幕時鐘與副螢幕黑畫面

use std::{
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};
use tauri::{
    window::Color, AppHandle, Emitter, Manager, Monitor, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use winapi::{
    shared::windef::POINT,
    um::winuser::{GetAsyncKeyState, GetCursorPos, VK_CONTROL},
};

/// 浮動時鐘的 label（定義在 tauri.conf.json）
pub const FLOAT_LABEL: &str = "clock-float";
/// 浮動時鐘顯示 / 隱藏時通知前端的事件（payload: bool）
pub const FLOAT_VISIBLE_EVENT: &str = "clock-float-visible";
const LOCKED_EVENT: &str = "clock-float-locked";
pub const FULL_LABEL: &str = "clock-full";
const BLACK_PREFIX: &str = "clock-black-";
const FULLSCREEN_EVENT: &str = "clock-fullscreen";

static LOCKED: AtomicBool = AtomicBool::new(false);

// ─── 浮動時鐘點擊穿透 ───

#[tauri::command]
pub fn clock_float_set_locked(app: AppHandle, locked: bool) {
    LOCKED.store(locked, Ordering::SeqCst);
    let _ = app.emit(LOCKED_EVENT, locked);
}

#[tauri::command]
pub fn clock_float_get_locked() -> bool {
    LOCKED.load(Ordering::SeqCst)
}

fn ctrl_down() -> bool {
    unsafe { (GetAsyncKeyState(VK_CONTROL) as u16) & 0x8000 != 0 }
}

/// 游標是否在視窗範圍內（都用實體像素）
fn cursor_inside(w: &WebviewWindow) -> bool {
    let mut p = POINT { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut p) } == 0 {
        return false;
    }
    let (Ok(pos), Ok(size)) = (w.outer_position(), w.outer_size()) else { return false };
    p.x >= pos.x
        && p.y >= pos.y
        && p.x < pos.x + size.width as i32
        && p.y < pos.y + size.height as i32
}

/// 背景監看：鎖定時讓浮動時鐘忽略滑鼠（點擊穿透）；
/// 但按住 Ctrl 且游標在時鐘上時暫時解除，才能點鎖頭解鎖或拖曳
pub fn start_lock_watcher(app: AppHandle) {
    thread::spawn(move || {
        let mut ignoring = false;
        loop {
            thread::sleep(Duration::from_millis(100));
            let Some(w) = app.get_webview_window(FLOAT_LABEL) else { continue };
            let want = LOCKED.load(Ordering::SeqCst) && !(ctrl_down() && cursor_inside(&w));
            if want != ignoring && w.set_ignore_cursor_events(want).is_ok() {
                ignoring = want;
            }
        }
    });
}

// ─── 全螢幕時鐘 ───

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// 在指定螢幕開一個全螢幕、置頂、黑底的視窗；已存在就不重開
fn open_fullscreen(app: &AppHandle, label: &str, url: &str, monitor: &Monitor) -> Result<(), String> {
    if app.get_webview_window(label).is_some() {
        return Ok(());
    }
    let w = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()))
        .title("HMI 時鐘")
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .background_color(Color(0, 0, 0, 255))
        .build()
        .map_err(err)?;
    // 先移到該螢幕再全螢幕，全螢幕會套用在視窗所在的螢幕
    w.set_position(*monitor.position()).map_err(err)?;
    w.set_fullscreen(true).map_err(err)?;
    w.show().map_err(err)?;
    Ok(())
}

fn primary_monitor(app: &AppHandle) -> Result<Monitor, String> {
    app.primary_monitor().map_err(err)?.ok_or_else(|| "找不到主螢幕".to_string())
}

/// 除了主螢幕以外的螢幕都開黑畫面
fn open_blackout(app: &AppHandle) -> Result<(), String> {
    let primary = primary_monitor(app)?;
    for (i, m) in app.available_monitors().map_err(err)?.iter().enumerate() {
        if m.position() == primary.position() && m.size() == primary.size() {
            continue;
        }
        open_fullscreen(app, &format!("{BLACK_PREFIX}{i}"), "index.html?float=black", m)?;
    }
    Ok(())
}

fn close_blackout(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(BLACK_PREFIX) {
            let _ = w.destroy();
        }
    }
}

fn focus_full(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(FULL_LABEL) {
        let _ = w.set_focus();
    }
}

/// 開啟全螢幕時鐘（建立視窗要用 async command，避免 Windows 上卡死）
#[tauri::command]
pub async fn clock_fullscreen_start(app: AppHandle, blackout: bool) -> Result<(), String> {
    let primary = primary_monitor(&app)?;
    open_fullscreen(&app, FULL_LABEL, "index.html?float=full", &primary)?;
    if blackout {
        open_blackout(&app)?;
    }
    focus_full(&app);
    let _ = app.emit(FULLSCREEN_EVENT, true);
    Ok(())
}

/// 關閉全螢幕時鐘；黑畫面與通知交給 on_full_destroyed
#[tauri::command]
pub async fn clock_fullscreen_stop(app: AppHandle) {
    match app.get_webview_window(FULL_LABEL) {
        Some(w) => {
            let _ = w.destroy();
        }
        None => on_full_destroyed(&app),
    }
}

/// 全螢幕時鐘視窗被關掉（Esc 或 Alt+F4）時：一併關掉黑畫面並通知前端
pub fn on_full_destroyed(app: &AppHandle) {
    close_blackout(app);
    let _ = app.emit(FULLSCREEN_EVENT, false);
}

/// 全螢幕中切換副螢幕全黑；不在全螢幕時什麼都不做（設定由前端記住）
#[tauri::command]
pub async fn clock_fullscreen_set_blackout(app: AppHandle, on: bool) -> Result<(), String> {
    if app.get_webview_window(FULL_LABEL).is_none() {
        return Ok(());
    }
    if on {
        open_blackout(&app)?;
    } else {
        close_blackout(&app);
    }
    focus_full(&app);
    Ok(())
}

#[tauri::command]
pub fn clock_fullscreen_active(app: AppHandle) -> bool {
    app.get_webview_window(FULL_LABEL).is_some()
}
