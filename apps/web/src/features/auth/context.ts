import type { SessionResponse } from '@stackscan/shared'
import { createContext, useContext } from 'react'

export interface AuthContextValue {
  session: SessionResponse
  isLoading: boolean
  error: string | null
  refresh: () => void
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (value === null) {
    throw new Error('useAuth must be used inside AuthProvider')
  }
  return value
}
