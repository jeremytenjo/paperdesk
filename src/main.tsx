import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'
import { createPreviewCache } from './scanner/preview'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SWRConfig value={{ provider: createPreviewCache }}>
      <App />
    </SWRConfig>
  </StrictMode>,
)
