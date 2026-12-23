mod ffi;
pub mod zcan;
use zcan::{CanFdFrame, ChannelMode, ZcanChannel, ZcanDevice};

use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque, thread, time::Duration,
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}}
};
use log::{debug, error, info, trace};
use crate::{log_err, log_ok};
use tauri::{AppHandle, Manager, Emitter};
use crate::{
    connection::{emit_connection_status, ConnectionStatus},
    models::{
        data::{motor::MotorData, vehicle::MotorSide},
    },
    GlobalState
};

pub struct WSFdCanManager
{
    device: Option<ZcanDevice>,
    channel: Option<ZcanChannel>,
    mode: ChannelMode,
    shutdown: Option<Arc<AtomicBool>>,
    pub tx_buffer: Arc<Mutex<VecDeque<CanFdFrame>>>,
    pub rx_buffer: Arc<Mutex<VecDeque<CanFdFrame>>>,
}
/// 裝置設定，由前端 CAN 頁的「裝置設定」傳入
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FdCanDeviceConfig {
    pub device_type: u32,   // 裝置型號，USBCANFD-200U = 41
    pub device_index: u32,  // 同型號多台時的編號，從 0 開始
    pub channel: u32,       // 通道 0 = CAN0、1 = CAN1
    pub abit_baud: u32,     // 仲裁段波特率 (bps)
    pub dbit_baud: u32,     // 資料段波特率 (bps)
    #[serde(default)]
    pub mode: ChannelMode,  // 工作模式：normal / listenOnly
}
impl Default for FdCanDeviceConfig {
    fn default() -> Self {
        Self {
            device_type: zcan::USBCANFD_200U,
            device_index: 0,
            channel: 0,
            abit_baud: 1_000_000,
            dbit_baud: 5_000_000,
            mode: ChannelMode::Normal,
        }
    }
}

#[derive(Clone, Serialize)]
pub struct CanFdMessage {
    pub can_id: String,
    pub data: String,
    pub length: u8,
}
impl WSFdCanManager
{
    pub fn new(tx_buffer_size: usize, rx_buffer_size: usize) -> Self
    {
        WSFdCanManager {
            device: None,
            channel: None,
            mode: ChannelMode::Normal,
            shutdown: None,
            tx_buffer: Arc::new(Mutex::new(VecDeque::with_capacity(tx_buffer_size))),
            rx_buffer: Arc::new(Mutex::new(VecDeque::with_capacity(rx_buffer_size))),
        }
    }

    fn parse_u32_be(data: &[u8]) -> Option<u32>
    {
        let bytes: [u8; 4] = data.try_into().ok()?;
        Some(u32::from_be_bytes(bytes))
    }

    fn parse_f32_be(data: &[u8]) -> Option<f32>
    {
        let bytes: [u8; 4] = data.try_into().ok()?;
        let val = f32::from_be_bytes(bytes);
        Some(val)
    }
    
    /// 將以空白分隔的十六進位字串轉換為 Vec<u8>
    fn hex_string_to_bytes(s: &str) -> Result<Vec<u8>, String>
    {
        s.split_whitespace()
            .map(|p| {
                // from_str_radix(字串, 16) 會嘗試將其解析為 16 進位的 u8
                u8::from_str_radix(p, 16).map_err(|_| format!("非法 hex byte: \"{}\"", p))
            })
            .collect() // collect 會自動處理 Result，如果其中一個 map 失敗，整個就會回傳 Err
    }

    /// 將單一十六進位字串轉換為 u32
    fn hex_to_uint32(hex_str: &str) -> Result<u32, String>
    {
        let trimmed = hex_str.trim();
        u32::from_str_radix(trimmed, 16)
            .map_err(|_| format!("非法的 32 位元十六進位數值: \"{}\"", trimmed))
    }

    pub fn check_open(&self) -> Result<(), String>
    {
        if self.device.is_none() {
            return Err("Device not open".to_string());
        }
        Ok(())
    }

    pub fn open(&mut self, device_type: u32, device_index: u32) -> Result<usize, String>
    {
        let device = ZcanDevice::open(device_type, device_index)?;
        let id = device.id();
        self.device = Some(device);
        Ok(id)
    }

    pub fn close(&mut self) -> Result<(), String>
    {
        self.channel = None;
        let device = self.device.take().ok_or("Device not open")?;
        device.close()
    }

    pub fn init_channel(
        &mut self,
        channel_index: u32,
        abit_baud: u32, // 仲裁段，例如 1_000_000
        dbit_baud: u32, // 資料段，例如 5_000_000
        mode: ChannelMode,
    ) -> Result<usize, String> {
        let device = self.device.as_ref().ok_or("Device not open")?;
        device.set_baud(channel_index, abit_baud, dbit_baud)?;
        let channel = device.start_canfd_channel(channel_index, mode)?;
        self.channel = Some(channel);
        self.mode = mode;
        Ok(channel.id())
    }

    fn analyze_data(app: AppHandle, frame: CanFdFrame) -> Result<(), String>
    {
        let data = frame.data();
        // 0x100 左馬達、0x101 右馬達，格式相同，一個 tick 一幀：
        // [0..4] tick (u32)
        // [4..8] rpm_ref  [8..12] rpm_fbk
        // [12..16] id_ref [16..20] id_fbk
        // [20..24] iq_ref [24..28] iq_fbk   (皆為 f32, big-endian)
        let side = match frame.id() {
            0x100 => MotorSide::Left,
            0x101 => MotorSide::Right,
            _ => return Ok(()),
        };
        if data.len() < 28 { return Ok(()); }

        let tick = Self::parse_u32_be(&data[0..4]).ok_or("Failed to parse tick")?;
        let f = |i: usize| -> Result<f32, String> {
            let offset = 4 + i * 4;
            Self::parse_f32_be(&data[offset..offset + 4])
                .ok_or_else(|| format!("Failed to parse motor field {i}"))
        };
        let motor = MotorData {
            rpm_ref: f(0)?,
            rpm_fbk: f(1)?,
            id_ref: f(2)?,
            id_fbk: f(3)?,
            iq_ref: f(4)?,
            iq_fbk: f(5)?,
        };

        let global = app.state::<GlobalState>();
        let mut vd = global.vehicle_data.blocking_lock();
        vd.motor_upd(side, tick, motor);
        Ok(())
    }

    pub fn start_thread(&mut self, app: AppHandle) -> Result<(), String>
    {
        let channel = self.channel.ok_or("Channel not initialized")?;
        let shutdown_flag = Arc::new(AtomicBool::new(false));
        self.shutdown = Some(shutdown_flag.clone());

        let shutdown_read = shutdown_flag.clone();
        let rx_buffer_clone = self.rx_buffer.clone();
        let app_rx = app.clone();
        let rx_channel = channel;
        let probe = self.device.as_ref().ok_or("Device not open")?.probe();
        thread::spawn(move || {
            info!("Rx Thread started");
            // 是否已通知前端連線中斷，避免重複發送
            let mut lost_reported = false;
            let mut idle_ms = 0u32;
            while !shutdown_read.load(Ordering::Relaxed)
            {
                // 緩衝有資料才讀取，每次最多 50 幀、最多等 50ms
                let frames = if rx_channel.pending() > 0 { rx_channel.receive(50, 50) } else { Vec::new() };
                if frames.is_empty() {
                    // 閒置每 500ms 檢查一次 USB 是否還在
                    idle_ms += 1;
                    if idle_ms >= 500 {
                        idle_ms = 0;
                        let offline = probe.is_offline();
                        if offline != lost_reported {
                            lost_reported = offline;
                            if offline {
                                error!("USB-CAN-FD device offline");
                                emit_connection_status(&app_rx, "serial", ConnectionStatus::Lost);
                            } else {
                                info!("USB-CAN-FD device back online");
                                emit_connection_status(&app_rx, "serial", ConnectionStatus::Connected);
                            }
                        }
                    }
                    thread::sleep(Duration::from_millis(1));
                    continue;
                }
                idle_ms = 0;
                if lost_reported {
                    lost_reported = false;
                    emit_connection_status(&app_rx, "serial", ConnectionStatus::Connected);
                }

                // 存入後端的 rx_buffer，並轉換成前端看得懂的 JSON
                let mut frontend_msgs = Vec::with_capacity(frames.len());
                {
                    let mut buffer = rx_buffer_clone.lock().unwrap();
                    for frame in &frames {
                        buffer.push_back(*frame);
                        trace!("Received CAN-FD Frame: ID=0x{:X}, Data={:02X?}, Length={}",
                            frame.id(), frame.data(), frame.data().len());
                        let data_hex: Vec<String> = frame.data().iter().map(|b| format!("{:02X}", b)).collect();
                        frontend_msgs.push(CanFdMessage {
                            can_id: format!("{:X}", frame.id()),
                            data: data_hex.join(" "),
                            length: frame.data().len() as u8,
                        });
                    }
                }

                // 透過 Tauri 事件推播給前端
                if let Err(e) = app_rx.emit("wsfdcan-response", frontend_msgs) {
                    error!("Failed to emit event to frontend: {}", e);
                }
            }
            info!("Rx Thread exiting safely");
        });

        let shutdown_send = shutdown_flag.clone();
        let tx_buffer_clone = self.tx_buffer.clone();
        let tx_channel = channel;
        thread::spawn(move || {
            info!("Tx Thread started");
            while !shutdown_send.load(Ordering::Relaxed)
            {
                // CAN-FD 速度很快，建議改為 20ms ~ 50ms 輪詢一次
                thread::sleep(Duration::from_millis(50));

                // 嘗試鎖定 tx_buffer 並取出第一筆資料
                let mut data_opt = None;
                if let Ok(mut buf) = tx_buffer_clone.lock() {
                    data_opt = buf.pop_front();
                }

                // 如果有資料要發送，就呼叫 transmit
                if let Some(tx_data) = data_opt
                {
                    match tx_channel.transmit(&tx_data)
                    {
                        Ok(()) => debug!("WsFdCan write succeed: ID=0x{:X}, length={}", tx_data.id(), tx_data.data().len()),
                        Err(e) => error!("WsFdCan write failed: {}", e),
                    }
                }
            }
            info!("Tx Thread exiting safely");
        });

        let shutdown_analyze = shutdown_flag.clone();
        let analyze_buffer_clone = self.rx_buffer.clone();
        let app_analyze = app.clone();
        thread::spawn(move || {
            info!("Analyze Thread started");
            while !shutdown_analyze.load(Ordering::Relaxed)
            {
                // CAN-FD 速度很快，建議改為 20ms ~ 50ms 輪詢一次
                thread::sleep(Duration::from_millis(10));

                // 迴圈不斷從 buffer 取出資料，直到 buffer 為空
                loop {
                    let mut data_opt = None;
                    
                    // 鎖定 buffer，取出一筆資料後立刻釋放鎖，避免長時間佔用
                    if let Ok(mut buf) = analyze_buffer_clone.lock() {
                        data_opt = buf.pop_front();
                    }

                    // 如果有取到資料，就進行分析
                    if let Some(analyze_data) = data_opt
                    {
                        // app_analyze 在迴圈中需要不斷被使用，所以這裡傳入 clone
                        match Self::analyze_data(app_analyze.clone(), analyze_data)
                        {
                            Ok(_) => {
                                // 分析成功，可以選擇不印 log，或者印出較低層級的 trace
                                // trace!("WsFdCan analyze succeed");
                            },
                            Err(e) => {
                                error!("WsFdCan analyze failed: {}", e);
                            }
                        }
                    } else { break; }
                }
            }
            info!("Analyze Thread exiting safely");
        });
        Ok(())
    }

    pub fn stop_thread(&mut self)
    {
        if let Some(flag) = &self.shutdown {
            flag.store(true, Ordering::Relaxed);
        }
        self.shutdown = None;
    }

    pub fn send(&mut self, id: String, data: String, self_receive: bool) -> Result<(), String>
    {
        if self.mode == ChannelMode::ListenOnly {
            return Err("Listen-only mode: transmit disabled".into());
        }
        let can_id = Self::hex_to_uint32(&id)?;
        if can_id > zcan::EFF_MASK {
            return Err(format!("ID out of range (0x000 ~ 0x1FFFFFFF): \"{}\"", id));
        }
        let bytes = Self::hex_string_to_bytes(&data)?;
        // 擴展 ID + BRS，超過 64 bytes 會被截掉
        let transmit_data = CanFdFrame::new(can_id, &bytes).with_self_receive(self_receive);
        if let Ok(mut buf) = self.tx_buffer.lock()
        {
            buf.push_back(transmit_data);
            Ok(())
        }
        else
        {
            Err("Failed to lock tx_buffer".into())
        }
    }
}

#[tauri::command]
pub async fn wsfdcan_check_open(app: AppHandle) -> bool
{
    let global_state = app.state::<GlobalState>();
    let state = global_state.wsfdcan_manager.lock().await;
    state.check_open().is_ok()
}

#[tauri::command]
pub async fn wsfdcan_open(app: AppHandle, config: Option<FdCanDeviceConfig>) -> Result<String, String>
{
    let cfg = config.unwrap_or_default();
    let global_state = app.state::<GlobalState>();
    let mut state = global_state.wsfdcan_manager.lock().await;
    if state.check_open().is_ok() {
        return Err("Device already open".into());
    }
    let handle_val = state.open(cfg.device_type, cfg.device_index).inspect_err(|e| error!("{e}"))?;
    // 通道設定失敗時關閉裝置，避免裝置卡在開啟狀態
    let started = state.init_channel(cfg.channel, cfg.abit_baud, cfg.dbit_baud, cfg.mode)
        .and_then(|_| state.start_thread(app.clone()));
    if let Err(e) = started {
        let _ = state.close();
        return log_err!("{} ({:?})", e, cfg);
    }
    log_ok!(
        "Device open succeed: {} | CAN{} {} / {} kbps | {:?}",
        handle_val, cfg.channel, cfg.abit_baud / 1000, cfg.dbit_baud / 1000, cfg.mode
    )
}

#[tauri::command]
pub async fn wsfdcan_close(app: AppHandle) -> Result<String, String>
{
    let global_state = app.state::<GlobalState>();
    let mut state = global_state.wsfdcan_manager.lock().await;
    state.stop_thread();
    state.close().inspect_err(|e| error!("{e}"))?;
    log_ok!("Device close succeed")
}

/// 強制重置：停止執行緒、忽略錯誤關閉裝置、清空收發緩衝，並通知前端回到未連線
/// 用於狀態卡住（例如 USB 拔除後 Disc 失敗、前後端狀態不一致）時
#[tauri::command]
pub async fn wsfdcan_reset(app: AppHandle) -> Result<String, String>
{
    let global_state = app.state::<GlobalState>();
    let mut state = global_state.wsfdcan_manager.lock().await;
    state.stop_thread();
    let close_result = if state.check_open().is_ok() { state.close() } else { Ok(()) };
    state.channel = None;
    state.mode = ChannelMode::Normal;
    if let Ok(mut buf) = state.tx_buffer.lock() { buf.clear(); }
    if let Ok(mut buf) = state.rx_buffer.lock() { buf.clear(); }
    drop(state);
    emit_connection_status(&app, "serial", ConnectionStatus::Disconnected);
    match close_result {
        Ok(()) => log_ok!("Connection reset"),
        Err(e) => log_ok!("Connection reset (close error ignored: {e})"),
    }
}

#[tauri::command]
pub async fn wsfdcan_send(app: AppHandle, id: String, data: String, self_receive: Option<bool>) -> Result<String, String>
{
    let global_state = app.state::<GlobalState>();
    let mut state = global_state.wsfdcan_manager.lock().await;
    
    // 呼叫 send 將資料塞入 tx_buffer
    state.send(id, data, self_receive.unwrap_or(false)).inspect_err(|e| error!("{e}"))?;
    debug!("Frame sent successfully");
    Ok("Frame sent successfully".into())
}

#[tauri::command]
pub async fn wsfdcan_reset_data(app: AppHandle) -> Result<String, String>
{
    let global = app.state::<GlobalState>();
    let mut vd = global.vehicle_data.lock().await;
    
    vd.reset();
    log_ok!("Vehicle data reset successfully")
}
