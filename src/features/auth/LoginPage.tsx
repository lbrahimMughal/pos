import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'

import { supabase } from '../../lib/supabase'
import { useAuth } from './AuthContext'

export default function LoginPage() {
  const { session, loading } = useAuth()
  const [signUp, setSignUp] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    setError(null)
    setMessage(null)
    setSubmitting(true)
    try {
      const { data, error: authError } = signUp
        ? await supabase.auth.signUp({ email: email.trim(), password })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (authError) throw authError
      if (signUp && !data.session) setMessage('Check your email to confirm your account, then sign in.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to sign in. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) return <p role="status">Loading...</p>
  if (session) return <Navigate to="/pos" replace />

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm rounded-lg bg-white p-8 shadow-md">
        <h1 className="mb-6 text-center text-2xl font-semibold text-gray-900">
          {signUp ? 'Create account' : 'Sign in'}
        </h1>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete={signUp ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          {message && <p role="status" className="text-sm text-green-700">{message}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Please wait…' : signUp ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <button type="button" disabled={submitting} onClick={() => { setSignUp(!signUp); setError(null); setMessage(null) }} className="mt-4 text-sm text-blue-600 underline disabled:opacity-50">{signUp ? 'Already have an account? Sign in' : 'Create an account'}</button>
      </div>
    </div>
  )
}
