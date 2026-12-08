//! ZLG ControlCANFD 的 Rust 安全封裝
//! 所有 unsafe 呼叫集中在這裡，外部只使用 ZcanDevice / ZcanChannel / CanFdFrame

use std::{mem, os::raw::c_int, ptr::NonNull};
use super::ffi;

/// USBCANFD-200U 的裝置型號代碼
pub const USBCANFD_200U: u32 = ffi::ZCAN_USBCANFD_200U;
/// CAN-FD 單幀最大資料長度
pub const CANFD_MAX_LEN: usize = ffi::CANFD_MAX_DLEN as usize;
/// 29-bit 擴展 ID 的有效位元
pub const EFF_MASK: u32 = ffi::CAN_EFF_MASK;

/// 通道工作模式
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ChannelMode {
    /// 正常收發，會回 ACK
    Normal,
    /// 只聽：只收不發、不回 ACK，不干擾匯流排
    ListenOnly,
}
impl Default for ChannelMode {
    fn default() -> Self { ChannelMode::Normal }
}
impl ChannelMode {
    fn raw(self) -> u8 {
        match self { ChannelMode::Normal => 0, ChannelMode::ListenOnly => 1 }
    }
}

/// 函式庫回傳 1 (STATUS_OK) 代表成功
fn check(status: ffi::UINT, what: &str) -> Result<(), String> {
    if status == ffi::STATUS_OK { Ok(()) } else { Err(format!("{} failed", what)) }
}

/// 函式庫失敗時回傳 0 (INVALID_*_HANDLE) 或 -1
fn valid_handle(handle: *mut std::ffi::c_void) -> Option<NonNull<std::ffi::c_void>> {
    if handle as usize == usize::MAX { None } else { NonNull::new(handle) }
}

// ============================================================================
// 資料幀
// ============================================================================

/// 一幀 CAN-FD 資料（ID 不含旗標位元，資料長度 0~64）
#[derive(Clone, Copy)]
pub struct CanFdFrame {
    raw: ffi::canfd_frame,
    /// 接收時的硬體時間戳 (us)，發送幀為 0
    pub timestamp: u64,
    /// 發送時是否自發自收（送出的幀自己也會收到）
    pub self_receive: bool,
}

impl CanFdFrame {
    /// 建立擴展 ID、啟用 BRS (資料段加速) 的 CAN-FD 幀，超過 64 bytes 的資料會被截掉
    pub fn new(id: u32, data: &[u8]) -> Self {
        let len = data.len().min(CANFD_MAX_LEN);
        // SAFETY: canfd_frame 是純資料 C 結構，全 0 為合法值
        let mut raw: ffi::canfd_frame = unsafe { mem::zeroed() };
        raw.can_id = (id & EFF_MASK) | ffi::CAN_EFF_FLAG;
        raw.len = len as u8;
        raw.flags = 1; // BRS
        raw.data[..len].copy_from_slice(&data[..len]);
        Self { raw, timestamp: 0, self_receive: false }
    }

    /// 設定發送時是否自發自收
    pub fn with_self_receive(mut self, on: bool) -> Self {
        self.self_receive = on;
        self
    }

    /// CAN ID（已去除 EFF/RTR/ERR 旗標）
    pub fn id(&self) -> u32 {
        self.raw.can_id & EFF_MASK
    }

    /// 有效資料
    pub fn data(&self) -> &[u8] {
        let len = (self.raw.len as usize).min(CANFD_MAX_LEN);
        &self.raw.data[..len]
    }
}

// ============================================================================
// 裝置
// ============================================================================

/// 已開啟的 CAN-FD 裝置；需呼叫 close() 關閉
pub struct ZcanDevice {
    handle: NonNull<std::ffi::c_void>,
}

// SAFETY: 句柄只是函式庫內部的識別值，函式庫允許跨執行緒使用
unsafe impl Send for ZcanDevice {}
unsafe impl Sync for ZcanDevice {}

impl ZcanDevice {
    pub fn open(device_type: u32, device_index: u32) -> Result<Self, String> {
        // SAFETY: 參數皆為數值，回傳值在下方檢查
        let handle = unsafe { ffi::ZCAN_OpenDevice(device_type, device_index, 0) };
        valid_handle(handle)
            .map(|handle| Self { handle })
            .ok_or_else(|| "Device open failed, please check if the USB is plugged in or the model is correct.".to_string())
    }

    /// 句柄數值，僅供顯示
    pub fn id(&self) -> usize {
        self.handle.as_ptr() as usize
    }

    /// 取得可複製的狀態查詢器，給背景執行緒檢查 USB 是否還在
    pub fn probe(&self) -> ZcanDeviceProbe {
        ZcanDeviceProbe { handle: self.handle }
    }

    /// 設定仲裁段與資料段波特率，例如 1_000_000 / 5_000_000
    pub fn set_baud(&self, channel_index: u32, abit_baud: u32, dbit_baud: u32) -> Result<(), String> {
        // SAFETY: handle 由 open() 取得且尚未關閉
        unsafe {
            check(ffi::ZCAN_SetAbitBaud(self.handle.as_ptr(), channel_index, abit_baud), "Abit baud rate setting")?;
            check(ffi::ZCAN_SetDbitBaud(self.handle.as_ptr(), channel_index, dbit_baud), "Dbit baud rate setting")?;
        }
        Ok(())
    }

    /// 以 CAN-FD 模式初始化並啟動通道（不過濾），並清空接收緩衝
    pub fn start_canfd_channel(&self, channel_index: u32, mode: ChannelMode) -> Result<ZcanChannel, String> {
        // SAFETY: 設定結構全 0 為合法值；handle 由 open() 取得且尚未關閉
        unsafe {
            let mut cfg: ffi::ZCAN_CHANNEL_INIT_CONFIG = mem::zeroed();
            cfg.can_type = ffi::TYPE_CANFD;
            cfg.__bindgen_anon_1.canfd.acc_code = 0;
            cfg.__bindgen_anon_1.canfd.acc_mask = 0xFFFF_FFFF; // 全部接收
            cfg.__bindgen_anon_1.canfd.filter = 0;
            cfg.__bindgen_anon_1.canfd.mode = mode.raw(); // 0: 正常、1: 只聽

            let handle = ffi::ZCAN_InitCAN(self.handle.as_ptr(), channel_index, &mut cfg);
            let handle = valid_handle(handle).ok_or("Channel initialization failed")?;
            check(ffi::ZCAN_StartCAN(handle.as_ptr()), "Channel start")?;
            ffi::ZCAN_ClearBuffer(handle.as_ptr());
            Ok(ZcanChannel { handle })
        }
    }

    pub fn close(self) -> Result<(), String> {
        // SAFETY: handle 由 open() 取得；close 取得所有權，之後無法再使用
        check(unsafe { ffi::ZCAN_CloseDevice(self.handle.as_ptr()) }, "Device close")
    }
}

/// 裝置狀態查詢器；裝置關閉後不可再使用
#[derive(Clone, Copy)]
pub struct ZcanDeviceProbe {
    handle: NonNull<std::ffi::c_void>,
}

// SAFETY: 同 ZcanDevice
unsafe impl Send for ZcanDeviceProbe {}
unsafe impl Sync for ZcanDeviceProbe {}

impl ZcanDeviceProbe {
    /// 裝置是否已離線（拔除）；不支援查詢的型號一律視為在線
    pub fn is_offline(&self) -> bool {
        // SAFETY: handle 由 ZcanDevice::open() 取得
        unsafe { ffi::ZCAN_IsDeviceOnLine(self.handle.as_ptr()) == ffi::STATUS_OFFLINE }
    }
}

// ============================================================================
// 通道
// ============================================================================

/// 已啟動的 CAN-FD 通道；裝置關閉後不可再使用
#[derive(Clone, Copy)]
pub struct ZcanChannel {
    handle: NonNull<std::ffi::c_void>,
}

// SAFETY: 同 ZcanDevice
unsafe impl Send for ZcanChannel {}
unsafe impl Sync for ZcanChannel {}

impl ZcanChannel {
    /// 句柄數值，僅供顯示
    pub fn id(&self) -> usize {
        self.handle.as_ptr() as usize
    }

    /// 發送一幀
    pub fn transmit(&self, frame: &CanFdFrame) -> Result<(), String> {
        // transmit_type 0: 正常發送、2: 自發自收
        let transmit_type = if frame.self_receive { 2 } else { 0 };
        let mut pkt = ffi::ZCAN_TransmitFD_Data { frame: frame.raw, transmit_type };
        // SAFETY: pkt 為長度 1 的有效緩衝
        let sent = unsafe { ffi::ZCAN_TransmitFD(self.handle.as_ptr(), &mut pkt, 1) };
        if sent == 1 { Ok(()) } else { Err("Transmit failed".to_string()) }
    }

    /// 接收緩衝內尚未讀取的 CAN-FD 幀數
    pub fn pending(&self) -> u32 {
        // SAFETY: handle 有效
        unsafe { ffi::ZCAN_GetReceiveNum(self.handle.as_ptr(), ffi::TYPE_CANFD as u8) }
    }

    /// 最多讀取 max 幀，最多等待 wait_ms 毫秒
    pub fn receive(&self, max: usize, wait_ms: i32) -> Vec<CanFdFrame> {
        if max == 0 {
            return Vec::new();
        }
        // SAFETY: ZCAN_ReceiveFD_Data 全 0 為合法值；緩衝長度與傳入的 len 一致
        let mut buf: Vec<ffi::ZCAN_ReceiveFD_Data> = vec![unsafe { mem::zeroed() }; max];
        let count = unsafe {
            ffi::ZCAN_ReceiveFD(self.handle.as_ptr(), buf.as_mut_ptr(), max as u32, wait_ms as c_int)
        } as usize;
        buf.truncate(count.min(max));
        buf.into_iter()
            .map(|d| CanFdFrame { raw: d.frame, timestamp: d.timestamp, self_receive: false })
            .collect()
    }
}
