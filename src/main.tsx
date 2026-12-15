import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

async function start() {
  const root = createRoot(document.getElementById('root')!)
  if (
    import.meta.env.DEV &&
    (import.meta.env.VITE_USE_MOCKS ?? 'true') === 'true'
  ) {
    try {
      const { worker } = await import('@/mocks/browser')
      await worker.start({ onUnhandledFrame: 'bypass' })
    } catch {
      root.render(
        <p role="alert" className="p-6">
          Could not start the demo API. Reload on localhost with service workers
          enabled.
        </p>,
      )
      return
    }
  }

  const queryClient = new QueryClient()
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  )
}

void start()
