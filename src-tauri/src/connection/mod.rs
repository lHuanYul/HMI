#[path = "serial_port/main.rs"]
pub mod serial_port;
#[path = "wscan/main.rs"]
pub mod wscan;
#[path = "wsfdcan/main.rs"]
pub mod wsfdcan;

pub mod wifi;
pub mod mill;

use log::error;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// 前端監聽的連線狀態事件名稱
pub const CONNECTION_STATUS_EVENT: &str = "connection-status";

/// 連線狀態：connected（綠）/ disconnected（黃）/ lost（紅，連線意外中斷）
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionStatus {
    Connected,
    Disconnected,
    Lost,
}

#[derive(Clone, Serialize)]
struct ConnectionStatusPayload {
    name: &'static str,
    status: ConnectionStatus,
}

/// 通知前端某個連線的狀態改變（name 對應導覽列的 route key，例如 "serial"、"wifi"）
pub fn emit_connection_status(app: &AppHandle, name: &'static str, status: ConnectionStatus) {
    if let Err(e) = app.emit(CONNECTION_STATUS_EVENT, ConnectionStatusPayload { name, status }) {
        error!("Failed to emit connection status: {}", e);
    }
}
