import { useEffect, useState, type FC } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Loader2 } from 'lucide-react';
import { ActionButton } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';

type Phase = 'ask' | 'connecting' | 'failed';

/**
 * 打開介面時詢問是否連接 MATLAB
 * - 本機沒安裝 MATLAB（找不到 libeng.dll）或已經連接時不顯示
 * - 連接需要數秒，期間顯示讀取中
 */
export const MatlabConnectDialog: FC = () => {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('ask');
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([invoke<boolean>('matlab_available'), invoke<boolean>('matlab_check_open')])
      .then(([available, connected]) => setOpen(available && !connected))
      .catch(() => {
        // 非 Tauri 環境（瀏覽器 pnpm dev）沒有後端，不詢問
      });
  }, []);

  const connect = async () => {
    setPhase('connecting');
    try {
      await invoke<string>('matlab_connect');
      setOpen(false);
    } catch (e) {
      setError(String(e));
      setPhase('failed');
    }
  };

  const connecting = phase === 'connecting';

  return (
    <Dialog
      open={open}
      // 連接中不允許關閉（點背景或按 Esc）
      onOpenChange={(next) => { if (!connecting) setOpen(next); }}
    >
      <DialogContent showCloseButton={!connecting}>
        <DialogHeader>
          <DialogTitle>連接 MATLAB</DialogTitle>
          <DialogDescription>
            {phase === 'ask' && '偵測到本機已安裝 MATLAB，是否要連接？（啟動 MATLAB 引擎需要數秒）'}
            {phase === 'connecting' && '正在啟動 MATLAB 引擎，請稍候…'}
            {phase === 'failed' && `連接失敗：${error}`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <ActionButton color='gray' className='h-9 px-3' onClick={() => setOpen(false)} disabled={connecting}>
            {phase === 'failed' ? '關閉' : '略過'}
          </ActionButton>
          <ActionButton color='green' className='h-9 px-3' onClick={connect} disabled={connecting}>
            {connecting && <Loader2 className='w-4 h-4 animate-spin' />}
            {phase === 'failed' ? '重試' : '連接'}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
