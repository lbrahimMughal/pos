import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'

function EnvError({ message }: { message?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md rounded-lg bg-white p-8 shadow-md">
        <h1 className="mb-4 text-xl font-semibold text-red-600">
          {message ? 'Failed to start app' : 'Missing Supabase environment variables'}
        </h1>
        <p className="text-gray-700">
          {message ?? 'Copy .env.local.example to .env.local and fill in your project credentials.'}
        </p>
      </div>
    </div>
  )
}

const root = createRoot(document.getElementById('root')!)

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  root.render(<EnvError />)
} else {
  async function boot() {
    const { QueryClientProvider } = await import('@tanstack/react-query')
    const { createBrowserRouter, RouterProvider } = await import('react-router-dom')
    const { AuthProvider } = await import('./features/auth/AuthContext')
    const { queryClient } = await import('./lib/queryClient')
    const { routes } = await import('./routes')

    const router = createBrowserRouter(routes)
    const ThemeProvider = (await import('./features/branding/ThemeProvider')).default

    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <ThemeProvider>
              <RouterProvider router={router} />
            </ThemeProvider>
          </AuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    )
  }

  boot().catch((error) => {
    root.render(
      <EnvError message={error instanceof Error ? error.message : String(error)} />,
    )
  })
}
