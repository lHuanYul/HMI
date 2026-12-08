import { Settings } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionButton } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useConnectionStatuses } from "@/hooks/useConnectionStatus";
import {
  useCanDeviceConfig, setCanDeviceConfig, resetCanDeviceConfig, formatBaud,
  DEVICE_TYPE_OPTIONS, DEVICE_INDEX_OPTIONS, CHANNEL_OPTIONS,
  ABIT_BAUD_OPTIONS, DBIT_BAUD_OPTIONS, MODE_OPTIONS, type CanDeviceConfig,
} from "@/hooks/useCanDeviceConfig";

interface FieldProps {
  label: string;
  field: keyof CanDeviceConfig;
  options: { value: number | string; label: string }[];
  disabled: boolean;
}

/** 一個設定欄位：標籤 + 下拉選單 */
const ConfigField = ({ label, field, options, disabled }: FieldProps) => {
  const config = useCanDeviceConfig();
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm own-text-gray-600">{label}</span>
      <Select
        value={String(config[field])}
        onValueChange={(val) => {
          // 選單的值是字串，換回選項原本的型別（數字或字串）
          const opt = options.find((o) => String(o.value) === val);
          if (opt) setCanDeviceConfig({ [field]: opt.value });
        }}
        disabled={disabled}
      >
        <SelectTrigger className="w-full border-2 own-border-black-gray rounded px-2 text-base">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={String(opt.value)}>{opt.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
};

const baudOptions = (list: number[]) => list.map((v) => ({ value: v, label: `${formatBaud(v)}bps` }));

/**
 * USB-CAN-FD 裝置設定（型號、編號、通道、波特率）
 * 設定在按 Conn 時套用，連線中不可修改
 */
const FdCANDeviceConfig = () => {
  const isOpen = useConnectionStatuses().serial !== "disconnected";

  return (
    <Card className="own-bg-white own-border-black mb-4 gap-3 py-4 max-w-2xl">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center justify-between text-2xl font-bold user-text-theme-gray-800">
          <span className="flex items-center gap-2">
            <Settings className="w-6 h-6" />
            裝置設定
          </span>
          <ActionButton className="w-20 h-9 text-base" color="gray" onClick={resetCanDeviceConfig} disabled={isOpen}>
            Default
          </ActionButton>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-4">
        <div className="grid grid-cols-3 gap-3">
          <ConfigField
            label="裝置型號" field="deviceType" disabled={isOpen}
            options={DEVICE_TYPE_OPTIONS}
          />
          <ConfigField
            label="裝置編號" field="deviceIndex" disabled={isOpen}
            options={DEVICE_INDEX_OPTIONS.map((v) => ({ value: v, label: `#${v}` }))}
          />
          <ConfigField
            label="通道" field="channel" disabled={isOpen}
            options={CHANNEL_OPTIONS.map((v) => ({ value: v, label: `CAN${v}` }))}
          />
          <ConfigField
            label="仲裁段波特率" field="abitBaud" disabled={isOpen}
            options={baudOptions(ABIT_BAUD_OPTIONS)}
          />
          <ConfigField
            label="資料段波特率" field="dbitBaud" disabled={isOpen}
            options={baudOptions(DBIT_BAUD_OPTIONS)}
          />
          <ConfigField
            label="工作模式" field="mode" disabled={isOpen}
            options={MODE_OPTIONS}
          />
        </div>
        <span className="text-sm own-text-gray-600">
          {isOpen ? "連線中無法修改，請先按上方的 Disc" : "設定會在按 Conn 時套用"}
        </span>
      </CardContent>
    </Card>
  );
};

export default FdCANDeviceConfig;
