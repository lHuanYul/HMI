use std::io;
use log::{Level, LevelFilter};
use chrono::Local;
use ansi_term::Colour::{Green, Yellow, Red, Blue, Purple};
use fern::Dispatch;
use crate::DEFAULT_LOG_LEVEL;

pub fn init() {
    Dispatch::new()
        // 第三方套件只顯示 Warn 以上，本程式 (ago_lib) 依 DEFAULT_LOG_LEVEL
        .level(LevelFilter::Warn)
        .level_for(env!("CARGO_CRATE_NAME"), DEFAULT_LOG_LEVEL)
        .format(|out, message, record| {
            let level = match record.level() {
                Level::Error => Red     .bold().paint("ERROR>>"),
                Level::Warn  => Yellow  .bold().paint(" WARN>>"),
                Level::Info  => Green   .bold().paint(" INFO>>"),
                Level::Debug => Blue    .bold().paint("DEBUG>>"),
                Level::Trace => Purple  .bold().paint("TRACE>>"),
            };
            // 模組名稱去掉 crate 前綴，例如 ago_lib::connection::wifi -> connection::wifi
            let target = record.target();
            let target = target.split_once("::").map_or(target, |(_, rest)| rest);
            out.finish(format_args!(
                "[{}] {} [{}] {}",
                Local::now().format("%y-%m-%d %H:%M:%S%.3f"),
                level,
                target,
                message
            ));
        })
        .chain(io::stdout())
        // 如需同時輸出到檔案，可再加一條 chain
        // .chain(fern::log_file("output.log").unwrap())
        .apply()
        .expect("Failed to initialize logger");
}

// ============================================================================
// 統一的 log 寫法
// - Tauri 指令成功：`log_ok!("...")`  記 info 並回傳 Ok(訊息)
// - 自己產生的錯誤：`log_err!("...")` 記 error 並回傳 Err(訊息)
// - 往上傳的錯誤：  `.inspect_err(|e| error!("{e}"))?`
// - 內部函式只回傳 Result，不重複記錄成功；成功訊息由呼叫的 Tauri 指令記
// - 每一筆封包等高頻訊息用 debug / trace
// macro 展開在呼叫端，log 顯示的模組名稱會是呼叫的檔案
// ============================================================================

/// 記錄 info 並回傳 `Ok(String)`
#[macro_export]
macro_rules! log_ok {
    ($($arg:tt)+) => {{
        let msg = format!($($arg)+);
        log::info!("{}", msg);
        Ok(msg)
    }};
}

/// 記錄 error 並回傳 `Err(String)`
#[macro_export]
macro_rules! log_err {
    ($($arg:tt)+) => {{
        let msg = format!($($arg)+);
        log::error!("{}", msg);
        Err(msg)
    }};
}

