# HMI

Repo：<https://github.com/lHuanYul/HMI>

Tauri 2 + React + TypeScript + Vite 桌面應用程式。

- 前端：`src/`（React 19、Tailwind CSS、ECharts）
- 後端：`src-tauri/`（Rust，Serial Port / CAN FD 通訊）
- CAN FD 驅動：`src-tauri/src/connection/wsfdcan/c/`（`ControlCANFDx64.dll` / `.lib`，僅支援 Windows x64）

## 從頭開始安裝

### 1. 安裝系統工具（只需一次）

| 工具 | 說明 |
|---|---|
| [Git](https://git-scm.com/) | 取得原始碼 |
| [Node.js](https://nodejs.org/) | 建議 LTS（v22 以上） |
| [pnpm](https://pnpm.io/) | 裝好 Node.js 後執行 `npm install -g pnpm` |
| [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) | 安裝時勾選「使用 C++ 的桌面開發」（Rust MSVC 連結器需要） |
| [Rust](https://rustup.rs/) | 執行 rustup 安裝程式，使用預設的 `stable-x86_64-pc-windows-msvc` |
| WebView2 Runtime | Windows 10/11 通常已內建，若沒有請到 [Microsoft 官網](https://developer.microsoft.com/microsoft-edge/webview2/) 下載 |

詳細需求可參考 [Tauri 官方前置需求](https://v2.tauri.app/start/prerequisites/)。

安裝完成後，開新的終端機確認版本：

```bash
node -v
pnpm -v
rustc -V
cargo -V
```

### 2. 取得原始碼

```bash
git clone https://github.com/lHuanYul/HMI.git
cd HMI
```

### 3. 安裝前端套件

```bash
pnpm install
```

> 本專案使用 pnpm（`tauri.conf.json` 會呼叫 `pnpm run dev` / `pnpm run build`），請不要混用 npm。
>
> Rust 套件不需手動安裝，第一次執行 `pnpm tauri dev` 時 Cargo 會自動下載並編譯（第一次會比較久）。

### 4. 啟動程式（開發模式）

```bash
pnpm tauri dev
```

這個指令會自動啟動 Vite（`http://localhost:5173`）並開啟 Tauri 視窗，修改前端程式碼會即時更新，修改 Rust 程式碼則會自動重新編譯。

## 其他指令

| 指令 | 用途 |
|---|---|
| `pnpm dev` | 只啟動前端，用瀏覽器開 `http://localhost:5173`（無法呼叫 Rust 後端功能） |
| `pnpm build` | 型別檢查並建置前端到 `dist/` |
| `pnpm lint` | 執行 ESLint |
| `pnpm tauri build` | 打包成安裝檔，輸出在 `src-tauri/target/release/bundle/` |
