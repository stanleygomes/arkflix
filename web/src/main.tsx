import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startDesktop } from './lib/desktop'
import { initProfiles } from './lib/profileStore'
import './styles/theme.css'

initProfiles()
void startDesktop()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
