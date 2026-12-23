import { useEffect, useRef, type FC } from 'react';
import * as echarts from 'echarts';
import { Download, FileSpreadsheet, ImageDown } from 'lucide-react';
import {
  MOTOR_CAN_ID,
  MOTOR_HISTORY_MS,
  clearMotorHistory,
  useMotorHistory,
  type MotorSample,
  type MotorSide,
} from '@/hooks/useMotorHistory';
import { useTheme } from '@/hooks/useTheme';
import { fileTimestamp, saveBlob } from '@/utils/saveFile';
import { ActionButton } from '../ui/button';

type Field = Exclude<keyof MotorSample, 't' | 'tick'>;

interface ChartDef {
  key: string;
  title: string;
  /** 保存圖片時用的標題 */
  imageTitle: string;
  yName: string;
  unit: string;
  series: { name: string; field: Field; color: string; excelColor: string }[];
}

const CHARTS: ChartDef[] = [
  {
    key: 'rpm',
    title: '轉速',
    imageTitle: '轉速隨時間變化圖',
    yName: '轉速 (rpm)',
    unit: 'rpm',
    series: [
      { name: 'rpm_ref', field: 'rpmRef', color: '#3b82f6', excelColor: '#4472C4' },
      { name: 'rpm_fbk', field: 'rpmFbk', color: '#ef4444', excelColor: '#ED7D31' },
    ],
  },
  {
    key: 'dq',
    title: 'dq 軸電流',
    imageTitle: 'Id、Iq電流隨時間變化圖',
    yName: '電流 (A)',
    unit: 'A',
    series: [
      { name: 'id_ref', field: 'idRef', color: '#3b82f6', excelColor: '#4472C4' },
      { name: 'id_fbk', field: 'idFbk', color: '#ef4444', excelColor: '#ED7D31' },
      { name: 'iq_ref', field: 'iqRef', color: '#22c55e', excelColor: '#A5A5A5' },
      { name: 'iq_fbk', field: 'iqFbk', color: '#f59e0b', excelColor: '#FFC000' },
    ],
  },
];

const X_NAME = '時間 (s)';

const SIDE_LABEL: Record<MotorSide, string> = { left: '左馬達', right: '右馬達' };

type ChartStyle = 'light' | 'dark' | 'excel';

/** 產生圖表設定；坐標軸名稱與圖例都放在圖的下方 / 左側（同 Excel 版面） */
function buildOption(
  side: MotorSide,
  def: ChartDef,
  samples: MotorSample[],
  style: ChartStyle,
): echarts.EChartsOption {
  const excel = style === 'excel';
  const now = samples.length ? samples[samples.length - 1].t : Date.now();
  const text = excel ? '#595959' : style === 'dark' ? '#d1d5db' : '#374151';
  const grid = excel ? '#D9D9D9' : style === 'dark' ? '#374151' : '#e5e7eb';
  const axisLine = excel ? '#BFBFBF' : grid;
  // 圖片：英數字用 Times New Roman，中文退回標楷體
  const fontFamily = excel ? '"Times New Roman", 標楷體, DFKai-SB, serif' : undefined;
  const fs = excel ? 14 : 12;

  return {
    animation: false,
    backgroundColor: excel ? '#FFFFFF' : 'transparent',
    textStyle: { fontFamily },
    title: {
      text: excel ? `${SIDE_LABEL[side]}${def.imageTitle}` : def.title,
      left: excel ? 'center' : 8,
      top: excel ? 12 : 4,
      textStyle: { color: excel ? '#595959' : text, fontSize: excel ? 22 : 14, fontWeight: excel ? 'normal' : 'bold', fontFamily },
    },
    legend: { bottom: excel ? 10 : 0, textStyle: { color: text, fontSize: fs, fontFamily }, itemWidth: 24 },
    tooltip: excel
      ? undefined
      : { trigger: 'axis', valueFormatter: (v) => `${Number(v).toFixed(3)} ${def.unit}` },
    grid: excel
      ? { left: 90, right: 40, top: 60, bottom: 90 }
      : { left: 70, right: 20, top: 30, bottom: 60 },
    xAxis: {
      type: 'value',
      min: -MOTOR_HISTORY_MS / 1000,
      max: 0,
      name: X_NAME,
      nameLocation: 'middle',
      nameGap: excel ? 30 : 25,
      nameTextStyle: { color: text, fontSize: fs, fontFamily },
      axisLine: { lineStyle: { color: axisLine } },
      axisTick: { show: !excel },
      axisLabel: { color: text, fontSize: fs, fontFamily },
      splitLine: { show: !excel, lineStyle: { color: grid } },
    },
    yAxis: {
      type: 'value',
      scale: true,
      name: def.yName,
      nameLocation: 'middle',
      nameRotate: 90,
      nameGap: excel ? 60 : 50,
      nameTextStyle: { color: text, fontSize: fs, fontFamily },
      axisLine: { show: !excel, lineStyle: { color: axisLine } },
      axisLabel: { color: text, fontSize: fs, fontFamily },
      splitLine: { lineStyle: { color: grid } },
    },
    series: def.series.map((s) => ({
      name: s.name,
      type: 'line',
      showSymbol: false,
      color: excel ? s.excelColor : s.color,
      lineStyle: { width: excel ? 2.25 : 1.5 },
      data: samples.map((d) => [(d.t - now) / 1000, d[s.field]]),
    })),
  };
}

/** 以 Excel 圖表樣式（白底）離屏繪製並存成 PNG */
async function saveChartImage(side: MotorSide, def: ChartDef, samples: MotorSample[]) {
  const width = 960;
  const height = 540;
  const el = document.createElement('div');
  el.style.cssText = `width:${width}px;height:${height}px;position:fixed;left:-10000px;top:0`;
  document.body.appendChild(el);
  const chart = echarts.init(el, null, { renderer: 'canvas', width, height });
  try {
    chart.setOption(buildOption(side, def, samples, 'excel'));
    const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#FFFFFF' });
    const blob = await (await fetch(url)).blob();
    await saveBlob(`motor_${side}_${def.key}_${fileTimestamp()}.png`, blob, 'PNG 圖片', '.png');
  } finally {
    chart.dispose();
    el.remove();
  }
}

/** 輸出 CSV：一列一幀，time_s 為相對最後一筆的秒數 */
function saveCsv(side: MotorSide, samples: MotorSample[]) {
  const now = samples.length ? samples[samples.length - 1].t : 0;
  const header = 'time_s,tick,rpm_ref,rpm_fbk,id_ref,id_fbk,iq_ref,iq_fbk';
  const rows = samples.map((d) =>
    [((d.t - now) / 1000).toFixed(3), d.tick, d.rpmRef, d.rpmFbk, d.idRef, d.idFbk, d.iqRef, d.iqFbk].join(','),
  );
  // 加 BOM 讓 Excel 正確判斷 UTF-8
  const blob = new Blob(['﻿' + [header, ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  return saveBlob(`motor_${side}_${fileTimestamp()}.csv`, blob, 'CSV 檔案', '.csv');
}

/** 單張折線圖：x 軸為最近 60 秒 */
const LineChart: FC<{ side: MotorSide; def: ChartDef; samples: MotorSample[]; dark: boolean }> = ({
  side,
  def,
  samples,
  dark,
}) => {
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  // 建立 / 銷毀圖表，並跟著容器大小調整
  useEffect(() => {
    if (!elRef.current) return;
    const chart = echarts.init(elRef.current);
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(elRef.current);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(buildOption(side, def, samples, dark ? 'dark' : 'light'), {
      lazyUpdate: true,
    });
  }, [side, def, samples, dark]);

  return (
    <div className='relative'>
      <ActionButton
        className='absolute right-1 top-0 z-10 h-7 px-2 text-sm'
        color='blue'
        disabled={samples.length === 0}
        onClick={() => saveChartImage(side, def, samples)}
        title='以 Excel 圖表樣式（白底）存成 PNG'
      >
        <ImageDown className='h-4 w-4' />
        保存圖片
      </ActionButton>
      <div ref={elRef} className='h-72 w-full' />
    </div>
  );
};

/** 單顆馬達：轉速在上、dq 軸電流在下 */
const MotorPanel: FC<{ side: MotorSide; dark: boolean }> = ({ side, dark }) => {
  const samples = useMotorHistory(side);
  const last = samples[samples.length - 1];
  const label = SIDE_LABEL[side];
  const canId = `0x${MOTOR_CAN_ID[side].toString(16).toUpperCase()}`;

  return (
    <div className='rounded-lg border own-bg-white p-4'>
      <div className='mb-2 flex flex-wrap items-center justify-between gap-2'>
        <h3 className='text-lg font-semibold own-text-gray-900'>
          {label}即時曲線（{canId}，最近 60 秒）
        </h3>
        <div className='flex flex-wrap items-center gap-3'>
          <span className='text-sm own-text-gray-600'>
            {last ? `tick ${last.tick}｜${samples.length} 筆` : `尚未收到 ${canId} 資料`}
          </span>
          <ActionButton
            className='h-8 px-2'
            color='green'
            disabled={samples.length === 0}
            onClick={() => saveCsv(side, samples)}
          >
            <FileSpreadsheet className='h-4 w-4' />
            輸出 CSV
          </ActionButton>
          <ActionButton
            className='h-8 px-2'
            color='blue'
            disabled={samples.length === 0}
            onClick={async () => {
              for (const def of CHARTS) await saveChartImage(side, def, samples);
            }}
            title='兩張圖各存一張 PNG'
          >
            <Download className='h-4 w-4' />
            全部圖片
          </ActionButton>
          <ActionButton className='h-8 px-2' color='red' onClick={() => clearMotorHistory(side)}>
            清除
          </ActionButton>
        </div>
      </div>
      <div className='flex flex-col gap-4'>
        {CHARTS.map((def) => (
          <LineChart key={def.key} side={side} def={def} samples={samples} dark={dark} />
        ))}
      </div>
    </div>
  );
};

/** 左 / 右馬達 rpm 與 dq 電流即時圖（20Hz，保留 60 秒） */
export const MotorChart: FC = () => {
  const [mode] = useTheme();
  const dark =
    mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className='mb-6 grid grid-cols-1 gap-4 xl:grid-cols-2'>
      <MotorPanel side='left' dark={dark} />
      <MotorPanel side='right' dark={dark} />
    </div>
  );
};
