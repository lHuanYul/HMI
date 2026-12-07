import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";

interface IpInputProps {
  /** 四段數字字串，例如 ["192", "168", "0", "20"] */
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * IPv4 輸入框：框.框.框.框
 * - 每格只能輸入 0~255 的數字
 * - 輸入滿 3 位數或按「.」自動跳下一格
 * - 空格按 Backspace 回到上一格，左右鍵可在格子間移動
 * - 貼上完整 IP（例如 192.168.0.20）會自動拆到四格
 */
const IpInput = ({ value, onChange, disabled = false, className = "" }: IpInputProps) => {
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const focus = (index: number) => {
    const el = refs.current[index];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const update = (index: number, raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 3);
    if (digits !== "" && Number(digits) > 255) return;
    const next = [...value];
    next[index] = digits;
    onChange(next);
    if (digits.length === 3 && index < 3) focus(index + 1);
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    if ((e.key === "." || e.key === "Decimal") && index < 3) {
      e.preventDefault();
      if (value[index] !== "") focus(index + 1);
    } else if (e.key === "Backspace" && value[index] === "" && index > 0) {
      e.preventDefault();
      focus(index - 1);
    } else if (e.key === "ArrowLeft" && input.selectionStart === 0 && index > 0) {
      e.preventDefault();
      focus(index - 1);
    } else if (e.key === "ArrowRight" && input.selectionStart === input.value.length && index < 3) {
      e.preventDefault();
      focus(index + 1);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const parts = e.clipboardData.getData("text").trim().split(".");
    if (parts.length !== 4) return; // 不是完整 IP，照一般輸入處理
    const valid = parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
    if (!valid) return;
    e.preventDefault();
    onChange(parts);
    focus(3);
  };

  // 基礎樣式（與 InputN 一致）
  const boxStyle = [
    "w-12 h-9 border-2 own-border-black-gray rounded px-1 text-center text-base",
    "disabled:opacity-50 disabled:cursor-not-allowed",
    "disabled:border-gray-400 disabled:text-gray-400",
  ].join(" ");

  return (
    <div className={`inline-flex items-center gap-1 ${className}`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <input
            ref={(el) => { refs.current[i] = el; }}
            className={boxStyle}
            inputMode="numeric"
            maxLength={3}
            value={value[i] ?? ""}
            onChange={(e) => update(i, e.target.value)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            onPaste={handlePaste}
            onFocus={(e) => e.target.select()}
            disabled={disabled}
            aria-label={`IP 第 ${i + 1} 段`}
          />
          {i < 3 && <span className="text-lg font-bold">.</span>}
        </span>
      ))}
    </div>
  );
};

export { IpInput };
