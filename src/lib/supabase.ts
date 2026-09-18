import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing Supabase environment variables — copy .env.local.example to .env.local and fill in your project credentials.',
  )
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey)

if (import.meta.env.DEV) {
  (window as any).supabase = supabase
}

// NOTE: while auth is stripped out, every Supabase query must explicitly scope to
// DEMO_TENANT_ID via .eq('tenant_id', DEMO_TENANT_ID). RLS is temporarily relaxed
// for that tenant only, so the app is responsible for tenant filtering.
