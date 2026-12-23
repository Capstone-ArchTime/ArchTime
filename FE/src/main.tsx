import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initLanguage } from './i18n'
import { installThemeStyles } from './theme/css'
import { prepareSkin } from './hybrid/useSkin'

// The themes' CSS variables (src/theme) go in before anything renders.
installThemeStyles()

// The language is settled first (Vietnamese loads its own small chunk), so the first paint is already in it.
// So is the look, for whoever tries the new one: no page is painted in one and then in the other. A slow file is not waited for long.
void Promise.allSettled([initLanguage(), Promise.race([prepareSkin(), new Promise(late => setTimeout(late, 2500))])]).then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
