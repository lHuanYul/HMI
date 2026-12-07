use libloading::{Library, Symbol};
use libc::{c_char, c_double, c_int};
use log::{debug, error, info};
use tauri::{AppHandle, Manager};
use std::{error::Error, ffi::{c_void, CStr, CString}, path::Path, ptr};
use crate::{models::directory_mod::{create_file, path_to_string}, GlobalState};

pub const MATLAB_LIBENG_DLL_PATH: &str = "C:/Program Files/MATLAB/R2024b/bin/win64/libeng.dll";
const MATLAB_LIBMX_DLL_PATH: &str = "C:/Program Files/MATLAB/R2024b/bin/win64/libmx.dll";
const CHARTS_FOLDER_PATH: &str = "./generate/chart";

/// Opaque MATLAB engine and array types
#[repr(C)] pub struct Engine { _private: [u8;0], _phantom: std::marker::PhantomData<*mut c_void> }
#[repr(C)] pub struct MxArray { _private: [u8;0], _phantom: std::marker::PhantomData<*mut c_void> }

/// Function pointer types matching libeng.dll and libmx.dll exports
type EngOpenFn       = unsafe extern "C" fn(*const c_char) -> *mut Engine;
type EngCloseFn      = unsafe extern "C" fn(*mut Engine) -> c_int;
type EngSetVisibleFn = unsafe extern "C" fn(*mut Engine, c_int) -> c_int;
type EngEvalStringFn = unsafe extern "C" fn(*mut Engine, *const c_char) -> c_int;
type EngGetVarFn     = unsafe extern "C" fn(*mut Engine, *const c_char) -> *mut MxArray;
type MxGetStringFn   = unsafe extern "C" fn(*mut MxArray, *mut c_char, usize) -> c_int;
type MxGetPrFn       = unsafe extern "C" fn(*mut MxArray) -> *mut c_double;

/// Wrapper around MATLAB Engine with graceful fallback
pub struct MatlabEngine {
    eng_lib: Option<Library>,
    mx_lib: Option<Library>,
    eng_open: Option<EngOpenFn>,
    eng_close: Option<EngCloseFn>,
    eng_set_visible: Option<EngSetVisibleFn>,
    eng_eval_string: Option<EngEvalStringFn>,
    eng_get_var: Option<EngGetVarFn>,
    mx_get_string: Option<MxGetStringFn>,
    mx_get_pr: Option<MxGetPrFn>,
    engine: *mut Engine,
    enabled: bool,
}

impl MatlabEngine {
    /// 建立未連接的引擎；實際連接由 `connect()` 進行（使用者在介面上選擇後才呼叫）
    pub fn new() -> Self {
        MatlabEngine {
            eng_lib: None,
            mx_lib: None,
            eng_open: None,
            eng_close: None,
            eng_set_visible: None,
            eng_eval_string: None,
            eng_get_var: None,
            mx_get_string: None,
            mx_get_pr: None,
            engine: ptr::null_mut(),
            enabled: false,
        }
    }

    /// 本機是否安裝 MATLAB（找得到 libeng.dll）
    pub fn is_available() -> bool {
        Path::new(MATLAB_LIBENG_DLL_PATH).exists()
    }

    pub fn is_connected(&self) -> bool {
        self.enabled
    }

    /// 載入 MATLAB 動態庫並啟動引擎（耗時數秒，請在背景執行緒呼叫）
    pub fn connect(&mut self) -> Result<(), String> {
        if self.enabled {
            return Ok(());
        }
        info!("Trying to load MATLAB engine");
        let mut engine = MatlabEngine {
            eng_lib: None,
            mx_lib: None,
            eng_open: None,
            eng_close: None,
            eng_set_visible: None,
            eng_eval_string: None,
            eng_get_var: None,
            mx_get_string: None,
            mx_get_pr: None,
            engine: ptr::null_mut(),
            enabled: false,
        };
        if !Path::new(MATLAB_LIBENG_DLL_PATH).exists() {
            let msg = format!("找不到 MATLAB Engine 動態庫（{}）", MATLAB_LIBENG_DLL_PATH);
            info!("{}", msg);
            return Err(msg);
        }
        // 載入引擎庫 libeng.dll
        match unsafe { Library::new(MATLAB_LIBENG_DLL_PATH) } {
            Ok(lib) => {
                let (open_fn, close_fn, set_vis_fn, eval_fn, get_var_fn) = unsafe {
                    let eng_open_sym: Symbol<EngOpenFn> = lib.get(b"engOpen\0").expect("找不到 engOpen");
                    let eng_close_sym: Symbol<EngCloseFn> = lib.get(b"engClose\0").expect("找不到 engClose");
                    let eng_set_visible_sym: Symbol<EngSetVisibleFn> = lib.get(b"engSetVisible\0").expect("找不到 engSetVisible");
                    let eng_eval_string_sym: Symbol<EngEvalStringFn> = lib.get(b"engEvalString\0").expect("找不到 engEvalString");
                    let eng_get_var_sym: Symbol<EngGetVarFn> = lib.get(b"engGetVariable\0").expect("找不到 engGetVariable");
                    (*eng_open_sym, *eng_close_sym, *eng_set_visible_sym, *eng_eval_string_sym, *eng_get_var_sym)
                };
                engine.eng_lib = Some(lib);
                engine.eng_open = Some(open_fn);
                engine.eng_close = Some(close_fn);
                engine.eng_set_visible = Some(set_vis_fn);
                engine.eng_eval_string = Some(eval_fn);
                engine.eng_get_var = Some(get_var_fn);
            }
            Err(e) => {
                let msg = format!("載入 libeng.dll 失敗：{}", e);
                error!("{}", msg);
                return Err(msg);
            }
        }
        if !Path::new(MATLAB_LIBMX_DLL_PATH).exists() {
            let msg = format!("找不到 MATLAB MEX 動態庫（{}）", MATLAB_LIBMX_DLL_PATH);
            info!("{}", msg);
            return Err(msg);
        }
        // 載入資料庫 libmx.dll
        match unsafe { Library::new(MATLAB_LIBMX_DLL_PATH) } {
            Ok(lib) => {
                let (get_str_fn, get_pr_fn) = unsafe {
                    let mx_get_string_sym: Symbol<MxGetStringFn> = lib.get(b"mxGetString\0").expect("找不到 mxGetString");
                    let mx_get_pr_sym: Symbol<MxGetPrFn> = lib.get(b"mxGetPr\0").expect("找不到 mxGetPr");
                    (*mx_get_string_sym, *mx_get_pr_sym)
                };
                engine.mx_lib = Some(lib);
                engine.mx_get_string = Some(get_str_fn);
                engine.mx_get_pr = Some(get_pr_fn);
            }
            Err(e) => {
                let msg = format!("載入 libmx.dll 失敗：{}", e);
                error!("{}", msg);
                return Err(msg);
            }
        }
        // 初始化引擎
        if let Some(open_fn) = engine.eng_open {
            let eng = unsafe { open_fn(ptr::null()) };
            if eng.is_null() {
                let msg = "engOpen 回傳 null，MATLAB 啟動失敗".to_string();
                error!("{}", msg);
                return Err(msg);
            } else {
                engine.engine = eng;
                engine.enabled = true;
                if let Some(set_vis_fn) = engine.eng_set_visible {
                    unsafe { set_vis_fn(eng, 0); }
                }
                info!("成功啟動 MATLAB 引擎");
            }
        }
        *self = engine;
        Ok(())
    }

    /// 關閉 MATLAB 引擎
    pub fn disconnect(&mut self) {
        if self.enabled {
            if let Some(close_fn) = self.eng_close {
                unsafe { close_fn(self.engine); }
            }
            info!("MATLAB 引擎已關閉");
        }
        *self = MatlabEngine::new();
    }

    /// 在引擎不可用時跳過執行
    pub fn eval(&self, cmd: &str) -> Result<(), String> {
        if !self.enabled {
            debug!("MATLAB disabled: skip eval `{}`", cmd);
            return Ok(());
        }
        let c_cmd = CString::new(cmd).unwrap();
        let status = unsafe { (self.eng_eval_string.unwrap())(self.engine, c_cmd.as_ptr()) };
        if status != 0 {
            let msg = format!("MATLAB eval 失敗，status = {}", status);
            error!("{}", msg);
            return Err(msg);
        }
        Ok(())
    }

    /// 取得 double 變數值
    pub fn get_var_f64(&self, name: &str) -> Result<f64, String> {
        if !self.enabled {
            debug!("MATLAB disabled: skip get_var_f64 `{}`", name);
            return Err("MATLAB 未啟動".into());
        }
        let c_name = CString::new(name).unwrap();
        let arr = unsafe { (self.eng_get_var.unwrap())(self.engine, c_name.as_ptr()) };
        if arr.is_null() {
            let err = format!("找不到變數 `{}`", name);
            error!("{}", err);
            return Err(err);
        }
        let pr = unsafe { (self.mx_get_pr.unwrap())(arr) };
        if pr.is_null() {
            let err = "mxGetPr 回傳 null".to_string();
            error!("{}", err);
            return Err(err);
        }
        let value = unsafe { *pr };
        info!("取得 {} = {}", name, value);
        Ok(value)
    }

    /// 取得字串型變數
    pub fn get_var_string(&self, name: &str) -> Result<String, String> {
        if !self.enabled {
            debug!("MATLAB disabled: skip get_var_string `{}`", name);
            return Err("MATLAB 未啟動".into());
        }
        let c_name = CString::new(name).unwrap();
        let arr = unsafe { (self.eng_get_var.unwrap())(self.engine, c_name.as_ptr()) };
        if arr.is_null() {
            let err = format!("找不到變數 `{}`", name);
            error!("{}", err);
            return Err(err);
        }
        let mut buf = vec![0 as c_char; 1024];
        let status = unsafe { (self.mx_get_string.unwrap())(arr, buf.as_mut_ptr(), buf.len()) };
        if status != 0 {
            let msg = format!("MATLAB mxGetString 失敗，status = {}", status);
            error!("{}", msg);
            return Err(msg);
        }
        let s = unsafe { CStr::from_ptr(buf.as_ptr()) }.to_string_lossy().into_owned();
        Ok(s)
    }
}

unsafe impl Send for MatlabEngine {}
unsafe impl Sync for MatlabEngine {}

pub fn run_engine_plot(
    engine: &mut MatlabEngine,
    a: f64,
    b: f64,
) -> Result<String, Box<dyn Error>> {
    //let file_name = format!("chart_{}.png", chrono::Local::now().format("%Y%m%d%H%M%S"));
    let file_path = create_file(CHARTS_FOLDER_PATH, &format!("matlab.png")).map_err(|e| {
        error!("{}", e);
    }).unwrap();
    let file_path_str= path_to_string(file_path)?;

    info!("在 MATLAB 裡處理參數 a={}, b={}", a, b);
    // 先做簡單運算
    engine.eval(&format!("sum = {} + {};", a, b))?;
    engine.eval(&format!("sub = {} - {};", a, b))?;

    // 產生示例資料
    engine.eval("x = 0:0.1:2*pi;")?;
    engine.eval("y = sin(x) + randn(size(x))*0.1;")?;

    // 不顯示視窗
    engine.eval("fig = figure('Visible','off');")?;
    // 畫折線
    engine.eval("plot(x, y, '-o', 'LineWidth', 1.5);")?;
    engine.eval("xlabel('x'); ylabel('sin(x) + noise'); title('MATLAB + Rust Engine Plot');")?;
    // 存成 PNG
    engine.eval(&format!("print(fig, '{}', '-dpng', '-r150');", file_path_str))?;

    // 關閉 figure
    engine.eval("close(fig);")?;

    info!("已生成圖檔：{}", file_path_str);
    Ok(file_path_str)
}

pub fn get_engine_cwd(engine: &mut MatlabEngine,) -> Result<String, String> {
    engine.eval("cwd = pwd;")?;
    
    let path = engine.get_var_string("cwd")?;
    let _path = path.replace('\\', "/");

    info!("MATLAB Engine working directory: {}", _path);
    Ok(path)
}

// ============================================================================
// Tauri commands
// ============================================================================

/// 本機是否安裝 MATLAB
#[tauri::command]
pub fn matlab_available() -> bool {
    MatlabEngine::is_available()
}

#[tauri::command]
pub fn matlab_check_open(app: AppHandle) -> bool {
    let global_state = app.state::<GlobalState>();
    let connected = global_state.matlab_engine.lock()
        .map(|eng| eng.is_connected())
        .unwrap_or(false);
    connected
}

/// 連接 MATLAB（啟動引擎需數秒，在背景執行緒進行以免卡住介面）
#[tauri::command]
pub async fn matlab_connect(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let global_state = app.state::<GlobalState>();
        let mut eng = global_state.matlab_engine.lock().map_err(|e| e.to_string())?;
        eng.connect()?;
        Ok("MATLAB 已連接".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn matlab_disconnect(app: AppHandle) -> Result<String, String> {
    let global_state = app.state::<GlobalState>();
    let mut eng = global_state.matlab_engine.lock().map_err(|e| e.to_string())?;
    eng.disconnect();
    Ok("MATLAB 已中斷".to_string())
}
