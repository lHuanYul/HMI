import { useCallback, useEffect, useState, type FC } from 'react';
import { usePersistentState } from '@/hooks/usePersistentState';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  Keyboard, Circle, Square, Play, Save, FolderOpen, Trash2, Eraser, RefreshCw,
} from 'lucide-react';
import { ActionButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

const MacroRouteConfig = {
  key: 'macro',
  label: '巨集',
  icon: Keyboard,
};

type MacroState = 'idle' | 'recording' | 'playing';

/** 對應 Rust `input_macro::MacroStatus` */
interface MacroStatus {
  state: MacroState;
  count: number;
  durationMs: number;
  currentLoop: number;
}

/** 對應 Rust `input_macro::MacroSummary` */
interface MacroSummary {
  count: number;
  moveCount: number;
  durationMs: number;
  items: { tMs: number; text: string }[];
}

/** 對應 Rust `input_macro::MacroHotkeys` */
interface MacroHotkeys {
  record: string;
  play: string;
  choices: string[];
}

/** 對應 Rust `input_macro::LiveInput` */
interface LiveInput {
  time: string;
  text: string;
  kind: 'hotkey' | 'recorded' | 'idle' | 'playing' | 'played';
}

const LIVE_KIND: Record<LiveInput['kind'], { label: string; className: string }> = {
  hotkey:   { label: '快捷鍵', className: 'bg-purple-500 text-white' },
  recorded: { label: '已錄製', className: 'bg-red-500 text-white' },
  idle:     { label: '未錄製', className: 'bg-gray-400 text-white' },
  playing:  { label: '重現中輸入', className: 'bg-orange-500 text-white' },
  played:   { label: '重現送出', className: 'bg-green-500 text-white' },
};
const MAX_LIVE_ITEMS = 300;

const STATE_BADGE: Record<MacroState, { label: string; className: string }> = {
  idle:      { label: '待機',   className: 'bg-gray-500 text-white' },
  recording: { label: '錄製中', className: 'bg-red-500 text-white animate-pulse' },
  playing:   { label: '重現中', className: 'bg-green-500 text-white animate-pulse' },
};

const fmtSec = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

const MacroPage: FC = () => {
  const [status, setStatus] = useState<MacroStatus>({
    state: 'idle', count: 0, durationMs: 0, currentLoop: 0,
  });
  const [summary, setSummary] = useState<MacroSummary | null>(null);
  const [savedList, setSavedList] = useState<string[]>([]);
  // 名稱、速度、次數存在 localStorage：切頁或重開程式後保留
  const [name, setName] = usePersistentState('hmi-macro-name', '');
  const [speed, setSpeed] = usePersistentState('hmi-macro-speed', '1');
  const [repeat, setRepeat] = usePersistentState('hmi-macro-repeat', '1');
  const [message, setMessage] = useState('');
  const [hotkeys, setHotkeys] = useState<MacroHotkeys>({ record: 'F9', play: 'F10', choices: [] });
  const [liveInputs, setLiveInputs] = useState<LiveInput[]>([]);

  const refreshSummary = useCallback(async () => {
    setSummary(await invoke<MacroSummary>('macro_summary'));
  }, []);

  const refreshList = useCallback(async () => {
    setSavedList(await invoke<string[]>('macro_list'));
  }, []);

  /** 執行指令並把結果（成功或錯誤字串）顯示在訊息列 */
  const run = useCallback(async (cmd: string, args?: Record<string, unknown>) => {
    try {
      const res = await invoke<string>(cmd, args);
      setMessage(res);
      return true;
    } catch (e) {
      setMessage(`錯誤：${e}`);
      return false;
    }
  }, []);

  // 進入頁面時啟動後端監聽（F9 / F10 快捷鍵從此生效），並訂閱狀態事件
  useEffect(() => {
    invoke<MacroStatus>('macro_status').then(setStatus);
    refreshSummary();
    refreshList();
    invoke<MacroHotkeys>('macro_get_hotkeys').then(setHotkeys);
    const unlistenStatus = listen<MacroStatus>('input-macro-status', (e) => setStatus(e.payload));
    // 快捷鍵觸發失敗時後端送來的錯誤訊息
    const unlistenMsg = listen<string>('input-macro-message', (e) => setMessage(e.payload));
    // 即時輸入：不論是否在錄製，每個按鍵都會送來（最新的在最上面）
    const unlistenInput = listen<LiveInput>('input-macro-input', (e) =>
      setLiveInputs((prev) => [e.payload, ...prev].slice(0, MAX_LIVE_ITEMS)),
    );
    return () => {
      unlistenStatus.then((f) => f());
      unlistenMsg.then((f) => f());
      unlistenInput.then((f) => f());
    };
  }, [refreshSummary, refreshList]);

  // 錄製結束或載入／清除後更新事件清單
  useEffect(() => {
    if (status.state === 'idle') refreshSummary();
  }, [status.state, status.count, refreshSummary]);

  const playOptions = () => ({
    speed: Math.max(Number(speed) || 1, 0.01),
    repeat: Math.max(Math.floor(Number(repeat)) || 0, 0),
  });

  // 讓 F10 快捷鍵使用畫面上的速度與次數
  useEffect(() => {
    invoke('macro_set_play_options', playOptions()).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speed, repeat]);

  const changeHotkey = async (which: 'record' | 'play', key: string) => {
    const next = { ...hotkeys, [which]: key };
    if (await run('macro_set_hotkeys', { record: next.record, play: next.play })) setHotkeys(next);
  };

  const idle = status.state === 'idle';
  const recording = status.state === 'recording';
  const playing = status.state === 'playing';
  const badge = STATE_BADGE[status.state];

  return (
    <div className='min-h-screen own-bg-white own-text-black'>
      <div className='container mx-auto py-8'>
        <div className='mb-6'>
          <h2 className='text-2xl font-bold own-text-gray-900 mb-2'>鍵盤滑鼠巨集</h2>
          <p className='own-text-gray-600'>
            錄製整個系統的鍵盤滑鼠動作並重現。快捷鍵：<b>{hotkeys.record}</b> 開始／停止錄製、<b>{hotkeys.play}</b> 開始／停止重現（離開此頁仍有效）。
          </p>
        </div>

        <div className='grid gap-6 lg:grid-cols-2'>
          {/* 控制 */}
          <Card>
            <CardHeader>
              <CardTitle className='flex items-center gap-2'>
                控制 <Badge className={badge.className}>{badge.label}</Badge>
              </CardTitle>
              <CardDescription>
                事件 {status.count} 筆・長度 {fmtSec(status.durationMs)}
                {playing && `・第 ${status.currentLoop} 輪`}
              </CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-4'>
              <div className='flex flex-wrap gap-2'>
                {recording ? (
                  <ActionButton color='red' className='px-3 py-1' onClick={() => run('macro_record_stop')}>
                    <Square size={16} /> 停止錄製 ({hotkeys.record})
                  </ActionButton>
                ) : (
                  <ActionButton color='red' className='px-3 py-1' disabled={!idle} onClick={() => run('macro_record_start')}>
                    <Circle size={16} /> 開始錄製 ({hotkeys.record})
                  </ActionButton>
                )}
                {playing ? (
                  <ActionButton color='orange' className='px-3 py-1' onClick={() => run('macro_play_stop')}>
                    <Square size={16} /> 停止重現 ({hotkeys.play})
                  </ActionButton>
                ) : (
                  <ActionButton
                    color='green' className='px-3 py-1'
                    disabled={!idle || status.count === 0}
                    onClick={() => run('macro_play', playOptions())}
                  >
                    <Play size={16} /> 開始重現 ({hotkeys.play})
                  </ActionButton>
                )}
                <ActionButton color='gray' className='px-3 py-1' disabled={!idle || status.count === 0} onClick={() => run('macro_clear')}>
                  <Eraser size={16} /> 清除
                </ActionButton>
              </div>

              <div className='flex flex-wrap items-center gap-4'>
                <div className='flex items-center gap-2'>
                  <Label htmlFor='macro-speed' className='shrink-0'>速度倍率</Label>
                  <Input id='macro-speed' className='w-24' type='number' min={0.1} step={0.1}
                    value={speed} disabled={playing} onChange={(e) => setSpeed(e.target.value)} />
                </div>
                <div className='flex items-center gap-2'>
                  <Label htmlFor='macro-repeat' className='shrink-0'>重複次數</Label>
                  <Input id='macro-repeat' className='w-24' type='number' min={0} step={1}
                    value={repeat} disabled={playing} onChange={(e) => setRepeat(e.target.value)} />
                  <span className='text-sm own-text-gray-600'>0 = 無限</span>
                </div>
              </div>

              <div className='flex flex-wrap items-center gap-4'>
                {(['record', 'play'] as const).map((which) => (
                  <div key={which} className='flex items-center gap-2'>
                    <Label className='shrink-0'>{which === 'record' ? '錄製快捷鍵' : '重現快捷鍵'}</Label>
                    <Select value={hotkeys[which]} disabled={!idle} onValueChange={(v) => changeHotkey(which, v)}>
                      <SelectTrigger className='w-32'>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {hotkeys.choices.map((k) => (
                          <SelectItem key={k} value={k}>{k}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              <p className='text-sm own-text-gray-600 min-h-5'>{message}</p>
            </CardContent>
          </Card>

          {/* 儲存 / 載入 */}
          <Card>
            <CardHeader>
              <CardTitle>儲存 / 載入</CardTitle>
              <CardDescription>檔案位於 generate/macros/&lt;名稱&gt;.json</CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-4'>
              <div className='flex gap-2'>
                <Input placeholder='名稱' value={name} onChange={(e) => setName(e.target.value)} />
                <ActionButton
                  color='blue' className='px-3 shrink-0'
                  disabled={recording || status.count === 0 || name.trim() === ''}
                  onClick={async () => { if (await run('macro_save', { name })) refreshList(); }}
                >
                  <Save size={16} /> 儲存
                </ActionButton>
                <ActionButton color='gray' className='px-2 shrink-0' onClick={refreshList}>
                  <RefreshCw size={16} />
                </ActionButton>
              </div>
              <ul className='flex flex-col gap-1 max-h-64 overflow-y-auto'>
                {savedList.length === 0 && <li className='text-sm own-text-gray-600'>尚無已儲存的巨集</li>}
                {savedList.map((n) => (
                  <li key={n} className='flex items-center gap-2'>
                    <span className='flex-1 truncate'>{n}</span>
                    <ActionButton color='green' className='px-2' disabled={!idle}
                      onClick={async () => { if (await run('macro_load', { name: n })) setName(n); }}>
                      <FolderOpen size={16} /> 載入
                    </ActionButton>
                    <ActionButton color='red' className='px-2'
                      onClick={async () => { if (await run('macro_delete', { name: n })) refreshList(); }}>
                      <Trash2 size={16} />
                    </ActionButton>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          {/* 即時輸入 */}
          <Card>
            <CardHeader>
              <CardTitle className='flex items-center justify-between'>
                即時輸入
                <ActionButton color='gray' className='px-2 text-sm' onClick={() => setLiveInputs([])}>
                  <Eraser size={14} /> 清空
                </ActionButton>
              </CardTitle>
              <CardDescription>
                hook 收到的所有按鍵與滑鼠點擊（不含移動），最多 {MAX_LIVE_ITEMS} 筆，最新在上
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className='max-h-96 overflow-y-auto font-mono text-sm'>
                {liveInputs.length === 0 && <div className='own-text-gray-600'>尚未收到輸入</div>}
                {liveInputs.map((it, i) => (
                  <div key={liveInputs.length - i} className='flex items-center gap-3'>
                    <span className='own-text-gray-600'>{it.time}</span>
                    <Badge className={`${LIVE_KIND[it.kind].className} w-20`}>{LIVE_KIND[it.kind].label}</Badge>
                    <span>{it.text}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* 事件清單 */}
          <Card>
            <CardHeader>
              <CardTitle>事件清單</CardTitle>
              <CardDescription>
                {summary
                  ? `共 ${summary.count} 筆（滑鼠移動 ${summary.moveCount} 筆不列出，最多顯示最後 500 筆）`
                  : '—'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className='max-h-96 overflow-y-auto font-mono text-sm'>
                {summary?.items.map((it, i) => (
                  <div key={i} className='flex gap-4'>
                    <span className='w-24 text-right own-text-gray-600'>{fmtSec(it.tMs)}</span>
                    <span>{it.text}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export { MacroRouteConfig, MacroPage };
