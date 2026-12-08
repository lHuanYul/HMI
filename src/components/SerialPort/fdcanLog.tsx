import { useEffect, useRef } from "react";
import { useCanLog } from "@/hooks/useCanLog";

/**
 * CAN 收發紀錄：放在 CAN 頁右側，高度與左側內容對齊
 * 有新紀錄時，若原本就在最底部才自動捲到最下面；往上看舊紀錄時不打擾
 */
const FdCANLog = () =>
{
  // 收發紀錄存在全域（useCanLog），切換頁面不會遺失
  const response = useCanLog();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // 使用者目前是否停在最底部（捲動時更新）
  const atBottomRef = useRef(true);

  const handleScroll = () => {
    const el = textareaRef.current;
    if (!el) return;
    // 留幾 px 誤差，避免小數點捲動位置判斷不到底
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
  };

  useEffect(() => {
    const el = textareaRef.current;
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [response]);

  return (
    <label className="flex flex-col flex-1 min-w-80 text-lg own-text-black">
      收發紀錄：
      <textarea
        ref={textareaRef}
        onScroll={handleScroll}
        className="
          flex-1 w-full text-base min-h-[12em] border-2 own-border-black-gray
          rounded p-2 focus:outline-none resize-none"
        value={response || ""}
        readOnly
      />
    </label>
  );
};

export default FdCANLog;
