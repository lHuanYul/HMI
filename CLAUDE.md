# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 專案概要

Tauri 2 + React 19 + TypeScript + Vite 的 Windows 桌面 HMI，用來透過 CAN / CAN FD / Wi-Fi 監控與控制車輛（馬達、電池、RFID 等）。程式註解與 UI 文字以繁體中文為主。

## 指令

繁體中文回復
只用 **pnpm**（`tauri.conf.json` 的 `beforeDevCommand` / `beforeBuildCommand` 寫死 `pnpm run dev` / `pnpm run build`），不要用 npm。

| 指令 | 用途 |
|---|---|
| `pnpm install` | 安裝前端套件 |
| `pnpm tauri dev` | 開發模式：啟動 Vite（`localhost:5173`）並開啟 Tauri 視窗 |
| `pnpm dev` | 只跑前端（瀏覽器中無法 `invoke` Rust 指令） |
| `pnpm build` | `tsc -b` 型別檢查 + 建置到 `dist/` |
| `pnpm lint` | ESLint |
| `pnpm tauri build` | 打包，輸出在 `src-tauri/target/release/bundle/` |
| `cargo check` / `cargo build`（在 `src-tauri/` 內） | 只檢查／編譯 Rust 後端 |

目前前後端都沒有測試。

**只支援 Windows x64**：`build.rs` 會靜態連結 `src-tauri/src/connection/wsfdcan/c/lib/ControlCANFDx64.lib`，並把 `ControlCANFDx64.dll` 複製到 `target/<profile>/ControlCANFD.dll`。資料夾搬移或改名後，若出現 `failed to read plugin permissions ... 系統找不到指定的路徑`，在 `src-tauri/` 執行 `cargo clean`（target 快取記錄了舊的絕對路徑）。

## 架構

### Rust 後端（`src-tauri/src/`）

- `main.rs` 只呼叫 `hmi_lib::run()`；真正的入口在 `lib.rs`。
- `lib.rs` 定義 `GlobalState`（透過 `.manage()` 註冊），所有長駐狀態都放在這裡：`wscan_manager`、`wsfdcan_manager`、`vehicle_data`（`VehicleDatas`，6000 筆環形資料）、`matlab_engine`、`wifi_manager` 與 TCP/UDP 收發緩衝。I/O 用的狀態包 `tokio::sync::Mutex`；`root_path` 和 `matlab_engine` 包 `std::sync::Mutex`。
- **新增 Tauri command 時**，要在 `lib.rs` 的 `generate_handler![...]` 註冊，前端用 `invoke("<snake_case 名稱>", { camelCase 參數 })` 呼叫。
- 模組佈局：資料夾模組用 `main.rs` 而非 `mod.rs`，並在父層 `mod.rs` 以 `#[path = "xxx/main.rs"]` 引入（例如 `connection/wsfdcan/main.rs`；頂層的 `data/main.rs` 則在 `lib.rs` 以 `#[path]` 引入）。新增資料夾模組時照這個慣例。
- 頂層模組：`app/`（工作目錄 `directory`、`logger`、系統匣 `tray`、`clock_window`）、`connection/`（車輛通訊）、`data/`（車輛資料 `motor` / `vehicle`）、`tools/`（`input_macro`、`matlab`、`mill` 暖氣 HTTP 代理）。
- `connection/`：
  - `wscan/`：USB 轉 CAN 序列埠，固定 20 bytes 封包（`0xAA 0x55` 開頭，最後一 byte 是 checksum）。
  - `wsfdcan/`：ZLG ControlCANFD 裝置；`ffi.rs` 是 C 介面，`zcan.rs` 是封裝。
  - `wifi.rs`：TCP/UDP，tokio 背景任務透過 `watch` channel 關閉。
  - `mod.rs`：`emit_connection_status()` 發送 `connection-status` 事件，前端導覽列的連線燈號依此變色（connected / disconnected / lost）。
- CAN 收發用 `std::thread` 背景執行緒，收到的 frame 解碼後寫入 `vehicle_data`（`blocking_lock`），再用 `app.emit("wscan-response" | "wsfdcan-response", ...)` 推給前端。
- `tools/matlab.rs` 在執行期用 `libloading` 動態載入 MATLAB R2024b Engine（路徑寫死在 `C:/Program Files/MATLAB/R2024b/...`）；找不到時優雅停用。
- `app/logger.rs`：`fern` logger，並提供 `log_ok!` / `log_err!` 巨集。等級由 `lib.rs` 的 `DEFAULT_LOG_LEVEL` 控制（要看逐筆 CAN 封包時改成 `Trace`）。
- 執行期產生的檔案寫在工作目錄下的 `generate/`、`__data_gen/`（已被 git 與 Vite watch 忽略）。

### React 前端（`src/`）

- `@/` 別名指向 `src/`。UI 元件是 shadcn 風格（`components/ui/`、`components.json`）+ Tailwind v4 + Radix；圖表用 ECharts。
- 路由在 `App.tsx`；每個頁面檔匯出一個 `XxxRouteConfig`（`key`、`label`、`icon`、選用的 `indicators`），`pages/index.ts` 的 `navRoutes` 用它產生導覽列。新增頁面要同時加 route config、`navRoutes` 和 `App.tsx` 的 `<Route>`。
- 前端與車輛之間有**三條獨立路徑**：
  1. **Tauri 後端**：`invoke` 加 `listen`（`wsfdcan-response`、`wscan-response`、`connection-status`），例如 `hooks/useCanLog.ts`、`hooks/useConnectionStatus.ts`。
  2. **WebSocket**：直接連車上的裝置。網址由「連接」頁設定（`config/websocket.ts` 的 `buildUrl` → `wss://<ip>/ws`），`App.tsx` 建立 control / data / robot 三個 `useWebSocket` 並傳入頁面。
  3. **Web Serial API**：`hooks/useWebWSCan.ts` 在瀏覽器端用 JS 實作與 Rust `wscan` 相同的 20-byte 封包編解碼，狀態放在 `App.tsx` 的 `CANPortConfig`。
  
  修改封包格式時，Rust `wscan/frame.rs` 和 `useWebWSCan.ts` 兩邊要同步。
- 全域狀態沒有用 Redux 等函式庫：在 `App.tsx` 用 hooks（`useDataReceive`、`useDataStatistics`）建立後以 props 往下傳；`useConnectionStatus` 是模組層級的 store。
- 格式依 `.prettierrc.json`：單引號、100 字寬、2 空白縮排、trailing comma。
