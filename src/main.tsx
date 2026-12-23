import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { settingsStorage } from './services/storage'
import { applyTheme } from './utils/theme'
import './index.css'

if ('scrollRestoration' in history) {
  history.scrollRestoration = 'manual'
}

// The dashboard applies the theme too, but only after React has started and
// the pages have loaded. Doing it here keeps dark themes from flashing light.
void settingsStorage.get().then(({ data }) => {
  if (data) applyTheme(data.theme)
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
