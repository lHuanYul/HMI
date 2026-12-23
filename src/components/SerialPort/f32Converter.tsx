import { usePersistentState } from "@/hooks/usePersistentState";
import { Binary, Copy } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** 數值轉 f32 big-endian，輸出 "XX XX XX XX"；無法解析時回傳 null */
function toF32BeHex(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (Number.isNaN(value)) return null;
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value, false);
  return Array.from(new Uint8Array(view.buffer))
    .map((b) => b.toString(16).toUpperCase().padStart(2, "0"))
    .join(" ");
}

/** 數值 → f32 (big-endian) 十六進位，方便填入 CAN-FD 指令資料 */
const F32Converter = () => {
  const [input, setInput] = usePersistentState("hmi-can-f32-input", "");
  const hex = toF32BeHex(input);
  // f32 精度有限，顯示實際存成 f32 後的值
  const stored = hex === null ? null : Math.fround(Number(input));

  return (
    <Card className="own-bg-white own-border-black mt-6 gap-3 py-4 max-w-2xl">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-2xl font-bold user-text-theme-gray-800">
          <Binary className="w-6 h-6" />
          數值轉 f32 (BE)
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm own-text-gray-600">數值</span>
          <Input
            className="border-2 own-border-black-gray rounded px-2 text-base"
            placeholder="例如：1500 或 -3.25"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        <div className="flex items-center gap-3">
          <span className="text-sm own-text-gray-600 shrink-0">f32 BE</span>
          <code className="flex-1 font-mono text-lg tracking-wider">
            {hex ?? (input.trim() === "" ? "-- -- -- --" : "數值格式錯誤")}
          </code>
          <ActionButton
            className="h-9 px-2 text-base"
            color="blue"
            disabled={hex === null}
            onClick={() => hex && navigator.clipboard.writeText(hex)}
          >
            <Copy className="w-4 h-4" />
            複製
          </ActionButton>
        </div>
        {stored !== null && stored !== Number(input) && (
          <span className="text-sm own-text-gray-600">實際 f32 值：{stored}</span>
        )}
      </CardContent>
    </Card>
  );
};

export default F32Converter;
