//! Mill 米爾 WIFI 版暖氣（Gen 3，例如葉片式電暖器 OIL1500WIFI3）本地 HTTP API
//!
//! 裝置在區網內開 `http://<ip>/`，常用端點：
//! - GET  `/status`          名稱、韌體版本、MAC
//! - GET  `/control-status`  室溫、設定溫度、目前功率、是否加熱中…
//! - POST `/set-temperature` `{"type":"Normal","value":22.0}`
//! - POST `/operation-mode`  `{"mode":"Control individually" | "OFF" | "Weekly program" | "Independent device"}`
//! - POST `/oil-heater-power` `{"heating_level_percentage": 40 | 60 | 100}`（葉片式專用）
//! - POST `/child-lock`      `{"value": bool}`
//!
//! 前端瀏覽器直接 fetch 會被 CORS 擋，所以由 Rust 代送。

use std::{net::Ipv4Addr, time::Duration};

use log::{debug, error};
use serde_json::Value;

const TIMEOUT: Duration = Duration::from_secs(5);

/// 送出一個 Mill 本地 API 請求，回傳裝置的 JSON（空回應為 null，非 JSON 回應包成字串）
#[tauri::command]
pub async fn mill_request(
    ip: String,
    method: String,
    path: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    let ip: Ipv4Addr = ip.trim().parse().map_err(|_| format!("IP 格式錯誤：{ip}"))?;
    // 只允許 a-z 與 '-' 組成的單層路徑，避免被拿來打任意網址
    let path = path.trim_start_matches('/');
    if path.is_empty() || !path.chars().all(|c| c.is_ascii_lowercase() || c == '-') {
        return Err(format!("不允許的路徑：{path}"));
    }
    let url = format!("http://{ip}/{path}");

    let client = reqwest::Client::builder()
        .timeout(TIMEOUT)
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = match method.to_ascii_uppercase().as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        m => return Err(format!("不支援的方法：{m}")),
    };
    if let Some(body) = payload {
        req = req.body(body.to_string());
    }
    debug!("Mill {method} {url}");

    let resp = req.send().await.map_err(|e| {
        let msg = format!("Mill 連線失敗（{url}）：{e}");
        error!("{msg}");
        msg
    })?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = format!("Mill 回應 {status}：{text}");
        error!("{msg}");
        return Err(msg);
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    Ok(serde_json::from_str(&text).unwrap_or(Value::String(text)))
}
