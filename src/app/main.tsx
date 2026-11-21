import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AppRoutes } from './routes'
import '@fontsource-variable/inter'
import '../styles/app.css'

createRoot(document.getElementById('root')!).render(
  <BrowserRouter useTransitions={false}>
    <AppRoutes />
  </BrowserRouter>,
)
