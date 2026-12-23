import { invoke } from "@tauri-apps/api/core";
import { Cable, CircuitBoard, RotateCcw, Unplug, type LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionButton } from "@/components/ui/button";
import {
  setConnectionStatus, useConnectionStatuses, type ConnectionStatus,
} from "@/hooks/useConnectionStatus";
import { appendCanLog, useLastCanLog } from "@/hooks/useCanLog";
import { getCanDeviceConfig, useCanDeviceConfig, formatBaud } from "@/hooks/useCanDeviceConfig";

// 狀態標籤：顏色與導覽列圓點一致
const STATUS_BADGE: Record<ConnectionStatus, { text: string; color: string; icon: LucideIcon }> = {
  connected:    { text: "已連線",   color: "bg-green-500",  icon: Cable },
  disconnected: { text: "未連線",   color: "bg-yellow-500", icon: Unplug },
  lost:         { text: "連線中斷", color: "bg-red-500",    icon: Unplug },
};

/**
 * USB-CAN-FD 裝置的連接（Conn）/ 中斷（Disc）
 * 放在「CAN」頁上方；裝置設定與送出指令在同頁下方
 */
const FdCANConnect = () =>
{
  const status = useConnectionStatuses().serial;
  // lost（意外中斷）時裝置仍視為開啟，讓使用者可以按 Disc 關閉
  const isOpen = status !== "disconnected";
  const lastLog = useLastCanLog();
  const config = useCanDeviceConfig();
  const badge = STATUS_BADGE[status];
  const BadgeIcon = badge.icon;

  const openDevice = async () => {
    try
    {
      const result = await invoke<string>("wsfdcan_open", { config: getCanDeviceConfig() });
      appendCanLog(`[Sys] ${result}`);
      setConnectionStatus("serial", "connected");
    }
    catch (error)
    {
      appendCanLog(`[Sys] ${error}`);
    }
  };

  const closeDevice = async () => {
    try
    {
      const result = await invoke<string>("wsfdcan_close");
      appendCanLog(`[Sys] ${result}`);
      setConnectionStatus("serial", "disconnected");
    }
    catch (error)
    {
      appendCanLog(`[Sys] ${error}`);
    }
  };

  // 強制重置：狀態卡住時（例如 Disc 失敗、燈號與實際不符）回到未連線
  const resetConnection = async () => {
    try
    {
      const result = await invoke<string>("wsfdcan_reset");
      appendCanLog(`[Sys] ${result}`);
    }
    catch (error)
    {
      appendCanLog(`[Sys] ${error}`);
    }
    finally
    {
      setConnectionStatus("serial", "disconnected");
    }
  };

  return (
    <Card className="own-bg-white own-border-black mb-4 gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center justify-between text-2xl font-bold user-text-theme-gray-800">
          <span className="flex items-center gap-2">
            <CircuitBoard className="w-6 h-6" /> 連線
          </span>
          <Badge className={`${badge.color} text-white px-3 py-1`}>
            <BadgeIcon className="w-4 h-4 mr-1" />
            {badge.text}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 px-4">
        <div className="flex items-center gap-2 text-lg">
          {isOpen ? (
            <ActionButton className="w-20 h-9" color="red" onClick={closeDevice}>Disc</ActionButton>
          ) : (
            <ActionButton className="w-20 h-9" color="green" onClick={openDevice}>Conn</ActionButton>
          )}
          <ActionButton
            className="h-9 px-2" color="gray" onClick={resetConnection}
            title="強制關閉裝置並清空緩衝，連線狀態回到未連線"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </ActionButton>
          {/* 目前的裝置設定，修改在下方「裝置設定」 */}
          <span className="text-sm own-text-gray-600">
            #{config.deviceIndex} · CAN{config.channel} · {formatBaud(config.abitBaud)} / {formatBaud(config.dbitBaud)}
            {config.mode === "listenOnly" && " · 只聽"}
          </span>
        </div>
        {/* 最近一筆訊息，完整紀錄在下方收發紀錄 */}
        <span className="text-sm own-text-gray-600 truncate">{lastLog || "尚無紀錄"}</span>
      </CardContent>
    </Card>
  );
}

export default FdCANConnect;
