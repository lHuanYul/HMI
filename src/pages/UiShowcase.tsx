import { useState, type FC, type ReactNode } from 'react';
import { Palette, Plus, Trash2, Settings } from 'lucide-react';
import { Button, ThemeButton, ActionButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
} from '@/components/ui/card';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Input, InputN } from '@/components/ui/input';
import { IpInput } from '@/components/ui/ip-input';
import { HexBytesInput } from '@/components/ui/hex-input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator,
  SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import {
  setConnectionStatus, useConnectionStatuses, type ConnectionStatus,
} from '@/hooks/useConnectionStatus';

const UiShowcaseRouteConfig = {
  key: 'ui',
  label: '元件',
  icon: Palette,
};

// 單一展示區塊：標題 + 元件名稱 + 內容
const Section: FC<{ title: string; source: string; children: ReactNode }> = ({ title, source, children }) => (
  <Card>
    <CardHeader>
      <CardTitle>{title}</CardTitle>
      <CardDescription>{source}</CardDescription>
    </CardHeader>
    <CardContent className='flex flex-col gap-4'>{children}</CardContent>
  </Card>
);

// 一列範例：左側說明文字 + 右側元件
const Row: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div className='flex flex-wrap items-center gap-3'>
    <span className='w-24 shrink-0 text-sm own-text-gray-600'>{label}</span>
    {children}
  </div>
);

const BUTTON_VARIANTS = ['default', 'destructive', 'outline', 'secondary', 'ghost', 'link'] as const;
const BUTTON_SIZES = ['sm', 'default', 'lg'] as const;
const ACTION_COLORS = ['green', 'red', 'blue', 'gray'] as const;
const BADGE_VARIANTS = ['default', 'secondary', 'destructive', 'outline'] as const;
const CONNECTION_DEMOS: { status: ConnectionStatus; label: string; color: 'green' | 'orange' | 'red'; dot: string }[] = [
  { status: 'connected',    label: '已連線',   color: 'green',  dot: 'bg-green-500 animate-pulse' },
  { status: 'disconnected', label: '未連線',   color: 'orange', dot: 'bg-yellow-400' },
  { status: 'lost',         label: '連線中斷', color: 'red',    dot: 'bg-red-500' },
];

const UiShowcasePage: FC = () => {
  const [clickCount, setClickCount] = useState(0);
  const [inputText, setInputText] = useState('');
  const [inputNText, setInputNText] = useState('1000');
  const [ipValue, setIpValue] = useState(['192', '168', '0', '20']);
  const [hexValue, setHexValue] = useState(['02', '00', '41', 'F0', '', '', '', '']);
  const [selectValue, setSelectValue] = useState('2000000');
  const [sliderValue, setSliderValue] = useState([50]);
  const [rangeValue, setRangeValue] = useState([20, 80]);
  const demoStatus = useConnectionStatuses().ui;

  return (
    <div className='min-h-screen own-bg-white own-text-black'>
      <div className='container mx-auto py-8'>
        <div className='mb-6'>
          <h2 className='text-2xl font-bold own-text-gray-900 mb-2'>元件展示</h2>
          <p className='own-text-gray-600'>src/components/ui 內所有自訂元件</p>
        </div>

        <div className='grid gap-6 lg:grid-cols-2'>
          {/* Button */}
          <Section title='Button' source='ui/button.tsx'>
            {BUTTON_VARIANTS.map((variant) => (
              <Row key={variant} label={variant}>
                <Button variant={variant}>{variant}</Button>
                <Button variant={variant} disabled>disabled</Button>
              </Row>
            ))}
            <Row label='size'>
              {BUTTON_SIZES.map((size) => (
                <Button key={size} size={size} variant='outline'>{size}</Button>
              ))}
              <Button size='icon' variant='outline' aria-label='設定'><Settings /></Button>
            </Row>
            <Row label='含圖示'>
              <Button onClick={() => setClickCount((c) => c + 1)}><Plus />點擊 {clickCount}</Button>
              <Button variant='destructive' onClick={() => setClickCount(0)}><Trash2 />歸零</Button>
            </Row>
          </Section>

          {/* ActionButton / ThemeButton */}
          <Section title='ActionButton / ThemeButton' source='ui/button.tsx'>
            {ACTION_COLORS.map((color) => (
              <Row key={color} label={color}>
                <ActionButton color={color} onClick={() => setClickCount((c) => c + 1)}>{color}</ActionButton>
                <ActionButton color={color} onClick={() => {}} disabled>disabled</ActionButton>
              </Row>
            ))}
            <Row label='ThemeButton'>
              <ThemeButton />
              <span className='text-sm own-text-gray-600'>點擊循環：系統 → 亮色 → 暗色</span>
            </Row>
          </Section>

          {/* 連線狀態圓點 */}
          <Section title='連線狀態圓點' source='Navbar.tsx, hooks/useConnectionStatus.ts'>
            <p className='text-sm own-text-gray-600'>點擊切換，導覽列「元件」分頁的圓點會跟著變</p>
            {CONNECTION_DEMOS.map(({ status, label, color, dot }) => (
              <Row key={status} label={label}>
                <div className={`w-2 h-2 rounded-full ${dot}`}></div>
                <ActionButton
                  color={color}
                  className={`h-8 px-2 text-sm ${demoStatus === status ? 'font-bold' : ''}`}
                  onClick={() => setConnectionStatus('ui', status)}
                >
                  {demoStatus === status ? `目前：${status}` : `切換為 ${status}`}
                </ActionButton>
              </Row>
            ))}
          </Section>

          {/* Badge */}
          <Section title='Badge' source='ui/badge.tsx'>
            <Row label='variant'>
              {BADGE_VARIANTS.map((variant) => (
                <Badge key={variant} variant={variant}>{variant}</Badge>
              ))}
            </Row>
          </Section>

          {/* Input / InputN / Label */}
          <Section title='Input / InputN / Label' source='ui/input.tsx, ui/label.tsx'>
            <div className='flex flex-col gap-2'>
              <Label htmlFor='ui-demo-input'>Input</Label>
              <Input
                id='ui-demo-input'
                placeholder='輸入文字...'
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
              />
            </div>
            <Input placeholder='disabled' disabled />
            <Row label='InputN'>
              <InputN className='w-24' value={inputNText} onChange={(e) => setInputNText(e.target.value)} />
              <InputN className='w-24' value='disabled' onChange={() => {}} disabled />
            </Row>
          </Section>

          {/* IpInput */}
          <Section title='IpInput' source='ui/ip-input.tsx'>
            <p className='text-sm own-text-gray-600'>滿 3 位數或按「.」跳下一格；空格按 Backspace 回上一格；可直接貼上完整 IP</p>
            <Row label={ipValue.join('.') || '-'}>
              <IpInput value={ipValue} onChange={setIpValue} />
            </Row>
            <Row label='disabled'>
              <IpInput value={['10', '0', '0', '1']} onChange={() => {}} disabled />
            </Row>
          </Section>

          {/* HexBytesInput */}
          <Section title='HexBytesInput' source='ui/hex-input.tsx'>
            <p className='text-sm own-text-gray-600'>16 進位，滿 2 字元或按空白跳下一格；格子可留空；可貼上「02 00 41」</p>
            <HexBytesInput value={hexValue} onChange={setHexValue} />
            <span className='text-sm font-mono own-text-gray-600'>
              {hexValue.filter((b) => b !== '').join(' ') || '（空）'}
            </span>
          </Section>

          {/* Select */}
          <Section title='Select' source='ui/select.tsx'>
            <Row label='Baud rate'>
              <Select value={selectValue} onValueChange={setSelectValue}>
                <SelectTrigger className='w-48'>
                  <SelectValue placeholder='選擇 Baud rate' />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>常用</SelectLabel>
                    <SelectItem value='115200'>115200</SelectItem>
                    <SelectItem value='921600'>921600</SelectItem>
                  </SelectGroup>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>高速</SelectLabel>
                    <SelectItem value='2000000'>2000000</SelectItem>
                    <SelectItem value='5000000' disabled>5000000（停用）</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Select disabled>
                <SelectTrigger size='sm' className='w-32'>
                  <SelectValue placeholder='disabled' />
                </SelectTrigger>
                <SelectContent />
              </Select>
            </Row>
          </Section>

          {/* Slider */}
          <Section title='Slider' source='ui/slider.tsx'>
            <Row label={`單值 ${sliderValue[0]}`}>
              <Slider className='flex-1' value={sliderValue} onValueChange={setSliderValue} />
            </Row>
            <Row label={`範圍 ${rangeValue[0]}–${rangeValue[1]}`}>
              <Slider className='flex-1' value={rangeValue} onValueChange={setRangeValue} />
            </Row>
            <Row label='disabled'>
              <Slider className='flex-1' defaultValue={[30]} disabled />
            </Row>
          </Section>

          {/* Card */}
          <Section title='Card' source='ui/card.tsx'>
            <Card className='py-4'>
              <CardHeader className='px-4'>
                <CardTitle>卡片標題</CardTitle>
                <CardDescription>CardDescription 說明文字</CardDescription>
                <CardAction><Badge variant='secondary'>CardAction</Badge></CardAction>
              </CardHeader>
              <CardContent className='px-4 text-sm'>CardContent 內容區</CardContent>
              <CardFooter className='px-4 gap-2'>
                <Button size='sm'>確認</Button>
                <Button size='sm' variant='outline'>取消</Button>
              </CardFooter>
            </Card>
          </Section>

          {/* Dialog */}
          <Section title='Dialog' source='ui/dialog.tsx'>
            <Row label='Dialog'>
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant='outline'>開啟對話框</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>對話框標題</DialogTitle>
                    <DialogDescription>DialogDescription 說明文字</DialogDescription>
                  </DialogHeader>
                  <p className='text-sm'>DialogContent 內容區</p>
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button variant='outline'>取消</Button>
                    </DialogClose>
                    <DialogClose asChild>
                      <Button>確認</Button>
                    </DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </Row>
          </Section>
        </div>
      </div>
    </div>
  );
};

export { UiShowcasePage, UiShowcaseRouteConfig };
