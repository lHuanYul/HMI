//! 鍵盤滑鼠動作紀錄 & 重現（系統全域，僅 Windows）
//!
//! - 鍵盤用 Raw Input（`RIDEV_INPUTSINK` + 隱藏的 message-only 視窗）擷取：
//!   低階鍵盤 hook 在 HMI 自身視窗（WebView2）焦點不在輸入框時收不到按鍵，Raw Input 不經 hook 鏈也不會逾時被移除。
//!   注意：Raw Input 註冊是「每個行程每種裝置一個目標」，會取代 tao 對鍵盤的 Raw Input 註冊（只影響 DeviceEvent，HMI 沒用到）。
//! - 滑鼠用 Win32 低階 hook（`WH_MOUSE_LL`），回呼只把原始資料丟進 channel，其餘都在 worker 執行緒處理；
//!   Windows 在 hook 逾時後會無聲移除 hook，所以每秒重新安裝一次（先裝新的再拆舊的，不會漏也不會重複）。
//! - 重現用 `SendInput` / `SetCursorPos`。不用 rdev：它在鍵盤 hook 內呼叫 `AttachThreadInput` + `ToUnicodeEx`，
//!   太慢會超過 `LowLevelHooksTimeout`。
//! - 重現時 SendInput 送出的事件在 `dwExtraInfo` 帶 `SELF_EXTRA_INFO` 標記（Raw Input 的 ExtraInformation 也看得到），
//!   不會被錄進去也不會觸發快捷鍵。不用 `INJECTED` 旗標判斷：經過鍵盤對應軟體、遠端桌面、
//!   KVM 等轉送的實體按鍵也會帶 `INJECTED`，會被誤濾掉。
//! - 監聽執行緒在第一次呼叫任何 `macro_*` 指令時才啟動，之後常駐到程式結束。
//! - 全域快捷鍵（預設 F9 錄製、F10 重現，可由前端更改），快捷鍵本身不會被錄進去。
//! - 巨集檔存在 `<工作目錄>/generate/macros/<名稱>.json`。

use std::{
    fs,
    mem::size_of,
    path::PathBuf,
    ptr::null_mut,
    sync::{
        atomic::{AtomicBool, AtomicU8, Ordering},
        Arc, Mutex, OnceLock,
    },
    thread,
    time::{Duration, Instant},
};

use log::{error, info, warn};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use winapi::{
    shared::{
        minwindef::{LPARAM, LRESULT, WPARAM},
        windef::HHOOK,
    },
    um::{libloaderapi::GetModuleHandleW, winuser as wu},
};

use crate::{log_err, log_ok, GlobalState, ROOT_GEN_FILES_FOLDER};

const MACRO_FOLDER: &str = "macros";
const MACRO_FILE_VERSION: u32 = 2;
const STATUS_EVENT: &str = "input-macro-status";
const MESSAGE_EVENT: &str = "input-macro-message";
/// 即時輸入：每個鍵盤 / 滑鼠按鍵 / 滾輪事件都推給前端（不含滑鼠移動）
const INPUT_EVENT: &str = "input-macro-input";
/// 同一快捷鍵在這段時間內再收到按下，視為按住不放的自動重複（Windows 重複延遲最長 1 秒）
const HOTKEY_REPEAT_WINDOW: Duration = Duration::from_millis(1100);
/// 本程式 SendInput 事件的 dwExtraInfo 標記（ASCII "HMI1"）
const SELF_EXTRA_INFO: usize = 0x484D_4931;
/// 錄製中推送狀態給前端的最短間隔
const EMIT_INTERVAL: Duration = Duration::from_millis(200);

/// 可設定為快捷鍵的按鍵（名稱, Virtual-Key code）
const HOTKEY_CHOICES: [(&str, u16); 15] = [
    ("F1", 0x70), ("F2", 0x71), ("F3", 0x72), ("F4", 0x73),
    ("F5", 0x74), ("F6", 0x75), ("F7", 0x76), ("F8", 0x77),
    ("F9", 0x78), ("F10", 0x79), ("F11", 0x7A), ("F12", 0x7B),
    ("ScrollLock", 0x91), ("Pause", 0x13), ("Insert", 0x2D),
];

fn hotkey_from_name(name: &str) -> Option<u16>
{
    HOTKEY_CHOICES.iter().find(|(n, _)| *n == name).map(|(_, k)| *k)
}

fn hotkey_name(vk: u16) -> &'static str
{
    HOTKEY_CHOICES.iter().find(|(_, k)| *k == vk).map(|(n, _)| *n).unwrap_or("?")
}

const STATE_IDLE: u8 = 0;
const STATE_RECORDING: u8 = 1;
const STATE_PLAYING: u8 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum MouseButton
{
    Left,
    Right,
    Middle,
    X1,
    X2,
}

/// 單一輸入事件
/// - 鍵盤同時記 Virtual-Key、掃描碼與 extended 旗標，重現時一起送出，相容性較好
/// - 滾輪 `delta` 為原始值（一格 = ±120）
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum InputEv
{
    KeyDown { vk: u16, scan: u16, ext: bool },
    KeyUp { vk: u16, scan: u16, ext: bool },
    MouseMove { x: i32, y: i32 },
    ButtonDown { button: MouseButton },
    ButtonUp { button: MouseButton },
    Wheel { delta: i16 },
    HWheel { delta: i16 },
}

/// 單一事件：`t_us` 為距離錄製開始的微秒數
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MacroEvent
{
    pub t_us: u64,
    pub ev: InputEv,
}

/// 巨集檔內容
#[derive(Clone, Debug, Serialize, Deserialize)]
struct MacroFile
{
    version: u32,
    events: Vec<MacroEvent>,
}

/// 重現參數
#[derive(Clone, Copy, Debug)]
struct PlayOptions
{
    /// 速度倍率，2.0 = 兩倍速
    speed: f64,
    /// 重複次數，0 = 無限次直到手動停止
    repeat: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroStatus
{
    state: &'static str,
    count: usize,
    duration_ms: u64,
    /// 重現時目前是第幾輪（從 1 開始），其餘狀態為 0
    current_loop: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroItem
{
    t_ms: f64,
    text: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LiveInput
{
    time: String,
    text: String,
    kind: &'static str,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroSummary
{
    count: usize,
    move_count: usize,
    duration_ms: u64,
    /// 非滑鼠移動的事件（最多 MAX_SUMMARY_ITEMS 筆，取最後面）
    items: Vec<MacroItem>,
}
const MAX_SUMMARY_ITEMS: usize = 500;

/// hook 回呼丟給 worker 的原始資料（`at` 為 hook 收到的時間）
enum HookMsg
{
    Key { wparam: u32, vk: u32, scan: u32, flags: u32, extra: usize, at: Instant },
    Mouse { wparam: u32, x: i32, y: i32, data: u32, extra: usize, at: Instant },
}

/// hook 回呼是 C 函式，只能透過全域變數找到 channel
static HOOK_TX: OnceLock<std::sync::mpsc::Sender<HookMsg>> = OnceLock::new();

/// 重新安裝 hook 的間隔
const REHOOK_MS: u32 = 1000;

pub struct InputMacro
{
    state: AtomicU8,
    events: Mutex<Vec<MacroEvent>>,
    rec_start: Mutex<Instant>,
    last_emit: Mutex<Instant>,
    /// 監聽到的最後滑鼠位置，錄製開始時當作第一筆事件，重現時游標才會從正確位置出發
    last_mouse: Mutex<Option<(i32, i32)>>,
    stop_play: AtomicBool,
    current_loop: Mutex<u32>,
    play_options: Mutex<PlayOptions>,
    /// (錄製, 重現) 快捷鍵的 Virtual-Key code
    hotkeys: Mutex<(u16, u16)>,
    /// 快捷鍵上一次按下的時間，用來忽略按住不放時的自動重複；
    /// 不依賴放開事件（Fn+F9 先放 Fn 等情況會收不到 F9 放開，旗標會卡住）
    hotkey_last_down: Mutex<(Option<Instant>, Option<Instant>)>,
    listener_started: AtomicBool,
    app: OnceLock<AppHandle>,
}

impl InputMacro
{
    pub fn new() -> Self
    {
        Self {
            state: AtomicU8::new(STATE_IDLE),
            events: Mutex::new(Vec::new()),
            rec_start: Mutex::new(Instant::now()),
            last_emit: Mutex::new(Instant::now()),
            last_mouse: Mutex::new(None),
            stop_play: AtomicBool::new(false),
            current_loop: Mutex::new(0),
            play_options: Mutex::new(PlayOptions { speed: 1.0, repeat: 1 }),
            hotkeys: Mutex::new((0x78, 0x79)), // F9, F10
            hotkey_last_down: Mutex::new((None, None)),
            listener_started: AtomicBool::new(false),
            app: OnceLock::new(),
        }
    }

    fn state(&self) -> u8
    {
        self.state.load(Ordering::SeqCst)
    }

    fn status(&self) -> MacroStatus
    {
        let events = self.events.lock().unwrap();
        MacroStatus {
            state: match self.state() {
                STATE_RECORDING => "recording",
                STATE_PLAYING => "playing",
                _ => "idle",
            },
            count: events.len(),
            duration_ms: events.last().map(|e| e.t_us / 1000).unwrap_or(0),
            current_loop: if self.state() == STATE_PLAYING { *self.current_loop.lock().unwrap() } else { 0 },
        }
    }

    fn emit_status(&self)
    {
        *self.last_emit.lock().unwrap() = Instant::now();
        if let Some(app) = self.app.get() {
            let _ = app.emit(STATUS_EVENT, self.status());
        }
    }

    /// 推送即時輸入給前端；`kind`：hotkey / recorded / idle / playing / played
    fn emit_input(&self, ev: InputEv, kind: &'static str)
    {
        if matches!(ev, InputEv::MouseMove { .. }) { return; }
        if let Some(app) = self.app.get() {
            let _ = app.emit(INPUT_EVENT, LiveInput {
                time: chrono::Local::now().format("%H:%M:%S%.3f").to_string(),
                text: describe(ev),
                kind,
            });
        }
    }

    /// 快捷鍵觸發的動作失敗時，寫 log 並顯示在前端訊息列
    fn report(&self, res: Result<(), String>)
    {
        if let Err(e) = res {
            warn!("Input macro hotkey: {e}");
            if let Some(app) = self.app.get() {
                let _ = app.emit(MESSAGE_EVENT, format!("錯誤：{e}"));
            }
        }
    }

    /// 確保監聽執行緒已啟動（只會啟動一次）
    fn ensure_listener(self: &Arc<Self>, app: &AppHandle)
    {
        let _ = self.app.set(app.clone());
        if self.listener_started.swap(true, Ordering::SeqCst) {
            return;
        }
        let (tx, rx) = std::sync::mpsc::channel::<HookMsg>();
        let _ = HOOK_TX.set(tx);

        // worker：處理 hook 送來的事件（可以慢，不影響 hook）
        let me = self.clone();
        thread::spawn(move || {
            while let Ok(msg) = rx.recv() {
                if let Some((ev, at, is_self)) = decode_hook_msg(msg) {
                    let kind = if is_self { "played" } else { me.on_event(ev, at) };
                    me.emit_input(ev, kind);
                }
            }
        });

        // 輸入執行緒：建立 Raw Input 視窗（鍵盤）、安裝滑鼠 hook，並跑訊息迴圈
        thread::spawn(|| unsafe {
            let hmod = GetModuleHandleW(null_mut());
            let keyboard_ok = match register_raw_keyboard(hmod) {
                Ok(()) => true,
                Err(e) => { error!("Input macro: raw input keyboard failed: {e}"); false },
            };
            let install = || wu::SetWindowsHookExW(wu::WH_MOUSE_LL, Some(mouse_proc), hmod, 0);
            let mut ms: HHOOK = install();
            if ms.is_null() {
                error!("Input macro: SetWindowsHookExW(mouse) failed, error {}", winapi::um::errhandlingapi::GetLastError());
            }
            info!("Input macro listener started (keyboard={}, mouse={}), HMI elevated = {:?}",
                keyboard_ok, !ms.is_null(),
                process_elevated(winapi::um::processthreadsapi::GetCurrentProcessId()));
            // 定期重新安裝滑鼠 hook：WM_TIMER 會進到本執行緒的訊息佇列
            wu::SetTimer(null_mut(), 0, REHOOK_MS, None);
            let mut msg: wu::MSG = std::mem::zeroed();
            while wu::GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                if msg.message == wu::WM_TIMER && msg.hwnd.is_null() {
                    // 先裝新的再拆舊的；兩步之間不處理訊息，所以不會漏掉或重複
                    let new = install();
                    if new.is_null() {
                        warn!("Input macro: re-hook mouse failed, error {}", winapi::um::errhandlingapi::GetLastError());
                    } else {
                        if !ms.is_null() { wu::UnhookWindowsHookEx(ms); }
                        ms = new;
                    }
                    continue;
                }
                wu::TranslateMessage(&msg);
                wu::DispatchMessageW(&msg);
            }
        });
    }

    /// 由 worker 執行緒呼叫；`at` 為 hook 收到事件的時間<br>
    /// 回傳此事件的處理結果：hotkey / recorded / idle / playing
    fn on_event(self: &Arc<Self>, ev: InputEv, at: Instant) -> &'static str
    {
        if let InputEv::MouseMove { x, y } = ev {
            *self.last_mouse.lock().unwrap() = Some((x, y));
        }

        // 全域快捷鍵：按下與放開都不錄；自動重複依時間判斷
        let (hk_record, hk_play) = *self.hotkeys.lock().unwrap();
        match ev {
            InputEv::KeyDown { vk, .. } if vk == hk_record || vk == hk_play => {
                let is_record = vk == hk_record;
                let first = {
                    let mut last = self.hotkey_last_down.lock().unwrap();
                    let slot = if is_record { &mut last.0 } else { &mut last.1 };
                    let repeat = slot.is_some_and(|t| at.saturating_duration_since(t) < HOTKEY_REPEAT_WINDOW);
                    *slot = Some(at);
                    !repeat
                };
                if !first { return "hotkey"; }
                if is_record {
                    info!("Input macro: record hotkey {}", hotkey_name(vk));
                    match self.state() {
                        STATE_IDLE => self.report(self.start_record()),
                        STATE_RECORDING => self.report(self.stop_record(false)),
                        _ => self.report(Err("重現中無法錄製".into())),
                    }
                } else {
                    info!("Input macro: play hotkey {}", hotkey_name(vk));
                    match self.state() {
                        STATE_IDLE => {
                            let opts = *self.play_options.lock().unwrap();
                            self.report(self.start_play(opts));
                        },
                        STATE_PLAYING => self.stop_play.store(true, Ordering::SeqCst),
                        _ => self.report(Err("錄製中無法重現".into())),
                    }
                }
                return "hotkey";
            },
            InputEv::KeyUp { vk, .. } if vk == hk_record || vk == hk_play => {
                // 放開後立刻可以再觸發
                let mut last = self.hotkey_last_down.lock().unwrap();
                if vk == hk_record { last.0 = None } else { last.1 = None }
                return "hotkey";
            },
            _ => {},
        }

        match self.state() {
            STATE_RECORDING => {},
            STATE_PLAYING => return "playing",
            _ => return "idle",
        }
        let rec_start = *self.rec_start.lock().unwrap();
        // 排在 channel 裡、發生在錄製開始前的事件不錄
        let Some(dt) = at.checked_duration_since(rec_start) else { return "idle"; };
        self.events.lock().unwrap().push(MacroEvent { t_us: dt.as_micros() as u64, ev });

        if self.last_emit.lock().unwrap().elapsed() >= EMIT_INTERVAL {
            self.emit_status();
        }
        "recorded"
    }

    fn start_record(&self) -> Result<(), String>
    {
        if self.state.compare_exchange(STATE_IDLE, STATE_RECORDING, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            return Err("目前正在錄製或重現中".into());
        }
        let mut events = self.events.lock().unwrap();
        events.clear();
        if let Some((x, y)) = *self.last_mouse.lock().unwrap() {
            events.push(MacroEvent { t_us: 0, ev: InputEv::MouseMove { x, y } });
        }
        drop(events);
        *self.rec_start.lock().unwrap() = Instant::now();
        info!("Input macro: recording started");
        self.emit_status();
        Ok(())
    }

    /// `from_ui`：由 HMI 畫面上的按鈕停止時，把按下「停止」那一下左鍵點擊從結尾移除
    fn stop_record(&self, from_ui: bool) -> Result<(), String>
    {
        if self.state.compare_exchange(STATE_RECORDING, STATE_IDLE, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            return Err("目前沒有在錄製".into());
        }
        if from_ui {
            let mut events = self.events.lock().unwrap();
            let trim_moves = |ev: &mut Vec<MacroEvent>| {
                while matches!(ev.last().map(|e| e.ev), Some(InputEv::MouseMove { .. })) { ev.pop(); }
            };
            trim_moves(&mut events);
            if events.last().map(|e| e.ev) == Some(InputEv::ButtonUp { button: MouseButton::Left }) { events.pop(); }
            trim_moves(&mut events);
            if events.last().map(|e| e.ev) == Some(InputEv::ButtonDown { button: MouseButton::Left }) { events.pop(); }
        }
        info!("Input macro: recording stopped, {} events", self.events.lock().unwrap().len());
        self.emit_status();
        Ok(())
    }

    fn start_play(self: &Arc<Self>, opts: PlayOptions) -> Result<(), String>
    {
        if self.events.lock().unwrap().is_empty() {
            return Err("沒有可重現的紀錄".into());
        }
        if self.state.compare_exchange(STATE_IDLE, STATE_PLAYING, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            return Err("目前正在錄製或重現中".into());
        }
        self.stop_play.store(false, Ordering::SeqCst);
        let events = self.events.lock().unwrap().clone();
        let speed = if opts.speed.is_finite() && opts.speed > 0.0 { opts.speed } else { 1.0 };
        let me = self.clone();
        thread::spawn(move || {
            info!("Input macro: playback started (speed x{speed}, repeat {})", opts.repeat);
            // 記錄目前被按住的鍵／鈕，中途停止時要放開，避免卡鍵
            let mut held: Vec<InputEv> = Vec::new();
            let mut round = 0u32;
            'outer: while opts.repeat == 0 || round < opts.repeat {
                round += 1;
                *me.current_loop.lock().unwrap() = round;
                me.emit_status();
                let base = Instant::now();
                for e in &events {
                    let target = base + Duration::from_secs_f64(e.t_us as f64 / 1_000_000.0 / speed);
                    // 分段睡眠，讓快捷鍵 / 停止按鈕能即時中斷
                    loop {
                        if me.stop_play.load(Ordering::SeqCst) { break 'outer; }
                        let now = Instant::now();
                        if now >= target { break; }
                        thread::sleep((target - now).min(Duration::from_millis(10)));
                    }
                    track_held(&mut held, e.ev);
                    if let Err(err) = simulate(e.ev) {
                        warn!("Input macro: simulate {:?} failed: {err}", e.ev);
                    }
                }
            }
            for ev in held {
                let _ = simulate(ev);
            }
            *me.current_loop.lock().unwrap() = 0;
            me.state.store(STATE_IDLE, Ordering::SeqCst);
            info!("Input macro: playback finished");
            me.emit_status();
        });
        Ok(())
    }

    fn summary(&self) -> MacroSummary
    {
        let events = self.events.lock().unwrap();
        let move_count = events.iter().filter(|e| matches!(e.ev, InputEv::MouseMove { .. })).count();
        let mut items: Vec<MacroItem> = events.iter()
            .filter(|e| !matches!(e.ev, InputEv::MouseMove { .. }))
            .map(|e| MacroItem { t_ms: e.t_us as f64 / 1000.0, text: describe(e.ev) })
            .collect();
        if items.len() > MAX_SUMMARY_ITEMS {
            items.drain(..items.len() - MAX_SUMMARY_ITEMS);
        }
        MacroSummary {
            count: events.len(),
            move_count,
            duration_ms: events.last().map(|e| e.t_us / 1000).unwrap_or(0),
            items,
        }
    }
}

/// 維護「目前被按住」清單，存的是對應的放開事件
fn track_held(held: &mut Vec<InputEv>, ev: InputEv)
{
    match ev {
        InputEv::KeyDown { vk, scan, ext } => {
            let up = InputEv::KeyUp { vk, scan, ext };
            if !held.contains(&up) { held.push(up); }
        },
        InputEv::KeyUp { vk, .. } => held.retain(|h| !matches!(h, InputEv::KeyUp { vk: v, .. } if *v == vk)),
        InputEv::ButtonDown { button } => {
            let up = InputEv::ButtonUp { button };
            if !held.contains(&up) { held.push(up); }
        },
        InputEv::ButtonUp { button } => held.retain(|h| *h != InputEv::ButtonUp { button }),
        _ => {},
    }
}

// ---------------------------------------------------------------------------
// Win32 hook
// ---------------------------------------------------------------------------

/// 建立 message-only 視窗並註冊鍵盤 Raw Input（背景也收得到）
unsafe fn register_raw_keyboard(hmod: winapi::shared::minwindef::HINSTANCE) -> Result<(), String>
{
    let class_name: Vec<u16> = "HMIInputMacroRawInput\0".encode_utf16().collect();
    let mut wc: wu::WNDCLASSEXW = std::mem::zeroed();
    wc.cbSize = size_of::<wu::WNDCLASSEXW>() as u32;
    wc.lpfnWndProc = Some(raw_input_wndproc);
    wc.hInstance = hmod;
    wc.lpszClassName = class_name.as_ptr();
    if wu::RegisterClassExW(&wc) == 0 {
        return Err(format!("RegisterClassExW error {}", winapi::um::errhandlingapi::GetLastError()));
    }
    let hwnd = wu::CreateWindowExW(
        0, class_name.as_ptr(), class_name.as_ptr(), 0, 0, 0, 0, 0,
        wu::HWND_MESSAGE, null_mut(), hmod, null_mut(),
    );
    if hwnd.is_null() {
        return Err(format!("CreateWindowExW error {}", winapi::um::errhandlingapi::GetLastError()));
    }
    let rid = wu::RAWINPUTDEVICE {
        usUsagePage: 0x01, // Generic Desktop
        usUsage: 0x06,     // Keyboard
        dwFlags: wu::RIDEV_INPUTSINK,
        hwndTarget: hwnd,
    };
    if wu::RegisterRawInputDevices(&rid, 1, size_of::<wu::RAWINPUTDEVICE>() as u32) == 0 {
        return Err(format!("RegisterRawInputDevices error {}", winapi::um::errhandlingapi::GetLastError()));
    }
    Ok(())
}

unsafe extern "system" fn raw_input_wndproc(
    hwnd: winapi::shared::windef::HWND, msg: u32, wparam: WPARAM, lparam: LPARAM,
) -> LRESULT
{
    if msg == wu::WM_INPUT {
        let at = Instant::now();
        let header_size = size_of::<wu::RAWINPUTHEADER>() as u32;
        let mut size = 0u32;
        wu::GetRawInputData(lparam as wu::HRAWINPUT, wu::RID_INPUT, null_mut(), &mut size, header_size);
        // 用 u64 確保對齊
        let mut buf = vec![0u64; (size as usize).div_ceil(8).max(1)];
        let read = wu::GetRawInputData(
            lparam as wu::HRAWINPUT, wu::RID_INPUT, buf.as_mut_ptr() as *mut _, &mut size, header_size,
        );
        if read == size && size as usize >= size_of::<wu::RAWINPUTHEADER>() {
            let raw = &*(buf.as_ptr() as *const wu::RAWINPUT);
            if raw.header.dwType == wu::RIM_TYPEKEYBOARD {
                let kb = raw.data.keyboard();
                // 0xFF 是 Pause 等按鍵的跳脫序列中的假鍵，略過
                if kb.VKey != 0xFF {
                    let ext = kb.Flags & wu::RI_KEY_E0 as u16 != 0;
                    let up = kb.Flags & wu::RI_KEY_BREAK as u16 != 0;
                    // Raw Input 只給通用的 Shift / Ctrl / Alt，轉成左右鍵
                    let vk = match kb.VKey as i32 {
                        wu::VK_SHIFT => if kb.MakeCode == 0x36 { wu::VK_RSHIFT } else { wu::VK_LSHIFT },
                        wu::VK_CONTROL => if ext { wu::VK_RCONTROL } else { wu::VK_LCONTROL },
                        wu::VK_MENU => if ext { wu::VK_RMENU } else { wu::VK_LMENU },
                        v => v,
                    } as u32;
                    if let Some(tx) = HOOK_TX.get() {
                        let _ = tx.send(HookMsg::Key {
                            wparam: if up { wu::WM_KEYUP } else { wu::WM_KEYDOWN },
                            vk,
                            scan: kb.MakeCode as u32,
                            flags: if ext { wu::LLKHF_EXTENDED } else { 0 },
                            extra: kb.ExtraInformation as usize,
                            at,
                        });
                    }
                }
            }
        }
    }
    wu::DefWindowProcW(hwnd, msg, wparam, lparam)
}

unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT
{
    if code == wu::HC_ACTION {
        let ms = &*(lparam as *const wu::MSLLHOOKSTRUCT);
        if let Some(tx) = HOOK_TX.get() {
            let _ = tx.send(HookMsg::Mouse {
                wparam: wparam as u32, x: ms.pt.x, y: ms.pt.y, data: ms.mouseData,
                extra: ms.dwExtraInfo, at: Instant::now(),
            });
        }
    }
    wu::CallNextHookEx(null_mut(), code, wparam, lparam)
}

/// 在 worker 執行緒把 hook 原始資料轉成 InputEv；第三個值表示是否為本程式重現時送出的事件
fn decode_hook_msg(msg: HookMsg) -> Option<(InputEv, Instant, bool)>
{
    match msg {
        HookMsg::Key { wparam, vk, scan, flags, extra, at } => {
            let is_self = extra == SELF_EXTRA_INFO;
            let (vk, scan, ext) = (vk as u16, scan as u16, flags & wu::LLKHF_EXTENDED != 0);
            let ev = match wparam {
                wu::WM_KEYDOWN | wu::WM_SYSKEYDOWN => InputEv::KeyDown { vk, scan, ext },
                wu::WM_KEYUP | wu::WM_SYSKEYUP => InputEv::KeyUp { vk, scan, ext },
                _ => return None,
            };
            Some((ev, at, is_self))
        },
        HookMsg::Mouse { wparam, x, y, data, extra, at } => {
            let is_self = extra == SELF_EXTRA_INFO;
            let hi = (data >> 16) as u16;
            let xbtn = if hi == wu::XBUTTON2 { MouseButton::X2 } else { MouseButton::X1 };
            let ev = match wparam {
                wu::WM_MOUSEMOVE => InputEv::MouseMove { x, y },
                wu::WM_LBUTTONDOWN => InputEv::ButtonDown { button: MouseButton::Left },
                wu::WM_LBUTTONUP => InputEv::ButtonUp { button: MouseButton::Left },
                wu::WM_RBUTTONDOWN => InputEv::ButtonDown { button: MouseButton::Right },
                wu::WM_RBUTTONUP => InputEv::ButtonUp { button: MouseButton::Right },
                wu::WM_MBUTTONDOWN => InputEv::ButtonDown { button: MouseButton::Middle },
                wu::WM_MBUTTONUP => InputEv::ButtonUp { button: MouseButton::Middle },
                wu::WM_XBUTTONDOWN => InputEv::ButtonDown { button: xbtn },
                wu::WM_XBUTTONUP => InputEv::ButtonUp { button: xbtn },
                wu::WM_MOUSEWHEEL => InputEv::Wheel { delta: hi as i16 },
                wu::WM_MOUSEHWHEEL => InputEv::HWheel { delta: hi as i16 },
                _ => return None,
            };
            Some((ev, at, is_self))
        },
    }
}

/// 行程是否以系統管理員權限（elevated）執行；無法查詢時回傳 None
fn process_elevated(pid: u32) -> Option<bool>
{
    use winapi::um::{
        handleapi::CloseHandle,
        processthreadsapi::{OpenProcess, OpenProcessToken},
        securitybaseapi::GetTokenInformation,
        winnt::{TokenElevation, PROCESS_QUERY_LIMITED_INFORMATION, TOKEN_ELEVATION, TOKEN_QUERY},
    };
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() { return None; }
        let mut token = null_mut();
        let ok = OpenProcessToken(process, TOKEN_QUERY, &mut token);
        CloseHandle(process);
        if ok == 0 { return None; }
        let mut elevation: TOKEN_ELEVATION = std::mem::zeroed();
        let mut len = 0u32;
        let ok = GetTokenInformation(
            token, TokenElevation,
            &mut elevation as *mut _ as *mut _, size_of::<TOKEN_ELEVATION>() as u32, &mut len,
        );
        CloseHandle(token);
        if ok == 0 { None } else { Some(elevation.TokenIsElevated != 0) }
    }
}

// ---------------------------------------------------------------------------
// 重現
// ---------------------------------------------------------------------------

fn send_inputs(inputs: &mut [wu::INPUT]) -> Result<(), String>
{
    let sent = unsafe { wu::SendInput(inputs.len() as u32, inputs.as_mut_ptr(), size_of::<wu::INPUT>() as i32) };
    if sent as usize == inputs.len() { Ok(()) } else { Err(format!("SendInput failed ({sent}/{})", inputs.len())) }
}

fn key_input(vk: u16, scan: u16, ext: bool, up: bool) -> wu::INPUT
{
    unsafe {
        let mut input: wu::INPUT = std::mem::zeroed();
        input.type_ = wu::INPUT_KEYBOARD;
        let ki = input.u.ki_mut();
        ki.wVk = vk;
        ki.wScan = scan;
        ki.dwFlags = (if ext { wu::KEYEVENTF_EXTENDEDKEY } else { 0 })
            | (if up { wu::KEYEVENTF_KEYUP } else { 0 });
        ki.dwExtraInfo = SELF_EXTRA_INFO;
        input
    }
}

fn mouse_input(flags: u32, data: u32) -> wu::INPUT
{
    unsafe {
        let mut input: wu::INPUT = std::mem::zeroed();
        input.type_ = wu::INPUT_MOUSE;
        let mi = input.u.mi_mut();
        mi.dwFlags = flags;
        mi.mouseData = data;
        mi.dwExtraInfo = SELF_EXTRA_INFO;
        input
    }
}

fn button_flags(button: MouseButton, up: bool) -> (u32, u32)
{
    match (button, up) {
        (MouseButton::Left, false) => (wu::MOUSEEVENTF_LEFTDOWN, 0),
        (MouseButton::Left, true) => (wu::MOUSEEVENTF_LEFTUP, 0),
        (MouseButton::Right, false) => (wu::MOUSEEVENTF_RIGHTDOWN, 0),
        (MouseButton::Right, true) => (wu::MOUSEEVENTF_RIGHTUP, 0),
        (MouseButton::Middle, false) => (wu::MOUSEEVENTF_MIDDLEDOWN, 0),
        (MouseButton::Middle, true) => (wu::MOUSEEVENTF_MIDDLEUP, 0),
        (MouseButton::X1, false) => (wu::MOUSEEVENTF_XDOWN, wu::XBUTTON1 as u32),
        (MouseButton::X1, true) => (wu::MOUSEEVENTF_XUP, wu::XBUTTON1 as u32),
        (MouseButton::X2, false) => (wu::MOUSEEVENTF_XDOWN, wu::XBUTTON2 as u32),
        (MouseButton::X2, true) => (wu::MOUSEEVENTF_XUP, wu::XBUTTON2 as u32),
    }
}

/// 重現單一事件：滑鼠移動用 SetCursorPos（與 hook 收到的座標同一座標系），其餘用 SendInput
fn simulate(ev: InputEv) -> Result<(), String>
{
    match ev {
        InputEv::MouseMove { x, y } => {
            let ok = unsafe { wu::SetCursorPos(x, y) };
            if ok == 0 { Err("SetCursorPos failed".into()) } else { Ok(()) }
        },
        InputEv::KeyDown { vk, scan, ext } => send_inputs(&mut [key_input(vk, scan, ext, false)]),
        InputEv::KeyUp { vk, scan, ext } => send_inputs(&mut [key_input(vk, scan, ext, true)]),
        InputEv::ButtonDown { button } => {
            let (f, d) = button_flags(button, false);
            send_inputs(&mut [mouse_input(f, d)])
        },
        InputEv::ButtonUp { button } => {
            let (f, d) = button_flags(button, true);
            send_inputs(&mut [mouse_input(f, d)])
        },
        InputEv::Wheel { delta } => send_inputs(&mut [mouse_input(wu::MOUSEEVENTF_WHEEL, delta as i32 as u32)]),
        InputEv::HWheel { delta } => send_inputs(&mut [mouse_input(wu::MOUSEEVENTF_HWHEEL, delta as i32 as u32)]),
    }
}

/// 按鍵名稱（例如 "A"、"Enter"、"Right Ctrl"），取不到時顯示 VK 代碼
fn key_name(vk: u16, scan: u16, ext: bool) -> String
{
    let lparam = ((scan as i32) << 16) | if ext { 1 << 24 } else { 0 };
    let mut buf = [0u16; 64];
    let len = unsafe { wu::GetKeyNameTextW(lparam, buf.as_mut_ptr(), buf.len() as i32) };
    if len > 0 {
        String::from_utf16_lossy(&buf[..len as usize])
    } else {
        format!("VK 0x{vk:02X}")
    }
}

fn describe(ev: InputEv) -> String
{
    match ev {
        InputEv::KeyDown { vk, scan, ext } => format!("鍵盤按下 {}", key_name(vk, scan, ext)),
        InputEv::KeyUp { vk, scan, ext } => format!("鍵盤放開 {}", key_name(vk, scan, ext)),
        InputEv::ButtonDown { button } => format!("滑鼠按下 {:?}", button),
        InputEv::ButtonUp { button } => format!("滑鼠放開 {:?}", button),
        InputEv::MouseMove { x, y } => format!("滑鼠移動 ({x}, {y})"),
        InputEv::Wheel { delta } => format!("滾輪 {delta}"),
        InputEv::HWheel { delta } => format!("水平滾輪 {delta}"),
    }
}

// ---------------------------------------------------------------------------
// 檔案
// ---------------------------------------------------------------------------

fn macro_folder(app: &AppHandle) -> PathBuf
{
    let global = app.state::<GlobalState>();
    let root = global.root_path.lock().unwrap().clone();
    root.join(ROOT_GEN_FILES_FOLDER).join(MACRO_FOLDER)
}

/// 名稱只允許 Windows 合法檔名字元，且不可含路徑
fn macro_path(app: &AppHandle, name: &str) -> Result<PathBuf, String>
{
    let name = name.trim();
    if name.is_empty()
        || name.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|'])
        || name.starts_with('.')
    {
        return Err(format!("名稱不合法: {name}"));
    }
    Ok(macro_folder(app).join(format!("{name}.json")))
}

fn get(app: &AppHandle) -> Arc<InputMacro>
{
    let global = app.state::<GlobalState>();
    let m = global.input_macro.clone();
    m.ensure_listener(app);
    m
}

// ---------------------------------------------------------------------------
// Tauri 指令
// ---------------------------------------------------------------------------

/// Tauri 指令：取得狀態（同時確保監聽已啟動，快捷鍵從此生效）
#[tauri::command]
pub fn macro_status(app: AppHandle) -> MacroStatus
{
    get(&app).status()
}

#[tauri::command]
pub fn macro_summary(app: AppHandle) -> MacroSummary
{
    get(&app).summary()
}

#[tauri::command]
pub fn macro_record_start(app: AppHandle) -> Result<String, String>
{
    get(&app).start_record()?;
    log_ok!("開始錄製")
}

#[tauri::command]
pub fn macro_record_stop(app: AppHandle) -> Result<String, String>
{
    get(&app).stop_record(true)?;
    log_ok!("停止錄製")
}

/// `speed`：速度倍率；`repeat`：重複次數，0 = 無限
#[tauri::command]
pub fn macro_play(app: AppHandle, speed: f64, repeat: u32) -> Result<String, String>
{
    let m = get(&app);
    let opts = PlayOptions { speed, repeat };
    *m.play_options.lock().unwrap() = opts;
    m.start_play(opts)?;
    log_ok!("開始重現")
}

/// 只更新快捷鍵使用的重現參數
#[tauri::command]
pub fn macro_set_play_options(app: AppHandle, speed: f64, repeat: u32)
{
    *get(&app).play_options.lock().unwrap() = PlayOptions { speed, repeat };
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroHotkeys
{
    record: String,
    play: String,
    choices: Vec<String>,
}

#[tauri::command]
pub fn macro_get_hotkeys(app: AppHandle) -> MacroHotkeys
{
    let (r, p) = *get(&app).hotkeys.lock().unwrap();
    MacroHotkeys {
        record: hotkey_name(r).into(),
        play: hotkey_name(p).into(),
        choices: HOTKEY_CHOICES.iter().map(|(n, _)| n.to_string()).collect(),
    }
}

#[tauri::command]
pub fn macro_set_hotkeys(app: AppHandle, record: String, play: String) -> Result<String, String>
{
    let r = hotkey_from_name(&record).ok_or(format!("不支援的按鍵: {record}"))?;
    let p = hotkey_from_name(&play).ok_or(format!("不支援的按鍵: {play}"))?;
    if r == p {
        return Err("錄製與重現快捷鍵不可相同".into());
    }
    let m = get(&app);
    *m.hotkeys.lock().unwrap() = (r, p);
    *m.hotkey_last_down.lock().unwrap() = (None, None);
    log_ok!("快捷鍵：錄製 {record}、重現 {play}")
}

#[tauri::command]
pub fn macro_play_stop(app: AppHandle) -> Result<String, String>
{
    let m = get(&app);
    if m.state() != STATE_PLAYING {
        return Err("目前沒有在重現".into());
    }
    m.stop_play.store(true, Ordering::SeqCst);
    log_ok!("停止重現")
}

#[tauri::command]
pub fn macro_clear(app: AppHandle) -> Result<String, String>
{
    let m = get(&app);
    if m.state() != STATE_IDLE {
        return Err("錄製或重現中無法清除".into());
    }
    m.events.lock().unwrap().clear();
    m.emit_status();
    log_ok!("已清除紀錄")
}

#[tauri::command]
pub fn macro_save(app: AppHandle, name: String) -> Result<String, String>
{
    let m = get(&app);
    if m.state() == STATE_RECORDING {
        return Err("錄製中無法儲存".into());
    }
    let path = macro_path(&app, &name)?;
    let file = MacroFile { version: MACRO_FILE_VERSION, events: m.events.lock().unwrap().clone() };
    if file.events.is_empty() {
        return Err("沒有可儲存的紀錄".into());
    }
    if let Err(e) = fs::create_dir_all(macro_folder(&app)) {
        return log_err!("建立資料夾失敗: {}", e);
    }
    let json = serde_json::to_string(&file).map_err(|e| e.to_string())?;
    match fs::write(&path, json) {
        Ok(_) => log_ok!("已儲存: {}", path.display()),
        Err(e) => log_err!("儲存失敗: {}", e),
    }
}

#[tauri::command]
pub fn macro_load(app: AppHandle, name: String) -> Result<String, String>
{
    let m = get(&app);
    if m.state() != STATE_IDLE {
        return Err("錄製或重現中無法載入".into());
    }
    let path = macro_path(&app, &name)?;
    let text = fs::read_to_string(&path).map_err(|e| format!("讀取失敗: {e}"))?;
    let file: MacroFile = serde_json::from_str(&text)
        .map_err(|e| format!("格式錯誤（舊版巨集檔需重新錄製）: {e}"))?;
    *m.events.lock().unwrap() = file.events;
    m.emit_status();
    log_ok!("已載入: {}", name)
}

#[tauri::command]
pub fn macro_list(app: AppHandle) -> Vec<String>
{
    let Ok(dir) = fs::read_dir(macro_folder(&app)) else { return Vec::new(); };
    let mut names: Vec<String> = dir
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let path = e.path();
            if path.extension().and_then(|s| s.to_str()) != Some("json") { return None; }
            path.file_stem().and_then(|s| s.to_str()).map(String::from)
        })
        .collect();
    names.sort();
    names
}

#[tauri::command]
pub fn macro_delete(app: AppHandle, name: String) -> Result<String, String>
{
    let path = macro_path(&app, &name)?;
    match fs::remove_file(&path) {
        Ok(_) => log_ok!("已刪除: {}", name),
        Err(e) => log_err!("刪除失敗: {}", e),
    }
}
