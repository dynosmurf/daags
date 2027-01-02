import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import 'tailwindcss/tailwind.css'
import './chat.css'
import { App } from './App'

createRoot(document.getElementById('root')!).render(<App />)
