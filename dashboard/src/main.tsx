import '@fontsource/instrument-sans/400.css'
import '@fontsource/instrument-sans/500.css'
import '@fontsource/instrument-sans/600.css'
import '@fontsource/jetbrains-mono/500.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { Toaster } from './components/ui/sonner'
import { TooltipProvider } from './components/ui/tooltip'
import { ModeProvider } from './lib/mode'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <ModeProvider>
        <App />
        <Toaster />
      </ModeProvider>
    </TooltipProvider>
  </StrictMode>,
)
