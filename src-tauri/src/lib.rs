pub mod models;
pub mod connection;

use tauri::{AppHandle, Emitter, Manager, Window, WindowEvent};
use std::{path::PathBuf, sync::{Arc, Mutex as SyncMutex}};
use tokio::sync::{Mutex as AsyncMutex};
use log::LevelFilter;
use crate::models::{
    directory_mod, log_mod, matlab_mod::{self}, input_macro, clock_window, tray_mod,
    data,
};
use crate::connection::{wscan, wsfdcan, wifi, mill};
// use crate::models::{
//     loop_cmd_mod, map_mod, 
//     mcu_control_mod, mcu_store_mod, plotter_mod::{self}, tauri_test_mod,
//     uart_packet_mod,
// };

/// 本程式的 log 等級：開發版 Debug，正式版 Info
/// 需要看每一筆 CAN 封包時改成 LevelFilter::Trace
/// ```
/// LevelFilter::{Trace, Debug, Info, Warn, Error, Off}
/// ```
pub const DEFAULT_LOG_LEVEL: LevelFilter =
    if cfg!(debug_assertions) { LevelFilter::Debug } else { LevelFilter::Info };
pub const ROOT_GEN_FILES_FOLDER: &str = "generate";
pub const BASE_GEN_FILES_FOLDER: &str = "base";
pub const MAP_GEN_FILES_FOLDER: &str = "map";
pub const GENERATE_BASE_FOLDER_PATH: &str = "generate_base";

pub struct GlobalState {
    pub root_path:                  SyncMutex <PathBuf>,
    pub wscan_manager:              AsyncMutex<wscan::WSCanManager>,
    pub wsfdcan_manager:            AsyncMutex<wsfdcan::WSFdCanManager>,
    pub vehicle_data:               AsyncMutex<data::vehicle::VehicleDatas>,
    pub matlab_engine:              SyncMutex <matlab_mod::MatlabEngine>,
    pub wifi_manager:               AsyncMutex<wifi::WifiAsyncManager>,
    pub wifi_tcp_receive_buffer:    AsyncMutex<wifi::WifiTrceBuffer>,
    pub wifi_tcp_transmit_buffer:   AsyncMutex<wifi::WifiTrceBuffer>,
    pub wifi_udp_receive_buffer:    AsyncMutex<wifi::WifiTrceBuffer>,
    pub wifi_udp_transmit_buffer:   AsyncMutex<wifi::WifiTrceBuffer>,
    pub input_macro:                Arc<input_macro::InputMacro>,

    // pub uart_receive_buffer:        AsyncMutex<uart_packet_mod::UartTransceiveBuffer>,
    // pub uart_transmit_buffer:       AsyncMutex<uart_packet_mod::UartTransceiveBuffer>,
    // pub store_datas:                AsyncMutex<mcu_store_mod::DataStore>,
    // pub rand_datas:                 AsyncMutex<plotter_mod::ChartRandDatas>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    log_mod::init();
    let global_state = GlobalState {
        root_path:                  SyncMutex ::new(PathBuf::new()),
        wscan_manager:              AsyncMutex::new(wscan::WSCanManager::new(20, 20)),
        wsfdcan_manager:            AsyncMutex::new(wsfdcan::WSFdCanManager::new(20, 20)),
        vehicle_data:               AsyncMutex::new(data::vehicle::VehicleDatas::new(6000)),
        matlab_engine:              SyncMutex ::new(matlab_mod::MatlabEngine::new()),
        wifi_manager:               AsyncMutex::new(wifi::WifiAsyncManager::new()),
        wifi_tcp_receive_buffer:    AsyncMutex::new(wifi::WifiTrceBuffer::new(wifi::WIFI_BUFFER_SLOTS, wifi::WIFI_TCP_PACKET_MAX_SIZE)),
        wifi_tcp_transmit_buffer:   AsyncMutex::new(wifi::WifiTrceBuffer::new(wifi::WIFI_BUFFER_SLOTS, wifi::WIFI_TCP_PACKET_MAX_SIZE)),
        wifi_udp_receive_buffer:    AsyncMutex::new(wifi::WifiTrceBuffer::new(wifi::WIFI_BUFFER_SLOTS, wifi::WIFI_UDP_PACKET_MAX_SIZE)),
        wifi_udp_transmit_buffer:   AsyncMutex::new(wifi::WifiTrceBuffer::new(wifi::WIFI_BUFFER_SLOTS, wifi::WIFI_UDP_PACKET_MAX_SIZE)),
        input_macro:                Arc::new(input_macro::InputMacro::new()),

        // uart_receive_buffer:        AsyncMutex::new(uart_packet_mod::UartTransceiveBuffer::new(10)),
        // uart_transmit_buffer:       AsyncMutex::new(uart_packet_mod::UartTransceiveBuffer::new(10)),
        // store_datas:                AsyncMutex::new(mcu_store_mod::DataStore::new(100)),
        // rand_datas:                 AsyncMutex::new(plotter_mod::ChartRandDatas::new_rand("temp", "disp", 100)),
    };
    
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(global_state)
        .invoke_handler(tauri::generate_handler![
            wscan::wscan_available,
            wscan::wscan_check_open,
            wscan::wscan_open,
            wscan::wscan_close,
            wscan::wscan_export,
            wscan::wscan_send,
            wsfdcan::wsfdcan_check_open,
            wsfdcan::wsfdcan_open,
            wsfdcan::wsfdcan_close,
            wsfdcan::wsfdcan_reset,
            wsfdcan::wsfdcan_send,
            wsfdcan::wsfdcan_reset_data,
            wifi::wifi_start,
            wifi::wifi_stop,
            wifi::wifi_check_open,
            wifi::wifi_transmit,
            mill::mill_request,
            matlab_mod::matlab_available,
            matlab_mod::matlab_check_open,
            matlab_mod::matlab_connect,
            matlab_mod::matlab_disconnect,
            input_macro::macro_status,
            input_macro::macro_summary,
            input_macro::macro_record_start,
            input_macro::macro_record_stop,
            input_macro::macro_play,
            input_macro::macro_set_play_options,
            input_macro::macro_play_stop,
            input_macro::macro_get_hotkeys,
            input_macro::macro_set_hotkeys,
            input_macro::macro_clear,
            input_macro::macro_save,
            input_macro::macro_load,
            input_macro::macro_list,
            input_macro::macro_delete,
            clock_window::clock_float_set_locked,
            clock_window::clock_float_get_locked,
            clock_window::clock_fullscreen_start,
            clock_window::clock_fullscreen_stop,
            clock_window::clock_fullscreen_set_blackout,
            clock_window::clock_fullscreen_active,
            // tauri_test_mod::mytest,
            // mcu_control_mod::cmd_send_spd_stop,
            // mcu_control_mod::cmd_send_spd_once,
            // mcu_control_mod::cmd_send_spd_start,
            // map_mod::map_load,
            // map_mod::map_save,
            // plotter_mod::chart_generate,
        ])
        .on_window_event(on_window_event)
        .setup(|app| {
            setup(app.handle().clone());
            clock_window::start_lock_watcher(app.handle().clone());
            tray_mod::setup(app.handle())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
/// 視窗事件：浮動時鐘由前端手動開關，這裡只處理關閉
fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    match (window.label(), event) {
        // 主視窗按 X 時隱藏到系統匣，從系統匣選單「結束」才真正關閉程式
        ("main", WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            let _ = window.hide();
        }
        // 主視窗被銷毀時整個程式結束（不然隱藏的浮動時鐘會讓程式繼續跑）
        ("main", WindowEvent::Destroyed) => app.exit(0),
        (clock_window::FULL_LABEL, WindowEvent::Destroyed) => clock_window::on_full_destroyed(app),
        // 浮動時鐘被 Alt+F4 關掉時改成隱藏，之後還能再開
        (clock_window::FLOAT_LABEL, WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            let _ = window.hide();
            let _ = app.emit(clock_window::FLOAT_VISIBLE_EVENT, false);
        }
        _ => {}
    }
}

fn setup(app: AppHandle) {
    directory_mod::setup(app.clone());
    // loop_cmd_mod::setup(app);
}
