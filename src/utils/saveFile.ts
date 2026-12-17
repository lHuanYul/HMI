import { createLogger } from '@/utils/logger';

const logger = createLogger('saveFile');

/**
 * 以「另存新檔」對話框儲存檔案；不支援 showSaveFilePicker 時退回直接下載
 * @param ext 副檔名，含點，例如 '.csv'
 */
export async function saveBlob(suggestedName: string, blob: Blob, description: string, ext: string) {
  if ('showSaveFilePicker' in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName,
        types: [{ description, accept: { [blob.type.split(';')[0]]: [ext as `.${string}`] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      logger.info(`已儲存 ${handle.name}`);
    } catch (err) {
      // 使用者取消選擇或發生錯誤
      logger.warn('儲存被取消或失敗:', err);
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = suggestedName;
  link.click();
  URL.revokeObjectURL(url);
}

/** 檔名用時間字串：YYYYMMDD_HHMMSS */
export function fileTimestamp(date = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_` +
    `${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
  );
}
