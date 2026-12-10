import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import FloatClock from './components/FloatClock.tsx'
import FullscreenClock, { BlackScreen } from './components/FullscreenClock.tsx'
import { restoreFloatClock } from './components/Clock.tsx'

// 時鐘相關視窗以 ?float=... 載入，只畫時鐘：
// clock（浮動時鐘）、full（全螢幕時鐘）、black（副螢幕黑畫面）
const float = new URLSearchParams(window.location.search).get('float')

// 主視窗啟動時，還原上次浮動時鐘的開關與鎖定
if (!float) restoreFloatClock()

const root =
  float === 'clock' ? <FloatClock /> :
  float === 'full' ? <FullscreenClock /> :
  float === 'black' ? <BlackScreen /> :
  <App />

createRoot(document.getElementById('root')!).render(<StrictMode>{root}</StrictMode>)
