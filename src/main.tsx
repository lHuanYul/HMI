import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import FloatClock from './components/FloatClock.tsx'
import { restoreFloatClock } from './components/Clock.tsx'

// 浮動時鐘視窗（tauri.conf.json 的 clock-float）以 ?float=clock 載入，只畫時鐘
const isFloatClock = new URLSearchParams(window.location.search).get('float') === 'clock'

// 主視窗啟動時，上次浮動時鐘開著就重新顯示
if (!isFloatClock) restoreFloatClock()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isFloatClock ? <FloatClock /> : <App />}
  </StrictMode>,
)
