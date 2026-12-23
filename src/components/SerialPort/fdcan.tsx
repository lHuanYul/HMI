import { usePersistentState } from "@/hooks/usePersistentState";
import { invoke } from "@tauri-apps/api/core";
import { ActionButton } from "@/components/ui/button";
import { useConnectionStatuses } from "@/hooks/useConnectionStatus";
import { appendCanLog, clearCanLog } from "@/hooks/useCanLog";
import { useCanDeviceConfig } from "@/hooks/useCanDeviceConfig";
import { InputN } from "@/components/ui/input";
import { HexBytesInput } from "@/components/ui/hex-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const COMMAND_OPTIONS = [
  { id:"140", value: "FF 00" },
  { id:"140", value: "FF 01" },
  { id:"140", value: "02 00 41 F0 00 00" },
  { id:"140", value: "02 00 42 8C 00 00" },
];

/** datas 輸入框的格數（位元組數） */
const DATA_BYTES = 8;
/** 輸入列數 */
const ROW_COUNT = 4;
/** 下拉選單中「自訂」項目的值（Radix Select 的值不能是空字串） */
const CUSTOM_VALUE = "__custom__";

interface CanRow {
  id: string;
  bytes: string[];
}

/** "02 00 41" → ["02", "00", "41", "", "", "", "", ""] */
const toBytes = (text: string) => {
  const parts = text.trim().split(/\s+/).filter(Boolean).slice(0, DATA_BYTES);
  return [...parts, ...Array(DATA_BYTES - parts.length).fill("")];
};
/** 只取有填的格子，單一字元補 0（F → 0F），以空白連接 */
const fromBytes = (bytes: string[]) =>
  bytes.filter((b) => b !== "").map((b) => b.padStart(2, "0")).join(" ");

const defaultRows = (): CanRow[] => [
  { id: COMMAND_OPTIONS[0].id, bytes: toBytes(COMMAND_OPTIONS[0].value) },
  ...Array.from({ length: ROW_COUNT - 1 }, () => ({ id: "", bytes: toBytes("") })),
];

/** 檢查 localStorage 讀回的列資料格式（舊版或損毀的資料改用預設值） */
const isCanRows = (v: unknown): v is CanRow[] =>
  Array.isArray(v) &&
  v.length === ROW_COUNT &&
  v.every(
    (r) =>
      typeof r?.id === "string" &&
      Array.isArray(r.bytes) &&
      r.bytes.length === DATA_BYTES &&
      r.bytes.every((b: unknown) => typeof b === "string"),
  );

/**
 * CAN 頁：送出指令、收發紀錄、RST、CSV
 * 裝置的 Conn / Disc 在同頁上方（fdcanConnect.tsx）
 */
const FdCANConsole = () =>
{
  // 裝置未開啟時不可送出
  const isOpen = useConnectionStatuses().serial !== "disconnected";
  // 只聽模式不能發送（連線中設定鎖住，所以目前設定就是裝置正在用的模式）
  const listenOnly = useCanDeviceConfig().mode === "listenOnly";
  const canSend = isOpen && !listenOnly;
  // 自發自收：送出的幀自己也會收到，出現在收發紀錄的 [RX]
  const [selfReceive, setSelfReceive] = usePersistentState("hmi-can-self-receive", false);
  // 輸入列：每列一組 ID + Datas（每格一個位元組，格子可以留空）
  // 第一列預設帶入第一個常用指令，其餘空白
  // 存在 localStorage：切到其他頁再回來、或重開程式，輸入的指令都保留
  const [rows, setRows] = usePersistentState<CanRow[]>("hmi-can-rows", defaultRows, isCanRows);
  // 目前選取的列（最後點過的列），下方的指令選擇會套用到這一列
  const [storedActive, setActiveRow] = usePersistentState("hmi-can-active-row", 0);
  const activeRow = Number.isInteger(storedActive) && storedActive >= 0 && storedActive < ROW_COUNT ? storedActive : 0;
  const activeMsg = fromBytes(rows[activeRow].bytes);
  const matchedOption = COMMAND_OPTIONS.find(
    (opt) => opt.value === activeMsg && opt.id === rows[activeRow].id
  );

  const updateRow = (index: number, patch: Partial<CanRow>) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  /** 這一列是否可以送出（id 與 datas 都有填） */
  const canSendRow = (row: CanRow) => row.id.trim() !== "" && fromBytes(row.bytes) !== "";

  const resetData = async () => {
    const result = await invoke<string>("wsfdcan_reset_data");
    appendCanLog(`[Sys] ${result}`);
  }

  const exportCSV = async () => {
    const result = await invoke<string>("wscan_export");
    appendCanLog(`[Sys] ${result}`);
  };

  const sendRow = async (row: CanRow) => {
    const data = fromBytes(row.bytes);
    // 紀錄中的 ID 與 [RX] 一致：大寫、補 0 到 4 位
    const logId = row.id.trim().toUpperCase().padStart(4, "0");
    try {
      // 呼叫 Rust 後端指令
      const result = await invoke<string>("wsfdcan_send", { id: row.id, data, selfReceive });
      // 將成功訊息顯示在畫面上
      appendCanLog(`[TX] ID: ${logId} | Data: ${data} | ${result}`);
    } catch(err) {
      // 若後端回傳 Err，捕捉並顯示錯誤訊息
      appendCanLog(`[TX] ID: ${logId} | Err: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  /** 依序送出所有有填的列 */
  const sendAll = async () => {
    for (const row of rows.filter(canSendRow)) {
      await sendRow(row);
    }
  };

  return (
    <div className="flex flex-col space-y-2 py-2 text-xl own-text-black items-start">
      <div className="flex items-center space-x-2">
        <ActionButton className="w-15 text-lg h-9" color="blue" onClick={resetData}> RST </ActionButton>
        <ActionButton className="w-15 text-lg h-9" color="blue" onClick={exportCSV}> CSV </ActionButton>
        <ActionButton className="w-28 text-lg h-9" color="gray" onClick={clearCanLog}> Clear Logs </ActionButton>
        <label className="flex items-center gap-1 text-base cursor-pointer select-none">
          <input
            type="checkbox"
            className="w-4 h-4 accent-blue-500"
            checked={selfReceive}
            onChange={(e) => setSelfReceive(e.target.checked)}
            disabled={listenOnly}
          />
          自發自收
        </label>
        {!isOpen && <span className="text-sm own-text-gray-600">裝置未開啟，請先按上方的 Conn</span>}
        {isOpen && listenOnly && <span className="text-sm own-text-gray-600">只聽模式，無法發送</span>}
      </div>

      {/* 輸入列表格：# + ID + Datas + Send（各列獨立送出） */}
      <table className="border-separate border-spacing-x-4 border-spacing-y-2 -ml-4 text-lg">
        <thead>
          <tr className="text-left">
            <th className="font-semibold">#</th>
            <th className="font-semibold">ID</th>
            <th className="font-semibold">Datas</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={index}
              // 點到這一列的任何輸入框就設為選取列
              onFocusCapture={() => setActiveRow(index)}
            >
              {/* 選取列以藍色左邊線標示 */}
              <td
                className={`pl-2 border-l-4 text-base own-text-gray-600 ${
                  activeRow === index ? "border-blue-500" : "border-transparent"
                }`}
              >
                {index + 1}
              </td>
              <td>
                <InputN
                  className="w-14 h-9"
                  value={row.id}
                  onChange={(e) => updateRow(index, { id: e.target.value })}
                />
              </td>
              <td>
                <HexBytesInput value={row.bytes} onChange={(bytes) => updateRow(index, { bytes })} />
              </td>
              <td>
                <ActionButton
                  className="w-24 text-lg h-9"
                  onClick={() => sendRow(row)}
                  disabled={!canSend || !canSendRow(row)}
                >
                  Send
                </ActionButton>
              </td>
            </tr>
          ))}
        </tbody>
        {/* 指令選擇：套用到選取列（藍色標示）；Send All 與各列 Send 對齊，依序送出所有有填的列 */}
        <tfoot>
          <tr>
            <td className="pl-2 border-l-4 border-transparent"></td>
            <td colSpan={2}>
              <div className="flex items-center gap-2">
                <span># {activeRow + 1}：</span>
                <Select
                  value={matchedOption ? matchedOption.value : CUSTOM_VALUE}
                  onValueChange={(val) => {
                    if (val === CUSTOM_VALUE) return;
                    const matchedCmd = COMMAND_OPTIONS.find(opt => opt.value === val);
                    // 把指令拆進各格，並自動帶入 ID
                    updateRow(activeRow, {
                      bytes: toBytes(val),
                      ...(matchedCmd ? { id: matchedCmd.id } : {}),
                    });
                  }}
                >
                  {/* 觸發按鈕 */}
                  <SelectTrigger className="w-70 border-2 own-border-black-gray rounded px-1 text-base">
                    <SelectValue placeholder="請選擇" />
                  </SelectTrigger>

                  {/* 展開內容 */}
                  <SelectContent>
                    {/* 顯示自訂 */}
                    {!matchedOption && (
                      <SelectItem value={CUSTOM_VALUE}>-- Customize --</SelectItem>
                    )}
                    {/* 渲染指令 */}
                    {COMMAND_OPTIONS.map((opt, index) => (
                      <SelectItem key={index} value={opt.value}>
                        [{opt.id}] {opt.value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </td>
            <td>
              <ActionButton
                className="w-24 text-lg h-9"
                color="blue"
                onClick={sendAll}
                disabled={!canSend || !rows.some(canSendRow)}
              >
                Send All
              </ActionButton>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default FdCANConsole;
