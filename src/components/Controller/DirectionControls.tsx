import { type FC } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ActionButton } from '../ui/button';
import {
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Square,
  RotateCcw,
  RotateCw,
} from 'lucide-react';

interface DirectionControlsProps {
  onForward: () => void;
  onBackward: () => void;
  onLeft: () => void;
  onRight: () => void;
  onStop: () => void;
  onLeftSpinForward: () => void;
  onRightSpinForward: () => void;
  onLeftSpinBack: () => void;
  onRightSpinBack: () => void;
  disabled: boolean;
}

export const DirectionControls: FC<DirectionControlsProps> = ({
  onForward,
  onBackward,
  onLeft,
  onRight,
  onStop,
  onLeftSpinForward,
  onRightSpinForward,
  onLeftSpinBack,
  onRightSpinBack,
  disabled,
}) => {
  return (
    <Card className='lg:col-span-2'>
      <CardHeader>
        <CardTitle className='flex items-center gap-2'>
          <ArrowUp className='w-5 h-5' />
          方向控制
        </CardTitle>
      </CardHeader>
      <CardContent className='space-y-6 my-auto'>
        {/* 方向按鈕網格 */}
        <div className='grid grid-cols-3 gap-4 max-w-md mx-auto'>
          {/* 第一行 */}
          <div></div>
          <ActionButton
            color='blue'
            className='h-16 w-full'
            onClick={onForward}
            disabled={disabled}
          >
            <ArrowUp className='w-6 h-6' />
          </ActionButton>
          <div></div>

          {/* 第二行 */}
          <ActionButton
            color='blue'
            className='h-16 w-full'
            onClick={onLeft}
            disabled={disabled}
          >
            <ArrowLeft className='w-6 h-6' />
          </ActionButton>
          <ActionButton
            color='red'
            className='h-16 w-full'
            onClick={onStop}
            disabled={disabled}
          >
            <Square className='w-6 h-6' />
          </ActionButton>
          <ActionButton
            color='blue'
            className='h-16 w-full'
            onClick={onRight}
            disabled={disabled}
          >
            <ArrowRight className='w-6 h-6' />
          </ActionButton>

          {/* 第三行 */}
          <div></div>
          <ActionButton
            color='blue'
            className='h-16 w-full'
            onClick={onBackward}
            disabled={disabled}
          >
            <ArrowDown className='w-6 h-6' />
          </ActionButton>
          <div></div>
        </div>

        {/* 旋轉控制 */}
        <div className='flex justify-center gap-4'>
          <ActionButton
            color='purple'
            className='h-12 text-lg'
            onClick={onLeftSpinForward}
            disabled={disabled}
          >
            <RotateCcw className='w-5 h-5 mr-2' />
            左正轉
          </ActionButton>
          <ActionButton
            color='purple'
            className='h-12 text-lg'
            onClick={onRightSpinForward}
            disabled={disabled}
          >
            <RotateCw className='w-5 h-5 mr-2' />
            右正轉
          </ActionButton>
        </div>
        <div className='flex justify-center gap-4'>
          <ActionButton
            color='purple'
            className='h-12 text-lg'
            onClick={onLeftSpinBack}
            disabled={disabled}
          >
            <RotateCcw className='w-5 h-5 mr-2' />
            左反轉
          </ActionButton>
          <ActionButton
            color='purple'
            className='h-12 text-lg'
            onClick={onRightSpinBack}
            disabled={disabled}
          >
            <RotateCw className='w-5 h-5 mr-2' />
            右反轉
          </ActionButton>
        </div>
      </CardContent>
    </Card>
  );
};
