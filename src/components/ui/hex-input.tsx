import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";

interface HexBytesInputProps {
  /** 每格一個位元組的 16 進位字串（0~2 個字元，可為空），長度即格數 */
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * 16 進位位元組輸入框：框 框 框 …
 * - 每格最多 2 個 16 進位字元（0-9、A-F），自動轉大寫，格子可以留空
 * - 輸入滿 2 個字元或按空白鍵自動跳下一格
 * - 空格按 Backspace 回到上一格，左右鍵可在格子間移動
 * - 貼上以空白分隔的資料（例如 02 00 41 F0）會從目前格子開始依序填入
 */
const HexBytesInput = ({ value, onChange, disabled = false, className = "" }: HexBytesInputProps) => {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const count = value.length;

  const focus = (index: number) => {
    const el = refs.current[index];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const update = (index: number, raw: string) => {
    const hex = raw.replace(/[^0-9a-fA-F]/g, "").toUpperCase().slice(0, 2);
    const next = [...value];
    next[index] = hex;
    onChange(next);
    if (hex.length === 2 && index < count - 1) focus(index + 1);
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    if (e.key === " ") {
      e.preventDefault();
      if (index < count - 1) focus(index + 1);
    } else if (e.key === "Backspace" && value[index] === "" && index > 0) {
      e.preventDefault();
      focus(index - 1);
    } else if (e.key === "ArrowLeft" && input.selectionStart === 0 && index > 0) {
      e.preventDefault();
      focus(index - 1);
    } else if (e.key === "ArrowRight" && input.selectionStart === input.value.length && index < count - 1) {
      e.preventDefault();
      focus(index + 1);
    }
  };

  const handlePaste = (index: number, e: ClipboardEvent<HTMLInputElement>) => {
    const parts = e.clipboardData.getData("text").trim().split(/[\s,]+/).filter(Boolean);
    if (parts.length <= 1) return; // 單一值照一般輸入處理
    if (!parts.every((p) => /^[0-9a-fA-F]{1,2}$/.test(p))) return;
    e.preventDefault();
    const next = [...value];
    parts.slice(0, count - index).forEach((p, i) => { next[index + i] = p.toUpperCase(); });
    onChange(next);
    focus(Math.min(index + parts.length, count - 1));
  };

  // 基礎樣式（與 InputN 一致）
  const boxStyle = [
    "w-10 h-9 border-2 own-border-black-gray rounded px-1 text-center text-base font-mono",
    "disabled:opacity-50 disabled:cursor-not-allowed",
    "disabled:border-gray-400 disabled:text-gray-400",
  ].join(" ");

  return (
    <div className={`inline-flex items-center gap-1 ${className}`}>
      {value.map((byte, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          className={boxStyle}
          maxLength={2}
          value={byte}
          onChange={(e) => update(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={(e) => handlePaste(i, e)}
          onFocus={(e) => e.target.select()}
          disabled={disabled}
          aria-label={`第 ${i + 1} 個位元組`}
        />
      ))}
    </div>
  );
};

export { HexBytesInput };
